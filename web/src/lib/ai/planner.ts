import "server-only";
import { z } from "zod";
import type { Session } from "../auth";
import { db } from "../db";
import { ApiError } from "../api";
import { className } from "../data";
import { askAi, type ImageInput } from "./client";
import { fileForSession, recordPageCount, pageImageSchema, readPages, toImage, type FileAccess, type PageTextView } from "./pages";
import { lessonPlanSchema, type LessonPlanContent } from "./schemas";

/** Most pages one AI request may cover: a plan or quiz is about a reading session, not a whole book. */
export const MAX_AI_PAGES = 8;

export const pageRangeSchema = z
  .object({
    lessonId: z.string().uuid(),
    fileId: z.string().uuid(),
    fromPage: z.number().int().min(1).max(5000),
    toPage: z.number().int().min(1).max(5000),
    pageCount: z.number().int().min(1).max(5000).optional(),
    pages: z.array(pageImageSchema).max(MAX_AI_PAGES),
    notes: z.string().trim().max(500).optional(),
  })
  .refine((b) => b.toPage >= b.fromPage && b.toPage - b.fromPage < MAX_AI_PAGES, { message: `Choose between 1 and ${MAX_AI_PAGES} pages` });
export type PageRangeRequest = z.infer<typeof pageRangeSchema>;

type Staff = Pick<Session, "userId" | "role" | "schoolId" | "name"> & { schoolId: string };

/** The lesson, if this teacher teaches its class. */
export async function teacherLesson(session: Pick<Session, "userId" | "schoolId">, lessonId: string) {
  return db.lesson.findFirst({
    where: { id: lessonId, schoolId: session.schoolId ?? "", subject: { class: { teachers: { some: { teacherId: session.userId } } } } },
    include: { subject: { select: { classId: true, name: true, class: { select: { name: true, section: true } } } }, files: { orderBy: { createdAt: "asc" }, select: { id: true, fileName: true } } },
  });
}

export type BookPages = { file: FileAccess; className: string; readings: PageTextView[]; images: ImageInput[]; from: number; to: number };

/**
 * The words and pictures of the chosen pages: read (and cached) from the page images the
 * browser sent, and the images themselves so the AI can see the illustrations too.
 */
export async function bookPages(session: Staff, body: PageRangeRequest): Promise<BookPages> {
  const lesson = await teacherLesson(session, body.lessonId);
  if (!lesson) throw new ApiError(404, "Lesson not found");
  const file = await fileForSession(session, body.fileId);
  if (file.lessonId !== lesson.id) throw new ApiError(404, "Book not found");
  await recordPageCount(session, file, body.pageCount);
  const range = Array.from({ length: body.toPage - body.fromPage + 1 }, (_, i) => body.fromPage + i);
  const given = new Map(body.pages.filter((p) => p.image).map((p) => [p.page, p.image!]));
  const readings = await readPages(session, file, range.map((page) => ({ page, image: given.get(page) })));
  if (readings.length === 0) throw new ApiError(400, "Those pages could not be read. Open the book once and try again.");
  return { file, className: className(lesson.subject.class), readings, images: range.filter((p) => given.has(p)).map((p) => toImage(given.get(p)!)), from: body.fromPage, to: body.toPage };
}

/** The pages as text for a prompt. */
export function pagesAsText(b: Pick<BookPages, "readings">) {
  return b.readings.map((r) => `Page ${r.page}\nWords: ${r.text.trim() || "(no words)"}\nPicture: ${r.picture || "(not described)"}`).join("\n\n");
}

export function bookHeader(b: BookPages) {
  return `Book: "${b.file.lessonTitle}" (subject: ${b.file.subjectName}, class: ${b.className}), pages ${b.from}${b.to > b.from ? `-${b.to}` : ""}.`;
}

const PLAN_SYSTEM = `You are an experienced kindergarten teacher (children aged 3-6) writing a practical lesson plan for a colleague, based on pages of a picture book the class reads together.
Ground everything in what is on these pages: the words, the pictures and the ideas in them.
Keep it playful and hands-on: short steps (attention spans are 5-10 minutes), movement, talk, songs, drawing, and ordinary classroom materials.
If the book is in Arabic or is bilingual, keep key vocabulary in the book's language and give its meaning in English.
Be inclusive and culturally respectful; do not assume particular holidays, foods or family types.
Write for the teacher in plain, warm English. Aim for about 30-40 minutes in total unless the teacher's notes say otherwise.`;

export async function generatePlan(session: Staff, body: PageRangeRequest) {
  const pages = await bookPages(session, body);
  const plan = await askAi({
    schoolId: session.schoolId,
    userId: session.userId,
    feature: "lesson-plan",
    system: PLAN_SYSTEM,
    images: pages.images,
    prompt: `${bookHeader(pages)}\nThe page images are attached in order. What is on each page:\n\n${pagesAsText(pages)}${body.notes ? `\n\nTeacher's notes: ${body.notes}` : ""}\n\nWrite the lesson plan.`,
    schema: lessonPlanSchema,
    effort: "medium",
    fake: () => fakePlan(pages.file.lessonTitle),
  });
  const row = await db.aiLessonPlan.create({
    data: { schoolId: session.schoolId, lessonId: pages.file.lessonId, fileId: pages.file.id, fromPage: pages.from, toPage: pages.to, teacherId: session.userId, title: plan.title.slice(0, 200) || pages.file.lessonTitle, content: plan },
  });
  return row;
}

function fakePlan(title: string): LessonPlanContent {
  return {
    title: `${title}: the cat and the ball`,
    durationMinutes: 35,
    objectives: ["Name the animal and objects in the story", "Retell what happened in two or three words", "Use the words big, small and red to describe things"],
    vocabulary: [
      { word: "cat", meaning: "a small furry pet" },
      { word: "ball", meaning: "a round toy you throw or kick" },
    ],
    materials: ["The book on the smart board", "A red ball", "Crayons and paper"],
    warmUp: { minutes: 5, steps: ["Sing a hello song", "Show the red ball and ask: what colour is it?"] },
    reading: { minutes: 10, steps: ["Read the pages aloud, pointing at each word", "Pause on the picture and let children say what they see"], questionsToAsk: ["Who is in the story?", "What did the cat see?"] },
    activities: [
      { name: "Big and small", minutes: 8, steps: ["Children find one big and one small thing in the room", "Each child says: this is big, this is small"] },
      { name: "Draw the ball", minutes: 7, steps: ["Children draw the cat and its red ball", "Share drawings in pairs"] },
    ],
    wrapUp: { minutes: 5, steps: ["Ask each child for one word from the story", "Goodbye song"] },
    assessment: ["Child can point to the cat and the ball", "Child uses big or small correctly"],
    differentiation: { support: ["Point to the picture and offer two choices"], stretch: ["Ask what the cat might do next"] },
    homeLink: "At home, find three red things together and name them.",
  };
}

/* ---------------- Editing a saved plan ---------------- */

const lines = (s: string) =>
  s
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*[-•*]\s*/, "").trim())
    .filter(Boolean)
    .slice(0, 30);
const minutes = (v: FormDataEntryValue | null, fallback: number) => {
  if (v === null || String(v).trim() === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 240 ? Math.round(n) : fallback;
};

/**
 * Rebuild the plan from the edit form: each list is a textarea with one item per line;
 * vocabulary is "word: meaning"; activities are blocks separated by a blank line whose
 * first line is "Name (minutes)".
 */
export function planFromForm(form: FormData, before: LessonPlanContent): LessonPlanContent {
  const s = (k: string) => String(form.get(k) ?? "");
  const vocabulary = lines(s("vocabulary")).map((l) => {
    // "word: meaning", or "word - meaning" with spaces so hyphenated words stay whole.
    const m = /^(.*?)\s*:\s*(.*)$/.exec(l) ?? /^(.*?)\s+[-–—]\s+(.*)$/.exec(l);
    return { word: (m ? m[1] : l).trim(), meaning: (m ? m[2] : "").trim() };
  });
  const activities = s("activities")
    .split(/\r?\n\s*\r?\n/)
    .map((block) => lines(block))
    .filter((b) => b.length)
    .map(([head, ...steps]) => {
      const m = /^(.*?)\s*\((\d+)\s*(?:min|minutes)?\)\s*$/i.exec(head);
      return { name: (m ? m[1] : head).trim(), minutes: m ? Number(m[2]) : 5, steps };
    });
  const plan: LessonPlanContent = {
    title: s("title").trim().slice(0, 200) || before.title,
    durationMinutes: minutes(form.get("durationMinutes"), before.durationMinutes),
    objectives: lines(s("objectives")),
    vocabulary,
    materials: lines(s("materials")),
    warmUp: { minutes: minutes(form.get("warmUpMinutes"), before.warmUp.minutes), steps: lines(s("warmUp")) },
    reading: { minutes: minutes(form.get("readingMinutes"), before.reading.minutes), steps: lines(s("reading")), questionsToAsk: lines(s("questionsToAsk")) },
    activities,
    wrapUp: { minutes: minutes(form.get("wrapUpMinutes"), before.wrapUp.minutes), steps: lines(s("wrapUp")) },
    assessment: lines(s("assessment")),
    differentiation: { support: lines(s("support")), stretch: lines(s("stretch")) },
    homeLink: s("homeLink").trim().slice(0, 1000),
  };
  return lessonPlanSchema.parse(plan);
}

export const activitiesAsText = (p: LessonPlanContent) => p.activities.map((a) => [`${a.name} (${a.minutes} min)`, ...a.steps].join("\n")).join("\n\n");
