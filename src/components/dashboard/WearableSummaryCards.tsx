"use client";

import {
  type WearableDailyProvider,
  type WearableSummary,
} from "@/lib/api/wearableSummary";
import { formatWearableProviderLabel } from "@/lib/wearableProviders";

export type WearableViewerContext =
  | "ATHLETE"
  | "HEAD_COACH"
  | "SKILLS"
  | "NUTRITION"
  | "S_AND_C"
  | "DEFAULT";

function metricValue(value: string, unit: string | null): string {
  return unit ? `${value} ${unit}` : value;
}

function MetricRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 border-b border-border/60 py-1.5 last:border-b-0">
      <dt className="min-w-0 text-xs font-medium text-textSecondary">{label}</dt>
      <dd className="text-right text-xs font-normal text-textPrimary">{value}</dd>
    </div>
  );
}

function ProviderSection({
  provider,
}: {
  provider: WearableDailyProvider;
}) {
  const title = formatWearableProviderLabel(provider.provider, "summary");
  return (
    <div className="rounded-md border border-border bg-card p-4">
      <p className="text-sm font-normal text-textPrimary">{title}</p>
      <dl className="mt-2 grid grid-cols-1 gap-x-4 md:grid-cols-2">
        {provider.metrics.map((metric, index) => (
          <MetricRow
            key={`${provider.connectionId}-${metric.metricIdentifier}-${index}`}
            label={metric.displayLabel}
            value={metricValue(metric.value, metric.unit)}
          />
        ))}
      </dl>
    </div>
  );
}

export function WearableSummaryCards({ summary }: { summary: WearableSummary }) {
  const providers = summary.providers.filter((provider) => provider.metrics.length > 0);
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
      {providers.map((provider, index) => (
        <ProviderSection
          key={provider.connectionId !== "" ? provider.connectionId : `${provider.provider}-${index}`}
          provider={provider}
        />
      ))}
    </div>
  );
}
