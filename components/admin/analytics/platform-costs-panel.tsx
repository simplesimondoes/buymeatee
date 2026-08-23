import { CircleAlert } from "lucide-react";

import type { PlatformCostSummary } from "@/lib/payments/platform-costs";

/**
 * Non-gift platform costs, read live from Stripe's ledger.
 *
 * Deliberately separate from the per-currency margin panel. That one answers
 * "is the fee model right?"; this one answers "is the platform costing me
 * money?" — and the two are not the same question, because the costs that
 * dominate at low volume (per-account Connect billing, conversion, payout and
 * dispute fees) are not attributable to any gift.
 */
export function PlatformCostsPanel({
  summary,
  money,
  labels,
}: {
  summary: PlatformCostSummary;
  money: (amount: number, currency: string) => string;
  labels: {
    unavailable: string;
    empty: string;
    window: string;
    total: string;
    truncated: string;
    lineLabels: Record<string, string>;
    lineCount: (count: number) => string;
  };
}) {
  if (!summary.available) {
    return (
      <p className="mt-4 rounded-3xl border border-stone bg-mist p-6 text-sm text-ink/70">
        {labels.unavailable}
      </p>
    );
  }

  const currencies = Object.keys(summary.totalsByCurrency).sort();

  if (currencies.length === 0) {
    return (
      <p className="mt-4 rounded-3xl border border-stone bg-mist p-6 text-sm text-ink/70">
        {labels.empty}
      </p>
    );
  }

  return (
    <>
      <p className="mt-4 text-sm text-ink/70">{labels.window}</p>
      {currencies.map((currency) => {
        const lines = summary.lines.filter((line) => line.currency === currency);
        const total = summary.totalsByCurrency[currency];
        return (
          <div
            key={currency}
            className="mt-6 rounded-3xl border border-stone bg-white p-6"
          >
            <h3 className="text-lg font-semibold text-ink">
              {currency.toUpperCase()}
            </h3>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[22rem] text-left text-sm">
                <tbody>
                  {lines.map((line) => (
                    <tr key={line.label} className="border-t border-stone">
                      <th scope="row" className="py-2 pr-4 font-normal text-ink/80">
                        {labels.lineLabels[line.label] ?? line.label}
                        <span className="ml-2 text-xs text-ink/60">
                          {labels.lineCount(line.count)}
                        </span>
                      </th>
                      <td className="py-2 text-right tabular-nums text-ink">
                        {money(line.amount, currency)}
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-stone font-semibold">
                    <th scope="row" className="py-2 pr-4 text-left text-ink">
                      {labels.total}
                    </th>
                    <td
                      className={`py-2 text-right tabular-nums ${
                        total < 0 ? "text-red-800" : "text-ink"
                      }`}
                    >
                      {money(total, currency)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
      {summary.truncated ? (
        <p
          role="alert"
          className="mt-3 flex items-start gap-1.5 text-xs text-red-800"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{labels.truncated}</span>
        </p>
      ) : null}
    </>
  );
}
