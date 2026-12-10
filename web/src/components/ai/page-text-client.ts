"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";
import type { ReadLang } from "@/lib/ai/speech";

/** What the viewer needs to use the AI on a book: the file, and the mobile web-view token if there is no cookie. */
export type AiViewer = { fileId: string; token?: string; lang?: ReadLang };

export const aiUrl = (path: string, token?: string) => `/api/ai/${path}${token ? `?t=${encodeURIComponent(token)}` : ""}`;

/**
 * JPEG of one page from the book the viewer already has open, for the AI to read. Drawn
 * fresh from the PDF, so the viewer-name watermark on the on-screen pages is not in it.
 */
export async function pageJpeg(doc: PDFDocumentProxy, n: number, longSide = 1000): Promise<string> {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(2, longSide / Math.max(base.width, base.height)) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported");
  // White under the page so transparent PDFs do not turn black in a JPEG.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  const data = canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
  canvas.width = 0;
  canvas.height = 0;
  return data;
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(j.error || "The AI could not help just now.");
  return j;
}

type PageTextReply = { pages: { page: number; text: string }[]; missing: number[]; canPrepare: boolean };

/**
 * The words on these pages in `lang`. Asks without images first (cached pages cost
 * nothing). Teachers then send pictures of pages not read yet; for children and parents
 * those pages come back in `notReady` until a teacher prepares the book.
 */
export async function fetchPageText(doc: PDFDocumentProxy, ai: AiViewer, pages: number[], lang: ReadLang): Promise<{ texts: Map<number, string>; notReady: number[] }> {
  const url = aiUrl("page-text", ai.token);
  const texts = new Map<number, string>();
  const base = { fileId: ai.fileId, lang, pageCount: doc.numPages };
  let reply = await post<PageTextReply>(url, { ...base, pages: pages.map((page) => ({ page })) });
  reply.pages.forEach((p) => texts.set(p.page, p.text));
  if (reply.missing.length && reply.canPrepare) {
    const withImages = await Promise.all(reply.missing.map(async (page) => ({ page, image: await pageJpeg(doc, page) })));
    reply = await post<PageTextReply>(url, { ...base, pages: withImages });
    reply.pages.forEach((p) => texts.set(p.page, p.text));
  }
  return { texts, notReady: reply.missing };
}

export type BuddyReply = { answer: string; followUp: string; left?: number };

/** Ask the reading buddy; sends a picture of the page only if the server asks for one. */
export async function askBuddy(doc: PDFDocumentProxy, ai: AiViewer, page: number, question: string, lang: ReadLang): Promise<BuddyReply> {
  const url = aiUrl("buddy", ai.token);
  const first = await post<BuddyReply & { needImage?: boolean }>(url, { fileId: ai.fileId, page, question, lang });
  if (!first.needImage) return first;
  return post<BuddyReply>(url, { fileId: ai.fileId, page, question, lang, image: await pageJpeg(doc, page) });
}
