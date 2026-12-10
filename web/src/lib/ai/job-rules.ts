/* Pure rules for background AI jobs (lib/ai/jobs.ts); unit-tested. */

export type JobKind = "parent-report" | "weekly-summary" | "notify-reports";

/** Tries before a job is given up as FAILED. */
export const MAX_ATTEMPTS = 4;

/** The param of a parent-report job: the month, marked when existing drafts should be rewritten. */
export const reportParam = (month: string, regenerate: boolean) => (regenerate ? `${month}!redo` : month);

/**
 * What to do with a job that threw, after `attempts` tries (counting this one).
 * - AI said no for good (switched off, out of allowance, refused): SKIPPED, no retry.
 * - Busy, slow, unreachable, or an unexpected error: try again later, backing off
 *   1, 2, 4… minutes, until MAX_ATTEMPTS, then FAILED.
 */
export function jobOutcome(err: { aiError: boolean; retryable: boolean }, attempts: number): { status: "QUEUED" | "FAILED" | "SKIPPED"; retryInMs?: number } {
  if (err.aiError && !err.retryable) return { status: "SKIPPED" };
  if (attempts >= MAX_ATTEMPTS) return { status: "FAILED" };
  return { status: "QUEUED", retryInMs: 60_000 * 2 ** Math.max(0, attempts - 1) };
}
