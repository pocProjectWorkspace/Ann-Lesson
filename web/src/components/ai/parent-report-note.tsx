"use client";

import { useState } from "react";

/** A child's latest progress note on the family page, with an English / Arabic switch. */
export function ParentReportNote({ firstName, report }: { firstName: string; report: { monthLabel: string; body: string; bodyAr: string | null } }) {
  const [lang, setLang] = useState<"en" | "ar">("en");
  const ar = lang === "ar" && !!report.bodyAr;
  return (
    <div className="rounded-[var(--radius-card)] border border-ink-200/80 bg-paper/70 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink-900">
          {firstName}&apos;s note for {report.monthLabel}
        </h3>
        {report.bodyAr && (
          <div role="group" aria-label="Language" className="flex gap-1 text-xs">
            {(["en", "ar"] as const).map((l) => (
              <button key={l} type="button" onClick={() => setLang(l)} aria-pressed={lang === l} className={`rounded-full px-2.5 py-1 font-semibold ${lang === l ? "bg-ink-900 text-white" : "border border-ink-200 bg-white text-ink-700"}`}>
                {l === "en" ? "English" : "العربية"}
              </button>
            ))}
          </div>
        )}
      </div>
      <p dir={ar ? "rtl" : "ltr"} lang={ar ? "ar" : "en"} className="mt-2 whitespace-pre-line text-sm leading-relaxed text-ink-800">
        {ar ? report.bodyAr : report.body}
      </p>
    </div>
  );
}
