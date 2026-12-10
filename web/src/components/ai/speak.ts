"use client";

import { pickVoice, splitForSpeech, SPEECH_RATE, type ReadLang } from "@/lib/ai/speech";

export const speechSupported = () => typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";

/** The installed voices; some browsers fill the list a moment after the page loads. */
export async function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!speechSupported()) return [];
  const now = window.speechSynthesis.getVoices();
  if (now.length) return now;
  return new Promise((resolve) => {
    const done = () => {
      window.speechSynthesis.removeEventListener("voiceschanged", done);
      resolve(window.speechSynthesis.getVoices());
    };
    window.speechSynthesis.addEventListener("voiceschanged", done);
    setTimeout(done, 1200);
  });
}

export async function voiceFor(lang: ReadLang) {
  return pickVoice(await loadVoices(), lang);
}

/**
 * Speaks text in short chunks with the given voice. Resolves when finished, or early
 * (without error) once `stopped()` turns true; call window.speechSynthesis.cancel() to cut
 * the current chunk short.
 */
export async function speak(text: string, voice: SpeechSynthesisVoice, stopped: () => boolean) {
  for (const chunk of splitForSpeech(text)) {
    if (stopped()) return;
    await new Promise<void>((resolve) => {
      const u = new SpeechSynthesisUtterance(chunk);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = SPEECH_RATE;
      u.onend = () => resolve();
      u.onerror = () => resolve();
      window.speechSynthesis.speak(u);
    });
  }
}

/** Plays one audio clip to the end (or until paused); resolves either way. */
export function playClip(audio: HTMLAudioElement, src: string) {
  return new Promise<void>((resolve) => {
    audio.src = src;
    audio.onended = () => resolve();
    audio.onerror = () => resolve();
    audio.onpause = () => resolve();
    audio.play().catch(() => resolve());
  });
}
