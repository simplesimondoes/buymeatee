import { CircleAlert } from "lucide-react";

import type { SettlementReport } from "@/lib/admin/analytics";

/**
 * Verified card-processing cost for one currency: what the fee model assumed
 * against what Stripe actually charged, over the same gifts.
 *
 * Honest by construction (ADR-007): every figure comes from `gift_settlements`
 * rows written by the verified webhook path, and the panel always states what
 * share of paid gifts it could measure. With no settlement data it says so
 * plainly rather than implying a healthy margin.
 */
export function MarginPanel({
  report,
  money,
  labels,
}: {
  report: SettlementReport;
  money: (value: number) => string;
  labels: {
    heading: string;
    empty: string;
    assumed: string;
    actual: string;
    netMargin: string;
    coverage: string;
    coverageValue: string;
    optIn: string;
    optInValue: string;
    overCollected: string;
    underCollected: string;
    onTarget: string;
    lossMaking: string;
  };
}) {
  if (report.settledGiftCount === 0) {
    return (
      <div className="mt-6 rounded-2xl border border-stone bg-mist p-5">
        <h4 className="text-sm font-semibold text-ink">{labels.heading}</h4>
        <p className="mt-1.5 text-sm text-ink/70">{labels.empty}</p>
        <p className="mt-2 text-xs text-ink/70">
          {labels.optIn} {labels.optInValue}
        </p>
      </div>
    );
  }

  const variance = report.actualStripeFees - report.assumedHandling;
  const varianceLabel =
    variance > 0
      ? labels.underCollected
      : variance < 0
        ? labels.overCollected
        : labels.onTarget;
  const marginIsLoss = report.netMargin < 0;

  return (
    <div className="mt-6 rounded-2xl border border-stone bg-mist p-5">
      <h4 className="text-sm font-semibold text-ink">{labels.heading}</h4>
      <dl className="mt-3 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div>
          <dt className="text-sm text-ink/70">{labels.assumed}</dt>
          <dd className="mt-0.5 text-xl font-semibold text-ink">
            {money(report.assumedHandling)}
          </dd>
        </div>
        <div>
          <dt className="text-sm text-ink/70">{labels.actual}</dt>
          <dd className="mt-0.5 text-xl font-semibold text-ink">
            {money(report.actualStripeFees)}
          </dd>
        </div>
        <div>
          <dt className="text-sm text-ink/70">{labels.netMargin}</dt>
          <dd
            className={`mt-0.5 text-xl font-semibold ${
              marginIsLoss ? "text-red-800" : "text-ink"
            }`}
          >
            {money(report.netMargin)}
          </dd>
        </div>
        <div>
          <dt className="text-sm text-ink/70">{labels.coverage}</dt>
          <dd className="mt-0.5 text-xl font-semibold text-ink">
            {labels.coverageValue}
          </dd>
        </div>
      </dl>

      <p className="mt-3 text-xs text-ink/70">
        {varianceLabel} {money(Math.abs(variance))}
      </p>
      <p className="mt-1 text-xs text-ink/70">
        {labels.optIn} {labels.optInValue}
      </p>

      {report.lossMakingGiftCount > 0 ? (
        <p
          role="alert"
          className="mt-2 flex items-start gap-1.5 text-xs text-red-800"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{labels.lossMaking}</span>
        </p>
      ) : null}
    </div>
  );
}
