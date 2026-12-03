import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const { apiRequestMock } = vi.hoisted(() => ({
  apiRequestMock: vi.fn(),
}));

vi.mock("@/lib/apiClient", () => ({
  apiRequest: apiRequestMock,
}));

import {
  fetchWearableProviders,
  isSafeWearableAuthorizationUrl,
  openWearableAuthorizationInNewTab,
} from "@/lib/api/wearableConnections";

describe("wearable connect navigation helpers", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("accepts https authorization URLs only", () => {
    expect(isSafeWearableAuthorizationUrl("https://oauth.example/connect")).toBe(
      true,
    );
    expect(isSafeWearableAuthorizationUrl("http://localhost:3000/oauth")).toBe(
      true,
    );
    expect(isSafeWearableAuthorizationUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeWearableAuthorizationUrl("")).toBe(false);
  });

  it("opens safe authorization URLs in a new tab", () => {
    const openMock = vi.fn(() => ({ closed: false }));
    vi.stubGlobal("window", { open: openMock });

    const url = "https://provider.example/oauth/start";
    expect(openWearableAuthorizationInNewTab(url)).toBe(true);
    expect(openMock).toHaveBeenCalledWith(url, "_blank", "noopener,noreferrer");
  });

  it("does not open unsafe URLs", () => {
    const openMock = vi.fn();
    vi.stubGlobal("window", { open: openMock });

    expect(openWearableAuthorizationInNewTab("javascript:void(0)")).toBe(false);
    expect(openMock).not.toHaveBeenCalled();
  });
});

describe("wearable provider discovery parsing", () => {
  beforeEach(() => {
    apiRequestMock.mockReset();
  });

  it("keeps cloud OAuth and mobile SDK providers separate for the v0.11 list", async () => {
    apiRequestMock.mockResolvedValue({
      success: true,
      data: [
        {
          provider: "google_health",
          name: "Google Health",
          has_cloud_api: true,
          is_enabled: true,
          connectSupported: true,
          connectionMode: "CLOUD_OAUTH",
        },
        {
          provider: "health_connect",
          name: "Health Connect",
          has_cloud_api: false,
          is_enabled: true,
          connectSupported: false,
          connectionMode: "MOBILE_SDK_REQUIRED",
          disabledReason: "Mobile app / SDK integration required",
        },
        {
          provider: "google",
          name: "Google",
          has_cloud_api: true,
          is_enabled: true,
          connectSupported: true,
          connectionMode: "CLOUD_OAUTH",
        },
        {
          provider: "fitbit",
          name: "Fitbit",
          has_cloud_api: true,
          is_enabled: false,
          connectSupported: true,
          connectionMode: "CLOUD_OAUTH",
        },
        {
          provider: "sensorbio",
          name: "Sensor Bio",
          has_cloud_api: true,
          is_enabled: true,
          connectSupported: true,
          connectionMode: "CLOUD_OAUTH",
        },
        {
          provider: "withings",
          name: "Withings",
          has_cloud_api: true,
          is_enabled: true,
          credentials_configured: false,
          connectSupported: true,
          connectionMode: "CLOUD_OAUTH",
        },
      ],
    });

    const providers = await fetchWearableProviders("entity-1", "athlete-1");

    expect(providers.map((provider) => [provider.provider, provider.name, provider.connectSupported])).toEqual([
      ["google_health", "Google Health", true],
      ["health_connect", "Health Connect", false],
      ["google", "Health Connect", false],
      ["fitbit", "Fitbit", false],
      ["sensorbio", "Sensor Bio", true],
      ["withings", "Withings", false],
    ]);
    expect(providers.find((provider) => provider.provider === "health_connect")?.connectionMode).toBe(
      "MOBILE_SDK_REQUIRED",
    );
    expect(providers.find((provider) => provider.provider === "fitbit")?.connectionMode).toBe(
      "CLOUD_OAUTH",
    );
  });
});
