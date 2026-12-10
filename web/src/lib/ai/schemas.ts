import { z } from "zod";

/*
 * Shapes the AI answers in (structured outputs) and the app stores as JSON. Kept free of
 * length/size constraints the structured-output grammar does not support; callers clamp.
 * No "server-only" here: client components import the inferred types.
 */

/** What is on one page of a book. */
export const pageReadingSchema = z.object({
  text: z.string().describe("Every word printed on the page, in reading order, exactly as written. Empty if the page has no words."),
  language: z.enum(["en", "ar", "mixed", "none"]),
  picture: z.string().describe("One or two short sentences describing the illustration for a young child."),
});
export type PageReading = z.infer<typeof pageReadingSchema>;

export const translationSchema = z.object({ text: z.string() });

export const lessonPlanSchema = z.object({
  title: z.string(),
  durationMinutes: z.number().int(),
  objectives: z.array(z.string()).describe("2-4 learning objectives, child-friendly and observable"),
  vocabulary: z.array(z.object({ word: z.string(), meaning: z.string() })),
  materials: z.array(z.string()),
  warmUp: z.object({ minutes: z.number().int(), steps: z.array(z.string()) }),
  reading: z.object({ minutes: z.number().int(), steps: z.array(z.string()), questionsToAsk: z.array(z.string()) }),
  activities: z.array(z.object({ name: z.string(), minutes: z.number().int(), steps: z.array(z.string()) })),
  wrapUp: z.object({ minutes: z.number().int(), steps: z.array(z.string()) }),
  assessment: z.array(z.string()).describe("How the teacher can tell each child met the objectives"),
  differentiation: z.object({ support: z.array(z.string()), stretch: z.array(z.string()) }),
  homeLink: z.string().describe("One short idea parents can do at home"),
});
export type LessonPlanContent = z.infer<typeof lessonPlanSchema>;

/**
 * One question. "choice" and "truefalse" are marked automatically (answer = index into
 * options; truefalse options are ["Yes","No"] or the Arabic equivalent). "open" is for
 * worksheets only: draw, trace, write or circle on paper; never auto-marked.
 */
export const questionSchema = z.object({
  id: z.string(),
  type: z.enum(["choice", "truefalse", "open"]),
  prompt: z.string(),
  options: z.array(z.string()),
  answer: z.number().int().describe("Index of the correct option; -1 for open questions"),
  page: z.number().int().describe("Book page the question is about"),
  hint: z.string().describe("A gentle hint a teacher or parent could read out"),
});
export type Question = z.infer<typeof questionSchema>;

export const quizSchema = z.object({ title: z.string(), questions: z.array(questionSchema) });
export type QuizContent = z.infer<typeof quizSchema>;

export const buddyAnswerSchema = z.object({
  answer: z.string().describe("Two or three short, warm sentences a 4-6 year old understands"),
  followUp: z.string().describe("One short question to keep the child thinking about the page, or empty"),
});
export type BuddyAnswer = z.infer<typeof buddyAnswerSchema>;

export const parentReportSchema = z.object({
  body: z.string().describe("The note in English, 90-140 words, three short paragraphs"),
  bodyAr: z.string().describe("The same note in Modern Standard Arabic"),
});

export const weeklySummarySchema = z.object({
  headline: z.string().describe("One sentence on how the class did this week"),
  needsHelp: z.array(z.object({ studentId: z.string(), name: z.string(), what: z.string(), suggestion: z.string() })),
  wins: z.array(z.string()),
  nextWeek: z.array(z.string()),
});
export type WeeklySummary = z.infer<typeof weeklySummarySchema>;

/** Quiz and practice answers are option indexes keyed by question id. Returns the score. */
export function markAnswers(questions: Question[], answers: Record<string, number>) {
  const marked = questions.filter((q) => q.type !== "open");
  const score = marked.filter((q) => answers[q.id] === q.answer).length;
  return { score, total: marked.length };
}

/** Clean up what the AI returned: unique ids, options that exist, answers in range, open questions only where allowed. */
export function tidyQuestions(qs: Question[], opts: { allowOpen: boolean; fromPage: number; toPage: number; max: number }): Question[] {
  const out: Question[] = [];
  for (const q of qs) {
    if (out.length >= opts.max) break;
    const options = q.options.map((o) => o.trim()).filter(Boolean).slice(0, 4);
    if (q.type === "open") {
      if (!opts.allowOpen) continue;
      out.push({ ...q, id: `q${out.length + 1}`, options: [], answer: -1, page: clampPage(q.page, opts) });
      continue;
    }
    if (options.length < 2 || q.answer < 0 || q.answer >= options.length) continue;
    out.push({ ...q, id: `q${out.length + 1}`, options, page: clampPage(q.page, opts) });
  }
  return out;
}
const clampPage = (p: number, o: { fromPage: number; toPage: number }) => Math.min(o.toPage, Math.max(o.fromPage, p || o.fromPage));
