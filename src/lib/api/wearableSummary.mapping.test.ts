import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WearableSummaryCards } from "@/components/dashboard/WearableSummaryCards";
import { paths } from "@/config/endpoints";
import {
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
            measurementTimestamp: "2026-12-03T17:00:00.000Z",
            provider: "GOOGLE_HEALTH",
          },
          {
            metricIdentifier: "EMPTY",
            displayLabel: "Ignored",
            value: null,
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

  it("keeps only metrics the response supplies, grouped by provider", () => {
    const summary = parseWearableSummaryPayload(payload);
    expect(summary.date).toBe("2026-12-03");
    expect(summary.timeZone).toBe("Asia/Kolkata");
    expect(summary.providers.map((provider) => provider.provider)).toEqual([
      "GOOGLE_HEALTH",
      "GARMIN",
      "OURA",
    ]);
    expect(summary.providers[0]?.metrics).toEqual([
      {
        metricIdentifier: "STEPS",
        displayLabel: "Steps",
        value: "5,122",
        unit: "count",
      },
    ]);
    expect(hasWearableSummaryData(summary)).toBe(true);

    const html = renderToStaticMarkup(createElement(WearableSummaryCards, { summary }));
    expect(html).toContain("Google Health");
    expect(html).toContain("Garmin");
    expect(html).toContain("Steps");
    expect(html).toContain("5,122 count");
    expect(html).toContain("Resting Heart Rate");
    expect(html).toContain("48 bpm");
    expect(html).not.toContain("Oura");
    expect(html).not.toContain("Ignored");
    expect(html).not.toContain(">NA<");
  });

  it("treats a date with no measurements as empty", () => {
    const summary = parseWearableSummaryPayload({
      success: true,
      data: { date: "2026-12-03", timeZone: "Asia/Kolkata", providers: [] },
    });
    expect(hasWearableSummaryData(summary)).toBe(false);
  });
});
