"use client";

import { useState } from "react";
import type { PublicQuestion } from "@/lib/ai/quiz";
import { QuizPlayer } from "./quiz-player";

type Round = { id: string; level: number; title: string; questions: PublicQuestion[] };

/** Asks the server for a new practice round at the child's level, then plays it. */
export function PracticeStarter({ lessonId, levelLabel, left }: { lessonId: string; levelLabel: string; left: number }) {
  const [round, setRound] = useState<Round | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/mobile/lessons/${lessonId}/practice`, { method: "POST" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Practice could not start");
      setRound(j as Round);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Practice could not start");
    } finally {
      setBusy(false);
    }
  };

  if (round) return <QuizPlayer key={round.id} title={round.title} questions={round.questions} submitUrl={`/api/mobile/practice/${round.id}`} backHref={`/student/lessons/${lessonId}`} backLabel="Back to my book" />;

  return (
    <div className="rounded-[28px] border-2 border-accent/30 bg-white px-6 py-8 text-center shadow-card">
      <p className="text-5xl" aria-hidden>
        🧩
      </p>
      <h2 className="mt-3 font-display text-[30px] font-extrabold text-ink-950">Ready to practise?</h2>
      <p className="mt-1 text-[17px] font-semibold text-ink-600">
        Five questions about this book, just for you. Your level: <span className="text-accent">{levelLabel}</span>
      </p>
      {error && (
        <p role="alert" className="mx-auto mt-4 max-w-md rounded-xl bg-rose-100 px-4 py-2 font-bold text-rose-600">
          {error}
        </p>
      )}
      <button type="button" onClick={start} disabled={busy || left <= 0} className="mt-6 rounded-full bg-accent px-9 py-4 text-xl font-extrabold text-accent-fg shadow-md disabled:opacity-40">
        {busy ? "Getting your questions…" : left <= 0 ? "Come back tomorrow" : "Let's go!"}
      </button>
      <p className="mt-3 text-sm font-semibold text-ink-500">{left > 0 ? `${left} practice round${left === 1 ? "" : "s"} left today` : "That's lots of practice for today!"}</p>
    </div>
  );
}
