"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { BUDDY_MAX_QUESTION, BUDDY_STARTERS, recognitionLocale, type ReadLang } from "@/lib/ai/speech";
import { askBuddy, type AiViewer } from "./page-text-client";
import { speak, speechSupported, voiceFor } from "./speak";

type Turn = { q: string; a?: string; followUp?: string; error?: string };

// The Web Speech recognition API is not in the DOM typings yet.
type Recognition = { lang: string; interimResults: boolean; maxAlternatives: number; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null; start: () => void; stop: () => void };
type RecognitionCtor = new () => Recognition;
const recognitionCtor = (): RecognitionCtor | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

/**
 * Reading Buddy: a friendly owl a child asks about the page they are on. Type a question,
 * say it with the microphone, or tap a starter. Buddy's answer is shown and read aloud.
 */
export function ReadingBuddy({ doc, ai, pages, onClose }: { doc: PDFDocumentProxy; ai: AiViewer; pages: number[]; onClose: () => void }) {
  const [lang, setLang] = useState<ReadLang>(ai.lang ?? "en");
  const [page, setPage] = useState(pages[0]);
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [canListen, setCanListen] = useState(false);
  const recRef = useRef<Recognition | null>(null);
  const stopSpeaking = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setCanListen(!!recognitionCtor()), 0);
    return () => {
      clearTimeout(t);
      recRef.current?.stop();
      stopSpeaking.current = true;
      if (speechSupported()) window.speechSynthesis.cancel();
    };
  }, []);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [turns]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const ask = async (q: string) => {
    const text = q.trim();
    if (!text || busy) return;
    setQuestion("");
    setBusy(true);
    setTurns((t) => [...t, { q: text }]);
    if (speechSupported()) window.speechSynthesis.cancel();
    try {
      const r = await askBuddy(doc, ai, page, text, lang);
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, a: r.answer, followUp: r.followUp } : x)));
      const voice = speechSupported() ? await voiceFor(lang) : null;
      if (voice) {
        stopSpeaking.current = false;
        await speak(`${r.answer} ${r.followUp}`.trim(), voice, () => stopSpeaking.current);
      }
    } catch (e) {
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, error: e instanceof Error ? e.message : "Buddy could not answer just now." } : x)));
    } finally {
      setBusy(false);
    }
  };

  const listen = () => {
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const rec = new Ctor();
    rec.lang = recognitionLocale(lang);
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      const said = e.results[0]?.[0]?.transcript ?? "";
      if (said) void ask(said.slice(0, BUDDY_MAX_QUESTION));
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  };

  const rtl = lang === "ar";
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#2a1f3d]/50 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Ask Buddy about this page" onClick={onClose}>
      <div className="flex max-h-[88vh] w-full max-w-lg flex-col rounded-[28px] bg-paper shadow-lift" onClick={(e) => e.stopPropagation()} data-world="child">
        <header className="flex items-center gap-3 border-b border-ink-200/70 px-5 py-4">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-[#f7b733] text-3xl" aria-hidden>
            🦉
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-2xl leading-none font-extrabold text-ink-950">Ask Buddy</p>
            <p className="mt-1 text-sm font-semibold text-ink-500">
              {pages.length > 1 ? (
                <span className="inline-flex gap-1">
                  {pages.map((p) => (
                    <button key={p} type="button" onClick={() => setPage(p)} aria-pressed={page === p} className={`rounded-full px-2.5 py-0.5 ${page === p ? "bg-ink-900 text-white" : "bg-white text-ink-700"}`}>
                      Page {p}
                    </button>
                  ))}
                </span>
              ) : (
                `About page ${page}`
              )}
            </p>
          </div>
          <span className="inline-flex rounded-full border border-ink-200 bg-white p-0.5" role="radiogroup" aria-label="Language">
            {(["en", "ar"] as const).map((l) => (
              <button key={l} type="button" role="radio" aria-checked={lang === l} onClick={() => setLang(l)} className={`rounded-full px-2.5 py-1 text-xs font-bold ${lang === l ? "bg-ink-900 text-white" : "text-ink-600"}`} lang={l}>
                {l === "en" ? "EN" : "عربي"}
              </button>
            ))}
          </span>
          <button type="button" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full bg-white text-xl font-bold text-ink-700" aria-label="Close Buddy">
            ×
          </button>
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4" aria-live="polite" dir={rtl ? "rtl" : "ltr"} lang={lang}>
          {turns.length === 0 && (
            <>
              <p className="text-lg font-bold text-ink-800">{rtl ? "مرحبًا! اسألني عن هذه الصفحة." : "Hello! Ask me anything about this page."}</p>
              <div className="flex flex-wrap gap-2">
                {BUDDY_STARTERS[lang].map((s) => (
                  <button key={s} type="button" onClick={() => ask(s)} disabled={busy} className="rounded-full border-2 border-[#0f8b8d]/30 bg-white px-4 py-2 text-base font-bold text-[#0f6f71] hover:bg-[#0f8b8d]/10">
                    {s}
                  </button>
                ))}
              </div>
            </>
          )}
          {turns.map((t, i) => (
            <div key={i} className="space-y-2">
              <p className={`ml-auto w-fit max-w-[85%] rounded-2xl bg-[#0f8b8d] px-4 py-2 text-base font-semibold text-white ${rtl ? "mr-auto ml-0" : ""}`}>{t.q}</p>
              {t.a && (
                <div className="w-fit max-w-[90%] rounded-2xl bg-white px-4 py-3 text-lg leading-snug font-semibold text-ink-900 shadow-card">
                  <span aria-hidden>🦉 </span>
                  {t.a}
                  {t.followUp && <p className="mt-2 text-base font-bold text-[#9c5d0b]">{t.followUp}</p>}
                </div>
              )}
              {t.error && <p className="w-fit rounded-2xl bg-rose-100 px-4 py-2 text-base font-semibold text-rose-800">{t.error}</p>}
              {!t.a && !t.error && <p className="text-base font-semibold text-ink-500">🦉 {rtl ? "أفكر…" : "Thinking…"}</p>}
            </div>
          ))}
          <div ref={endRef} />
        </div>

        <form
          className="flex items-center gap-2 border-t border-ink-200/70 px-4 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(question);
          }}
        >
          {canListen && (
            <button type="button" onClick={listen} aria-pressed={listening} className={`grid h-12 w-12 shrink-0 place-items-center rounded-full text-2xl ${listening ? "animate-pulse bg-rose-500 text-white" : "bg-white text-ink-800 shadow-card"}`} aria-label={listening ? "Stop listening" : "Say your question"}>
              🎤
            </button>
          )}
          <input value={question} onChange={(e) => setQuestion(e.target.value.slice(0, BUDDY_MAX_QUESTION))} maxLength={BUDDY_MAX_QUESTION} placeholder={listening ? (rtl ? "أستمع…" : "Listening…") : rtl ? "اكتب سؤالك" : "Type your question"} dir={rtl ? "rtl" : "ltr"} aria-label="Your question" className="h-12 min-w-0 flex-1 rounded-full border-2 border-ink-200 bg-white px-4 text-base font-semibold text-ink-900 outline-none focus:border-[#0f8b8d]" />
          <button type="submit" disabled={busy || !question.trim()} className="h-12 shrink-0 rounded-full bg-[#f7b733] px-5 text-base font-extrabold text-ink-950 disabled:opacity-50">
            {rtl ? "اسأل" : "Ask"}
          </button>
        </form>
        <p className="px-5 pb-3 text-xs font-semibold text-ink-400">Buddy is a computer helper. Your teacher can see the questions you ask.</p>
      </div>
    </div>
  );
}
