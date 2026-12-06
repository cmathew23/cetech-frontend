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
    ]);
    expect(summary.providers[0]?.metrics[1]).toMatchObject({ value: "0", unit: "count" });
    expect(hasWearableSummaryData(summary)).toBe(true);

    const html = renderToStaticMarkup(createElement(WearableSummaryCards, { summary }));
    for (const group of ["Heart", "Metabolic", "Respiratory", "Temperature", "Fitness", "Sleep", "Vitals"]) {
      expect(html).toContain(group);
    }
    expect(html).toContain("Google Health");
    expect(html).toContain("Garmin");
    expect(html).toContain("Steps (GH)");
    expect(html).toContain("Active Minutes (OW)");
    expect(html).not.toContain("Heart Rate (GH)");
    expect(html).not.toContain("Heart Rate (OW)");
    expect(html).not.toContain("Floors Climbed (GH)");
    expect(html).not.toContain("Floors Climbed (OW)");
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
      "Cardio Load",
      "Daily Readiness",
      "Exercise Days",
      "Sleep Score",
      "Energy Minutes",
      "Blood Pressure",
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

  it("treats a date with no measurements as empty", () => {
    const summary = parseWearableSummaryPayload({
      success: true,
      data: { date: "2026-12-03", timeZone: "Asia/Kolkata", providers: [] },
    });
    expect(hasWearableSummaryData(summary)).toBe(false);
  });
});
