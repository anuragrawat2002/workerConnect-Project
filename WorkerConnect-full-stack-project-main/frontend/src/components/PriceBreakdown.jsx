import React from "react";
import { formatPaise } from "../utils/format";

// Renders the server-built breakdown: every charge is a visible line, no hidden fees.
const PriceBreakdown = ({ lines, explanation }) => (
  <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 text-sm">
    <ul className="space-y-2">
      {lines.map((l) => (
        <li key={l.key} className={`flex justify-between gap-4 ${l.key === "total" ? "pt-2 border-t border-slate-200 dark:border-slate-700 font-bold text-base" : ""} ${l.key === "discount" ? "text-accent" : ""}`}>
          <span>{l.label}</span>
          <span>{l.amountPaise < 0 ? "−" : ""}{formatPaise(Math.abs(l.amountPaise))}</span>
        </li>
      ))}
    </ul>
    {explanation && <p className="text-xs text-slate-500 mt-3 leading-relaxed">{explanation}</p>}
  </div>
);

export default PriceBreakdown;
