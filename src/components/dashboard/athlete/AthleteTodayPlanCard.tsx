"use client";

import { DashboardMetricTile } from "@/components/dashboard/shared/DashboardMetricTile";
import { dashboardMetricGridClass } from "@/components/dashboard/shared/dashboardTypography";
import { DashboardCardShell } from "@/components/dashboard/shared/DashboardCardShell";
import { ATHLETE_DASHBOARD_CARD_TITLE_CLASS } from "@/components/dashboard/athlete/athleteDashboardTypography";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { SkillExerciseVideoLink } from "@/components/dashboard/shared/SkillExerciseVideoLink";
import { listSkillExerciseVideoSources } from "@/lib/skillExerciseVideo";
import {
  fetchAthleteTodayPlan,
  fetchAthleteWeeklyPlanJournal,
  type AthleteTodayPlan,
  type AthleteWeeklyPlanJournalDay,
} from "@/lib/api/coachAthletePlanningReadiness";
import {
  formatDateWithWeekday,
  getLocalDateKey,
  normalizeDateOnlyKey,
} from "@/lib/dateTime";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

type ViewState =
  | { phase: "loading" }
  | { phase: "ready"; todayPlan: AthleteTodayPlan }
  | { phase: "error"; message: string };

const DOMAIN_SUMMARY = [
  {
    key: "SKILLS",
    label: "Skills",
    emptyMessage: "No skills session today.",
  },
  {
    key: "NUTRITION",
    label: "Nutrition",
    emptyMessage: "No nutrition plan today.",
  },
  {
    key: "S_AND_C",
    label: "Strength & Conditioning",
    emptyMessage: "No S&C session today.",
  },
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveTodayPlanFromJournalDay(
  apiPlan: AthleteTodayPlan,
  journalDay: AthleteWeeklyPlanJournalDay | null,
  localTodayKey: string,
): AthleteTodayPlan {
  if (journalDay === null) {
    return apiPlan;
  }
  return {
    ...apiPlan,
    date: localTodayKey,
    skills: journalDay.skills,
    nutrition: journalDay.nutrition,
    sandc: journalDay.sandc,
  };
}

function findJournalDayForLocalToday(
  days: AthleteWeeklyPlanJournalDay[],
  localTodayKey: string,
): AthleteWeeklyPlanJournalDay | null {
  return (
    days.find((day) => normalizeDateOnlyKey(day.date) === localTodayKey) ?? null
  );
}

function summarizeTodayItem(item: unknown): string | null {
  if (typeof item === "string") {
    const trimmed = item.trim();
    return trimmed === "" ? null : trimmed;
  }
  if (typeof item === "number" && Number.isFinite(item)) return String(item);
  if (typeof item === "boolean") return item ? "Yes" : "No";
  if (!isRecord(item)) return null;

  const keys = [
    "title",
    "name",
    "label",
    "summary",
    "description",
    "objective",
    "mealType",
    "sessionType",
    "itemType",
    "notes",
  ];
  for (const key of keys) {
    const value = item[key];
    if (typeof value === "string" && value.trim() !== "") {
      return value.trim();
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      return String(value);
    }
  }
  return null;
}

export function AthleteTodayPlanCard({
  entityId,
  athleteId,
  identifiersPhase,
}: {
  entityId: string;
  athleteId: string;
  identifiersPhase: "loading" | "ready" | "not_ready";
}) {
  const [state, setState] = useState<ViewState>({ phase: "loading" });
  const [reloadKey, setReloadKey] = useState(0);

  const retryLoad = useCallback(() => {
    setState({ phase: "loading" });
    setReloadKey((current) => current + 1);
  }, []);

  useEffect(() => {
    if (identifiersPhase === "loading") return;
    if (identifiersPhase === "not_ready") return;
    let cancelled = false;
    void (async () => {
      try {
        const localTodayKey = getLocalDateKey();
        const [journal, apiTodayPlan] = await Promise.all([
          fetchAthleteWeeklyPlanJournal(entityId, athleteId),
          fetchAthleteTodayPlan(entityId, athleteId),
        ]);
        const todayPlan = resolveTodayPlanFromJournalDay(
          apiTodayPlan,
          findJournalDayForLocalToday(journal.days, localTodayKey),
          localTodayKey,
        );
        if (!cancelled) {
          setState({ phase: "ready", todayPlan });
        }
      } catch (e) {
        if (cancelled) return;
        const message =
          e instanceof Error
            ? e.message
            : "Could not load today’s plan. Please try again.";
        setState({ phase: "error", message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [athleteId, entityId, identifiersPhase, reloadKey]);

  const isLoading = identifiersPhase === "loading" ||
    (identifiersPhase === "ready" && state.phase === "loading");
  const todayPlan = state.phase === "ready" ? state.todayPlan : null;
  const allDomainsNotReleased = todayPlan
    ? DOMAIN_SUMMARY.every((domain) => todayPlan.domains[domain.key].status === "NOT_RELEASED")
    : false;
  const hasAnyTodayItems = todayPlan
    ? todayPlan.skills.length > 0 ||
      todayPlan.nutrition.length > 0 ||
      todayPlan.sandc.length > 0
    : false;

  return (
    <DashboardCardShell
      title="Today’s Plan"
      subtitle={formatDateWithWeekday(getLocalDateKey())}
      majorOuter
      className="min-h-[280px]"
      titleClassName={ATHLETE_DASHBOARD_CARD_TITLE_CLASS}
    >
      <div className="space-y-3">
        {isLoading ? (
          <div className="flex min-h-[160px] items-center justify-center text-sm text-textSecondary">
            Loading today’s plan…
          </div>
        ) : identifiersPhase === "not_ready" ? (
          <Alert variant="warning">
            Athlete profile not ready
          </Alert>
        ) : state.phase === "error" ? (
          <div className="space-y-3">
            <Alert variant="danger">{state.message}</Alert>
            <div>
              <Button type="button" variant="secondary" onClick={retryLoad}>
                Retry
              </Button>
            </div>
          </div>
        ) : allDomainsNotReleased ? (
          <p className="text-sm text-textSecondary">
            Your weekly plan has not been released yet.
          </p>
        ) : todayPlan === null || !hasAnyTodayItems ? (
          <p className="text-sm text-textSecondary">No plan released for today.</p>
        ) : (
          <div className={dashboardMetricGridClass(3)}>
            {DOMAIN_SUMMARY.map((domain) => {
              const items =
                domain.key === "SKILLS"
                  ? todayPlan.skills
                  : domain.key === "NUTRITION"
                    ? todayPlan.nutrition
                    : todayPlan.sandc;
              const preview = items
                .map((item) => summarizeTodayItem(item))
                .filter((value): value is string => typeof value === "string" && value !== "")
                .slice(0, 2);
              const skillVideos =
                domain.key === "SKILLS" ? listSkillExerciseVideoSources(items) : [];

              return (
                <DashboardMetricTile
                  key={domain.key}
                  title={domain.label}
                  value={
                    items.length === 0
                      ? domain.emptyMessage
                      : String(items.length)
                  }
                  caption={
                    items.length === 0
                      ? undefined
                      : `released item${items.length === 1 ? "" : "s"} today`
                  }
                  supporting={
                    preview.length > 0 || skillVideos.length > 0 ? (
                      <div className="space-y-2">
                        {preview.length > 0 ? (
                          <ul className="space-y-1">
                            {preview.map((line) => (
                              <li key={`${domain.key}-${line}`} className="truncate">
                                {line}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        {skillVideos.map((video) => (
                          <SkillExerciseVideoLink
                            key={video.key}
                            mediaVideoUrl={video.mediaVideoUrl}
                            sportSpecificMetadata={video.sportSpecificMetadata}
                          />
                        ))}
                      </div>
                    ) : null
                  }
                />
              );
            })}
          </div>
        )}

        <div className="pt-1">
          <Link href="/athlete/weekly-plan">
            <Button type="button" variant="secondary">
              View full plan
            </Button>
          </Link>
        </div>
      </div>
    </DashboardCardShell>
  );
}

