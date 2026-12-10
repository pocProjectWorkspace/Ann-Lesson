import "server-only";
import { z } from "zod";
import type { Session } from "../auth";
import { db } from "../db";
import { parentMayReadClass } from "../family";
import { ApiError } from "../api";
import { askAi, type ImageInput } from "./client";
import { pageReadingSchema, translationSchema, type PageReading } from "./schemas";

/**
 * Page images come from the reader's own device: the browser already renders every page
 * with pdf.js, so it sends a JPEG of the pages the AI should look at. The server never has
 * to rasterise a 400 MB scanned PDF. What the AI reads off a page is cached in PageText
 * and read aloud to every child, so only staff may create it: a teacher prepares the book
 * in the AI studio (or reads a page aloud themselves). Students and parents only ever get
 * cached text, so nobody can plant words in a book by sending a doctored picture.
 */

export const pageImageSchema = z.object({
  page: z.number().int().min(1).max(5000),
  // base64 JPEG, about 1000px on the long side; 1.5 MB of base64 is plenty.
  image: z.string().max(1_500_000).optional(),
});
export type PageImage = z.infer<typeof pageImageSchema>;

export const toImage = (data: string): ImageInput => ({ mediaType: "image/jpeg", data: data.replace(/^data:image\/\w+;base64,/, "") });

export type FileAccess = { id: string; schoolId: string; lessonId: string; classId: string; fileName: string; lessonTitle: string; subjectName: string; pageCount: number | null };

export const isStaff = (role: string) => role === "TEACHER" || role === "SCHOOL_ADMIN";

/** The file, if this person may read it: staff of the class, a student in it (published lessons only), or a parent of one. */
export async function fileForSession(session: Pick<Session, "userId" | "role" | "schoolId">, fileId: string): Promise<FileAccess> {
  const file = await db.lessonFile.findUnique({ where: { id: fileId }, include: { lesson: { select: { id: true, title: true, publishedAt: true, subject: { select: { classId: true, name: true } } } } } });
  if (!file || file.schoolId !== session.schoolId) throw new ApiError(404, "Book not found");
  const classId = file.lesson.subject.classId;
  let ok = false;
  if (session.role === "SCHOOL_ADMIN") ok = true;
  else if (session.role === "TEACHER") ok = !!(await db.teacherAssignment.findFirst({ where: { teacherId: session.userId, classId }, select: { id: true } }));
  else if (session.role === "STUDENT") ok = !!file.lesson.publishedAt && (await db.user.findUnique({ where: { id: session.userId }, select: { classId: true } }))?.classId === classId;
  else if (session.role === "PARENT") ok = !!file.lesson.publishedAt && (await parentMayReadClass(session.userId, classId));
  if (!ok) throw new ApiError(404, "Book not found");
  return { id: file.id, schoolId: file.schoolId, lessonId: file.lessonId, classId, fileName: file.fileName, lessonTitle: file.lesson.title, subjectName: file.lesson.subject.name, pageCount: file.pageCount };
}

export type PageTextView = PageReading & { page: number; translations: Record<string, string> };

const view = (r: { page: number; text: string; language: string; picture: string | null; translations: unknown }): PageTextView => ({
  page: r.page,
  text: r.text,
  language: r.language as PageReading["language"],
  picture: r.picture ?? "",
  translations: (r.translations as Record<string, string> | null) ?? {},
});

const READ_SYSTEM = `You transcribe pages of children's picture books used in kindergarten classrooms.
Copy the printed words exactly, in reading order, keeping Arabic in Arabic script and English in English. Do not add, correct or summarise words.
Ignore page numbers, publisher footers and any faint diagonal watermark text (it is a viewer's name, not part of the book).
Describe the illustration plainly in one or two short sentences, in English.`;

/** Staff tell us how many pages the book has (their browser counted it with pdf.js); recorded once. */
export async function recordPageCount(session: Pick<Session, "role">, file: FileAccess, pageCount: number | undefined) {
  if (!pageCount || !isStaff(session.role) || file.pageCount) return;
  await db.lessonFile.updateMany({ where: { id: file.id, pageCount: null }, data: { pageCount } });
  file.pageCount = pageCount;
}

/** Throws when a page number is past the end of the book (once its length is known). */
export function assertPagesInBook(file: FileAccess, pages: number[]) {
  const bad = file.pageCount ? pages.find((p) => p > file.pageCount!) : undefined;
  if (bad) throw new ApiError(400, `This book has ${file.pageCount} pages; there is no page ${bad}.`);
}

/**
 * Cached readings for these pages. Staff may send images of pages not read yet, which are
 * read now and stored; for students and parents uncached pages are simply left out.
 */
export async function readPages(session: Pick<Session, "userId" | "schoolId" | "role">, file: FileAccess, pages: PageImage[]): Promise<PageTextView[]> {
  const wanted = [...new Map(pages.map((p) => [p.page, p])).values()].sort((a, b) => a.page - b.page);
  assertPagesInBook(file, wanted.map((p) => p.page));
  const cached = await db.pageText.findMany({ where: { fileId: file.id, page: { in: wanted.map((p) => p.page) } } });
  const have = new Map(cached.map((r) => [r.page, view(r)]));
  const missing = isStaff(session.role) ? wanted.filter((p) => !have.has(p.page) && p.image) : [];
  if (missing.length) {
    const result = await askAi({
      schoolId: file.schoolId,
      userId: session.userId,
      role: session.role,
      feature: "page-read",
      tier: "fast",
      system: READ_SYSTEM,
      images: missing.map((p) => toImage(p.image!)),
      prompt: `These are ${missing.length} page image(s) from "${file.lessonTitle}", in this order: pages ${missing.map((p) => p.page).join(", ")}. Return one reading per image, in the same order.`,
      schema: z.object({ pages: z.array(pageReadingSchema) }),
      effort: "low",
      maxTokens: 8000,
      fake: () => ({ pages: missing.map((p) => ({ text: `The little cat sat on page ${p.page}. It saw a big red ball.`, language: "en" as const, picture: "A small cat looks at a red ball on the grass." })) }),
    });
    for (let i = 0; i < missing.length; i++) {
      const r = result.pages[i];
      if (!r) continue;
      const row = await db.pageText.upsert({
        where: { fileId_page: { fileId: file.id, page: missing[i].page } },
        create: { schoolId: file.schoolId, fileId: file.id, page: missing[i].page, text: r.text.trim(), language: r.language, picture: r.picture.trim(), createdById: session.userId },
        update: {},
      });
      have.set(row.page, view(row));
    }
  }
  return wanted.map((p) => have.get(p.page)).filter((v): v is PageTextView => !!v);
}

/** The page's words in `lang` ("en" | "ar"), translating once and caching when the page is in the other language. */
export async function pageTextIn(session: Pick<Session, "userId" | "schoolId" | "role">, file: FileAccess, reading: PageTextView, lang: "en" | "ar"): Promise<string> {
  if (!reading.text.trim()) return "";
  if (reading.language === lang) return reading.text;
  if (reading.translations[lang]) return reading.translations[lang];
  const name = lang === "ar" ? "Modern Standard Arabic, fully vowelled (with harakat) so a text-to-speech voice reads it correctly" : "simple English";
  const out = await askAi({
    schoolId: file.schoolId,
    userId: session.userId,
    role: session.role,
    feature: "page-translate",
    tier: "fast",
    system: "You translate children's picture-book pages for read-aloud. Keep it short, natural and faithful; keep names as they are. Return only the translation.",
    prompt: `Translate this page into ${name}:\n\n${reading.text}`,
    schema: translationSchema,
    effort: "low",
    maxTokens: 4000,
    fake: () => ({ text: lang === "ar" ? "جَلَسَتِ القِطَّةُ الصَّغِيرَةُ. رَأَتْ كُرَةً حَمْرَاءَ كَبِيرَةً." : "The little cat sat down. It saw a big red ball." }),
  });
  const translations = { ...reading.translations, [lang]: out.text.trim() };
  await db.pageText.update({ where: { fileId_page: { fileId: file.id, page: reading.page } }, data: { translations } });
  return translations[lang];
}

/** How many pages of a book are prepared for the AI, and which. */
export async function preparedPages(fileId: string) {
  return (await db.pageText.findMany({ where: { fileId }, select: { page: true }, orderBy: { page: "asc" } })).map((r) => r.page);
}

/** Forget what the AI read on some pages (or the whole book) so a teacher can have it read again. */
export async function forgetPages(fileId: string, pages?: number[]) {
  return (await db.pageText.deleteMany({ where: { fileId, ...(pages?.length ? { page: { in: pages } } : {}) } })).count;
}

/** Every cached page of the lesson's books, for assistants that work from text alone (practice, summaries). */
export async function lessonPageTexts(lessonId: string) {
  return db.pageText.findMany({ where: { file: { lessonId } }, orderBy: [{ fileId: "asc" }, { page: "asc" }], select: { page: true, text: true, picture: true, fileId: true } });
}
