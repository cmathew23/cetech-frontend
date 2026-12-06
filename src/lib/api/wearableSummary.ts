import { paths } from "@/config/endpoints";
import { adaptBackendSuccess } from "@/lib/api/adaptBackendSuccess";
import { apiRequest } from "@/lib/apiClient";

const WEARABLE_SUMMARY_TIMEOUT_MS = 240_000;
/** Above the backend's 120-second Google Health synchronization timeout. */
export const GOOGLE_HEALTH_REFRESH_TIMEOUT_MS = 180_000;
const GOOGLE_HEALTH_REFRESH_STORAGE_PREFIX = "cetech.googleHealth.manualRefresh";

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

export type WearableSourceAuthority = "GH" | "OW";

export type WearableDailyMetric = {
  metricIdentifier: string;
  displayLabel: string;
  value: string | null;
  unit: string | null;
  schedule: { startTime: string | null; endTime: string | null } | null;
  sourceAuthority: WearableSourceAuthority | null;
};

export function formatWearableMetricLabel(
  displayLabel: string,
  sourceAuthority: unknown,
): string {
  const authority = readString(sourceAuthority).toUpperCase();
  if (authority !== "GH" && authority !== "OW") return displayLabel;
  const suffix = ` (${authority})`;
  return displayLabel.endsWith(suffix) ? displayLabel : `${displayLabel}${suffix}`;
}

type GoogleHealthDashboardMetric = {
  metricIdentifier: string;
  displayLabel: string;
  unit: string | null;
};

export const GOOGLE_HEALTH_DASHBOARD_GROUPS: ReadonlyArray<{
  title: string;
  metrics: readonly GoogleHealthDashboardMetric[];
}> = [
  {
    title: "Heart",
    metrics: [
      { metricIdentifier: "HEART_RATE", displayLabel: "Heart Rate", unit: "bpm" },
      { metricIdentifier: "RESTING_HEART_RATE", displayLabel: "Resting Heart Rate", unit: "bpm" },
      { metricIdentifier: "HRV_RMSSD", displayLabel: "HRV RMSSD", unit: "ms" },
      { metricIdentifier: "HRV_SDNN", displayLabel: "HRV SDNN", unit: "ms" },
      { metricIdentifier: "BLOOD_PRESSURE", displayLabel: "Blood Pressure", unit: "mmHg" },
    ],
  },
  {
    title: "Metabolic",
    metrics: [
      { metricIdentifier: "BODY_WEIGHT_KG", displayLabel: "Body Weight", unit: "kg" },
      { metricIdentifier: "BODY_FAT_PERCENT", displayLabel: "Body Fat Percentage", unit: "percent" },
      { metricIdentifier: "BLOOD_GLUCOSE", displayLabel: "Blood Glucose", unit: "mg/dL" },
      { metricIdentifier: "TOTAL_CALORIES_KCAL", displayLabel: "Total Calories", unit: "kcal" },
      { metricIdentifier: "BASAL_CALORIES_KCAL", displayLabel: "Basal Calories", unit: "kcal" },
    ],
  },
  {
    title: "Respiratory",
    metrics: [
      { metricIdentifier: "RESPIRATORY_RATE", displayLabel: "Breathing Rate", unit: "breaths/min" },
      { metricIdentifier: "SPO2", displayLabel: "Blood Oxygen", unit: "percent" },
    ],
  },
  {
    title: "Temperature",
    metrics: [
      { metricIdentifier: "BODY_TEMPERATURE_C", displayLabel: "Body Temperature", unit: "C" },
    ],
  },
  {
    title: "Fitness",
    metrics: [
      { metricIdentifier: "STEPS", displayLabel: "Steps", unit: "count" },
      { metricIdentifier: "DISTANCE_METERS", displayLabel: "Distance", unit: "m" },
      { metricIdentifier: "RUNNING_DISTANCE_METERS", displayLabel: "Running Distance", unit: "m" },
      { metricIdentifier: "ACTIVITY_MINUTES", displayLabel: "Active Minutes", unit: "minutes" },
      { metricIdentifier: "ACTIVE_CALORIES_KCAL", displayLabel: "Energy Burned", unit: "kcal" },
      { metricIdentifier: "HEART_RATE_ZONE_1_MINUTES", displayLabel: "Active Zone Minutes - Fat Burn", unit: "minutes" },
      { metricIdentifier: "HEART_RATE_ZONE_2_MINUTES", displayLabel: "Active Zone Minutes - Cardio", unit: "minutes" },
      { metricIdentifier: "HEART_RATE_ZONE_3_MINUTES", displayLabel: "Active Zone Minutes - Peak", unit: "minutes" },
      { metricIdentifier: "SEDENTARY_MINUTES", displayLabel: "Sedentary Time", unit: "minutes" },
      { metricIdentifier: "INTENSITY_LIGHT_MINUTES", displayLabel: "Light Activity Time", unit: "minutes" },
      { metricIdentifier: "INTENSITY_MODERATE_MINUTES", displayLabel: "Moderate Activity Time", unit: "minutes" },
      { metricIdentifier: "INTENSITY_VIGOROUS_MINUTES", displayLabel: "Vigorous Activity Time", unit: "minutes" },
      { metricIdentifier: "FLOORS_CLIMBED", displayLabel: "Floors Climbed", unit: "count" },
      { metricIdentifier: "ELEVATION_GAIN_METERS", displayLabel: "Elevation Gain", unit: "m" },
      { metricIdentifier: "VO2_MAX", displayLabel: "VO2 Max", unit: "ml/kg/min" },
      { metricIdentifier: "CARDIO_LOAD", displayLabel: "Cardio Load", unit: "score" },
      { metricIdentifier: "READINESS_SCORE_EXTERNAL", displayLabel: "Daily Readiness", unit: "score" },
      { metricIdentifier: "EXERCISE_DAYS", displayLabel: "Exercise Days", unit: "days" },
      { metricIdentifier: "ENERGY_MINUTES", displayLabel: "Energy Minutes", unit: "minutes" },
    ],
  },
  {
    title: "Sleep",
    metrics: [
      { metricIdentifier: "SLEEP_DURATION_MINUTES", displayLabel: "Total Sleep Duration", unit: "minutes" },
      { metricIdentifier: "MAIN_SLEEP_DURATION_MINUTES", displayLabel: "Main Sleep Duration", unit: "minutes" },
      { metricIdentifier: "MAIN_SLEEP_SCHEDULE", displayLabel: "Main Sleep Schedule", unit: null },
      { metricIdentifier: "REM_SLEEP_MINUTES", displayLabel: "REM Sleep", unit: "minutes" },
      { metricIdentifier: "DEEP_SLEEP_MINUTES", displayLabel: "Deep Sleep", unit: "minutes" },
      { metricIdentifier: "SLEEP_EFFICIENCY_PERCENT", displayLabel: "Sleep Efficiency", unit: "percent" },
      { metricIdentifier: "SLEEP_SCORE_EXTERNAL", displayLabel: "Sleep Score", unit: "score" },
    ],
  },
  {
    title: "Vitals",
    metrics: [
      { metricIdentifier: "RESPIRATORY_RATE", displayLabel: "Breathing Rate", unit: "breaths/min" },
      { metricIdentifier: "SPO2", displayLabel: "Blood Oxygen", unit: "percent" },
      { metricIdentifier: "RESTING_HEART_RATE", displayLabel: "Resting Heart Rate", unit: "bpm" },
      { metricIdentifier: "HRV_RMSSD", displayLabel: "HRV RMSSD", unit: "ms" },
      { metricIdentifier: "HRV_SDNN", displayLabel: "HRV SDNN", unit: "ms" },
    ],
  },
];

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

function parseSchedule(
  value: unknown,
): { startTime: string | null; endTime: string | null } | null {
  const record = asRecord(value);
  if (!record) return null;
  const startTime = readNullableString(record.startTime);
  const endTime = readNullableString(record.endTime);
  if (startTime === null && endTime === null) return null;
  return { startTime, endTime };
}

function isExcludedGoogleHealthMetric(metricIdentifier: string, displayLabel: string): boolean {
  const id = metricIdentifier.toUpperCase();
  const label = displayLabel.toLowerCase();
  if (
    id.includes("SKIN_TEMPERATURE_VARIATION") ||
    id.includes("SKIN_TEMPERATURE_DEVIATION") ||
    label.includes("skin temperature variation")
  ) {
    return true;
  }
  if (id.includes("NUTRITION") || label.includes("nutrition")) return true;
  if (id === "MEAL" || id === "MEALS" || label === "meal" || label === "meals" || label.includes(" meal")) {
    return true;
  }
  return false;
}

function readSourceAuthority(value: unknown): WearableSourceAuthority | null {
  const authority = readString(value).toUpperCase();
  return authority === "GH" || authority === "OW" ? authority : null;
}

function parseMetric(raw: unknown): WearableDailyMetric | null {
  const record = asRecord(raw);
  if (!record) return null;
  const metricIdentifier = readString(record.metricIdentifier);
  const displayLabel = readString(record.displayLabel) || metricIdentifier;
  if (displayLabel === "") return null;
  return {
    metricIdentifier,
    displayLabel,
    value: formatSuppliedValue(record.value),
    unit: readNullableString(record.unit),
    schedule: parseSchedule(record.schedule),
    sourceAuthority: readSourceAuthority(record.sourceAuthority),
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
        .filter(
          (metric) =>
            provider !== "GOOGLE_HEALTH" ||
            !isExcludedGoogleHealthMetric(metric.metricIdentifier, metric.displayLabel),
        )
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
  return (
    summary?.providers.some((provider) => {
      if (provider.provider === "GOOGLE_HEALTH") return true;
      return provider.metrics.some((metric) => metric.value !== null || metric.schedule !== null);
    }) === true
  );
}

export type GoogleHealthRefreshResult = {
  summary: WearableSummary | null;
  completedAt: string | null;
  matchesSelectedDate: boolean;
};

function readIsoTimestamp(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  const text = readString(value);
  if (text === "" || Number.isNaN(Date.parse(text))) return null;
  return text;
}

function readManualRefreshCompletedAt(summaryRecord: Record<string, unknown>): string | null {
  const syncStatus = asRecord(summaryRecord.syncStatus);
  if (!syncStatus) return null;
  const latestSyncRun = asRecord(syncStatus.latestSyncRun);
  if (latestSyncRun && readString(latestSyncRun.status).toUpperCase() === "SUCCESS") {
    const completedAt = readIsoTimestamp(latestSyncRun.completedAt);
    if (completedAt) return completedAt;
  }
  return readIsoTimestamp(syncStatus.lastSuccessTime);
}

export function parseGoogleHealthRefreshPayload(
  payload: unknown,
  selectedDate: string,
): GoogleHealthRefreshResult {
  const record = asRecord(adaptBackendSuccess(payload)) ?? {};
  const summaryRecord = asRecord(record.wearableSummary);
  const summary = summaryRecord ? parseWearableSummaryPayload(summaryRecord) : null;
  const matchesSelectedDate = summary?.date === selectedDate;
  if (!summaryRecord || !matchesSelectedDate) {
    return { summary: null, completedAt: null, matchesSelectedDate: false };
  }
  return {
    summary,
    completedAt: readManualRefreshCompletedAt(summaryRecord),
    matchesSelectedDate: true,
  };
}

export function googleHealthRefreshStorageKey(athleteId: string, date: string): string {
  return `${GOOGLE_HEALTH_REFRESH_STORAGE_PREFIX}:${athleteId.trim()}:GOOGLE_HEALTH:${date}`;
}

export function readStoredGoogleHealthRefresh(athleteId: string, date: string): string | null {
  if (typeof window === "undefined" || athleteId.trim() === "" || date.trim() === "") return null;
  try {
    return readIsoTimestamp(window.localStorage.getItem(googleHealthRefreshStorageKey(athleteId, date)));
  } catch {
    return null;
  }
}

export function storeGoogleHealthRefresh(athleteId: string, date: string, completedAt: string): void {
  const timestamp = readIsoTimestamp(completedAt);
  if (!timestamp || typeof window === "undefined" || athleteId.trim() === "" || date.trim() === "") return;
  window.localStorage.setItem(googleHealthRefreshStorageKey(athleteId, date), timestamp);
}

export function formatManualRefreshTimestamp(value: string, timeZone?: string): string | null {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const zone = timeZone && timeZone.trim() !== "" ? timeZone : undefined;
  const datePart = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: zone,
  }).format(date);
  const timePart = new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: zone,
  }).format(date);
  const zoneName = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    timeZone: zone,
    timeZoneName: "short",
  })
    .formatToParts(date)
    .find((part) => part.type === "timeZoneName")?.value;
  return `${datePart}, ${timePart}${zoneName ? ` ${zoneName}` : ""}`;
}

export async function refreshGoogleHealthConnection(params: {
  entityId: string;
  athleteId: string;
  connectionId: string;
  date: string;
  timeZone: string;
}): Promise<GoogleHealthRefreshResult> {
  const raw = await apiRequest(
    paths.entities.athleteWearableConnectionIngest(
      params.entityId,
      params.athleteId,
      params.connectionId,
    ),
    {
      method: "POST",
      cache: "no-store",
      timeoutMs: GOOGLE_HEALTH_REFRESH_TIMEOUT_MS,
      body: JSON.stringify({
        startDate: params.date,
        endDate: params.date,
        timeZone: params.timeZone,
      }),
    },
  );
  return parseGoogleHealthRefreshPayload(raw, params.date);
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
