"use client";

/** Prints the page. Everything marked .no-print, plus the app's sidebar and top bars, is left off the paper. */
export function PrintButton({ label = "Print" }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className="no-print inline-flex items-center justify-center gap-2 rounded-full border border-ink-200 bg-white px-4 py-2 text-sm font-bold text-ink-800 hover:bg-ink-100/60">
      🖨️ {label}
    </button>
  );
}

/** Print rules for pages meant to go on paper: hide the app chrome, use the full page width, keep sections whole. */
export function PrintStyles() {
  return (
    <style>{`@media print {
  aside, header, .no-print, a[href="#main"] { display: none !important; }
  body, main, [data-role] { background: #fff !important; }
  main > div { max-width: none !important; padding: 0 !important; }
  .print-block { break-inside: avoid; }
  .print-break { break-before: page; }
  section { box-shadow: none !important; }
}`}</style>
  );
}
