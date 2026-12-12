import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { db } from "../db";
import { reportError } from "../report-error";
import { blockedFor, recordFailure } from "../rate-limit";
import { audienceOf, budgetRefusal, familyCap, PER_USER_PER_MINUTE, supportsFallbacks, TIER_LIMITS, type Audience, type Tier } from "./budget";

/**
 * One door to the AI for every assistant in the app. It checks the school may use AI,
 * reserves one request from the monthly allowance (under a per-school lock, so parallel
 * requests cannot overshoot it), asks Claude for a structured answer (a zod schema, so
 * callers get typed data, never free text to parse), records the tokens used, and turns
 * every failure into an AiError with a message fit for a teacher or a child.
 *
 * Two tiers: "deep" (AI_MODEL, default claude-opus-5-5) for teacher tools and background
 * jobs, and "fast" (AI_FAST_MODEL, default claude-sonnet-5) for what a child or parent
 * waits for on screen: short timeout, no retries.
 *
 * ANTHROPIC_API_KEY switches AI on for the deployment. AI_FAKE=1 (development and tests
 * only) answers with each caller's `fake` sample instead of calling Claude.
 */
export const AI_MODEL = process.env.AI_MODEL || "claude-opus-5-5";
export const AI_FAST_MODEL = process.env.AI_FAST_MODEL || "claude-sonnet-5";

export class AiError extends Error {
  constructor(
    message: string,
    public status = 503,
    /** Worth trying again later (busy, slow or unreachable), as opposed to off or out of allowance. */
    public retryable = false,
  ) {
    super(message);
  }
}

const faking = () => process.env.AI_FAKE === "1" && process.env.NODE_ENV !== "production";
export const aiConfigured = () => faking() || !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

let client: Anthropic | null = null;
const anthropic = () => (client ??= new Anthropic());

const monthStart = (d = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));

export type AiAllowance = { enabled: boolean; configured: boolean; used: number; limit: number; left: number; familyUsed: number; familyLimit: number };

export async function aiAllowance(schoolId: string): Promise<AiAllowance> {
  const school = await db.school.findUnique({ where: { id: schoolId }, select: { aiEnabled: true, aiMonthlyLimit: true } });
  const since = monthStart();
  const [used, familyUsed] = await Promise.all([db.aiUsage.count({ where: { schoolId, createdAt: { gte: since } } }), db.aiUsage.count({ where: { schoolId, audience: "family", createdAt: { gte: since } } })]);
  const limit = school?.aiMonthlyLimit ?? 0;
  return { enabled: !!school?.aiEnabled, configured: aiConfigured(), used, limit, left: Math.max(0, limit - used), familyUsed, familyLimit: familyCap(limit) };
}

/** Throws an AiError when AI cannot be used by this school right now. */
export async function assertAiAllowed(schoolId: string, audience: Audience = "staff") {
  if (!aiConfigured()) throw new AiError("AI assistants are not set up on this server yet.");
  const a = await aiAllowance(schoolId);
  if (!a.enabled) throw new AiError("AI assistants are switched off for your school. Ask your school admin.", 403);
  const why = budgetRefusal(a, audience);
  if (why) throw new AiError(why, 429);
}

/**
 * Count one request against the allowance before calling the AI. The per-school advisory
 * lock makes check-and-insert atomic, so twenty children asking at once cannot all slip
 * past the last few requests of the month. Returns the usage row to fill in afterwards.
 */
async function reserve(schoolId: string, userId: string | null, feature: string, audience: Audience, model: string) {
  if (!aiConfigured()) throw new AiError("AI assistants are not set up on this server yet.");
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ai:${schoolId}`}))`;
    const school = await tx.school.findUnique({ where: { id: schoolId }, select: { aiEnabled: true, aiMonthlyLimit: true } });
    if (!school?.aiEnabled) throw new AiError("AI assistants are switched off for your school. Ask your school admin.", 403);
    const since = monthStart();
    const [used, familyUsed] = await Promise.all([tx.aiUsage.count({ where: { schoolId, createdAt: { gte: since } } }), tx.aiUsage.count({ where: { schoolId, audience: "family", createdAt: { gte: since } } })]);
    const why = budgetRefusal({ limit: school.aiMonthlyLimit, used, familyUsed }, audience);
    if (why) throw new AiError(why, 429);
    return tx.aiUsage.create({ data: { schoolId, userId, feature, audience, model } });
  });
}

/** Per-person burst limit, in memory (one instance; see rate-limit.ts). */
function checkBurst(userId: string | null | undefined, audience: Audience) {
  if (!userId) return; // scheduled jobs
  const key = `ai:${userId}`;
  const rule = { max: PER_USER_PER_MINUTE[audience], windowMs: 60_000, blockMs: 60_000 };
  const wait = blockedFor(key) || recordFailure(key, rule);
  if (wait) throw new AiError(audience === "family" ? "Slow down a little! Try again in a minute." : `Too many AI requests at once. Try again in ${wait} seconds.`, 429);
}

export type ImageInput = { mediaType: "image/jpeg" | "image/png" | "image/webp"; data: string };

type Ask<S extends z.ZodType> = {
  schoolId: string;
  userId?: string | null;
  /** Role of the person asking; students and parents draw on the family share. Omit for staff and jobs. */
  role?: string | null;
  feature: string;
  tier?: Tier;
  system: string;
  /** Plain text, or page images followed by text. */
  prompt: string;
  images?: ImageInput[];
  schema: S;
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
  /** Sample answer used when AI_FAKE=1. */
  fake?: () => z.infer<S>;
};

export async function askAi<S extends z.ZodType>(ask: Ask<S>): Promise<z.infer<S>> {
  const audience = audienceOf(ask.role);
  const tier = ask.tier ?? "deep";
  const model = tier === "fast" ? AI_FAST_MODEL : AI_MODEL;
  checkBurst(ask.userId, audience);
  const usage = await reserve(ask.schoolId, ask.userId ?? null, ask.feature, audience, faking() ? "fake" : model);
  if (faking()) {
    if (!ask.fake) throw new AiError(`No fake answer for ${ask.feature}`, 501);
    return ask.schema.parse(ask.fake());
  }
  const content: Anthropic.Beta.BetaContentBlockParam[] = [
    ...(ask.images ?? []).map((img) => ({ type: "image" as const, source: { type: "base64" as const, media_type: img.mediaType, data: img.data } })),
    { type: "text", text: ask.prompt },
  ];
  const limits = TIER_LIMITS[tier];
  let message;
  try {
    message = await anthropic().beta.messages.parse(
      {
        model,
        max_tokens: ask.maxTokens ?? 16000,
        // On the Opus/Fable families a policy decline is retried on Anthropic's default fallback.
        ...(supportsFallbacks(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
        thinking: { type: "adaptive" },
        output_config: { effort: ask.effort ?? (tier === "fast" ? "low" : "medium"), format: betaZodOutputFormat(ask.schema) },
        system: ask.system,
        messages: [{ role: "user", content }],
      },
      { timeout: limits.timeoutMs, maxRetries: limits.maxRetries },
    );
  } catch (e) {
    reportError(e, { where: `ai:${ask.feature}`, schoolId: ask.schoolId });
    // Requests the API never ran are given back to the allowance. A timeout may have run, so it stays counted.
    const notRun = (e instanceof Anthropic.APIConnectionError && !(e instanceof Anthropic.APIConnectionTimeoutError)) || e instanceof Anthropic.RateLimitError || e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.BadRequestError;
    if (notRun) await db.aiUsage.delete({ where: { id: usage.id } }).catch(() => {});
    if (e instanceof Anthropic.APIConnectionTimeoutError) throw new AiError(audience === "family" ? "That took too long. Try again!" : "The AI took too long to answer. Try again, or use fewer pages.", 504, true);
    if (e instanceof Anthropic.RateLimitError) throw new AiError("The AI is busy right now. Try again in a minute.", 429, true);
    if (e instanceof Anthropic.AuthenticationError) throw new AiError("The AI key on this server is not valid. Tell the platform owner.");
    if (e instanceof Anthropic.BadRequestError) throw new AiError("The AI could not read this request. Try fewer pages.", 400);
    if (e instanceof Anthropic.APIError) throw new AiError("The AI service had a problem. Try again shortly.", 503, true);
    throw new AiError("The AI service could not be reached. Try again shortly.", 503, true);
  }
  await db.aiUsage
    .update({ where: { id: usage.id }, data: { model: message.model, inputTokens: message.usage.input_tokens + (message.usage.cache_read_input_tokens ?? 0), outputTokens: message.usage.output_tokens } })
    .catch(() => {});
  if (message.stop_reason === "refusal") throw new AiError("The AI would not answer that. Try different pages or wording.", 422);
  if (message.stop_reason === "max_tokens") throw new AiError("The answer was too long. Try fewer pages.", 422);
  if (!message.parsed_output) throw new AiError("The AI gave an answer we could not use. Try again.", 502);
  return message.parsed_output as z.infer<S>;
}

/** Turn an AiError (or anything else) into a JSON response body and status. */
export function aiFailure(e: unknown) {
  if (e instanceof AiError) return { status: e.status, error: e.message };
  reportError(e, { where: "ai" });
  return { status: 500, error: "Something went wrong with the AI request." };
}
