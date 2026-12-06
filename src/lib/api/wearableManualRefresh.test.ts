import { describe, expect, it, vi } from "vitest";
import { paths } from "@/config/endpoints";
import {
  formatManualRefreshTimestamp,
  googleHealthRefreshStorageKey,
  GOOGLE_HEALTH_REFRESH_TIMEOUT_MS,
  parseGoogleHealthRefreshPayload,
  readStoredGoogleHealthRefresh,
  refreshGoogleHealthConnection,
  storeGoogleHealthRefresh,
} from "@/lib/api/wearableSummary";

const { apiRequestMock } = vi.hoisted(() => ({
  apiRequestMock: vi.fn(),
}));

vi.mock("@/lib/apiClient", () => ({
  apiRequest: apiRequestMock,
}));

const summary = {
  date: "2026-12-06",
  timeZone: "Asia/Calcutta",
  providers: [
    {
      connectionId: "google-1",
      provider: "GOOGLE_HEALTH",
      metrics: [
        {
          metricIdentifier: "STEPS",
          displayLabel: "Steps",
          value: 7731,
          unit: "count",
        },
      ],
    },
  ],
  syncStatus: {
    latestSyncRun: {
      status: "SUCCESS",
      completedAt: "2026-12-06T09:35:00.000Z",
    },
    lastSuccessTime: "2026-12-06T09:35:00.000Z",
  },
};

describe("manual Google Health refresh", () => {
  it("requests ingestion for the selected date without resolution or timeseries types", async () => {
    apiRequestMock.mockReset();
    apiRequestMock.mockResolvedValue({ success: true, data: { wearableSummary: summary } });

    const result = await refreshGoogleHealthConnection({
      entityId: "entity 1",
      athleteId: "athlete 1",
      connectionId: "google 1",
      date: "2026-12-06",
      timeZone: "Asia/Calcutta",
    });

    expect(paths.entities.athleteWearableConnectionIngest("entity 1", "athlete 1", "google 1")).toBe(
      "/entities/entity%201/athletes/athlete%201/wearables/connections/google%201/ingest",
    );
    expect(apiRequestMock).toHaveBeenCalledWith(
      "/entities/entity%201/athletes/athlete%201/wearables/connections/google%201/ingest",
      {
        method: "POST",
        cache: "no-store",
        timeoutMs: GOOGLE_HEALTH_REFRESH_TIMEOUT_MS,
        body: JSON.stringify({
          startDate: "2026-12-06",
          endDate: "2026-12-06",
          timeZone: "Asia/Calcutta",
        }),
      },
    );
    expect(GOOGLE_HEALTH_REFRESH_TIMEOUT_MS).toBeGreaterThan(120_000);
    expect(result.matchesSelectedDate).toBe(true);
    expect(result.summary?.providers[0]?.metrics[0]).toMatchObject({ value: "7,731", unit: "count" });
    expect(result.completedAt).toBe("2026-12-06T09:35:00.000Z");
  });

  it("does not apply a summary for a different date or invent a missing timestamp", () => {
    const mismatched = parseGoogleHealthRefreshPayload(
      { wearableSummary: { ...summary, date: "2026-12-05" } },
      "2026-12-06",
    );
    expect(mismatched).toEqual({ summary: null, completedAt: null, matchesSelectedDate: false });

    const withoutTimestamp = parseGoogleHealthRefreshPayload(
      {
        wearableSummary: {
          ...summary,
          syncStatus: { latestSyncRun: { status: "SUCCESS", completedAt: null }, lastSuccessTime: null },
        },
      },
      "2026-12-06",
    );
    expect(withoutTimestamp.matchesSelectedDate).toBe(true);
    expect(withoutTimestamp.summary?.date).toBe("2026-12-06");
    expect(withoutTimestamp.completedAt).toBeNull();
  });

  it("stores the backend timestamp for the athlete, provider and selected date", () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => {
          storage.set(key, value);
        },
      },
    });

    const key = googleHealthRefreshStorageKey("athlete-1", "2026-12-06");
    expect(key).toBe("cetech.googleHealth.manualRefresh:athlete-1:GOOGLE_HEALTH:2026-12-06");
    storeGoogleHealthRefresh("athlete-1", "2026-12-06", "2026-12-06T09:35:00.000Z");
    storeGoogleHealthRefresh("athlete-1", "2026-12-06", "not-a-timestamp");
    expect(readStoredGoogleHealthRefresh("athlete-1", "2026-12-06")).toBe("2026-12-06T09:35:00.000Z");
    expect(readStoredGoogleHealthRefresh("athlete-1", "2026-12-05")).toBeNull();

    const formatted = formatManualRefreshTimestamp("2026-12-06T09:35:00.000Z", "Asia/Kolkata");
    expect(formatted).toContain("06 Dec 2026");
    expect(formatted).toContain("03:05 PM");
    vi.unstubAllGlobals();
  });
});
