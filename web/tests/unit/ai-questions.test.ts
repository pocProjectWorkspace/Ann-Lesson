import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/ai/client", () => ({ askAi: vi.fn() }));
vi.mock("@/lib/ai/pages", async () => {
  const { z } = await import("zod");
  return { lessonPageTexts: vi.fn(), fileForSession: vi.fn(), readPages: vi.fn(), toImage: vi.fn(), pageImageSchema: z.object({ page: z.number(), image: z.string().optional() }) };
});

const { markAnswers, tidyQuestions } = await import("@/lib/ai/schemas");
const { stripAnswers, feedback, questionsFromForm } = await import("@/lib/ai/quiz");
const { practiceLevel } = await import("@/lib/ai/practice");
const { planFromForm } = await import("@/lib/ai/planner");

type Q = Parameters<typeof markAnswers>[0][number];
const q = (over: Partial<Q>): Q => ({ id: "x", type: "choice", prompt: "Who?", options: ["A cat", "A dog"], answer: 0, page: 1, hint: "", ...over });

describe("tidyQuestions", () => {
  it("renumbers ids, drops broken questions and clamps pages", () => {
    const out = tidyQuestions(
      [
        q({ id: "a", page: 99 }),
        q({ id: "b", options: ["only one"] }),
        q({ id: "c", answer: 5 }),
        q({ id: "d", type: "open", options: ["x"], answer: 2 }),
        q({ id: "e", options: [" Yes ", "", "No"], answer: 1 }),
      ],
      { allowOpen: false, fromPage: 2, toPage: 4, max: 8 },
    );
    expect(out.map((x) => x.id)).toEqual(["q1", "q2"]);
    expect(out[0].page).toBe(4);
    expect(out[1].options).toEqual(["Yes", "No"]);
  });

  it("keeps open tasks on worksheets with no options and answer -1", () => {
    const out = tidyQuestions([q({ type: "open", options: ["x"], answer: 1 })], { allowOpen: true, fromPage: 1, toPage: 3, max: 8 });
    expect(out[0]).toMatchObject({ type: "open", options: [], answer: -1 });
  });

  it("stops at the maximum", () => {
    expect(tidyQuestions(Array.from({ length: 12 }, () => q({})), { allowOpen: false, fromPage: 1, toPage: 1, max: 8 })).toHaveLength(8);
  });
});

describe("marking", () => {
  const qs = [q({ id: "q1", answer: 0 }), q({ id: "q2", answer: 1 }), q({ id: "q3", type: "open", options: [], answer: -1 })];

  it("counts right answers and ignores open tasks", () => {
    expect(markAnswers(qs, { q1: 0, q2: 0, q3: 0 })).toEqual({ score: 1, total: 2 });
    expect(markAnswers(qs, {})).toEqual({ score: 0, total: 2 });
    expect(markAnswers(qs, { q1: 0, q2: 1, extra: 3 })).toEqual({ score: 2, total: 2 });
  });

  it("feedback tells the child the right answer after submitting", () => {
    expect(feedback(qs, { q1: 1 })).toEqual([
      { id: "q1", chosen: 1, correct: 0 },
      { id: "q2", chosen: null, correct: 1 },
    ]);
  });
});

describe("stripAnswers", () => {
  it("never sends the answer index to a child's device", () => {
    const out = stripAnswers([q({ id: "q1", answer: 1 })]);
    expect(out[0]).not.toHaveProperty("answer");
    expect(JSON.stringify(out)).not.toContain('"answer"');
    expect(out[0]).toMatchObject({ id: "q1", prompt: "Who?", options: ["A cat", "A dog"] });
  });
});

describe("practiceLevel", () => {
  it("starts in the middle with no information", () => {
    expect(practiceLevel({ scores: [], rating: null })).toBe(2);
    expect(practiceLevel({ scores: [], rating: undefined })).toBe(2);
  });
  it("uses quiz scores alone", () => {
    expect(practiceLevel({ scores: [100, 90], rating: null })).toBe(3);
    expect(practiceLevel({ scores: [20, 40], rating: null })).toBe(1);
    expect(practiceLevel({ scores: [60], rating: null })).toBe(2);
  });
  it("uses the teacher's rating alone", () => {
    expect(practiceLevel({ scores: [], rating: 5 })).toBe(3);
    expect(practiceLevel({ scores: [], rating: 1 })).toBe(1);
    expect(practiceLevel({ scores: [], rating: 3 })).toBe(2);
  });
  it("blends both, and only the five most recent scores count", () => {
    expect(practiceLevel({ scores: [100, 100], rating: 1 })).toBe(2); // 0.6
    expect(practiceLevel({ scores: [100], rating: 4 })).toBe(3); // 0.9
    expect(practiceLevel({ scores: [0, 0, 0, 0, 0, 100, 100], rating: null })).toBe(1);
  });
  it("ignores out-of-range ratings", () => {
    expect(practiceLevel({ scores: [], rating: 9 })).toBe(2);
  });
});

describe("questionsFromForm", () => {
  it("applies edits, drops removed questions and keeps the answer on the same option", () => {
    const before = [q({ id: "q1", options: ["A", "B", "C"], answer: 2 }), q({ id: "q2" })];
    const f = new FormData();
    f.set("q0.prompt", "Which one?");
    f.set("q0.opt0", "A");
    f.set("q0.opt1", "");
    f.set("q0.opt2", "C");
    f.set("q0.opt3", "");
    f.set("q0.answer", "2");
    f.set("q0.hint", "think");
    f.set("q1.remove", "on");
    const out = questionsFromForm(f, before, false);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ prompt: "Which one?", options: ["A", "C"], answer: 1, hint: "think" });
  });
});

describe("planFromForm", () => {
  it("parses lists, vocabulary and activity blocks", () => {
    const before = { title: "T", durationMinutes: 30, objectives: [], vocabulary: [], materials: [], warmUp: { minutes: 5, steps: [] }, reading: { minutes: 10, steps: [], questionsToAsk: [] }, activities: [], wrapUp: { minutes: 5, steps: [] }, assessment: [], differentiation: { support: [], stretch: [] }, homeLink: "" };
    const f = new FormData();
    f.set("title", "New");
    f.set("objectives", "- one\n\n• two\n");
    f.set("vocabulary", "cat: a pet\nball - a toy");
    f.set("activities", "Draw (7 min)\nGet crayons\nDraw\n\nSing\nSing a song");
    f.set("warmUpMinutes", "abc");
    const p = planFromForm(f, before);
    expect(p.title).toBe("New");
    expect(p.objectives).toEqual(["one", "two"]);
    expect(p.vocabulary).toEqual([
      { word: "cat", meaning: "a pet" },
      { word: "ball", meaning: "a toy" },
    ]);
    expect(p.activities).toEqual([
      { name: "Draw", minutes: 7, steps: ["Get crayons", "Draw"] },
      { name: "Sing", minutes: 5, steps: ["Sing a song"] },
    ]);
    expect(p.warmUp.minutes).toBe(5);
  });
});
