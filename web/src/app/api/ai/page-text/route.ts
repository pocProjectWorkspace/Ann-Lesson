import { z } from "zod";
import { ApiError, json, readJson, withAuth } from "@/lib/api";
import { fileForSession, isStaff, pageImageSchema, pageTextIn, readPages, recordPageCount } from "@/lib/ai/pages";

/**
 * AI read-aloud: the words on some pages of a book, in English or Arabic.
 * POST /api/ai/page-text { fileId, lang, pageCount?, pages: [{ page, image? }] }
 *   → { pages: [{ page, text, picture }], missing: [page…], canPrepare }
 * Call first without images. Pages the AI has not read yet come back in `missing`; when
 * `canPrepare` (teachers and admins) the viewer sends those again with a JPEG of the page.
 * Students and parents only get pages a teacher has prepared. Readings and translations
 * are cached, so a page is only ever read (and translated) once per book.
 * Accepts the web-view hand-off token (?t=) for the mobile app's embedded viewer.
 */
const bodySchema = z.object({
  fileId: z.string().uuid(),
  lang: z.enum(["en", "ar"]).default("en"),
  pageCount: z.number().int().min(1).max(5000).optional(),
  pages: z.array(pageImageSchema).min(1).max(2),
});

// Two page images of up to 1.5 MB each, plus the JSON around them.
const MAX_BODY = 3_200_000;

export const POST = withAuth(["STUDENT", "TEACHER", "SCHOOL_ADMIN", "PARENT"], async (req, session) => {
  const body = bodySchema.safeParse(await readJson(req, MAX_BODY));
  if (!body.success) throw new ApiError(400, "Body must be { fileId, lang, pages: [{ page, image? }] } with one or two pages");
  const file = await fileForSession(session, body.data.fileId);
  await recordPageCount(session, file, body.data.pageCount);
  const readings = await readPages(session, file, body.data.pages);
  const got = new Set(readings.map((r) => r.page));
  const pages = [];
  for (const r of readings) pages.push({ page: r.page, text: await pageTextIn(session, file, r, body.data.lang), picture: r.picture });
  return json({ pages, missing: body.data.pages.map((p) => p.page).filter((p) => !got.has(p)), canPrepare: isStaff(session.role) });
});
