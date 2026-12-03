import { paths } from "@/config/endpoints";
import { adaptBackendSuccess } from "@/lib/api/adaptBackendSuccess";
import { apiRequest } from "@/lib/apiClient";

const WEARABLE_SUMMARY_TIMEOUT_MS = 240_000;

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function readString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function readNullableString(value: unknown): string | null {
  const text = readString(value);
  return text === "" ? null : text;
}

function formatSuppliedValue(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Number.isInteger(value)
      ? value.toLocaleString("en-US")
      : value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  if (typeof value === "string" && value.trim() !== "") return value.trim();
  return null;
}

export type WearableDailyMetric = {
  metricIdentifier: string;
  displayLabel: string;
  value: string;
  unit: string | null;
};

export type WearableDailyProvider = {
  connectionId: string;
  provider: string;
  metrics: WearableDailyMetric[];
};

export type WearableSummary = {
  date: string;
  timeZone: string;
  providers: WearableDailyProvider[];
};

function unwrapSummary(payload: unknown): Record<string, unknown> {
  let current: unknown = adaptBackendSuccess(payload);
  for (let depth = 0; depth < 4; depth += 1) {
    const record = asRecord(current);
    if (!record) return {};
    if ("providers" in record || "date" in record) return record;
    if (record.data !== undefined && record.data !== null) {
      current = record.data;
      continue;
    }
    return record;
  }
  return asRecord(current) ?? {};
}

function parseMetric(raw: unknown): WearableDailyMetric | null {
  const record = asRecord(raw);
  if (!record) return null;
  const metricIdentifier = readString(record.metricIdentifier);
  const displayLabel = readString(record.displayLabel) || metricIdentifier;
  const value = formatSuppliedValue(record.value);
  if (displayLabel === "" || value === null) return null;
  return {
    metricIdentifier,
    displayLabel,
    value,
    unit: readNullableString(record.unit),
  };
}

function parseProvider(raw: unknown): WearableDailyProvider | null {
  const record = asRecord(raw);
  if (!record) return null;
  const provider = readString(record.provider);
  const connectionId = readString(record.connectionId);
  if (provider === "" && connectionId === "") return null;
  const metrics = Array.isArray(record.metrics)
    ? record.metrics
        .map((metric) => parseMetric(metric))
        .filter((metric): metric is WearableDailyMetric => metric !== null)
    : [];
  return { connectionId, provider, metrics };
}

export function parseWearableSummaryPayload(payload: unknown): WearableSummary {
  const record = unwrapSummary(payload);
  const providers = Array.isArray(record.providers)
    ? record.providers
        .map(parseProvider)
        .filter((provider): provider is WearableDailyProvider => provider !== null)
    : [];
  return {
    date: readString(record.date),
    timeZone: readString(record.timeZone),
    providers,
  };
}

export function hasWearableSummaryData(
  summary: WearableSummary | null | undefined,
): boolean {
  return summary?.providers.some((provider) => provider.metrics.length > 0) === true;
}

export async function fetchWearableSummary(params: {
  entityId: string;
  athleteId: string;
  date: string;
  timeZone: string;
}): Promise<WearableSummary> {
  const raw = await apiRequest(
    paths.entities.athleteWearableSummary(params.entityId, params.athleteId, {
      date: params.date,
      timeZone: params.timeZone,
    }),
    {
      method: "GET",
      cache: "no-store",
      timeoutMs: WEARABLE_SUMMARY_TIMEOUT_MS,
    },
  );
  return parseWearableSummaryPayload(raw);
}
