import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  buildWearableMetricRows,
  WearableSummaryCards,
} from "@/components/dashboard/WearableSummaryCards";
import {
  parseWearableSummaryPayload,
  type WearableMetricGroup,
  type WearableMetricValue,
} from "@/lib/api/wearableSummary";
import { formatDateOnly } from "@/lib/dateTime";

const PERIOD_START = "2026-11-01T00:00:00.000Z";
const PERIOD_END = "2026-11-07T23:59:59.000Z";
const LAST_SYNC_AT = "2026-11-07T18:30:00.000Z";

const METRIC_ROWS = [
  ["recoveryReadiness", "Sleep Duration", "sleepDuration", "minutes"],
  ["recoveryReadiness", "Sleep Efficiency", "sleepEfficiency", "percent"],
  ["recoveryReadiness", "HRV RMSSD", "hrvRmssd", "ms"],
  ["recoveryReadiness", "HRV SDNN", "hrvSdnn", "ms"],
  ["recoveryReadiness", "Resting Heart Rate", "restingHeartRate", "bpm"],
  ["recoveryReadiness", "SpO2", "spo2", "percent"],
  ["recoveryReadiness", "Respiratory Rate", "respiratoryRate", "breaths/min"],
  ["recoveryReadiness", "Recovery Score", "recoveryScore", "score"],
  ["recoveryReadiness", "Readiness Score", "readinessScore", "score"],
  ["recoveryReadiness", "Stress Score", "stressScore", "score"],
  ["recoveryReadiness", "Body Battery", "bodyBattery", "score"],
  ["activityTrainingLoad", "Steps", "steps", "count"],
  ["activityTrainingLoad", "Active Calories", "activeCalories", "kcal"],
  ["activityTrainingLoad", "Total Calories", "totalCalories", "kcal"],
  ["activityTrainingLoad", "Active Minutes", "activeMinutes", "minutes"],
  ["activityTrainingLoad", "Sedentary Minutes", "sedentaryMinutes", "minutes"],
  ["activityTrainingLoad", "Light Intensity Minutes", "intensityLightMinutes", "minutes"],
  ["activityTrainingLoad", "Moderate Intensity Minutes", "intensityModerateMinutes", "minutes"],
  ["activityTrainingLoad", "Vigorous Intensity Minutes", "intensityVigorousMinutes", "minutes"],
  ["activityTrainingLoad", "Distance", "distance", "m"],
  ["activityTrainingLoad", "Elevation Gain", "elevation", "m"],
  ["activityTrainingLoad", "Floors Climbed", "floorsClimbed", "count"],
  ["activityTrainingLoad", "Average MET", "averageMet", "met"],
  ["activityTrainingLoad", "Physical Effort", "physicalEffort", "score"],
  ["cardiovascularFitness", "VO2 Max", "vo2Max", "ml/kg/min"],
  ["cardiovascularFitness", "Average Heart Rate", "heartRateAverage", "bpm"],
  ["cardiovascularFitness", "Maximum Heart Rate", "heartRateMax", "bpm"],
  ["cardiovascularFitness", "Minimum Heart Rate", "heartRateMin", "bpm"],
  ["cardiovascularFitness", "Latest Heart Rate", "heartRateLatest", "bpm"],
  ["cardiovascularFitness", "Fitness Age", "fitnessAge", "years"],
  ["workoutPerformance", "Workout Duration", "workoutDuration", "minutes"],
  ["workoutPerformance", "Distance", "distance", "m"],
  ["workoutPerformance", "Pace", "pace", "sec/km"],
  ["workoutPerformance", "Speed", "speed", "m/s"],
  ["workoutPerformance", "Power", "power", "W"],
  ["workoutPerformance", "Cadence", "cadence", "rpm"],
  ["workoutPerformance", "Elevation Gain", "elevationGain", "m"],
  ["workoutPerformance", "Workout Effort Score", "workoutEffortScore", "score"],
  ["movementQuality", "Walking Step Length", "walkingStepLength", "m"],
  ["movementQuality", "Walking Speed", "walkingSpeed", "m/s"],
  ["movementQuality", "Double Support %", "walkingDoubleSupportPercentage", "percent"],
  ["movementQuality", "Walking Asymmetry %", "walkingAsymmetryPercentage", "percent"],
  ["movementQuality", "Walking Steadiness", "walkingSteadiness", "score"],
  ["movementQuality", "Stair Ascent Speed", "stairAscentSpeed", "m/s"],
  ["movementQuality", "Stair Descent Speed", "stairDescentSpeed", "m/s"],
  ["movementQuality", "Running Vertical Oscillation", "runningVerticalOscillation", "cm"],
  ["movementQuality", "Running Ground Contact Time", "runningGroundContactTime", "ms"],
  ["movementQuality", "Running Stride Length", "runningStrideLength", "m"],
  ["movementQuality", "Swimming Stroke Count", "swimmingStrokeCount", "count"],
  ["bodyHealthMetrics", "Weight", "weight", "kg"],
  ["bodyHealthMetrics", "BMI", "bmi", "kg/m2"],
  ["bodyHealthMetrics", "Body Fat %", "bodyFatPercent", "percent"],
  ["bodyHealthMetrics", "Body Fat Mass", "bodyFatMass", "kg"],
  ["bodyHealthMetrics", "Muscle Mass", "muscleMass", "kg"],
  ["bodyHealthMetrics", "Skeletal Muscle Mass", "skeletalMuscleMass", "kg"],
  ["bodyHealthMetrics", "Waist Circumference", "waistCircumference", "cm"],
  ["bodyHealthMetrics", "Body Temperature", "bodyTemperature", "C"],
  ["bodyHealthMetrics", "Skin Temperature", "skinTemperature", "C"],
  ["bodyHealthMetrics", "Blood Pressure Systolic", "bloodPressureSystolic", "mmHg"],
  ["bodyHealthMetrics", "Blood Pressure Diastolic", "bloodPressureDiastolic", "mmHg"],
  ["bodyHealthMetrics", "Blood Glucose", "bloodGlucose", "mg/dL"],
  ["bodyHealthMetrics", "Hydration", "hydration", "ml"],
] as const;

const GROUP_RESPONSE_KEYS = {
  recoveryReadiness: "recoveryReadiness",
  activityTrainingLoad: "activityTrainingLoad",
  cardiovascularFitness: "cardiovascularFitness",
  workoutPerformance: "workoutPerformance",
  movementQuality: "movementQuality",
  bodyHealthMetrics: "bodyHealth",
} as const;

function metricEnvelope(latest: number, unit: string, overrides: Record<string, unknown> = {}) {
  return {
    latest,
    average: latest - 0.5,
    trend: 1,
    min: latest - 1,
    max: latest + 1,
    sum: latest * 2,
    unit,
    sampleCount: 2,
    periodStart: PERIOD_START,
    periodEnd: PERIOD_END,
    noData: false,
    ...overrides,
  };
}

function contractPayload() {
  const groups: Record<string, { metrics: Record<string, ReturnType<typeof metricEnvelope>> }> = {};

  METRIC_ROWS.forEach((row, index) => {
    const responseKey = GROUP_RESPONSE_KEYS[row[0]];
    const group = groups[responseKey] ?? {
      metrics: {},
    };
    group.metrics[row[2]] = metricEnvelope(101 + index, row[3]);
    groups[responseKey] = group;
  });

  const withPeriod = Object.fromEntries(
    Object.entries(groups).map(([key, group]) => [
      key,
      {
        noData: false,
        periodStart: PERIOD_START,
        periodEnd: PERIOD_END,
        metrics: group.metrics,
      },
    ]),
  );

  return {
    connection: {
      status: "CONNECTED",
      provider: "garmin",
      hasOpenWearablesUserId: true,
      lastSyncAt: LAST_SYNC_AT,
      dataAvailability: {
        hasMetricSamples: true,
        hasMetadataArtifacts: true,
        hasSyncRuns: true,
        metricSampleCount: 124,
        metadataArtifactCount: 4,
      },
    },
    syncStatus: {
      latestSyncRun: {
        id: "sync-1",
        status: "SUCCESS",
        syncType: "INCREMENTAL",
        startedAt: "2026-11-07T18:00:00.000Z",
        completedAt: LAST_SYNC_AT,
        recordsFetched: 10,
        recordsInserted: 8,
        recordsSkipped: 2,
        errorMessage: null,
      },
      successfulSyncCount: 3,
      failedSyncCount: 0,
      lastSuccessTime: LAST_SYNC_AT,
      lastFailureTime: null,
    },
    ...withPeriod,
    metadataArtifacts: {
      noData: false,
      periodStart: PERIOD_START,
      periodEnd: PERIOD_END,
      totalCount: 4,
      countBySourceType: { garmin: 3, apple: 1 },
      recentExamples: [
        { id: "artifact-1", sourceType: "garmin" },
        { id: "artifact-2", sourceType: "apple" },
      ],
    },
  };
}

function parsedSummary() {
  return parseWearableSummaryPayload({
    success: true,
    message: "Wearable summary fetched successfully",
    data: contractPayload(),
  });
}

describe("wearable summary contract mapping", () => {
  it("maps all 62 frontend metric rows from nested group.metrics", () => {
    expect(METRIC_ROWS).toHaveLength(62);

    const summary = parsedSummary();
    const results = METRIC_ROWS.map((row, index) => {
      const group = summary.groups[row[0]];
      const rendered = buildWearableMetricRows(group).find((item) => item.label === row[1]);
      const expected = (101 + index).toLocaleString("en-US");
      return {
        label: row[1],
        key: row[2],
        value: rendered?.value ?? "NA",
        pass: rendered?.value === expected,
      };
    });

    expect(results.filter((result) => !result.pass)).toEqual([]);
    expect(results).toHaveLength(62);
  });

  it("keeps unit, trend, and noData on the nested metric while rendering latest", () => {
    const summary = parsedSummary();
    const sleep = summary.groups.recoveryReadiness.metrics.find(
      (item) => item.label === "Sleep Duration",
    ) as WearableMetricValue | undefined;
    const envelope = summary.groups.recoveryReadiness.source.metrics as {
      sleepDuration: { unit: string; trend: number; noData: boolean; latest: number };
    };

    expect(sleep).toMatchObject({ kind: "number", value: 101, unit: "minutes", trend: 1 });
    expect(envelope.sleepDuration).toMatchObject({
      latest: 101,
      unit: "minutes",
      trend: 1,
      noData: false,
    });

    const noDataPayload = contractPayload();
    noDataPayload.recoveryReadiness.metrics.sleepDuration = metricEnvelope(101, "minutes", {
      latest: null,
      average: null,
      sum: null,
      min: null,
      max: null,
      trend: null,
      unit: null,
      sampleCount: 0,
      noData: true,
    });
    const noDataSummary = parseWearableSummaryPayload({ success: true, data: noDataPayload });
    const sleepRow = buildWearableMetricRows(noDataSummary.groups.recoveryReadiness).find(
      (item) => item.label === "Sleep Duration",
    );
    const heartRow = buildWearableMetricRows(noDataSummary.groups.recoveryReadiness).find(
      (item) => item.label === "Resting Heart Rate",
    );
    expect(sleepRow?.value).toBe("NA");
    expect(heartRow?.value).toBe("105");
  });

  it("uses average, then sum, then min/max when latest is empty", () => {
    const payload = contractPayload();
    payload.recoveryReadiness.metrics.hrvRmssd = metricEnvelope(0, "ms", {
      latest: null,
      average: 44,
    });
    payload.recoveryReadiness.metrics.hrvSdnn = metricEnvelope(0, "ms", {
      latest: null,
      average: null,
      sum: 80,
    });
    payload.recoveryReadiness.metrics.restingHeartRate = metricEnvelope(0, "bpm", {
      latest: null,
      average: null,
      sum: null,
      min: 50,
      max: 70,
    });

    const summary = parseWearableSummaryPayload({ success: true, data: payload });
    const rows = buildWearableMetricRows(summary.groups.recoveryReadiness);
    expect(rows.find((row) => row.label === "HRV RMSSD")?.value).toBe("44");
    expect(rows.find((row) => row.label === "HRV SDNN")?.value).toBe("80");
    expect(rows.find((row) => row.label === "Resting Heart Rate")?.value).toBe("50 / 70");
  });

  it("maps connection, provider, sync, metadata, and period fields that the response contains", () => {
    const summary = parsedSummary();

    expect(summary.athleteId).toBe("");
    expect(summary.startDate).toBe(PERIOD_START);
    expect(summary.endDate).toBe(PERIOD_END);
    expect(summary.providerName).toBe("garmin");
    expect(summary.connectionStatus).toBe("CONNECTED");
    expect(summary.syncStatus).toBe("SUCCESS");
    expect(summary.latestSyncAt).toBe(LAST_SYNC_AT);
    expect(summary.hasData).toBe(true);

    const connection = buildWearableMetricRows(summary.groups.connectionSync);
    expect(connection).toEqual([
      { label: "Wearable Status", value: "CONNECTED" },
      { label: "Provider", value: "Garmin" },
      { label: "Last Sync", value: expect.any(String) },
      { label: "Open Wearables User Linked", value: "Yes" },
      { label: "Latest Sync Status", value: "SUCCESS" },
    ]);
    expect(connection[2]?.value).not.toBe("NA");

    const metadata = buildWearableMetricRows(summary.groups.metadataProviderData);
    expect(metadata).toEqual([
      { label: "Metadata Artifacts", value: "4" },
      { label: "Source Types", value: "garmin: 3, apple: 1" },
      { label: "Recent Provider Records", value: "2" },
    ]);
  });

  it("falls back to the latest successful sync time when connection.lastSyncAt is absent", () => {
    const payload = contractPayload();
    payload.connection.lastSyncAt = null as unknown as string;
    payload.syncStatus.lastSuccessTime = "2026-11-06T09:00:00.000Z";
    payload.syncStatus.latestSyncRun.completedAt = "2026-11-06T09:00:00.000Z";

    const summary = parseWearableSummaryPayload({ success: true, data: payload });
    expect(summary.latestSyncAt).toBe("2026-11-06T09:00:00.000Z");
    const lastSync = buildWearableMetricRows(summary.groups.connectionSync).find(
      (row) => row.label === "Last Sync",
    );
    expect(lastSync?.value).not.toBe("NA");
  });

  it("renders dashboard metric values instead of NA", () => {
    const summary = parsedSummary();
    const html = renderToStaticMarkup(
      createElement(WearableSummaryCards, { summary, viewerContext: "HEAD_COACH" }),
    );

    const metricGroups: WearableMetricGroup[] = [
      summary.groups.recoveryReadiness,
      summary.groups.activityTrainingLoad,
      summary.groups.cardiovascularFitness,
      summary.groups.workoutPerformance,
      summary.groups.movementQuality,
      summary.groups.bodyHealthMetrics,
    ];
    const rows = metricGroups.flatMap((group) => buildWearableMetricRows(group));
    expect(rows).toHaveLength(62);
    for (const row of rows) {
      expect(row.value).not.toBe("NA");
      expect(html).toContain(row.label);
      expect(html).toContain(`>${row.value}<`);
    }
    expect(html).not.toContain(">NA<");
    expect(html).toContain("Garmin");
    expect(html).toContain("CONNECTED");
    expect(html).toContain(formatDateOnly(summary.startDate));
    expect(html).toContain(formatDateOnly(summary.endDate));
  });

  it("keeps the 62 metric rows when the summary provider is a v0.11 identity", () => {
    const providers = [
      ["GOOGLE_HEALTH", "Google Health"],
      ["HEALTH_CONNECT", "Health Connect"],
      ["GOOGLE_FIT", "Google Fit"],
      ["FITBIT", "Fitbit"],
      ["SENSORBIO", "SensorBio"],
      ["WITHINGS", "Withings"],
      ["APPLE_HEALTH", "Apple Health"],
    ] as const;

    for (const [provider, label] of providers) {
      const payload = contractPayload();
      payload.connection.provider = provider;
      const summary = parseWearableSummaryPayload({ success: true, data: payload });
      const rows = [
        summary.groups.recoveryReadiness,
        summary.groups.activityTrainingLoad,
        summary.groups.cardiovascularFitness,
        summary.groups.workoutPerformance,
        summary.groups.movementQuality,
        summary.groups.bodyHealthMetrics,
      ].flatMap((group) => buildWearableMetricRows(group));

      expect(rows).toHaveLength(62);
      expect(rows.map((row) => row.label)).toEqual(METRIC_ROWS.map((row) => row[1]));
      expect(summary.providerName).toBe(provider);
      expect(
        buildWearableMetricRows(summary.groups.connectionSync).find(
          (row) => row.label === "Provider",
        )?.value,
      ).toBe(label);
    }
  });
});
