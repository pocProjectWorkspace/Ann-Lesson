"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { PublicQuestion } from "@/lib/ai/quiz";

export type QuizResult = { score: number; total: number; feedback: { id: string; chosen: number | null; correct: number }[] };

const OPTION_COLOURS = ["#0f8b8d", "#e4572e", "#8a4b9c", "#2e7d4f"];
const CONFETTI = Array.from({ length: 28 }, (_, i) => i);
const CONFETTI_COLOURS = ["#f7b733", "#0f8b8d", "#e4572e", "#8a4b9c", "#2e7d4f", "#4a5fc1"];

/** Read text aloud with the device's voice, Arabic when the text is Arabic. */
export function speak(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const arabic = /[؀-ۿ]/.test(text);
  const u = new SpeechSynthesisUtterance(text);
  u.lang = arabic ? "ar-SA" : "en-GB";
  const voice = window.speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(arabic ? "ar" : "en"));
  if (voice) u.voice = voice;
  u.rate = 0.9;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}

/**
 * A quiz or practice round for a child: one question at a time, big buttons, a speaker
 * to hear the question, and a celebration at the end. Answers are marked on the server;
 * this component never knows the right answer until the child has finished.
 */
export function QuizPlayer({ title, questions, submitUrl, backHref, backLabel, initialResult }: { title: string; questions: PublicQuestion[]; submitUrl: string; backHref: string; backLabel: string; initialResult?: QuizResult | null }) {
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<QuizResult | null>(initialResult ?? null);
  const [celebrate, setCelebrate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const q = questions[idx];

  useEffect(() => () => window.speechSynthesis?.cancel(), []);
  useEffect(() => {
    if (!celebrate) return;
    const t = setTimeout(() => setCelebrate(false), 4500);
    return () => clearTimeout(t);
  }, [celebrate]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(submitUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answers }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Could not send your answers");
      setResult(j as QuizResult);
      setCelebrate(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send your answers");
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    const stars = result.total ? Math.max(1, Math.round((result.score / result.total) * 3)) : 3;
    const byId = new Map(result.feedback.map((f) => [f.id, f]));
    return (
      <div>
        {celebrate && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#2a1f3d]/70 p-6" role="dialog" aria-live="assertive" aria-label={`You got ${result.score} of ${result.total}`} onClick={() => setCelebrate(false)}>
            <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
              {CONFETTI.map((i) => (
                <span key={i} className="confetti absolute top-[-4%] block h-3 w-2 rounded-sm" style={{ left: `${(i * 37) % 100}%`, background: CONFETTI_COLOURS[i % CONFETTI_COLOURS.length], animationDelay: `${(i % 7) * 0.18}s`, animationDuration: `${2.6 + (i % 5) * 0.35}s` }} />
              ))}
            </div>
            <div className="sticker-drop relative rounded-[28px] bg-paper px-10 pt-8 pb-6 text-center shadow-lift">
              <p className="text-6xl" aria-hidden>
                {"⭐".repeat(stars)}
              </p>
              <p className="mt-3 font-display text-[30px] font-extrabold text-ink-950">{result.score === result.total ? "Perfect!" : result.score * 2 >= result.total ? "Well done!" : "Good try!"}</p>
              <p className="mt-1 text-lg font-bold text-ink-700">
                You got {result.score} of {result.total}
              </p>
              <p className="mt-4 text-sm font-semibold text-ink-500">Tap to see your answers</p>
            </div>
          </div>
        )}
        <div className="rounded-[26px] border-2 border-accent/30 bg-white px-6 py-5 text-center shadow-card">
          <p className="text-4xl" aria-hidden>
            {"⭐".repeat(stars)}
          </p>
          <h2 className="mt-2 font-display text-[28px] font-extrabold text-ink-950">
            {result.score} of {result.total} right
          </h2>
        </div>
        <ol className="mt-5 space-y-3">
          {questions.map((qq, i) => {
            const f = byId.get(qq.id);
            const right = f && f.chosen === f.correct;
            return (
              <li key={qq.id} className="rounded-[22px] bg-white px-5 py-4 shadow-card">
                <p className="font-display text-[19px] font-extrabold text-ink-950" dir="auto">
                  <span aria-hidden>{f ? (right ? "✅ " : "💡 ") : ""}</span>
                  {i + 1}. {qq.prompt}
                </p>
                {f && (
                  <p className="mt-1 text-[16px] font-semibold text-ink-700" dir="auto">
                    {right ? `Yes! ${qq.options[f.correct]}` : `The answer is ${qq.options[f.correct]}${f.chosen !== null && f.chosen >= 0 ? ` (you chose ${qq.options[f.chosen]})` : ""}`}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
        <div className="mt-6 flex justify-center">
          <Link href={backHref} className="rounded-full bg-accent px-7 py-3.5 text-lg font-extrabold text-accent-fg shadow-md">
            {backLabel}
          </Link>
        </div>
      </div>
    );
  }

  if (!q) return <p className="text-lg font-bold text-ink-700">This quiz has no questions.</p>;
  const chosen = answers[q.id];
  const last = idx === questions.length - 1;
  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-[15px] font-extrabold text-ink-500">{title}</p>
        <div className="flex gap-1.5" aria-label={`Question ${idx + 1} of ${questions.length}`}>
          {questions.map((qq, i) => (
            <span key={qq.id} className={`h-3 w-3 rounded-full ${i < idx ? "bg-accent" : i === idx ? "bg-[#f7b733]" : "bg-ink-200"}`} aria-hidden />
          ))}
        </div>
      </div>
      <section className="rounded-[28px] border-2 border-ink-900/10 bg-white px-5 py-6 shadow-card sm:px-8" aria-live="polite">
        <div className="flex items-start gap-3">
          <h2 className="flex-1 font-display text-[28px] leading-tight font-extrabold text-ink-950 sm:text-[34px]" dir="auto">
            {q.prompt}
          </h2>
          <button type="button" onClick={() => speak([q.prompt, ...q.options].join(". "))} className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-[#f7b733] text-2xl shadow-md" aria-label="Read the question to me">
            🔊
          </button>
        </div>
        <div className={`mt-6 grid gap-3 ${q.options.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3"}`} role="radiogroup" aria-label="Answers">
          {q.options.map((o, k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={chosen === k}
              onClick={() => {
                setAnswers((a) => ({ ...a, [q.id]: k }));
                speak(o);
              }}
              className={`min-h-20 rounded-[22px] border-4 px-4 py-4 font-display text-[24px] font-extrabold transition ${chosen === k ? "scale-[1.03] text-white shadow-lift" : "bg-white text-ink-900 hover:-translate-y-0.5"}`}
              style={chosen === k ? { background: OPTION_COLOURS[k % OPTION_COLOURS.length], borderColor: OPTION_COLOURS[k % OPTION_COLOURS.length] } : { borderColor: OPTION_COLOURS[k % OPTION_COLOURS.length] + "55" }}
              dir="auto"
            >
              {o}
            </button>
          ))}
        </div>
      </section>
      {error && (
        <p role="alert" className="mt-3 rounded-xl bg-rose-100 px-4 py-2 font-bold text-rose-600">
          {error}
        </p>
      )}
      <div className="mt-5 flex items-center justify-between gap-3">
        <button type="button" onClick={() => setIdx((i) => Math.max(0, i - 1))} disabled={idx === 0} className="rounded-full border-2 border-ink-200 bg-white px-6 py-3 text-lg font-extrabold text-ink-700 disabled:opacity-30">
          ← Back
        </button>
        {last ? (
          <button type="button" onClick={submit} disabled={busy || chosen === undefined} className="rounded-full bg-accent px-8 py-3.5 text-lg font-extrabold text-accent-fg shadow-md disabled:opacity-40">
            {busy ? "Checking…" : "Finish ⭐"}
          </button>
        ) : (
          <button type="button" onClick={() => setIdx((i) => i + 1)} disabled={chosen === undefined} className="rounded-full bg-accent px-8 py-3.5 text-lg font-extrabold text-accent-fg shadow-md disabled:opacity-40">
            Next →
          </button>
        )}
      </div>
    </div>
  );
}
