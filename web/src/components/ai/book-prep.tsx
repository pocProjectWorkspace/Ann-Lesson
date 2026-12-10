"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, ProgressBar } from "@/components/ui";
import { capturePages, pageCount } from "./page-capture";

type Book = { id: string; fileName: string; prepared: number[] };

/**
 * Children only ever hear page text a teacher has prepared (see lib/ai/pages.ts). This reads
 * every page of a book once, two at a time, so read-aloud, Reading Buddy and practice work
 * for the whole class. Already-prepared pages are skipped, so it is safe to run again.
 */
export function BookPrep({ books, disabled, forget }: { books: Book[]; disabled?: boolean; forget: (formData: FormData) => Promise<void> }) {
  const router = useRouter();
  const [running, setRunning] = useState<{ fileId: string; done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const prepare = async (book: Book) => {
    setError(null);
    try {
      const total = await pageCount(`/api/files/${book.id}`);
      const todo = Array.from({ length: total }, (_, i) => i + 1).filter((p) => !book.prepared.includes(p));
      let done = total - todo.length;
      setRunning({ fileId: book.id, done, total });
      for (let i = 0; i < todo.length; i += 2) {
        const pages = await capturePages(`/api/files/${book.id}`, todo.slice(i, i + 2));
        const r = await fetch("/api/ai/page-text", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fileId: book.id, lang: "en", pageCount: total, pages }) });
        if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "The AI could not read these pages.");
        done += pages.length;
        setRunning({ fileId: book.id, done, total });
      }
    } catch (e) {
      setError(`${e instanceof Error ? e.message : "Preparing stopped."} Pages already prepared are kept; press Prepare again to carry on.`);
    } finally {
      setRunning(null);
      router.refresh();
    }
  };

  return (
    <div className="space-y-3">
      {error && <Alert kind="error">{error}</Alert>}
      {books.map((b) => {
        const now = running?.fileId === b.id ? running : null;
        return (
          <div key={b.id} className="rounded-xl border border-ink-100 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-ink-900">{b.fileName}</div>
                <div className="text-xs text-ink-500">{now ? `Reading page ${now.done} of ${now.total}…` : b.prepared.length ? `${b.prepared.length} page${b.prepared.length === 1 ? "" : "s"} ready` : "Not prepared yet"}</div>
              </div>
              <Button variant="secondary" onClick={() => prepare(b)} disabled={disabled || !!running}>
                {b.prepared.length ? "Prepare remaining pages" : "Prepare this book"}
              </Button>
            </div>
            {now && <ProgressBar value={(now.done / Math.max(1, now.total)) * 100} className="mt-2" label={`Preparing ${b.fileName}`} />}
            {b.prepared.length > 0 && !now && (
              <form action={forget} className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-600">
                <input type="hidden" name="fileId" value={b.id} />
                <label htmlFor={`forget-${b.id}`}>Words wrong on a page? Clear page</label>
                <input id={`forget-${b.id}`} name="page" type="number" min={1} required className="w-16 rounded-lg border border-ink-200 px-2 py-1" />
                <Button type="submit" variant="ghost" className="px-2 py-1 text-xs">
                  Clear
                </Button>
                <span>then press Prepare remaining pages to read it again.</span>
              </form>
            )}
          </div>
        );
      })}
    </div>
  );
}
