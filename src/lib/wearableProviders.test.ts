import { describe, expect, it } from "vitest";
import {
  OPEN_WEARABLES_PROVIDER_IDENTITIES,
  canStartWearableCloudOAuth,
  formatWearableProviderLabel,
  resolveWearableProviderAvailability,
  wearableProviderMatchKey,
} from "@/lib/wearableProviders";

const CLOUD_SLUGS = {
  GARMIN: "garmin",
  GOOGLE_HEALTH: "google_health",
  POLAR: "polar",
  SUUNTO: "suunto",
  WHOOP: "whoop",
  STRAVA: "strava",
  OURA: "oura",
  FITBIT: "fitbit",
  ULTRAHUMAN: "ultrahuman",
  SENSORBIO: "sensorbio",
  WITHINGS: "withings",
} as const;

const SDK_SLUGS = {
  APPLE_HEALTH: "apple",
  SAMSUNG_HEALTH: "samsung",
  HEALTH_CONNECT: "health_connect",
} as const;

function cloudProvider(provider: string, overrides: Record<string, unknown> = {}) {
  return resolveWearableProviderAvailability({
    provider,
    name: "",
    connectSupported: true,
    connectionMode: "CLOUD_OAUTH",
    isEnabled: true,
    hasCloudApi: true,
    credentialsConfigured: null,
    disabledReason: null,
    ...overrides,
  });
}

describe("Open Wearables v0.11 provider compatibility", () => {
  it("recognizes all 14 provider identities", () => {
    expect(OPEN_WEARABLES_PROVIDER_IDENTITIES).toHaveLength(14);
    expect(OPEN_WEARABLES_PROVIDER_IDENTITIES.map((identity) => formatWearableProviderLabel(identity, "summary"))).toEqual([
      "Apple Health",
      "Samsung Health",
      "Garmin",
      "Health Connect",
      "Google Health",
      "Polar",
      "Suunto",
      "WHOOP",
      "Strava",
      "Oura",
      "Fitbit",
      "Ultrahuman",
      "SensorBio",
      "Withings",
    ]);
  });

  it("keeps Google Health, Health Connect, Fitbit, and Google Fit distinct", () => {
    expect(formatWearableProviderLabel("google_health", "catalog")).toBe("Google Health");
    expect(formatWearableProviderLabel("GOOGLE_HEALTH", "summary")).toBe("Google Health");
    expect(formatWearableProviderLabel("health_connect", "catalog")).toBe("Health Connect");
    expect(formatWearableProviderLabel("HEALTH_CONNECT", "summary")).toBe("Health Connect");
    expect(formatWearableProviderLabel("google", "catalog")).toBe("Health Connect");
    expect(formatWearableProviderLabel("FITBIT", "summary")).toBe("Fitbit");
    expect(formatWearableProviderLabel("google", "connection")).toBe("Google Fit");
    expect(formatWearableProviderLabel("GOOGLE_FIT", "connection")).toBe("Google Fit");
    expect(formatWearableProviderLabel("GOOGLE_FIT", "summary")).toBe("Google Fit");

    expect(wearableProviderMatchKey("google_health", "catalog")).toBe("google_health");
    expect(wearableProviderMatchKey("health_connect", "catalog")).toBe("health_connect");
    expect(wearableProviderMatchKey("google", "catalog")).toBe("google");
    expect(wearableProviderMatchKey("google", "connection")).toBe("google_fit");
    expect(wearableProviderMatchKey("GOOGLE_FIT", "connection")).toBe("google_fit");
    expect(wearableProviderMatchKey("FITBIT", "connection")).toBe("fitbit");
    expect(wearableProviderMatchKey("google_health", "catalog")).not.toBe(
      wearableProviderMatchKey("health_connect", "catalog"),
    );
    expect(wearableProviderMatchKey("google", "connection")).not.toBe(
      wearableProviderMatchKey("google_health", "catalog"),
    );
    expect(wearableProviderMatchKey("FITBIT", "connection")).not.toBe(
      wearableProviderMatchKey("GOOGLE_HEALTH", "catalog"),
    );
  });

  it("does not let SDK-only providers start cloud OAuth", () => {
    for (const [identity, slug] of Object.entries(SDK_SLUGS)) {
      const resolved = cloudProvider(slug, {
        connectSupported: true,
        hasCloudApi: false,
        connectionMode: "MOBILE_SDK_REQUIRED",
      });
      expect(resolved.connectSupported, identity).toBe(false);
      expect(resolved.connectionMode).toBe("MOBILE_SDK_REQUIRED");
      expect(
        canStartWearableCloudOAuth({
          provider: identity,
          connectSupported: true,
          connectionMode: "CLOUD_OAUTH",
        }),
      ).toBe(false);
    }

    const legacyGoogle = cloudProvider("google", {
      name: "Google Health",
      connectSupported: true,
      hasCloudApi: true,
      connectionMode: "CLOUD_OAUTH",
    });
    expect(legacyGoogle.name).toBe("Health Connect");
    expect(legacyGoogle.connectSupported).toBe(false);
    expect(legacyGoogle.connectionMode).toBe("MOBILE_SDK_REQUIRED");
    expect(
      canStartWearableCloudOAuth({
        provider: "google",
        connectSupported: true,
        connectionMode: "CLOUD_OAUTH",
      }),
    ).toBe(false);
  });

  it("keeps Fitbit recognizable without presenting it as Google Health", () => {
    const fitbit = cloudProvider("fitbit", { name: "Google Health" });
    expect(fitbit.name).toBe("Fitbit");
    expect(fitbit.connectSupported).toBe(true);

    const googleHealth = cloudProvider("google_health", { name: "Fitbit" });
    expect(googleHealth.name).toBe("Google Health");
    expect(googleHealth.connectSupported).toBe(true);
    expect(fitbit.name).not.toBe(googleHealth.name);
  });

  it("recognizes legacy Google Fit without offering a new cloud connection", () => {
    const legacy = cloudProvider("GOOGLE_FIT", {
      name: "Google Health",
      connectSupported: true,
      hasCloudApi: true,
    });
    expect(legacy.name).toBe("Google Fit");
    expect(legacy.connectSupported).toBe(false);
    expect(
      canStartWearableCloudOAuth({
        provider: "GOOGLE_FIT",
        connectSupported: true,
        connectionMode: "CLOUD_OAUTH",
      }),
    ).toBe(false);
  });

  it("connects SensorBio and Withings only when they are enabled and configured", () => {
    for (const slug of ["sensorbio", "withings"] as const) {
      expect(cloudProvider(slug).connectSupported).toBe(true);
      expect(cloudProvider(slug).connectionMode).toBe("CLOUD_OAUTH");

      const disabled = cloudProvider(slug, { isEnabled: false });
      expect(disabled.connectSupported).toBe(false);
      expect(disabled.connectionMode).toBe("CLOUD_OAUTH");
      expect(disabled.disabledReason).toMatch(/credentials/i);

      const missingCredentials = cloudProvider(slug, { credentialsConfigured: false });
      expect(missingCredentials.connectSupported).toBe(false);
      expect(
        canStartWearableCloudOAuth({
          provider: slug,
          connectSupported: missingCredentials.connectSupported,
          connectionMode: missingCredentials.connectionMode,
        }),
      ).toBe(false);
    }
  });

  it("does not present an unconfigured cloud provider as ready to connect", () => {
    for (const slug of Object.values(CLOUD_SLUGS)) {
      const resolved = cloudProvider(slug, { isEnabled: false, connectSupported: true });
      expect(resolved.connectSupported).toBe(false);
      expect(
        canStartWearableCloudOAuth({
          provider: slug,
          connectSupported: resolved.connectSupported,
          connectionMode: resolved.connectionMode,
        }),
      ).toBe(false);
    }
  });

  it("matches enum and slug forms for the same cloud provider", () => {
    expect(wearableProviderMatchKey("GARMIN", "connection")).toBe(
      wearableProviderMatchKey("garmin", "catalog"),
    );
    expect(wearableProviderMatchKey("SENSORBIO", "connection")).toBe(
      wearableProviderMatchKey("sensorbio", "catalog"),
    );
    expect(wearableProviderMatchKey("WITHINGS", "connection")).toBe(
      wearableProviderMatchKey("withings", "catalog"),
    );
    expect(wearableProviderMatchKey("APPLE_HEALTH", "connection")).toBe(
      wearableProviderMatchKey("apple", "catalog"),
    );
  });
});
