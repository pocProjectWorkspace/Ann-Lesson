import { describe, expect, it } from "vitest";
import { filterNeedsHelp, isMonthKey, monthKey, monthLabel, monthRange, previousMonth, weekStart } from "@/lib/ai/periods";
import { responseTarget, sortQueue } from "@/lib/support-rules";

describe("AI calendar helpers", () => {
  it("formats and validates months", () => {
    expect(monthKey(new Date("2026-12-09T10:00:00Z"))).toBe("2026-12");
    expect(isMonthKey("2026-12")).toBe(true);
    expect(isMonthKey("2026-13")).toBe(false);
    expect(isMonthKey("2026-1")).toBe(false);
    expect(isMonthKey(undefined)).toBe(false);
    expect(monthLabel("2026-02")).toBe("February 2026");
  });

  it("steps back across a year end and spans the whole month", () => {
    expect(previousMonth("2027-01")).toBe("2026-12");
    expect(previousMonth("2026-03")).toBe("2026-02");
    const r = monthRange("2026-12");
    expect(r.from.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(r.to.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(r.fromDay).toBe("2026-12-01");
    expect(r.toDay).toBe("2027-01-01");
  });

  it("finds the Monday of the week", () => {
    expect(weekStart(new Date("2026-12-09T12:00:00Z"))).toBe("2026-12-07"); // Wednesday
    expect(weekStart(new Date("2026-12-07T00:00:00Z"))).toBe("2026-12-07"); // Monday
    expect(weekStart(new Date("2026-12-13T23:00:00Z"))).toBe("2026-12-07"); // Sunday
    expect(weekStart(new Date("2027-01-01T08:00:00Z"))).toBe("2026-12-28"); // across the year
  });

  it("keeps only real students in the needs-help list, once each, with the class's spelling", () => {
    const students = [
      { id: "a", name: "Aisha Khan" },
      { id: "b", name: "Ben Ali" },
    ];
    const out = filterNeedsHelp(
      [
        { studentId: "a", name: "aisha", what: "x", suggestion: "y" },
        { studentId: "zzz", name: "Made Up", what: "x", suggestion: "y" },
        { studentId: "a", name: "Aisha", what: "again", suggestion: "y" },
        { studentId: "b", name: "Ben", what: "z", suggestion: "y" },
      ],
      students,
    );
    expect(out.map((o) => [o.studentId, o.name, o.what])).toEqual([
      ["a", "Aisha Khan", "x"],
      ["b", "Ben Ali", "z"],
    ]);
  });
});

describe("support queue", () => {
  const t = (status: string, priority: boolean, updated: string) => ({ status, priority, updatedAt: new Date(updated), createdAt: new Date(updated), id: `${status}-${priority}-${updated}` });

  it("puts open before answered before closed, priority first, then oldest waiting", () => {
    const sorted = sortQueue([t("CLOSED", true, "2026-01-01"), t("ANSWERED", false, "2026-01-01"), t("OPEN", false, "2026-01-01"), t("OPEN", true, "2026-01-05"), t("OPEN", true, "2026-01-02"), t("OPEN", false, "2025-12-30")]);
    expect(sorted.map((s) => s.id)).toEqual(["OPEN-true-2026-01-02", "OPEN-true-2026-01-05", "OPEN-false-2025-12-30", "OPEN-false-2026-01-01", "ANSWERED-false-2026-01-01", "CLOSED-true-2026-01-01"]);
  });

  it("promises a faster reply on priority support", () => {
    expect(responseTarget(true)).toMatch(/4 working hours/);
    expect(responseTarget(false)).toMatch(/2 working days/);
  });
});
