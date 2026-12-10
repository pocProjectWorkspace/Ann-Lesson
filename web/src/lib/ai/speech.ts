import { z } from "zod";

/*
 * Helpers for the AI read-aloud and the reading buddy that run in the browser and on the
 * server alike: no DOM types beyond the shape of a speech voice, so they unit-test in Node.
 */

export type ReadLang = "en" | "ar";
export const READ_LANGS: ReadLang[] = ["en", "ar"];

/** Speech recognition locale for each reading language. */
export const recognitionLocale = (lang: ReadLang) => (lang === "ar" ? "ar-AE" : "en-US");

/** A gentle pace for young listeners. */
export const SPEECH_RATE = 0.85;

type VoiceLike = { lang: string; name: string; localService?: boolean; default?: boolean };

/**
 * The best installed voice for a language: a Gulf Arabic or US/UK English voice first,
 * then any voice of that language. Local (offline) voices win over network ones because
 * they start speaking straight away. Null when the device has no voice for it.
 */
export function pickVoice<V extends VoiceLike>(voices: V[], lang: ReadLang): V | null {
  const preferred = lang === "ar" ? ["ar-ae", "ar-sa", "ar-eg", "ar-001", "ar"] : ["en-us", "en-gb", "en-au", "en-in", "en"];
  const norm = (l: string) => l.toLowerCase().replace("_", "-");
  const matching = voices.filter((v) => norm(v.lang) === lang || norm(v.lang).startsWith(`${lang}-`));
  if (!matching.length) return null;
  const score = (v: V) => {
    const i = preferred.indexOf(norm(v.lang));
    return (i === -1 ? preferred.length : i) * 10 + (v.localService === false ? 1 : 0) + (v.default ? -0.5 : 0);
  };
  return [...matching].sort((a, b) => score(a) - score(b))[0];
}

/**
 * Splits page text into short chunks to speak one after another. Some browsers stop a
 * single long utterance after about 15 seconds, and short chunks also let "Stop" act fast.
 */
export function splitForSpeech(text: string, max = 180): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?؟۔\n]+[.!?؟۔]*["'”’)]*\s*/g) ?? [clean];
  const out: string[] = [];
  let cur = "";
  for (const raw of sentences) {
    const s = raw.trim();
    if (!s) continue;
    if (s.length > max) {
      if (cur) out.push(cur);
      cur = "";
      // Very long sentence: break on commas, then on spaces.
      let rest = s;
      while (rest.length > max) {
        const cut = Math.max(rest.lastIndexOf("،", max), rest.lastIndexOf(",", max), rest.lastIndexOf(" ", max));
        const at = cut > max / 3 ? cut + 1 : max;
        out.push(rest.slice(0, at).trim());
        rest = rest.slice(at).trim();
      }
      if (rest) cur = rest;
      continue;
    }
    if ((cur + " " + s).trim().length > max) {
      out.push(cur);
      cur = s;
    } else cur = (cur + " " + s).trim();
  }
  if (cur) out.push(cur);
  return out;
}

/** Pages showing for a flipbook index: one page on phones and on the covers, else the spread. */
export function visiblePages(index: number, total: number, portrait: boolean): number[] {
  if (total <= 0) return [];
  if (portrait || index === 0 || index >= total - 1) return [Math.min(total, index + 1)];
  return [index + 1, Math.min(total, index + 2)];
}

export const BUDDY_MAX_QUESTION = 200;
export const BUDDY_DAILY_LIMIT = 30;

export const buddyRequestSchema = z.object({
  fileId: z.string().uuid(),
  page: z.number().int().min(1).max(5000),
  question: z
    .string()
    .transform((s) => s.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(2, "Ask a question first").max(BUDDY_MAX_QUESTION, `Keep the question under ${BUDDY_MAX_QUESTION} letters`)),
  lang: z.enum(["en", "ar"]).default("en"),
  image: z.string().max(1_500_000).optional(),
});

/** Starter questions a child can tap instead of typing. */
export const BUDDY_STARTERS: Record<ReadLang, string[]> = {
  en: ["What is happening on this page?", "What does this word mean?", "What might happen next?"],
  ar: ["ماذا يحدث في هذه الصفحة؟", "ما معنى هذه الكلمة؟", "ماذا سيحدث بعد ذلك؟"],
};
