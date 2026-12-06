"use client";

import { formatDateTime } from "@/lib/dateTime";
import {
  formatWearableMetricLabel,
  GOOGLE_HEALTH_DASHBOARD_GROUPS,
  type WearableDailyMetric,
  type WearableDailyProvider,
  type WearableSourceAuthority,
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
            label={formatWearableMetricLabel(metric.displayLabel, metric.sourceAuthority)}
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

function formatGoogleHealthDistance(metric: WearableDailyMetric): string | null {
  if (metric.metricIdentifier !== "DISTANCE_METERS" && metric.metricIdentifier !== "RUNNING_DISTANCE_METERS") {
    return null;
  }
  if (metric.value === null) return null;
  const numeric = Number(metric.value.replace(/,/g, ""));
  if (!Number.isFinite(numeric)) return null;
  const unit = (metric.unit ?? "m").trim().toLowerCase();
  const kilometres = unit === "km" ? numeric : numeric / 1000;
  return `${kilometres.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} km`;
}

function googleHealthMetricValue(metric: WearableDailyMetric): string {
  return formatGoogleHealthDistance(metric) ?? metricValue(metric);
}

function GoogleHealthMetricRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-xs font-medium text-textSecondary">{label}</dt>
      <dd className="shrink-0 whitespace-nowrap text-right text-xs font-medium text-textPrimary">{value}</dd>
    </div>
  );
}

function googleHealthCards(provider: WearableDailyProvider) {
  const providerLabel = formatWearableProviderLabel(provider.provider, "summary");
  const catalogIds = new Set(
    GOOGLE_HEALTH_DASHBOARD_GROUPS.flatMap((group) => group.metrics.map((metric) => metric.metricIdentifier)),
  );
  const extras = provider.metrics.filter((metric) => !catalogIds.has(metric.metricIdentifier));
  const cardKey = provider.connectionId !== "" ? provider.connectionId : provider.provider;
  return [
    <div key={cardKey} className="col-span-full w-full">
      <p className="text-sm font-medium text-textPrimary">{providerLabel}</p>
      <div className="mt-3 grid w-full grid-cols-1 items-start gap-3 md:grid-cols-2 lg:grid-cols-3">
        {GOOGLE_HEALTH_DASHBOARD_GROUPS.map((group) => {
          const metrics: Array<{
            metricIdentifier: string;
            displayLabel: string;
            sourceAuthority: WearableSourceAuthority | null;
            value: string | null;
            unit: string | null;
            schedule: WearableDailyMetric["schedule"];
          }> = group.metrics.map((definition) => {
            const actual = suppliedMetric(provider, definition.metricIdentifier);
            return {
              metricIdentifier: definition.metricIdentifier,
              displayLabel: actual?.displayLabel || definition.displayLabel,
              sourceAuthority: actual?.sourceAuthority ?? definition.sourceAuthority,
              value: actual?.value ?? null,
              unit:
                actual?.value !== null && actual?.value !== undefined
                  ? actual.unit ?? definition.unit
                  : definition.unit,
              schedule: actual?.schedule ?? null,
            };
          });
          if (group.title === "Vitals") metrics.push(...extras);
          const wide = group.title === "Vitals";
          return (
            <div
              key={`${cardKey}-${group.title}`}
              className={`rounded-md border border-border bg-card p-4 ${wide ? "md:col-span-2 lg:col-span-3" : ""}`}
            >
              <p className="border-b border-border pb-2 text-sm font-medium text-textPrimary">{group.title}</p>
              <dl className={wide ? "mt-3 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4" : "mt-3 space-y-2"}>
                {metrics.map((metric, index) =>
                  wide ? (
                    <div key={`${cardKey}-${group.title}-${metric.metricIdentifier}-${index}`}>
                      <dt className="text-xs font-medium text-textSecondary">
                        {formatWearableMetricLabel(metric.displayLabel, metric.sourceAuthority)}
                      </dt>
                      <dd className="mt-1 whitespace-nowrap text-sm font-medium text-textPrimary">
                        {googleHealthMetricValue(metric)}
                      </dd>
                    </div>
                  ) : (
                    <GoogleHealthMetricRow
                      key={`${cardKey}-${group.title}-${metric.metricIdentifier}-${index}`}
                      label={formatWearableMetricLabel(metric.displayLabel, metric.sourceAuthority)}
                      value={googleHealthMetricValue(metric)}
                    />
                  ),
                )}
              </dl>
            </div>
          );
        })}
      </div>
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
