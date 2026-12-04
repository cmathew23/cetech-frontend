"use client";

import { SportMetricsSection } from "@/components/dashboard/SportMetricsSection";
import { WearableSummarySection } from "@/components/dashboard/WearableSummarySection";
import { WeeklyAdherenceCards } from "@/components/dashboard/WeeklyAdherenceCards";
import { WeeklyTrainingLoadCard } from "@/components/dashboard/WeeklyTrainingLoadCard";
import { Card } from "@/components/ui/Card";
import { DASHBOARD_MAJOR_OUTER_CARD_CLASS } from "@/components/dashboard/shared/dashboardOuterCardStyles";
import {
  DASHBOARD_CARD_TITLE_CLASS,
  DASHBOARD_PLANNING_FIELD_LABEL_CLASS,
} from "@/components/dashboard/shared/dashboardTypography";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/hooks/useAuth";
import { currentCoachIsHeadCoach, normalizeCoachFunctionValue } from "@/lib/coachAuthority";
import {
  fetchCoachAssignedAthletes,
  type CoachAssignedAthleteRow,
} from "@/lib/api/coachMe";
import { fetchAthleteWeeklyPlanJournal } from "@/lib/api/coachAthletePlanningReadiness";
import {
  fetchWeeklyAdherenceSummary,
  type WeeklyAdherenceSummary,
} from "@/lib/api/weeklyAdherence";
import { isNormalizedApiError } from "@/lib/apiClient";
import { formatDateOnly } from "@/lib/dateTime";
import {
  resolveWeeklyAdherencePlanRangeFromJournal,
  type WeeklyAdherencePlanRange,
} from "@/lib/weeklyAdherenceWeek";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

function formatLoadError(e: unknown): string {
  if (isNormalizedApiError(e)) return e.message;
  if (e instanceof Error) return e.message;
  return "Could not load weekly adherence.";
}

export function resolveCoachWearableViewerContext(input: {
  academyCoachRole: string | null | undefined;
  functions: string[] | null | undefined;
}): "HEAD_COACH" | "SKILLS" | "NUTRITION" | "S_AND_C" | "DEFAULT" {
  if (currentCoachIsHeadCoach(input.academyCoachRole)) return "HEAD_COACH";

  const normalized = (input.functions ?? []).map((value) =>
    normalizeCoachFunctionValue(value),
  );

  if (normalized.some((value) => value === "SKILLS" || value === "SKILLS_COACH")) {
    return "SKILLS";
  }
  if (
    normalized.some(
      (value) => value === "NUTRITION" || value === "NUTRITION_COACH",
    )
  ) {
    return "NUTRITION";
  }
  if (
    normalized.some(
      (value) =>
        value === "S_AND_C" ||
        value === "STRENGTH_AND_CONDITIONING" ||
        value === "S_AND_C_COACH" ||
        value === "STRENGTH_AND_CONDITIONING_COACH",
    )
  ) {
    return "S_AND_C";
  }

  return "DEFAULT";
}

type AthleteAdherenceState = {
  athlete: CoachAssignedAthleteRow;
  weekRange: WeeklyAdherencePlanRange | null;
  trainingPlanVersionId: string | null;
  summary: WeeklyAdherenceSummary | null;
  error: string | null;
};

function CoachWeeklyAdherenceCard({
  weekLabel,
  children,
}: {
  weekLabel: string;
  children: React.ReactNode;
}) {
  return (
    <Card
      title="Weekly Adherence"
      subtitle={`Current plan week: ${weekLabel}`}
      accent={false}
      padding="compact"
      className={cn(DASHBOARD_MAJOR_OUTER_CARD_CLASS)}
      titleClassName={DASHBOARD_CARD_TITLE_CLASS}
    >
      {children}
    </Card>
  );
}

export function CoachWeeklyAdherenceOverview({
  academyCoachRole = null,
  functions = null,
}: {
  academyCoachRole?: string | null;
  functions?: string[] | null;
}) {
  const { accessContext, accessGateReady } = useAuth();
  const entityId = accessContext?.academy.trainingEntityId?.trim() ?? "";
  const wearableViewerContext = resolveCoachWearableViewerContext({
    academyCoachRole,
    functions,
  });

  const [rosterLoading, setRosterLoading] = useState(false);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [athletes, setAthletes] = useState<CoachAssignedAthleteRow[]>([]);
  const [adherenceByAthlete, setAdherenceByAthlete] = useState<
    AthleteAdherenceState[]
  >([]);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const canLoadRoster = accessGateReady && entityId !== "";

  useEffect(() => {
    if (!canLoadRoster) {
      setRosterLoading(false);
      setAthletes([]);
      setAdherenceByAthlete([]);
      return;
    }

    let cancelled = false;
    setRosterLoading(true);
    setRosterError(null);
    setAdherenceByAthlete([]);

    void (async () => {
      try {
        const rows = await fetchCoachAssignedAthletes();
        if (!cancelled) {
          setAthletes(rows.filter((row) => row.athleteId.trim() !== ""));
        }
      } catch (e) {
        if (!cancelled) {
          setAthletes([]);
          setRosterError(formatLoadError(e));
        }
      } finally {
        if (!cancelled) setRosterLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [canLoadRoster, reloadKey]);

  useEffect(() => {
    if (!canLoadRoster || rosterLoading || rosterError) {
      setSummaryLoading(false);
      return;
    }

    if (athletes.length === 0) {
      setAdherenceByAthlete([]);
      setSummaryLoading(false);
      return;
    }

    let cancelled = false;
    setSummaryLoading(true);

    void (async () => {
      const results = await Promise.all(
        athletes.map(async (athlete) => {
          try {
            const journal = await fetchAthleteWeeklyPlanJournal(
              entityId,
              athlete.athleteId,
            );
            const weekRange = resolveWeeklyAdherencePlanRangeFromJournal(journal);
            if (weekRange === null) {
              throw new Error("Could not resolve released plan week.");
            }
            const summary = await fetchWeeklyAdherenceSummary({
              entityId,
              athleteId: athlete.athleteId,
              weekStart: weekRange.weekStart,
              weekEnd: weekRange.weekEnd,
            });
            return {
              athlete,
              weekRange,
              trainingPlanVersionId: journal.domains.SKILLS?.versionId?.trim() ?? null,
              summary,
              error: null,
            } satisfies AthleteAdherenceState;
          } catch (e) {
            return {
              athlete,
              weekRange: null,
              trainingPlanVersionId: null,
              summary: null,
              error: formatLoadError(e),
            } satisfies AthleteAdherenceState;
          }
        }),
      );
      if (!cancelled) {
        setAdherenceByAthlete(results);
        setSummaryLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    athletes,
    canLoadRoster,
    entityId,
    rosterError,
    rosterLoading,
  ]);

  const loadedWeekLabels = adherenceByAthlete
    .map((entry) =>
      entry.weekRange
        ? `${formatDateOnly(entry.weekRange.weekStart, entry.weekRange.weekStart)} – ${formatDateOnly(entry.weekRange.weekEnd, entry.weekRange.weekEnd)}`
        : "",
    )
    .filter((label) => label !== "");
  const uniqueWeekLabels = Array.from(new Set(loadedWeekLabels));
  const weekLabel =
    uniqueWeekLabels.length === 1
      ? uniqueWeekLabels[0]
      : uniqueWeekLabels.length > 1
        ? "Released plan weeks"
        : "Loading plan week...";

  if (!accessGateReady) {
    return (
      <CoachWeeklyAdherenceCard weekLabel={weekLabel}>
        <p className="text-sm text-textSecondary">Loading…</p>
      </CoachWeeklyAdherenceCard>
    );
  }

  if (entityId === "") {
    return (
      <CoachWeeklyAdherenceCard weekLabel={weekLabel}>
        <Alert variant="warning">
          Weekly adherence is unavailable until academy training entity id is
          available in app context.
        </Alert>
      </CoachWeeklyAdherenceCard>
    );
  }

  const loading = rosterLoading || summaryLoading;

  return (
    <CoachWeeklyAdherenceCard weekLabel={weekLabel}>
      {loading ? (
        <p className="text-sm text-textSecondary">Loading…</p>
      ) : null}
      {rosterError ? (
        <div className="space-y-3">
          <Alert variant="danger">{rosterError}</Alert>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setReloadKey((k) => k + 1)}
          >
            Try again
          </Button>
        </div>
      ) : null}
      {!loading && !rosterError && athletes.length === 0 ? (
        <p className="text-sm text-textSecondary">
          No assigned athletes with an athlete id.
        </p>
      ) : null}
      {!loading && !rosterError && adherenceByAthlete.length > 0 ? (
        <div className="space-y-4">
          {adherenceByAthlete.map((entry, index) => {
            const heading =
              entry.athlete.displayName.trim() !== "" &&
              entry.athlete.displayName !== "—"
                ? entry.athlete.displayName
                : entry.athlete.email;

            return (
              <div
                key={entry.athlete.athleteId}
                className={index > 0 ? "border-t border-border pt-4" : undefined}
              >
                {entry.error ? (
                  <div className="space-y-2">
                    <p className="text-sm font-normal text-textPrimary">
                      {heading}
                    </p>
                    <Alert variant="danger">{entry.error}</Alert>
                  </div>
                ) : null}
                {entry.summary ? (
                  <div className="space-y-3">
                    <WeeklyAdherenceCards
                      summary={entry.summary}
                      athleteHeading={heading}
                      showSectionHeader={false}
                      cardTitleClassName={DASHBOARD_CARD_TITLE_CLASS}
                    />
                    <WeeklyTrainingLoadCard
                      comparison={entry.summary.trainingLoadComparison}
                      visibleDomains={entry.summary.visibleDomains}
                      viewerContext={wearableViewerContext}
                      weekStart={entry.summary.weekStart}
                      weekEnd={entry.summary.weekEnd}
                      titleClassName={DASHBOARD_CARD_TITLE_CLASS}
                    />
                  </div>
                ) : null}
                {wearableViewerContext !== "NUTRITION" &&
                  wearableViewerContext !== "S_AND_C" ? (
                  <div className="mt-3">
                    <SportMetricsSection
                      entityId={entityId}
                      athleteId={entry.athlete.athleteId}
                      trainingPlanVersionId={entry.trainingPlanVersionId}
                    />
                  </div>
                ) : null}
                <div className="mt-3">
                  <WearableSummarySection
                    entityId={entityId}
                    athleteId={entry.athlete.athleteId}
                    planStartDate={entry.weekRange?.weekStart}
                    planEndDate={entry.weekRange?.weekEnd}
                    windowLabel={
                      entry.weekRange
                        ? `Plan window: ${formatDateOnly(entry.weekRange.weekStart, entry.weekRange.weekStart)} – ${formatDateOnly(entry.weekRange.weekEnd, entry.weekRange.weekEnd)}`
                        : undefined
                    }
                    viewerContext={wearableViewerContext}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </CoachWeeklyAdherenceCard>
  );
}
