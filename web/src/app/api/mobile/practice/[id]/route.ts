import { ApiError, json, readJson, withAuth } from "@/lib/api";
import { practiceAnswersSchema, submitPractice } from "@/lib/ai/practice";

/** POST /api/mobile/practice/:id  { answers } → marked on the server, with which were right. */
export const POST = withAuth<{ id: string }>(["STUDENT"], async (req, session, { id }) => {
  const body = practiceAnswersSchema.safeParse(await readJson(req));
  if (!body.success) throw new ApiError(400, "Body must be { answers }");
  return json(await submitPractice(session.userId, id, body.data.answers));
});
