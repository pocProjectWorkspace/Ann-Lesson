/*
 * Pure rules for spending a school's AI allowance; lib/ai/client.ts applies them.
 * Kept free of server imports so they are unit-tested directly.
 */

export type Audience = "staff" | "family";
export type Tier = "fast" | "deep";

/** Students and parents together may use at most this share of the month's allowance. */
export const FAMILY_SHARE = 0.4;

/** Requests per person per minute, on top of the monthly allowance. Stops a stuck button or a script burning the budget. */
export const PER_USER_PER_MINUTE: Record<Audience, number> = { staff: 20, family: 6 };

export const audienceOf = (role: string | null | undefined): Audience => (role === "STUDENT" || role === "PARENT" ? "family" : "staff");

export type MonthUse = { limit: number; used: number; familyUsed: number };

/** Why this request may not run, or null when it may. Messages are written for whoever is waiting. */
export function budgetRefusal(use: MonthUse, audience: Audience): string | null {
  if (use.used >= use.limit) return `Your school has used this month's ${use.limit} AI requests. The allowance resets on the 1st.`;
  if (audience === "family" && use.familyUsed >= familyCap(use.limit)) return "The AI helpers for children are resting until next month. Your teacher can still help!";
  return null;
}

export const familyCap = (limit: number) => Math.floor(limit * FAMILY_SHARE);

/** Fast requests are what a child or parent waits for on screen; deep ones are teacher tools and background jobs. */
export const TIER_LIMITS: Record<Tier, { timeoutMs: number; maxRetries: number }> = {
  fast: { timeoutMs: 30_000, maxRetries: 0 },
  deep: { timeoutMs: 120_000, maxRetries: 2 },
};

/** Server-side refusal fallbacks are offered on the Opus and Fable families. */
export const supportsFallbacks = (model: string) => /^claude-(opus|fable)/.test(model);
