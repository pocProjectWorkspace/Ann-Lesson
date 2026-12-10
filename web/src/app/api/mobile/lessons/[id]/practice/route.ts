import { json, withAuth } from "@/lib/api";
import { createPractice } from "@/lib/ai/practice";

export const maxDuration = 120;

/** POST /api/mobile/lessons/:id/practice → a new practice round at the child's level (questions without answers). */
export const POST = withAuth<{ id: string }>(["STUDENT"], async (_req, session, { id }) => json(await createPractice(session, id)));
