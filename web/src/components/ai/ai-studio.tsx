"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Field, Input, Select, Textarea } from "@/components/ui";
import { capturePages, pageCount } from "./page-capture";

const MAX_PAGES = 8;
type Kind = "plan" | "QUIZ" | "WORKSHEET";
const STEPS: Record<Kind, string> = { plan: "Writing your lesson plan…", QUIZ: "Writing quiz questions…", WORKSHEET: "Writing the worksheet…" };

/**
 * Pick a book and a few of its pages; the browser renders those pages to images, sends
 * them to the AI, and opens the result. Nothing is shared with students until the teacher
 * sends it.
 */
export function AiStudio({ lessonId, files, disabled }: { lessonId: string; files: { id: string; fileName: string }[]; disabled?: boolean }) {
  const router = useRouter();
  const [fileId, setFileId] = useState(files[0]?.id ?? "");
  const [total, setTotal] = useState<number | null>(null);
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(4);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!fileId) return;
    let cancelled = false;
    pageCount(`/api/files/${fileId}`)
      .then((n) => {
        if (cancelled) return;
        setTotal(n);
        setFrom(1);
        setTo(Math.min(n, 4));
      })
      .catch(() => !cancelled && setTotal(null));
    return () => {
      cancelled = true;
    };
  }, [fileId]);

  const count = to - from + 1;
  const rangeError = count < 1 ? "The last page must come after the first." : count > MAX_PAGES ? `Choose at most ${MAX_PAGES} pages at a time.` : total && to > total ? `This book has ${total} pages.` : null;

  const make = async (kind: Kind) => {
    if (rangeError) return;
    setError(null);
    setBusy("Looking at the pages…");
    try {
      const pages = await capturePages(`/api/files/${fileId}`, Array.from({ length: count }, (_, i) => from + i));
      setBusy(STEPS[kind]);
      const body = { lessonId, fileId, fromPage: from, toPage: to, pageCount: total ?? undefined, pages, notes: notes.trim() || undefined, ...(kind === "plan" ? {} : { kind }) };
      const r = await fetch(kind === "plan" ? "/api/ai/plan" : "/api/ai/quiz", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "The AI request failed");
      setBusy("Opening…");
      router.push(j.href);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The AI request failed");
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      {error && <Alert kind="error">{error}</Alert>}
      <div className="grid gap-4 sm:grid-cols-[1fr_8rem_8rem]">
        <Field label="Book">
          <Select value={fileId} onChange={(e) => setFileId(e.target.value)} disabled={!!busy}>
            {files.map((f) => (
              <option key={f.id} value={f.id}>
                {f.fileName}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="From page">
          <Input type="number" min={1} max={total ?? undefined} value={from} onChange={(e) => setFrom(Number(e.target.value) || 1)} disabled={!!busy} />
        </Field>
        <Field label="To page">
          <Input type="number" min={1} max={total ?? undefined} value={to} onChange={(e) => setTo(Number(e.target.value) || 1)} disabled={!!busy} />
        </Field>
      </div>
      <p className="text-sm text-ink-500">
        {total ? `This book has ${total} pages. ` : ""}Up to {MAX_PAGES} pages at a time, for example the pages you will read in one session.
      </p>
      {rangeError && <p className="text-sm font-semibold text-rose-600">{rangeError}</p>}
      <Field label="Notes for the AI (optional)" hint="For example: 30 minutes, focus on colours, many children are new to English.">
        <Textarea rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={!!busy} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => make("plan")} disabled={disabled || !!busy || !!rangeError || !fileId}>
          📝 Make a lesson plan
        </Button>
        <Button variant="secondary" onClick={() => make("QUIZ")} disabled={disabled || !!busy || !!rangeError || !fileId}>
          ✏️ Make a quiz for tablets
        </Button>
        <Button variant="secondary" onClick={() => make("WORKSHEET")} disabled={disabled || !!busy || !!rangeError || !fileId}>
          🖨️ Make a printable worksheet
        </Button>
      </div>
      {busy && (
        <p role="status" className="flex items-center gap-2 text-sm font-semibold text-ink-700">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-ink-300 border-t-accent" aria-hidden />
          {busy} This can take up to a minute.
        </p>
      )}
    </div>
  );
}
