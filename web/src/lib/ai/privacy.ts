/*
 * Keeping children's names out of what is sent to the AI. Names are swapped for stand-ins
 * ("Child 3", or a {{CHILD}} placeholder) before a prompt leaves the server and swapped
 * back in the answer, so the AI provider sees progress facts but not who they belong to.
 * Pure functions; unit-tested.
 */

export const CHILD_TOKEN = "{{CHILD}}";

export type Alias = { real: string; alias: string };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The forms of a name worth hiding: the full name and each part of three letters or more
 * ("Aarav Mehta" → "Aarav Mehta", "Aarav", "Mehta"), longest first so the full name wins.
 */
export function nameForms(name: string): string[] {
  const full = name.trim().replace(/\s+/g, " ");
  if (!full) return [];
  const parts = full.split(" ").filter((p) => p.length >= 3);
  return [...new Set([full, ...parts])].sort((a, b) => b.length - a.length);
}

/** Replace every form of each person's name with their alias (whole words, any case). */
export function hideNames(text: string, people: Alias[]): string {
  const pairs = people.flatMap((p) => nameForms(p.real).map((form) => ({ form, alias: p.alias }))).sort((a, b) => b.form.length - a.form.length);
  let out = text;
  for (const { form, alias } of pairs) out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(form)}(?![\\p{L}\\p{N}])`, "giu"), alias);
  return out;
}

/** Put real names back where the AI used the aliases. */
export function showNames(text: string, people: Alias[]): string {
  // Longest alias first, so "Child 12" is not caught by "Child 1".
  const sorted = [...people].sort((a, b) => b.alias.length - a.alias.length);
  let out = text;
  for (const p of sorted) out = out.split(p.alias).join(p.real);
  return out;
}

/** Hide names in every string inside a JSON-like value. */
export function hideNamesDeep<T>(value: T, people: Alias[]): T {
  if (typeof value === "string") return hideNames(value, people) as T;
  if (Array.isArray(value)) return value.map((v) => hideNamesDeep(v, people)) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, hideNamesDeep(v, people)])) as T;
  return value;
}

/** Stand-ins for a class: "Child 1", "Child 2", … in the given order. */
export const classAliases = (names: string[]): Alias[] => names.map((real, i) => ({ real, alias: `Child ${i + 1}` }));
