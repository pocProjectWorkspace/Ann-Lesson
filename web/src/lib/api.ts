import "server-only";
import { NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { getSessionFromRequest, type Session } from "./auth";
import { reportError } from "./report-error";
import { AiError } from "./ai/client";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });
export const fail = (status: number, error: string) => NextResponse.json({ error }, { status });

type Ctx<P> = { params: Promise<P> };
type Handler<P> = (req: Request, session: Session & { schoolId: string }, params: P) => Promise<Response>;

/**
 * Wraps a mobile API handler: verifies the bearer token (or cookie) against the
 * session table, enforces roles and converts thrown ApiErrors to JSON.
 */
export function withAuth<P = Record<string, never>>(roles: Role[], handler: Handler<P>) {
  return async (req: Request, ctx: Ctx<P>) => {
    try {
      const session = await getSessionFromRequest(req);
      if (!session) return fail(401, "Not signed in");
      if (!roles.includes(session.role)) return fail(403, "Not allowed for this role");
      if (!session.schoolId) return fail(403, "No school on this account");
      return await handler(req, session as Session & { schoolId: string }, await ctx.params);
    } catch (e) {
      if (e instanceof ApiError || e instanceof AiError) return fail(e.status, e.message);
      reportError(e, { where: "api", path: new URL(req.url).pathname });
      return fail(500, "Something went wrong");
    }
  };
}

/** 1 MB is plenty for any JSON form; routes that carry page images pass a larger cap. */
export const JSON_LIMIT = 1_000_000;

/**
 * Parse a JSON body, refusing anything over `maxBytes` before it is held in memory: a
 * declared Content-Length is checked first, and the stream is counted as it is read in
 * case the length is missing or wrong.
 */
export async function readJson<T>(req: Request, maxBytes = JSON_LIMIT): Promise<T> {
  const tooBig = new ApiError(413, "That request is too large.");
  const declared = Number(req.headers.get("content-length") ?? NaN);
  if (declared > maxBytes) throw tooBig;
  if (!req.body) throw new ApiError(400, "Invalid JSON body");
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw tooBig;
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as T;
  } catch {
    throw new ApiError(400, "Invalid JSON body");
  }
}
