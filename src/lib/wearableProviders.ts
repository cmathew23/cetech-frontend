/**
 * Open Wearables v0.11 provider identities for the Golf wearable connection flow.
 * Display and connect decisions stay here so settings and the summary provider row
 * share one mapping. Metric rows and dashboard layout are unchanged.
 */

export const OPEN_WEARABLES_PROVIDER_IDENTITIES = [
  "APPLE_HEALTH",
  "SAMSUNG_HEALTH",
  "GARMIN",
  "HEALTH_CONNECT",
  "GOOGLE_HEALTH",
  "POLAR",
  "SUUNTO",
  "WHOOP",
  "STRAVA",
  "OURA",
  "FITBIT",
  "ULTRAHUMAN",
  "SENSORBIO",
  "WITHINGS",
] as const;

export type OpenWearablesProviderIdentity =
  (typeof OPEN_WEARABLES_PROVIDER_IDENTITIES)[number];

/** Persisted CETECH value kept for existing records. Not a Google Health or Fitbit alias. */
export const LEGACY_GOOGLE_FIT_IDENTITY = "GOOGLE_FIT";

type CanonicalProviderId =
  | "apple"
  | "samsung"
  | "garmin"
  | "health_connect"
  | "google_health"
  | "polar"
  | "suunto"
  | "whoop"
  | "strava"
  | "oura"
  | "fitbit"
  | "ultrahuman"
  | "sensorbio"
  | "withings"
  | "google"
  | "google_fit";

const DISPLAY_NAME: Record<CanonicalProviderId, string> = {
  apple: "Apple Health",
  samsung: "Samsung Health",
  garmin: "Garmin",
  health_connect: "Health Connect",
  google_health: "Google Health",
  polar: "Polar",
  suunto: "Suunto",
  whoop: "WHOOP",
  strava: "Strava",
  oura: "Oura",
  fitbit: "Fitbit",
  ultrahuman: "Ultrahuman",
  sensorbio: "SensorBio",
  withings: "Withings",
  google: "Health Connect",
  google_fit: "Google Fit",
};

const SDK_CANONICAL = new Set<CanonicalProviderId>([
  "apple",
  "samsung",
  "health_connect",
  "google",
]);

const ALIAS_TO_CANONICAL: Record<string, CanonicalProviderId> = {
  apple: "apple",
  apple_health: "apple",
  samsung: "samsung",
  samsung_health: "samsung",
  garmin: "garmin",
  health_connect: "health_connect",
  google_health: "google_health",
  polar: "polar",
  suunto: "suunto",
  whoop: "whoop",
  strava: "strava",
  oura: "oura",
  fitbit: "fitbit",
  ultrahuman: "ultrahuman",
  sensorbio: "sensorbio",
  sensor_bio: "sensorbio",
  withings: "withings",
  google: "google",
  google_fit: "google_fit",
};

const MOBILE_SDK_REASON = "This provider requires mobile app / SDK integration.";
const NOT_CONFIGURED_REASON =
  "This provider is not available until it is enabled and credentials are configured.";
const LEGACY_GOOGLE_FIT_REASON =
  "Google Fit remains recognized for existing connections and is not available for new cloud connections.";

export type WearableProviderLabelRole = "catalog" | "connection" | "summary";

export type WearableProviderAvailabilityInput = {
  provider: string;
  name: string;
  connectSupported: boolean;
  connectionMode: string | null;
  isEnabled: boolean | null;
  hasCloudApi: boolean | null;
  credentialsConfigured: boolean | null;
  disabledReason: string | null;
};

export type WearableProviderAvailability = {
  name: string;
  connectSupported: boolean;
  connectionMode: string | null;
  disabledReason: string | null;
};

function normalizeProviderToken(value: string): string {
  return value.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

export function canonicalWearableProviderId(provider: string): CanonicalProviderId | null {
  const token = normalizeProviderToken(provider);
  return ALIAS_TO_CANONICAL[token] ?? null;
}

export function isMobileSdkWearableProvider(provider: string): boolean {
  const canonical = canonicalWearableProviderId(provider);
  return canonical !== null && SDK_CANONICAL.has(canonical);
}

export function isLegacyGoogleFitProvider(provider: string): boolean {
  return canonicalWearableProviderId(provider) === "google_fit";
}

/**
 * Connections persist legacy GOOGLE_FIT as the slug `google`.
 * The provider catalog uses `google` for the legacy Health Connect SDK identity.
 * Those two surfaces must not be matched to each other, Google Health, or Fitbit.
 */
export function wearableProviderMatchKey(
  provider: string,
  role: "catalog" | "connection",
): string {
  const canonical = canonicalWearableProviderId(provider);
  if (role === "connection" && (canonical === "google" || canonical === "google_fit")) {
    return "google_fit";
  }
  if (canonical === "google_fit") return "google_fit";
  if (canonical) return canonical;
  return normalizeProviderToken(provider);
}

function namesMatch(value: string, expected: string): boolean {
  return normalizeProviderToken(value) === normalizeProviderToken(expected);
}

export function formatWearableProviderLabel(
  provider: string,
  role: WearableProviderLabelRole = "summary",
): string {
  const canonical = canonicalWearableProviderId(provider);
  if (role === "connection" && (canonical === "google" || canonical === "google_fit")) {
    return DISPLAY_NAME.google_fit;
  }
  if (canonical) return DISPLAY_NAME[canonical];
  const trimmed = provider.trim();
  return trimmed !== "" ? trimmed : "—";
}

export function resolveWearableProviderName(provider: string, apiName: string): string {
  const canonical = canonicalWearableProviderId(provider);
  const trimmed = apiName.trim();
  const fallback = formatWearableProviderLabel(provider, "catalog");
  if (trimmed === "") return fallback;
  if (canonical === "google_fit") return DISPLAY_NAME.google_fit;
  if (canonical === "fitbit" && namesMatch(trimmed, DISPLAY_NAME.google_health)) {
    return DISPLAY_NAME.fitbit;
  }
  if (canonical === "google_health" && namesMatch(trimmed, DISPLAY_NAME.fitbit)) {
    return DISPLAY_NAME.google_health;
  }
  if (
    canonical === "google" &&
    (namesMatch(trimmed, "google") ||
      namesMatch(trimmed, DISPLAY_NAME.google_health) ||
      namesMatch(trimmed, DISPLAY_NAME.google_fit))
  ) {
    return DISPLAY_NAME.google;
  }
  return trimmed;
}

export function resolveWearableProviderAvailability(
  input: WearableProviderAvailabilityInput,
): WearableProviderAvailability {
  const name = resolveWearableProviderName(input.provider, input.name);
  const suppliedReason = input.disabledReason?.trim() ?? "";

  if (
    isMobileSdkWearableProvider(input.provider) ||
    input.connectionMode === "MOBILE_SDK_REQUIRED" ||
    input.hasCloudApi === false
  ) {
    return {
      name,
      connectSupported: false,
      connectionMode: "MOBILE_SDK_REQUIRED",
      disabledReason: suppliedReason !== "" ? suppliedReason : MOBILE_SDK_REASON,
    };
  }

  if (isLegacyGoogleFitProvider(input.provider)) {
    return {
      name: DISPLAY_NAME.google_fit,
      connectSupported: false,
      connectionMode: input.connectionMode === "CLOUD_OAUTH" ? "CLOUD_OAUTH" : input.connectionMode,
      disabledReason: LEGACY_GOOGLE_FIT_REASON,
    };
  }

  const mode =
    input.connectionMode ??
    (input.hasCloudApi === true ? "CLOUD_OAUTH" : null);
  const configured =
    input.isEnabled !== false && input.credentialsConfigured !== false;
  const apiAllowsConnect = input.connectSupported === true && mode === "CLOUD_OAUTH";

  if (!configured || !apiAllowsConnect) {
    return {
      name,
      connectSupported: false,
      connectionMode: mode,
      disabledReason: suppliedReason !== "" ? suppliedReason : NOT_CONFIGURED_REASON,
    };
  }

  return {
    name,
    connectSupported: true,
    connectionMode: "CLOUD_OAUTH",
    disabledReason: null,
  };
}

export function canStartWearableCloudOAuth(provider: {
  provider: string;
  connectSupported: boolean;
  connectionMode: string | null;
}): boolean {
  if (!provider.connectSupported) return false;
  if (provider.connectionMode !== "CLOUD_OAUTH") return false;
  if (isMobileSdkWearableProvider(provider.provider)) return false;
  if (isLegacyGoogleFitProvider(provider.provider)) return false;
  return true;
}
