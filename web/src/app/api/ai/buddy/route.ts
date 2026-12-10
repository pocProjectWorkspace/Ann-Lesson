import { ApiError, json, readJson, withAuth } from "@/lib/api";
import { db } from "@/lib/db";
import { askAi } from "@/lib/ai/client";
import { assertPagesInBook, fileForSession, readPages, toImage } from "@/lib/ai/pages";
import { buddyAnswerSchema } from "@/lib/ai/schemas";
import { BUDDY_DAILY_LIMIT, buddyRequestSchema } from "@/lib/ai/speech";

/**
 * Reading Buddy: a child asks a question about the page they are reading.
 * POST /api/ai/buddy { fileId, page, question, lang, image? }
 *   → { answer, followUp } or { needImage: true } when the page has not been prepared yet
 *     (the viewer then repeats the request with a JPEG of the page). That picture is used
 *     for this one answer only and never stored, so it cannot change what other children
 *     hear; see lib/ai/pages.ts.
 * Students only. Each question and answer is kept so the teacher can see what children ask.
 * One question at a time per child, and BUDDY_DAILY_LIMIT a day.
 */

// One page image of up to 1.5 MB plus the question.
const MAX_BODY = 1_700_000;
// Children waiting for an answer, so a double tap cannot slip past the daily limit.
const asking = new Set<string>();
const SYSTEM = `You are Buddy, a friendly owl who helps children aged 3 to 6 understand the picture book page they are reading at school.
Rules you always follow:
- Talk only about this page and this book: its words, pictures, characters, feelings and ideas. If the child asks about something else, kindly say you can help with the book and invite a question about the page.
- Use very short, simple sentences a 4 year old understands. Be warm and encouraging. Never mock or scold.
- Never ask for or repeat personal details (names of family, address, phone, school, photos). If the child shares some, do not repeat it.
- If a question is unsafe, scary, about violence, bodies, or grown-up topics, do not answer it; gently say that is a good question for their teacher or a grown-up at home, and bring them back to the page.
- If the child seems sad, hurt or unsafe, say kindly that they should tell their teacher or a grown-up they trust.
- You are a computer helper, not a person. If asked, say so plainly. Never pretend to be human.
- Do not invent what the page says. If you cannot tell from the page, say you are not sure and suggest looking at the picture together.
- Answer in the language the child asks for.`;

export const POST = withAuth(["STUDENT"], async (req, session) => {
  const body = buddyRequestSchema.safeParse(await readJson(req, MAX_BODY));
  if (!body.success) throw new ApiError(400, body.error.issues[0]?.message ?? "Ask a question about the page");
  const { fileId, page, question, lang, image } = body.data;
  const file = await fileForSession(session, fileId);
  assertPagesInBook(file, [page]);
  if (asking.has(session.userId)) throw new ApiError(429, "Buddy is still thinking about your last question!");
  asking.add(session.userId);
  try {
    const since = new Date(Date.now() - 24 * 60 * 60_000);
    const asked = await db.buddyQuestion.count({ where: { studentId: session.userId, createdAt: { gte: since } } });
    if (asked >= BUDDY_DAILY_LIMIT) throw new ApiError(429, "Buddy needs a rest. Ask your teacher, or come back tomorrow!");

    const [reading] = await readPages(session, file, [{ page }]);
    if (!reading && !image) return json({ needImage: true });
    const pageFacts = reading
      ? `Words on the page: ${reading.text.trim() || "(no words on this page)"}
The picture: ${reading.picture || "(not described)"}`
      : "The page is the attached image. Ignore any faint diagonal name written across it.";

    const answer = await askAi({
      schoolId: file.schoolId,
      userId: session.userId,
      role: session.role,
      feature: "buddy",
      tier: "fast",
      system: SYSTEM,
      images: reading ? undefined : [toImage(image!)],
      prompt: `Book: "${file.lessonTitle}" (${file.subjectName}). Page ${page}.
${pageFacts}

Answer in ${lang === "ar" ? "simple Modern Standard Arabic" : "simple English"}.
The child asks: <question>${question}</question>`,
      schema: buddyAnswerSchema,
      effort: "low",
      maxTokens: 2000,
      fake: () =>
        lang === "ar"
          ? { answer: "في هذه الصفحة قطة صغيرة ترى كرة حمراء. هي فرحة جدًا!", followUp: "ما لون الكرة؟" }
          : { answer: "On this page a little cat sees a big red ball. The cat looks happy and wants to play!", followUp: "What colour is the ball?" },
    });

    await db.buddyQuestion.create({ data: { schoolId: file.schoolId, studentId: session.userId, lessonId: file.lessonId, fileId: file.id, page, question, answer: answer.answer } });
    return json({ answer: answer.answer, followUp: answer.followUp, left: Math.max(0, BUDDY_DAILY_LIMIT - asked - 1) });
  } finally {
    asking.delete(session.userId);
  }
});
