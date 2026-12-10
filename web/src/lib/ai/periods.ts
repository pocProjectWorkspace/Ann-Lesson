/*
 * Calendar helpers for the scheduled assistants. Pure, so they are unit tested.
 * Months are "YYYY-MM" and weeks start on Monday ("YYYY-MM-DD"), both in UTC.
 */

export const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

export const isMonthKey = (s: string | undefined | null): s is string => !!s && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

/** The month before `month`. */
export function previousMonth(month: string) {
  const [y, m] = month.split("-").map(Number);
  return monthKey(new Date(Date.UTC(y, m - 2, 1)));
}

/** First instant of the month and of the month after, for date range queries. */
export function monthRange(month: string) {
  const [y, m] = month.split("-").map(Number);
  return { from: new Date(Date.UTC(y, m - 1, 1)), to: new Date(Date.UTC(y, m, 1)), fromDay: `${month}-01`, toDay: monthKey(new Date(Date.UTC(y, m, 1))) + "-01" };
}

/** "December 2026". */
export const monthLabel = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
};

/** The Monday (YYYY-MM-DD) of the week containing `d`. */
export function weekStart(d: Date) {
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
  return monday.toISOString().slice(0, 10);
}

/** Keep only entries that name a real student of the class, once each, with the class's spelling of the name. */
export function filterNeedsHelp<T extends { studentId: string; name: string }>(items: T[], students: { id: string; name: string }[]): T[] {
  const byId = new Map(students.map((s) => [s.id, s.name]));
  const seen = new Set<string>();
  const out: T[] = [];
  for (const it of items) {
    const name = byId.get(it.studentId);
    if (!name || seen.has(it.studentId)) continue;
    seen.add(it.studentId);
    out.push({ ...it, name });
  }
  return out;
}
