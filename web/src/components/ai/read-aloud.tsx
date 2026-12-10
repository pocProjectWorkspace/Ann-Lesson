"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { ReadLang } from "@/lib/ai/speech";
import { fetchPageText, type AiViewer } from "./page-text-client";
import { playClip, speak, speechSupported, voiceFor } from "./speak";

type Recording = { src: string; pages: number[] };

/**
 * AI read-aloud. Reads the visible page(s) in English or Arabic with the device's own
 * voice, then turns the page and carries on, like the teacher's "Read to me". A page that
 * has a teacher recording plays the recording instead. When the device has no voice for the
 * language, the words are shown on screen to read together and pages are turned by hand.
 */
export function ReadAloud({ doc, ai, pages, atEnd, onNext, recording, playing, setPlaying }: { doc: PDFDocumentProxy; ai: AiViewer; pages: number[]; atEnd: boolean; onNext: () => void; recording?: Recording; playing: boolean; setPlaying: (on: boolean) => void }) {
  const [lang, setLang] = useState<ReadLang>(ai.lang ?? "en");
  const [caption, setCaption] = useState<{ page: number; text: string }[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const onNextRef = useRef(onNext);
  useEffect(() => {
    onNextRef.current = onNext;
  });
  const key = pages.join(",");

  useEffect(() => {
    if (!playing) return;
    let cancelled = false;
    const stopped = () => cancelled;
    const visible = key.split(",").map(Number).filter(Boolean);
    const timer = setTimeout(async () => {
      setBusy(true);
      setNote(null);
      try {
        const { texts, notReady } = await fetchPageText(doc, ai, visible, lang);
        if (cancelled) return;
        setCaption(visible.map((p) => ({ page: p, text: texts.get(p) ?? "" })));
        setBusy(false);
        const silent = notReady.filter((p) => !recording?.pages.includes(p));
        if (silent.length === visible.length) {
          setNote("Your teacher has not got this page ready for reading aloud yet.");
          setPlaying(false);
          return;
        }
        if (silent.length) setNote(`Page ${silent.join(" and ")} is not ready for reading aloud yet.`);
        const voice = speechSupported() ? await voiceFor(lang) : null;
        if (cancelled) return;
        if (!voice) {
          // Words on screen only; the reader turns the page and the caption follows.
          setNote(lang === "ar" ? "This device has no Arabic voice installed, so here are the words to read together. Turn the page when you are ready." : "This device cannot speak aloud, so here are the words to read together. Turn the page when you are ready.");
          return;
        }
        for (const p of visible) {
          if (cancelled) return;
          if (recording?.pages.includes(p)) {
            const audio = audioRef.current ?? (audioRef.current = new Audio());
            await playClip(audio, `${recording.src}${recording.src.includes("?") ? "&" : "?"}page=${p}`);
          } else if (texts.get(p)) {
            await speak(texts.get(p)!, voice, stopped);
          }
        }
        if (cancelled) return;
        if (atEnd) setPlaying(false);
        else setTimeout(() => !cancelled && onNextRef.current(), 700);
      } catch (e) {
        if (cancelled) return;
        setBusy(false);
        setNote(e instanceof Error ? e.message : "The AI could not read this page.");
        setPlaying(false);
      }
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (speechSupported()) window.speechSynthesis.cancel();
      audioRef.current?.pause();
    };
    // ai is stable per book; re-run when the visible pages or language change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, key, lang, doc, atEnd, recording]);

  const switchLang = (l: ReadLang) => {
    setLang(l);
    setCaption([]);
  };

  return (
    <>
      <span className="ml-2 inline-flex items-center gap-1">
        <button type="button" onClick={() => setPlaying(!playing)} aria-pressed={playing} className={`rounded-full px-4 py-1.5 font-semibold ${playing ? "bg-[#0f8b8d] text-white" : "border border-ink-200 bg-white hover:bg-ink-100"}`} title="The AI reads the page aloud, no recording needed">
          {playing ? (busy ? "Reading the page… · Stop" : "Reading aloud · Stop") : "🔊 Read aloud"}
        </button>
        <span className="inline-flex rounded-full border border-ink-200 bg-white p-0.5" role="radiogroup" aria-label="Read-aloud language">
          {(["en", "ar"] as const).map((l) => (
            <button key={l} type="button" role="radio" aria-checked={lang === l} onClick={() => switchLang(l)} className={`rounded-full px-2.5 py-1 text-xs font-bold ${lang === l ? "bg-ink-900 text-white" : "text-ink-600 hover:bg-ink-100"}`} lang={l}>
              {l === "en" ? "EN" : "عربي"}
            </button>
          ))}
        </span>
      </span>
      {playing && (caption.length > 0 || note) && (
        <div className="order-last mt-1 w-full max-w-3xl basis-full rounded-2xl border border-ink-200 bg-paper px-4 py-3 text-ink-900 shadow-card" role="status" aria-live="polite">
          {note && <p className="mb-1 text-sm font-semibold text-ink-600">{note}</p>}
          {caption.map((c) => (
            <p key={c.page} dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} className="font-display text-lg leading-relaxed">
              {caption.length > 1 && <span className="mr-2 text-xs font-bold text-ink-400">p.{c.page}</span>}
              {c.text || <span className="text-sm text-ink-500">No words on this page. Look at the picture together.</span>}
            </p>
          ))}
        </div>
      )}
    </>
  );
}
