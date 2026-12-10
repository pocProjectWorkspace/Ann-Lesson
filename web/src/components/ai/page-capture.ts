"use client";

/**
 * Renders chosen pages of a book to JPEG on this device, for the AI to look at. Uses the
 * same pdf.js range loading as the book viewer, so only the pages asked for are fetched.
 * No watermark: the image goes to our own server, not to the screen.
 */
export async function capturePages(src: string, pages: number[], longSide = 1000): Promise<{ page: number; image: string }[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const doc = await pdfjs.getDocument({ url: src, withCredentials: false, rangeChunkSize: 1024 * 1024, disableAutoFetch: true }).promise;
  try {
    const out: { page: number; image: string }[] = [];
    for (const n of pages) {
      if (n < 1 || n > doc.numPages) continue;
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(2, longSide / Math.max(base.width, base.height)) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas not supported");
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      out.push({ page: n, image: canvas.toDataURL("image/jpeg", 0.8).split(",")[1] });
      page.cleanup();
      canvas.width = 0;
      canvas.height = 0;
    }
    return out;
  } finally {
    await doc.loadingTask.destroy().catch(() => {});
  }
}

/** Page count of a book, opening only its header. */
export async function pageCount(src: string): Promise<number> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const doc = await pdfjs.getDocument({ url: src, withCredentials: false, rangeChunkSize: 1024 * 1024, disableAutoFetch: true }).promise;
  const n = doc.numPages;
  await doc.loadingTask.destroy().catch(() => {});
  return n;
}
