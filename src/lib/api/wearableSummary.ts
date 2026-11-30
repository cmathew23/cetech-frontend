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

function readFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function readNonNegInt(value: unknown): number | null {
  const parsed = readFiniteNumber(value);
  if (parsed === null || parsed < 0) return null;
  return Math.floor(parsed);
}

function readBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
  }
  return null;
}

function toDisplayLabel(rawKey: string): string {
  return rawKey
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export type WearableMetricValue =
  | {
      kind: "number";
      label: string;
      value: number;
      unit?: string | null;
      trend?: number | null;
    }
  | {
      kind: "string";
      label: string;
      value: string;
      unit?: string | null;
      trend?: number | null;
    }
  | {
      kind: "boolean";
      label: string;
      value: boolean;
      unit?: string | null;
      trend?: number | null;
    };

export type WearableMetricGroup = {
  key: string;
  title: string;
  sampleCount: number | null;
  status: string | null;
  latestAt: string | null;
  metrics: WearableMetricValue[];
  hasData: boolean;
  source: Record<string, unknown>;
};

export type WearableSummary = {
  athleteId: string;
  startDate: string;
  endDate: string;
  providerName: string | null;
  connectionStatus: string | null;
  syncStatus: string | null;
  latestSyncAt: string | null;
  hasData: boolean;
  groups: {
    connectionSync: WearableMetricGroup;
    recoveryReadiness: WearableMetricGroup;
    activityTrainingLoad: WearableMetricGroup;
    cardiovascularFitness: WearableMetricGroup;
    workoutPerformance: WearableMetricGroup;
    movementQuality: WearableMetricGroup;
    bodyHealthMetrics: WearableMetricGroup;
    metadataProviderData: WearableMetricGroup;
  };
};

const GROUP_SPECS = [
  {
    key: "connectionSync",
    title: "Connection / Sync Status",
    aliases: [
      "connectionSync",
      "connection",
      "sync",
      "connectionStatus",
      "syncStatus",
      "connectionAndSync",
    ],
  },
  {
    key: "recoveryReadiness",
    title: "Recovery & Readiness",
    aliases: ["recoveryReadiness", "recovery", "readiness"],
  },
  {
    key: "activityTrainingLoad",
    title: "Activity & Training Load",
    aliases: ["activityTrainingLoad", "activity", "trainingLoad", "activityLoad"],
  },
  {
    key: "cardiovascularFitness",
    title: "Cardiovascular Fitness",
    aliases: ["cardiovascularFitness", "cardiovascular", "fitness", "cardio"],
  },
  {
    key: "workoutPerformance",
    title: "Workout Performance",
    aliases: ["workoutPerformance", "workout", "performance"],
  },
  {
    key: "movementQuality",
    title: "Movement Quality",
    aliases: ["movementQuality", "movement", "mobility"],
  },
  {
    key: "bodyHealthMetrics",
    title: "Body & Health Metrics",
    aliases: ["bodyHealthMetrics", "bodyHealth", "body", "healthMetrics", "health"],
  },
  {
    key: "metadataProviderData",
    title: "Metadata / Provider Data",
    aliases: [
      "metadataProviderData",
      "metadataArtifacts",
      "metadata",
      "providerData",
      "provider",
      "providerMetadata",
    ],
  },
] as const;

type GroupSpec = (typeof GROUP_SPECS)[number];
type GroupKey = GroupSpec["key"];

function looksLikeWearableSummaryRecord(record: Record<string, unknown>): boolean {
  return (
    "groups" in record ||
    "wearables" in record ||
    "startDate" in record ||
    "endDate" in record ||
    "providerName" in record ||
    "athleteId" in record
  );
}

function unwrapWearableSummaryPayload(payload: unknown): Record<string, unknown> {
  let current: unknown = adaptBackendSuccess(payload);

  for (let depth = 0; depth < 5; depth += 1) {
    const record = asRecord(current);
    if (!record) return {};
    if (looksLikeWearableSummaryRecord(record)) return record;

    const nested = record.data ?? record.summary ?? record.wearableSummary ?? record.wearables;
    if (nested !== undefined && nested !== null) {
      current = nested;
      continue;
    }
    return record;
  }

  return asRecord(current) ?? {};
}

function isMetricEnvelope(value: unknown): value is Record<string, unknown> {
  const record = asRecord(value);
  if (!record) return false;
  return (
    "noData" in record ||
    "latest" in record ||
    "average" in record ||
    "sum" in record ||
    "trend" in record ||
    "unit" in record
  );
}

function readPrimaryMetricValue(envelope: Record<string, unknown>): unknown {
  if (envelope.noData === true) return null;
  for (const key of ["latest", "average", "sum"] as const) {
    const value = envelope[key];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return null;
}

function parseNestedMetricValues(metricsRecord: Record<string, unknown>): WearableMetricValue[] {
  const metrics: WearableMetricValue[] = [];

  for (const [rawKey, rawValue] of Object.entries(metricsRecord)) {
    if (!isMetricEnvelope(rawValue)) continue;
    const primary = readPrimaryMetricValue(rawValue);
    if (primary === null || primary === undefined || primary === "") continue;

    const unit = readNullableString(rawValue.unit);
    const trend = readFiniteNumber(rawValue.trend);
    if (typeof primary === "number" && Number.isFinite(primary)) {
      metrics.push({ kind: "number", label: toDisplayLabel(rawKey), value: primary, unit, trend });
      continue;
    }
    if (typeof primary === "string" && primary.trim() !== "") {
      metrics.push({
        kind: "string",
        label: toDisplayLabel(rawKey),
        value: primary.trim(),
        unit,
        trend,
      });
      continue;
    }
    if (typeof primary === "boolean") {
      metrics.push({ kind: "boolean", label: toDisplayLabel(rawKey), value: primary, unit, trend });
    }
  }

  return metrics;
}

function sumNestedSampleCount(metricsRecord: Record<string, unknown> | null): number | null {
  if (!metricsRecord) return null;
  let total = 0;
  let sawSampleCount = false;
  for (const value of Object.values(metricsRecord)) {
    const envelope = asRecord(value);
    if (!envelope) continue;
    const sampleCount = readNonNegInt(envelope.sampleCount);
    if (sampleCount === null) continue;
    total += sampleCount;
    sawSampleCount = true;
  }
  return sawSampleCount ? total : null;
}

function parseMetricValues(raw: Record<string, unknown>): WearableMetricValue[] {
  const metrics: WearableMetricValue[] = [];

  for (const [rawKey, rawValue] of Object.entries(raw)) {
    if (
      rawKey === "sampleCount" ||
      rawKey === "count" ||
      rawKey === "status" ||
      rawKey === "syncStatus" ||
      rawKey === "connectionStatus" ||
      rawKey === "latestAt" ||
      rawKey === "latestSyncAt" ||
      rawKey === "recordedAt" ||
      rawKey === "timestamp" ||
      rawKey === "meta" ||
      rawKey === "metadata" ||
      rawKey === "providerData" ||
      rawKey === "noData" ||
      rawKey === "periodStart" ||
      rawKey === "periodEnd" ||
      rawKey === "startDate" ||
      rawKey === "endDate"
    ) {
      continue;
    }

    if (Array.isArray(rawValue)) continue;

    if (typeof rawValue === "string") {
      const text = rawValue.trim();
      if (text !== "") {
        metrics.push({ kind: "string", label: toDisplayLabel(rawKey), value: text });
      }
      continue;
    }

    if (typeof rawValue === "number" && Number.isFinite(rawValue)) {
      metrics.push({ kind: "number", label: toDisplayLabel(rawKey), value: rawValue });
      continue;
    }

    if (typeof rawValue === "boolean") {
      metrics.push({ kind: "boolean", label: toDisplayLabel(rawKey), value: rawValue });
      continue;
    }
  }

  return metrics.slice(0, 8);
}

function parseMetricGroup(spec: GroupSpec, raw: unknown): WearableMetricGroup {
  const row = asRecord(raw) ?? {};
  const nestedMetrics = asRecord(row.metrics);
  const status =
    readNullableString(row.status) ??
    readNullableString(row.syncStatus) ??
    readNullableString(row.connectionStatus);
  const latestAt =
    readNullableString(row.latestAt) ??
    readNullableString(row.latestSyncAt) ??
    readNullableString(row.lastSyncAt) ??
    readNullableString(row.recordedAt) ??
    readNullableString(row.timestamp);
  const sampleCount =
    readNonNegInt(row.sampleCount) ??
    readNonNegInt(row.count) ??
    readNonNegInt(row.totalCount) ??
    sumNestedSampleCount(nestedMetrics);
  const metrics = nestedMetrics ? parseNestedMetricValues(nestedMetrics) : parseMetricValues(row);

  return {
    key: spec.key,
    title: spec.title,
    sampleCount,
    status,
    latestAt,
    metrics,
    hasData:
      readBoolean(row.noData) === true
        ? false
        : metrics.length > 0 ||
          sampleCount !== null ||
          status !== null ||
          latestAt !== null,
    source: row,
  };
}

function resolveGroupSource(
  spec: GroupSpec,
  groupsRecord: Record<string, unknown>,
  topLevelRecord: Record<string, unknown>,
): unknown {
  for (const alias of spec.aliases) {
    if (alias in groupsRecord) return groupsRecord[alias];
  }
  for (const alias of spec.aliases) {
    if (alias in topLevelRecord) return topLevelRecord[alias];
  }
  return null;
}

function readPeriodBound(
  groups: Record<GroupKey, WearableMetricGroup>,
  field: "periodStart" | "periodEnd",
): string {
  for (const group of Object.values(groups)) {
    const value = readString(group.source[field]);
    if (value !== "") return value;
  }
  return "";
}

function buildConnectionGroupSource(
  groupsRecord: Record<string, unknown>,
  record: Record<string, unknown>,
): Record<string, unknown> | null {
  const connection =
    asRecord(groupsRecord.connection) ??
    asRecord(groupsRecord.connectionSync) ??
    asRecord(record.connection) ??
    asRecord(record.connectionSync);
  const sync = asRecord(groupsRecord.syncStatus) ?? asRecord(record.syncStatus);
  if (!connection && !sync) return null;

  const latestRun = sync ? asRecord(sync.latestSyncRun) : null;
  const availability = connection ? asRecord(connection.dataAvailability) : null;
  const lastSyncAt =
    readNullableString(connection?.lastSyncAt) ??
    readNullableString(sync?.lastSuccessTime) ??
    readNullableString(latestRun?.completedAt) ??
    readNullableString(latestRun?.startedAt);
  const sampleCount = readNonNegInt(availability?.metricSampleCount);

  return {
    ...(connection ?? {}),
    ...(lastSyncAt ? { lastSyncAt } : {}),
    ...(sampleCount !== null ? { sampleCount } : {}),
    latestSyncStatus: readNullableString(latestRun?.status),
  };
}

export function parseWearableSummaryPayload(payload: unknown): WearableSummary {
  const record = unwrapWearableSummaryPayload(payload);
  const groupsRecord =
    asRecord(record.groups) ??
    asRecord(record.summaryGroups) ??
    asRecord(record.sections) ??
    {};
  const connectionSource = buildConnectionGroupSource(groupsRecord, record);
  const connection = asRecord(connectionSource);
  const sync = asRecord(groupsRecord.syncStatus) ?? asRecord(record.syncStatus);
  const latestRun = sync ? asRecord(sync.latestSyncRun) : null;

  const parsedGroups = GROUP_SPECS.reduce<Record<GroupKey, WearableMetricGroup>>(
    (acc, spec) => {
      const source =
        spec.key === "connectionSync"
          ? connectionSource ?? resolveGroupSource(spec, groupsRecord, record)
          : resolveGroupSource(spec, groupsRecord, record);
      acc[spec.key] = parseMetricGroup(spec, source);
      return acc;
    },
    {} as Record<GroupKey, WearableMetricGroup>,
  );

  const hasData =
    parsedGroups.connectionSync.hasData ||
    parsedGroups.recoveryReadiness.hasData ||
    parsedGroups.activityTrainingLoad.hasData ||
    parsedGroups.cardiovascularFitness.hasData ||
    parsedGroups.workoutPerformance.hasData ||
    parsedGroups.movementQuality.hasData ||
    parsedGroups.bodyHealthMetrics.hasData ||
    parsedGroups.metadataProviderData.hasData;

  return {
    athleteId: readString(record.athleteId),
    startDate: readString(record.startDate) || readPeriodBound(parsedGroups, "periodStart"),
    endDate: readString(record.endDate) || readPeriodBound(parsedGroups, "periodEnd"),
    providerName:
      readNullableString(record.providerName) ??
      readNullableString(record.provider) ??
      readNullableString(record.wearableProvider) ??
      readNullableString(connection?.provider),
    connectionStatus:
      readNullableString(record.connectionStatus) ?? readNullableString(connection?.status),
    syncStatus:
      readNullableString(record.syncStatus) ?? readNullableString(latestRun?.status),
    latestSyncAt:
      readNullableString(record.latestSyncAt) ??
      readNullableString(record.lastSyncAt) ??
      readNullableString(connection?.lastSyncAt) ??
      readNullableString(sync?.lastSuccessTime) ??
      readNullableString(latestRun?.completedAt) ??
      readNullableString(latestRun?.startedAt),
    hasData,
    groups: parsedGroups,
  };
}

export async function fetchWearableSummary(params: {
  entityId: string;
  athleteId: string;
  startDate: string;
  endDate: string;
}): Promise<WearableSummary> {
  const raw = await apiRequest(
    paths.entities.athleteWearableSummary(params.entityId, params.athleteId, {
      startDate: params.startDate,
      endDate: params.endDate,
    }),
    {
      method: "GET",
      cache: "no-store",
      timeoutMs: WEARABLE_SUMMARY_TIMEOUT_MS,
    },
  );

  return parseWearableSummaryPayload(raw);
}

export function hasWearableSummaryData(
  summary: WearableSummary | null | undefined,
): boolean {
  return summary?.hasData === true;
}

export function formatWearableMetricValue(value: WearableMetricValue): string {
  if (value.kind === "boolean") return value.value ? "Yes" : "No";
  if (value.kind === "number") {
    return Number.isInteger(value.value)
      ? value.value.toLocaleString("en-US")
      : value.value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  return value.value;
}

export function readWearableSummaryStatus(summary: WearableSummary): string | null {
  return (
    summary.connectionStatus ??
    summary.syncStatus ??
    summary.groups.connectionSync.status ??
    null
  );
}

export function readWearableSummaryProvider(summary: WearableSummary): string | null {
  return summary.providerName ?? summary.groups.metadataProviderData.status ?? null;
}

export function readWearableSummaryConnected(summary: WearableSummary): boolean | null {
  return (
    readBoolean(summary.connectionStatus) ??
    readBoolean(summary.groups.connectionSync.status) ??
    null
  );
}
