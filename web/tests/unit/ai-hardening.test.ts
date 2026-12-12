import { describe, expect, it } from "vitest";
import { audienceOf, budgetRefusal, familyCap, supportsFallbacks } from "@/lib/ai/budget";
import { CHILD_TOKEN, classAliases, hideNames, hideNamesDeep, nameForms, showNames } from "@/lib/ai/privacy";
import { jobOutcome, MAX_ATTEMPTS, reportParam } from "@/lib/ai/job-rules";

describe("AI budget", () => {
  it("treats students and parents as family, everyone else as staff", () => {
    expect(audienceOf("STUDENT")).toBe("family");
    expect(audienceOf("PARENT")).toBe("family");
    expect(audienceOf("TEACHER")).toBe("staff");
    expect(audienceOf(undefined)).toBe("staff");
  });

  it("stops everyone at the monthly limit", () => {
    expect(budgetRefusal({ limit: 100, used: 100, familyUsed: 0 }, "staff")).toMatch(/used this month's 100/);
    expect(budgetRefusal({ limit: 100, used: 99, familyUsed: 0 }, "staff")).toBeNull();
  });

  it("keeps family use to its share so teachers always have requests left", () => {
    expect(familyCap(1000)).toBe(400);
    expect(budgetRefusal({ limit: 1000, used: 400, familyUsed: 400 }, "family")).toMatch(/resting/);
    expect(budgetRefusal({ limit: 1000, used: 400, familyUsed: 400 }, "staff")).toBeNull();
    expect(budgetRefusal({ limit: 1000, used: 500, familyUsed: 399 }, "family")).toBeNull();
  });

  it("asks for refusal fallbacks only on models that offer them", () => {
    expect(supportsFallbacks("claude-opus-5-5")).toBe(true);
    expect(supportsFallbacks("claude-fable-5-1")).toBe(true);
    expect(supportsFallbacks("claude-sonnet-5")).toBe(false);
  });
});

describe("keeping names out of prompts", () => {
  it("hides the full name and each part, whole words only, any case", () => {
    expect(nameForms("Aarav  Mehta")).toEqual(["Aarav Mehta", "Aarav", "Mehta"]);
    const people = [{ real: "Aarav Mehta", alias: CHILD_TOKEN }];
    expect(hideNames("Aarav Mehta read well. AARAV likes cats. Aaravi is someone else.", people)).toBe(`${CHILD_TOKEN} read well. ${CHILD_TOKEN} likes cats. Aaravi is someone else.`);
  });

  it("ignores very short name parts that would match ordinary words", () => {
    expect(nameForms("Li Na Wong")).toEqual(["Li Na Wong", "Wong"]);
  });

  it("hides names inside nested facts and puts them back in the answer", () => {
    const people = classAliases(["Sara Khan", "Omar Ali"]);
    const facts = { child: "Child 1", comments: ["Sara Khan was kind to Omar"], score: 3 };
    expect(hideNamesDeep(facts, people)).toEqual({ child: "Child 1", comments: ["Child 1 was kind to Child 2"], score: 3 });
    expect(showNames("Child 2 and Child 1 read together", people)).toBe("Omar Ali and Sara Khan read together");
  });

  it("does not confuse Child 1 with Child 12", () => {
    const people = classAliases(Array.from({ length: 12 }, (_, i) => `Name${i + 1}`));
    expect(showNames("Child 12 helped Child 1", people)).toBe("Name12 helped Name1");
  });
});

describe("background AI jobs", () => {
  it("marks redo jobs separately from first drafts", () => {
    expect(reportParam("2026-11", false)).toBe("2026-11");
    expect(reportParam("2026-11", true)).toBe("2026-11!redo");
  });

  it("skips for good when the AI is off or out of allowance", () => {
    expect(jobOutcome({ aiError: true, retryable: false }, 1)).toEqual({ status: "SKIPPED" });
  });

  it("retries busy or unexpected failures with growing waits, then gives up", () => {
    expect(jobOutcome({ aiError: true, retryable: true }, 1)).toEqual({ status: "QUEUED", retryInMs: 60_000 });
    expect(jobOutcome({ aiError: false, retryable: true }, 3)).toEqual({ status: "QUEUED", retryInMs: 240_000 });
    expect(jobOutcome({ aiError: true, retryable: true }, MAX_ATTEMPTS)).toEqual({ status: "FAILED" });
  });
});
