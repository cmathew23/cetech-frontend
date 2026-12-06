"use client";

import {
  WearableSummaryCards,
  type WearableViewerContext,
} from "@/components/dashboard/WearableSummaryCards";
import { WearableDateSelector } from "@/components/dashboard/shared/WearableDateSelector";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import {
  fetchWearableSummary,
  formatManualRefreshTimestamp,
  hasWearableSummaryData,
  readStoredGoogleHealthRefresh,
  refreshGoogleHealthConnection,
  storeGoogleHealthRefresh,
  type WearableSummary,
} from "@/lib/api/wearableSummary";
import { isNormalizedApiError } from "@/lib/apiClient";
import { formatDateOnly, getLocalDateKey } from "@/lib/dateTime";
import { cn } from "@/lib/utils";
import { RefreshCw } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

function formatLoadError(e: unknown): string {
  if (isNormalizedApiError(e)) return e.message;
  if (e instanceof Error) return e.message;
  return "Unable to load wearable summary.";
}

function formatRefreshError(e: unknown): string {
  if (isNormalizedApiError(e)) return e.message;
  if (e instanceof Error && e.message.trim() !== "") return e.message;
  return "Unable to refresh Google Health.";
}

function browserTimeZone(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return zone.trim() !== "" ? zone : "UTC";
}

function subscribeToBrowserClock(): () => void {
  return () => {};
}

function WearableSectionCard({
  title,
  subtitle,
  actions,
  children,
  titleClassName,
  cardClassName,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  titleClassName?: string;
  cardClassName?: string;
}) {
  return (
    <Card
      title={title}
      subtitle={subtitle}
      actions={actions}
      accent={false}
      padding="compact"
      className={cn("shadow-[0_10px_30px_rgba(15,23,42,0.05)]", cardClassName)}
      titleClassName={titleClassName}
    >
      {children}
    </Card>
  );
}

export function WearableSummarySection({
  entityId,
  athleteId,
  title = "Wearable Summary",
  subtitle,
  titleClassName,
  cardClassName,
}: {
  entityId: string;
  athleteId: string;
  planStartDate?: string;
  planEndDate?: string;
  planWindowPending?: boolean;
  title?: string;
  subtitle?: string;
  windowLabel?: string;
  viewerContext?: WearableViewerContext;
  hideWhenEmpty?: boolean;
  titleClassName?: string;
  cardClassName?: string;
}) {
  const browserDate = useSyncExternalStore(subscribeToBrowserClock, getLocalDateKey, () => "");
  const timeZone = useSyncExternalStore(subscribeToBrowserClock, browserTimeZone, () => "");
  const [overrideDate, setOverrideDate] = useState<string | null>(null);
  const selectedDate = overrideDate ?? browserDate;
  const [summary, setSummary] = useState<WearableSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);
  const [resolvedFetchKey, setResolvedFetchKey] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const selectedDateRef = useRef(selectedDate);
  selectedDateRef.current = selectedDate;

  const hasIdentifiers = entityId.trim() !== "" && athleteId.trim() !== "";
  const ready = selectedDate !== "" && timeZone !== "";
  const fetchKey = hasIdentifiers && ready
    ? `${entityId.trim()}|${athleteId.trim()}|${selectedDate}|${timeZone}|${reloadKey}`
    : "";
  const isLoading = fetchKey !== "" && fetchKey !== resolvedFetchKey;
  const resolvedSubtitle =
    subtitle ?? (selectedDate !== "" ? formatDateOnly(selectedDate, selectedDate) : undefined);

  useEffect(() => {
    if (!hasIdentifiers || !ready || fetchKey === "") return;

    let cancelled = false;
    void (async () => {
      try {
        const nextSummary = await fetchWearableSummary({
          entityId: entityId.trim(),
          athleteId: athleteId.trim(),
          date: selectedDate,
          timeZone,
        });
        if (cancelled) return;
        setSummary(nextSummary);
        setError(null);
        setResolvedFetchKey(fetchKey);
      } catch (e) {
        if (cancelled) return;
        setSummary(null);
        setError(formatLoadError(e));
        setResolvedFetchKey(fetchKey);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [athleteId, entityId, fetchKey, hasIdentifiers, ready, selectedDate, timeZone]);

  useEffect(() => {
    if (!hasIdentifiers || selectedDate === "") {
      setLastRefreshedAt(null);
      return;
    }
    setLastRefreshedAt(readStoredGoogleHealthRefresh(athleteId.trim(), selectedDate));
  }, [athleteId, hasIdentifiers, selectedDate]);

  const googleHealthConnectionId =
    summary?.providers.find(
      (provider) => provider.provider === "GOOGLE_HEALTH" && provider.connectionId !== "",
    )?.connectionId ?? "";

  async function refreshGoogleHealth() {
    if (refreshing || !hasIdentifiers || !ready || googleHealthConnectionId === "") return;
    const requestedDate = selectedDate;
    const requestedAthleteId = athleteId.trim();
    setRefreshing(true);
    setRefreshError(null);
    try {
      const result = await refreshGoogleHealthConnection({
        entityId: entityId.trim(),
        athleteId: requestedAthleteId,
        connectionId: googleHealthConnectionId,
        date: requestedDate,
        timeZone,
      });
      if (!result.matchesSelectedDate || !result.summary) {
        setRefreshError("The refreshed wearable data did not match the selected date.");
        return;
      }
      if (result.completedAt) {
        storeGoogleHealthRefresh(requestedAthleteId, requestedDate, result.completedAt);
      }
      if (selectedDateRef.current === requestedDate) {
        setSummary(result.summary);
        setError(null);
        if (result.completedAt) setLastRefreshedAt(result.completedAt);
      }
    } catch (e) {
      setRefreshError(formatRefreshError(e));
    } finally {
      setRefreshing(false);
    }
  }

  const refreshLabel = lastRefreshedAt
    ? formatManualRefreshTimestamp(lastRefreshedAt, timeZone || undefined)
    : null;

  const dateSelector = (
    <div className="flex items-center gap-2">
      <WearableDateSelector
        value={selectedDate}
        onChange={setOverrideDate}
        disabled={!hasIdentifiers || isLoading || refreshing}
      />
      <Button
        type="button"
        variant="secondary"
        className="inline-flex items-center gap-2"
        disabled={!hasIdentifiers || !ready || isLoading || refreshing || googleHealthConnectionId === ""}
        onClick={() => {
          void refreshGoogleHealth();
        }}
      >
        <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} aria-hidden="true" />
        {refreshing ? "Refreshing..." : "Refresh"}
      </Button>
    </div>
  );

  let body: React.ReactNode;
  if (!hasIdentifiers || !ready) {
    body = <p className="text-sm text-textSecondary">Preparing wearable summary…</p>;
  } else if (isLoading) {
    body = <p className="text-sm text-textSecondary">Loading…</p>;
  } else if (error) {
    body = (
      <div className="space-y-3">
        <Alert variant="danger">{error}</Alert>
        <Button type="button" variant="secondary" onClick={() => setReloadKey((current) => current + 1)}>
          Try again
        </Button>
      </div>
    );
  } else if (!summary || !hasWearableSummaryData(summary)) {
    body = (
      <p className="text-sm text-textSecondary">No wearable measurements for this date.</p>
    );
  } else {
    body = <WearableSummaryCards summary={summary} />;
  }

  return (
    <WearableSectionCard
      title={title}
      subtitle={resolvedSubtitle}
      actions={dateSelector}
      titleClassName={titleClassName}
      cardClassName={cardClassName}
    >
      <p className="mb-1 text-xs text-textSecondary">GH — Google Health | OW — Open Wearables</p>
      <p className="mb-3 text-xs font-medium text-textSecondary">
        Last refreshed: {refreshLabel ?? "Not yet refreshed"}
      </p>
      {refreshError ? (
        <div className="mb-3">
          <Alert variant="danger">{refreshError}</Alert>
        </div>
      ) : null}
      {body}
    </WearableSectionCard>
  );
}
