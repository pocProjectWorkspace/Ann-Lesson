/** Runs once when a server instance starts: begins the background AI job worker (lib/ai/jobs.ts). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { startJobWorker } = await import("./lib/ai/jobs");
  startJobWorker();
}
