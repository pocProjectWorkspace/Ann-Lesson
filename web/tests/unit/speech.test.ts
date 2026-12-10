import { describe, expect, it } from "vitest";
import { buddyRequestSchema, pickVoice, splitForSpeech, visiblePages } from "../../src/lib/ai/speech";

const v = (lang: string, name = lang, localService = true) => ({ lang, name, localService });

describe("pickVoice", () => {
  it("prefers a Gulf Arabic voice, then any Arabic", () => {
    expect(pickVoice([v("en-US"), v("ar-EG"), v("ar-AE")], "ar")?.lang).toBe("ar-AE");
    expect(pickVoice([v("en-US"), v("ar-EG")], "ar")?.lang).toBe("ar-EG");
  });
  it("returns null when the device has no voice for the language", () => {
    expect(pickVoice([v("en-US"), v("fr-FR")], "ar")).toBeNull();
  });
  it("prefers local voices and handles underscores", () => {
    expect(pickVoice([v("en_US", "net", false), v("en-US", "local")], "en")?.name).toBe("local");
  });
  it("does not mistake other languages for English", () => {
    expect(pickVoice([v("eu-ES")], "en")).toBeNull();
  });
});

describe("splitForSpeech", () => {
  it("returns nothing for empty text", () => {
    expect(splitForSpeech("  \n ")).toEqual([]);
  });
  it("groups short sentences and keeps every word", () => {
    const text = "The cat sat. It saw a ball! Was it red? Yes.";
    const parts = splitForSpeech(text, 30);
    expect(parts.join(" ")).toBe(text);
    expect(parts.every((p) => p.length <= 30)).toBe(true);
  });
  it("splits Arabic on its question mark and long sentences on spaces", () => {
    expect(splitForSpeech("ما هذا؟ إنها قطة.", 10)).toEqual(["ما هذا؟", "إنها قطة."]);
    const long = Array.from({ length: 60 }, () => "word").join(" ");
    const parts = splitForSpeech(long, 50);
    expect(parts.every((p) => p.length <= 50)).toBe(true);
    expect(parts.join(" ")).toBe(long);
  });
});

describe("visiblePages", () => {
  it("shows the cover alone and spreads after it", () => {
    expect(visiblePages(0, 10, false)).toEqual([1]);
    expect(visiblePages(1, 10, false)).toEqual([2, 3]);
    expect(visiblePages(9, 10, false)).toEqual([10]);
    expect(visiblePages(4, 10, true)).toEqual([5]);
  });
});

describe("buddyRequestSchema", () => {
  const base = { fileId: "7c9e6679-7425-40de-944b-e07fc1f90ae7", page: 3 };
  it("trims and accepts a question", () => {
    const r = buddyRequestSchema.safeParse({ ...base, question: "  Why is   the cat sad? " });
    expect(r.success && r.data.question).toBe("Why is the cat sad?");
    expect(r.success && r.data.lang).toBe("en");
  });
  it("refuses empty and over-long questions", () => {
    expect(buddyRequestSchema.safeParse({ ...base, question: " " }).success).toBe(false);
    expect(buddyRequestSchema.safeParse({ ...base, question: "a".repeat(201) }).success).toBe(false);
  });
});
