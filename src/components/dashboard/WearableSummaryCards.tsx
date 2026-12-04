"use client";

import { formatDateTime } from "@/lib/dateTime";
import {
  GOOGLE_HEALTH_DASHBOARD_GROUPS,
  type WearableDailyMetric,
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

const UNAVAILABLE_VALUE = "—";

function metricValue(metric: WearableDailyMetric): string {
  if (metric.value !== null) {
    return metric.unit ? `${metric.value} ${metric.unit}` : metric.value;
  }
  if (metric.schedule?.startTime || metric.schedule?.endTime) {
    return `${formatDateTime(metric.schedule.startTime)} – ${formatDateTime(metric.schedule.endTime)}`;
  }
  return UNAVAILABLE_VALUE;
}

function MetricRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 border-b border-border/60 py-1.5 last:border-b-0">
      <dt className="min-w-0 text-xs font-medium text-textSecondary">{label}</dt>
      <dd className="text-right text-xs font-normal text-textPrimary">{value}</dd>
    </div>
  );
}

function SummaryCard({
  title,
  metrics,
  cardKey,
}: {
  title: string;
  metrics: WearableDailyMetric[];
  cardKey: string;
}) {
  return (
    <div className="rounded-md border border-border bg-card p-4">
      <p className="text-sm font-normal text-textPrimary">{title}</p>
      <dl className="mt-2 grid grid-cols-1 gap-x-4 md:grid-cols-2">
        {metrics.map((metric, index) => (
          <MetricRow
            key={`${cardKey}-${metric.metricIdentifier}-${index}`}
            label={metric.displayLabel}
            value={metricValue(metric)}
          />
        ))}
      </dl>
    </div>
  );
}

function suppliedMetric(provider: WearableDailyProvider, metricIdentifier: string): WearableDailyMetric | undefined {
  return provider.metrics.find((metric) => metric.metricIdentifier === metricIdentifier);
}

function googleHealthCards(provider: WearableDailyProvider) {
  const providerLabel = formatWearableProviderLabel(provider.provider, "summary");
  const catalogIds = new Set(
    GOOGLE_HEALTH_DASHBOARD_GROUPS.flatMap((group) => group.metrics.map((metric) => metric.metricIdentifier)),
  );
  const extras = provider.metrics.filter((metric) => !catalogIds.has(metric.metricIdentifier));
  const cardKey = provider.connectionId !== "" ? provider.connectionId : provider.provider;
  return [
    <div key={cardKey} className="rounded-md border border-border bg-card p-4">
      <p className="text-sm font-normal text-textPrimary">{providerLabel}</p>
      {GOOGLE_HEALTH_DASHBOARD_GROUPS.map((group) => {
        const metrics = group.metrics.map((definition) => {
          const actual = suppliedMetric(provider, definition.metricIdentifier);
          return {
            metricIdentifier: definition.metricIdentifier,
            displayLabel: actual?.displayLabel || definition.displayLabel,
            value: actual?.value ?? null,
            unit:
              actual?.value !== null && actual?.value !== undefined
                ? actual.unit ?? definition.unit
                : definition.unit,
            schedule: actual?.schedule ?? null,
          };
        });
        if (group.title === "Vitals") metrics.push(...extras);
        return (
          <div key={`${cardKey}-${group.title}`} className="mt-3">
            <p className="text-xs font-medium text-textPrimary">{group.title}</p>
            <dl className="mt-1 grid grid-cols-1 gap-x-4 md:grid-cols-2">
              {metrics.map((metric, index) => (
                <MetricRow
                  key={`${cardKey}-${group.title}-${metric.metricIdentifier}-${index}`}
                  label={metric.displayLabel}
                  value={metricValue(metric)}
                />
              ))}
            </dl>
          </div>
        );
      })}
    </div>,
  ];
}

function providerCards(provider: WearableDailyProvider, index: number) {
  const metrics = provider.metrics.filter((metric) => metric.value !== null || metric.schedule !== null);
  if (metrics.length === 0) return null;
  const cardKey = provider.connectionId !== "" ? provider.connectionId : `${provider.provider}-${index}`;
  return (
    <SummaryCard
      key={cardKey}
      cardKey={cardKey}
      title={formatWearableProviderLabel(provider.provider, "summary")}
      metrics={metrics}
    />
  );
}

export function WearableSummaryCards({ summary }: { summary: WearableSummary }) {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
      {summary.providers.flatMap((provider, index) =>
        provider.provider === "GOOGLE_HEALTH"
          ? googleHealthCards(provider)
          : [providerCards(provider, index)].filter(Boolean),
      )}
    </div>
  );
}
