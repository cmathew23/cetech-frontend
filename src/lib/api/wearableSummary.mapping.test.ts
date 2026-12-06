import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WearableSummaryCards } from "@/components/dashboard/WearableSummaryCards";
import { WearableSummarySection } from "@/components/dashboard/WearableSummarySection";
import { paths } from "@/config/endpoints";
import {
  GOOGLE_HEALTH_DASHBOARD_GROUPS,
  hasWearableSummaryData,
  parseWearableSummaryPayload,
} from "@/lib/api/wearableSummary";

const CATALOG_SOURCE_AUTHORITY = {
  HEART_RATE: "GH",
  RESTING_HEART_RATE: "GH",
  HRV_RMSSD: "GH",
  HRV_SDNN: "GH",
  BLOOD_PRESSURE: "GH",
  BODY_WEIGHT_KG: "GH",
  BODY_FAT_PERCENT: "GH",
  BLOOD_GLUCOSE: "GH",
  TOTAL_CALORIES_KCAL: "OW",
  BASAL_CALORIES_KCAL: "OW",
  RESPIRATORY_RATE: "GH",
  SPO2: "GH",
  BODY_TEMPERATURE_C: "GH",
  STEPS: "OW",
  DISTANCE_METERS: "OW",
  RUNNING_DISTANCE_METERS: "GH",
  ACTIVITY_MINUTES: "OW",
  ACTIVE_CALORIES_KCAL: "OW",
  SEDENTARY_MINUTES: "GH",
  INTENSITY_LIGHT_MINUTES: "GH",
  INTENSITY_MODERATE_MINUTES: "GH",
  INTENSITY_VIGOROUS_MINUTES: "GH",
  HEART_RATE_ZONE_1_MINUTES: "GH",
  HEART_RATE_ZONE_2_MINUTES: "GH",
  HEART_RATE_ZONE_3_MINUTES: "GH",
  FLOORS_CLIMBED: "GH",
  ELEVATION_GAIN_METERS: "GH",
  VO2_MAX: "GH",
  CARDIO_LOAD: "GH",
  READINESS_SCORE_EXTERNAL: "GH",
  EXERCISE_DAYS: "GH",
  ENERGY_MINUTES: "GH",
  SLEEP_DURATION_MINUTES: "OW",
  MAIN_SLEEP_DURATION_MINUTES: "OW",
  MAIN_SLEEP_SCHEDULE: "OW",
  REM_SLEEP_MINUTES: "OW",
  DEEP_SLEEP_MINUTES: "OW",
  SLEEP_EFFICIENCY_PERCENT: "OW",
  SLEEP_SCORE_EXTERNAL: "GH",
} as const;

function dashboardRows() {
  return GOOGLE_HEALTH_DASHBOARD_GROUPS.flatMap((group) =>
    group.metrics.map((metric) => ({ group: group.title, ...metric })),
  );
}

function renderedMetricLabels(html: string): string[] {
  return [...html.matchAll(/<dt[^>]*>([^<]+)<\/dt>/g)].map((match) => match[1] ?? "");
}

const payload = {
  success: true,
  data: {
    date: "2026-12-03",
    timeZone: "Asia/Kolkata",
    providers: [
      {
        connectionId: "google-1",
        provider: "GOOGLE_HEALTH",
        metrics: [
          {
            metricIdentifier: "STEPS",
            displayLabel: "Steps",
            value: 5122,
            unit: "count",
            sourceAuthority: "GH",
            measurementTimestamp: "2026-12-03T17:00:00.000Z",
            provider: "GOOGLE_HEALTH",
          },
          {
            metricIdentifier: "FLOORS_CLIMBED",
            displayLabel: "Floors Climbed",
            value: 0,
            unit: "count",
            sourceAuthority: null,
          },
          {
            metricIdentifier: "ACTIVITY_MINUTES",
            displayLabel: "Active Minutes",
            value: 83,
            unit: "minutes",
            sourceAuthority: "OW",
          },
          {
            metricIdentifier: "DISTANCE_METERS",
            displayLabel: "Distance",
            value: 5540,
            unit: "m",
          },
          {
            metricIdentifier: "HEART_RATE",
            displayLabel: "Heart Rate",
            value: 72,
            unit: "bpm",
            sourceAuthority: "OW",
          },
          {
            metricIdentifier: "SKIN_TEMPERATURE_DEVIATION",
            displayLabel: "Skin Temperature Variation",
            value: 0.2,
            unit: "C",
          },
          {
            metricIdentifier: "NUTRITION",
            displayLabel: "Nutrition",
            value: 400,
            unit: "kcal",
          },
          {
            metricIdentifier: "MEALS",
            displayLabel: "Meals",
            value: 3,
            unit: "count",
          },
        ],
      },
      {
        connectionId: "garmin-1",
        provider: "GARMIN",
        metrics: [
          {
            metricIdentifier: "RESTING_HEART_RATE",
            displayLabel: "Resting Heart Rate",
            value: 48,
            unit: "bpm",
          },
        ],
      },
      {
        connectionId: "empty-1",
        provider: "OURA",
        metrics: [],
      },
    ],
  },
};

describe("daily wearable summary", () => {
  it("requests one calendar date in the browser timezone", () => {
    expect(
      paths.entities.athleteWearableSummary("entity 1", "athlete 1", {
        date: "2026-12-03",
        timeZone: "Asia/Kolkata",
      }),
    ).toBe(
      "/entities/entity%201/athletes/athlete%201/wearables/summary?date=2026-12-03&timeZone=Asia%2FKolkata",
    );
  });

  it("shows every Google Health metric, keeps zeroes, and leaves unavailable values blank", () => {
    const summary = parseWearableSummaryPayload(payload);
    expect(summary.date).toBe("2026-12-03");
    expect(summary.timeZone).toBe("Asia/Kolkata");
    expect(summary.providers.map((provider) => provider.provider)).toEqual([
      "GOOGLE_HEALTH",
      "GARMIN",
      "OURA",
    ]);
    expect(summary.providers[0]?.metrics.map((metric) => metric.metricIdentifier)).toEqual([
      "STEPS",
      "FLOORS_CLIMBED",
      "ACTIVITY_MINUTES",
      "DISTANCE_METERS",
      "HEART_RATE",
    ]);
    expect(summary.providers[0]?.metrics[1]).toMatchObject({ value: "0", unit: "count" });
    expect(hasWearableSummaryData(summary)).toBe(true);

    const html = renderToStaticMarkup(createElement(WearableSummaryCards, { summary }));
    for (const group of ["Heart", "Metabolic", "Respiratory", "Temperature", "Fitness", "Sleep", "Vitals"]) {
      expect(html).toContain(group);
    }
    expect(html).toContain("Google Health");
    expect(html).toContain("Garmin");
    expect(html).toContain(">Steps (GH)</dt>");
    expect(html).not.toContain(">Steps (OW)</dt>");
    expect(html).toContain(">Heart Rate (OW)</dt>");
    expect(html).not.toContain(">Heart Rate (GH)</dt>");
    expect(html).toContain(">Active Minutes (OW)</dt>");
    expect(html).toContain(">Floors Climbed (GH)</dt>");
    expect(html).toContain(">Distance (OW)</dt>");
    const sampleAuthority: Record<string, "GH" | "OW" | null> = {
      HEART_RATE: "OW",
      STEPS: "GH",
      FLOORS_CLIMBED: null,
      ACTIVITY_MINUTES: "OW",
      DISTANCE_METERS: null,
    };
    const googleLabels = renderedMetricLabels(html).filter((label) => label.endsWith(" (GH)") || label.endsWith(" (OW)"));
    expect(googleLabels).toHaveLength(44);
    for (const row of dashboardRows()) {
      const selected = sampleAuthority[row.metricIdentifier];
      const authority = selected ?? row.sourceAuthority;
      const label = `${row.displayLabel} (${authority})`;
      expect(googleLabels.filter((rendered) => rendered === label).length).toBeGreaterThan(0);
      expect(html).toContain(`>${label}</dt>`);
    }
    expect(html).toContain("5,122 count");
    expect(html).toContain("5.54 km");
    expect(html).toContain("0 count");
    expect(html).toContain("lg:grid-cols-3");
    expect(html).toContain("items-start");
    expect(html).toContain("Total Calories");
    expect(html).toContain("Basal Calories");
    expect(html).toContain("Blood Glucose");
    expect(html).toContain("Heart Rate");
    expect(html).toContain("—");
    for (const label of [
      "Cardio Load (GH)",
      "Daily Readiness (GH)",
      "Exercise Days (GH)",
      "Sleep Score (GH)",
      "Energy Minutes (GH)",
      "Blood Pressure (GH)",
    ]) {
      expect(html).toContain(
        `${label}</dt><dd class="shrink-0 whitespace-nowrap text-right text-xs font-medium text-textPrimary">—</dd>`,
      );
    }
    expect(html).toContain("Resting Heart Rate");
    expect(html).toContain("48 bpm");
    expect(html).not.toContain("Oura");
    expect(html).not.toContain("Skin Temperature Variation");
    expect(html).not.toContain("Nutrition");
    expect(html).not.toContain("Meals");
    expect(html).not.toContain(">NA<");
    const section = renderToStaticMarkup(
      createElement(WearableSummarySection, { entityId: "entity-1", athleteId: "athlete-1" }),
    );
    expect(section).toContain("GH — Google Health | OW — Open Wearables");
    expect(section).toContain("Last refreshed:");
    const identifiers = (title: string) =>
      GOOGLE_HEALTH_DASHBOARD_GROUPS.find((group) => group.title === title)?.metrics.map(
        (metric) => metric.metricIdentifier,
      ) ?? [];
    expect(identifiers("Fitness")).toEqual(
      expect.arrayContaining([
        "ACTIVE_CALORIES_KCAL",
        "HEART_RATE_ZONE_1_MINUTES",
        "HEART_RATE_ZONE_2_MINUTES",
        "HEART_RATE_ZONE_3_MINUTES",
      ]),
    );
    expect(identifiers("Heart")).not.toEqual(
      expect.arrayContaining(["HEART_RATE_ZONE_1_MINUTES"]),
    );
    expect(identifiers("Metabolic")).toEqual(
      expect.arrayContaining(["BLOOD_GLUCOSE", "TOTAL_CALORIES_KCAL", "BASAL_CALORIES_KCAL"]),
    );
    expect(identifiers("Metabolic")).not.toEqual(
      expect.arrayContaining(["ACTIVE_CALORIES_KCAL"]),
    );
    expect(identifiers("Vitals")).toEqual([
      "RESPIRATORY_RATE",
      "SPO2",
      "RESTING_HEART_RATE",
      "HRV_RMSSD",
      "HRV_SDNN",
    ]);
  });

  it("labels every dashboard row when Google Health has no measurements", () => {
    const rows = dashboardRows();
    const unique = new Map(rows.map((row) => [row.metricIdentifier, row.sourceAuthority]));
    expect(rows).toHaveLength(44);
    expect(unique.size).toBe(39);
    expect(Object.keys(CATALOG_SOURCE_AUTHORITY)).toHaveLength(39);
    for (const [metricIdentifier, sourceAuthority] of unique) {
      expect(sourceAuthority).toBe(CATALOG_SOURCE_AUTHORITY[metricIdentifier as keyof typeof CATALOG_SOURCE_AUTHORITY]);
    }
    for (const metricIdentifier of ["BLOOD_PRESSURE", "CARDIO_LOAD", "EXERCISE_DAYS", "ENERGY_MINUTES"]) {
      expect(unique.get(metricIdentifier)).toBe("GH");
    }

    const summary = parseWearableSummaryPayload({
      success: true,
      data: {
        date: "2026-12-03",
        timeZone: "Asia/Kolkata",
        providers: [{ connectionId: "google-1", provider: "GOOGLE_HEALTH", metrics: [] }],
      },
    });
    const html = renderToStaticMarkup(createElement(WearableSummaryCards, { summary }));
    const labels = renderedMetricLabels(html);
    expect(labels).toEqual(rows.map((row) => `${row.displayLabel} (${row.sourceAuthority})`));
    for (const row of rows) {
      const label = `${row.displayLabel} (${row.sourceAuthority})`;
      const valueClass = row.group === "Vitals"
        ? "mt-1 whitespace-nowrap text-sm font-medium text-textPrimary"
        : "shrink-0 whitespace-nowrap text-right text-xs font-medium text-textPrimary";
      expect(html).toContain(`${label}</dt><dd class="${valueClass}">—</dd>`);
    }
  });

  it("treats a date with no measurements as empty", () => {
    const summary = parseWearableSummaryPayload({
      success: true,
      data: { date: "2026-12-03", timeZone: "Asia/Kolkata", providers: [] },
    });
    expect(hasWearableSummaryData(summary)).toBe(false);
  });
});
