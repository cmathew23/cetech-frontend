/**
 * Canonical API origin and path segments for the CETECH backend.
 * Set NEXT_PUBLIC_API_BASE_URL (no trailing slash). Required when NODE_ENV is production.
 * Development falls back to http://localhost:3000.
 */

function readApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (typeof raw === "string" && raw.trim() !== "") {
    return raw.trim().replace(/\/+$/, "");
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "NEXT_PUBLIC_API_BASE_URL is required when NODE_ENV is production.",
    );
  }
  return "http://localhost:3000";
}

/** Resolved backend base URL (same for server and client bundles where env is inlined). */
export const API_BASE = readApiBaseUrl();

/** Join base + path (path must start with `/`). */
export function apiUrl(path: string): string {
  if (!path.startsWith("/")) {
    return `${API_BASE}/${path}`;
  }
  return `${API_BASE}${path}`;
}

/** Path constants - use with apiRequest first argument. */
export const paths = {
  auth: {
    login: "/auth/login",
    logout: "/auth/logout",
    register: "/auth/register",
    createAcademyAdmin: "/auth/create/academy-admin",
    me: "/auth/me",
    forgotPassword: "/auth/forgot-password",
    resetPassword: "/auth/reset-password",
  },
  profile: {
    me: "/profile/me",
  },
  onboarding: {
    status: "/onboarding/status",
    role: "/onboarding/role",
    athleteProfile: "/onboarding/athlete-profile",
    coachProfile: "/onboarding/coach-profile",
    academySetup: "/onboarding/academy-setup",
  },
  entities: {
    root: "/entities",
    invite: (entityId: string) =>
      `/entities/${encodeURIComponent(entityId)}/invite`,
    myInvitations: "/entities/invitations/me",
    acceptInvitation: (invitationId: string) =>
      `/entities/invitations/${encodeURIComponent(invitationId)}/accept`,
    declineInvitation: (invitationId: string) =>
      `/entities/invitations/${encodeURIComponent(invitationId)}/decline`,
    revokeInvitation: (invitationId: string) =>
      `/entities/invitations/${encodeURIComponent(invitationId)}/revoke`,
    invitations: (entityId: string) =>
      `/entities/${encodeURIComponent(entityId)}/invitations`,
    members: (entityId: string) =>
      `/entities/${encodeURIComponent(entityId)}/members`,
    assignmentCandidates: (entityId: string) =>
      `/entities/${encodeURIComponent(entityId)}/assignment-candidates`,
    /** POST — deactivate membership in entity (does not delete the user account). */
    deactivateMember: (entityId: string, targetUserId: string) =>
      `/entities/${encodeURIComponent(entityId)}/members/${encodeURIComponent(targetUserId)}/deactivate`,
    assignments: (entityId: string) =>
      `/entities/${encodeURIComponent(entityId)}/assignments`,
    assignmentsAthleteCoach: (entityId: string) =>
      `/entities/${encodeURIComponent(entityId)}/assignments/athlete-coach`,
    unassignAthleteCoach: (
      entityId: string,
      athleteId: string,
      coachId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/assignments/athlete-coach/${encodeURIComponent(athleteId)}/${encodeURIComponent(coachId)}`,
    athletePlanningProfileMe: (entityId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athlete-planning-profile/me`,
    athletePlanningProfileReadiness: (entityId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athlete-planning-profile/me/readiness`,
    athletePlanningProfileConfirm: (entityId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athlete-planning-profile/me/confirm`,
    athletePlanningProfileByAthlete: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/planning-profile`,
    weeklyAdherenceSummary: (
      entityId: string,
      athleteId: string,
      query: { weekStart: string; weekEnd: string },
    ) => {
      const base = `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/weekly-adherence-summary`;
      const params = new URLSearchParams();
      params.set("weekStart", query.weekStart);
      params.set("weekEnd", query.weekEnd);
      return `${base}?${params.toString()}`;
    },
    weeklyAdherenceSnapshots: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/weekly-adherence-snapshots`,
    weeklyAdherenceComparison: (
      entityId: string,
      athleteId: string,
      query: { snapshotAId: string; snapshotBId: string },
    ) => {
      const base = `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/weekly-adherence-comparison`;
      const params = new URLSearchParams();
      params.set("snapshotAId", query.snapshotAId);
      params.set("snapshotBId", query.snapshotBId);
      return `${base}?${params.toString()}`;
    },
    nutritionPerformance: (
      entityId: string,
      athleteId: string,
      query: { weekStart: string; weekEnd: string },
    ) => {
      const base = `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/nutrition-performance`;
      const params = new URLSearchParams();
      params.set("weekStart", query.weekStart);
      params.set("weekEnd", query.weekEnd);
      return `${base}?${params.toString()}`;
    },
    nutritionPerformanceHistory: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/nutrition-performance/history`,
    athleteStrengthConditioningSessionLoadHistory: (
      entityId: string,
      athleteId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/strength-conditioning/session-load/history`,
    athleteWearableSummary: (
      entityId: string,
      athleteId: string,
      query: { date: string; timeZone: string },
    ) => {
      const base = `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/wearables/summary`;
      const params = new URLSearchParams();
      params.set("date", query.date);
      params.set("timeZone", query.timeZone);
      return `${base}?${params.toString()}`;
    },
    athleteSportMetricsGolfWeeklySummary: (
      entityId: string,
      athleteId: string,
      query: { trainingPlanVersionId: string },
    ) => {
      const base =
        `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/golf/weekly-summary`;
      const params = new URLSearchParams();
      params.set("trainingPlanVersionId", query.trainingPlanVersionId);
      return `${base}?${params.toString()}`;
    },
    athleteSportMetricsGolfWeeklySummaryHistory: (
      entityId: string,
      athleteId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/golf/weekly-summary/history`,
    athleteSportMetricsGolfComparison: (
      entityId: string,
      athleteId: string,
      query: {
        earlierTrainingPlanVersionId: string;
        laterTrainingPlanVersionId: string;
      },
    ) => {
      const base =
        `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/golf/comparison`;
      const params = new URLSearchParams();
      params.set(
        "earlierTrainingPlanVersionId",
        query.earlierTrainingPlanVersionId,
      );
      params.set(
        "laterTrainingPlanVersionId",
        query.laterTrainingPlanVersionId,
      );
      return `${base}?${params.toString()}`;
    },
    athleteSportMetricsGolfRecords: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/golf/records`,
    athleteSportMetricsBasketballRecords: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/basketball/records`,
    athleteSportMetricsFootballRecords: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/football/records`,
    athleteSportMetricsFootballWeeklySummary: (
      entityId: string,
      athleteId: string,
      query: { trainingPlanVersionId: string },
    ) => {
      const base = `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/football/weekly-summary`;
      const params = new URLSearchParams();
      params.set("trainingPlanVersionId", query.trainingPlanVersionId);
      return `${base}?${params.toString()}`;
    },
    athleteSportMetricsFootballWeeklySummaryHistory: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/football/weekly-summary/history`,
    athleteSportMetricsFootballCompetitionAssessments: (
      entityId: string,
      athleteId: string,
      query?: { seasonCycleId?: string | null },
    ) => {
      const base = `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/football/competition-assessments`;
      const seasonCycleId = query?.seasonCycleId?.trim() ?? "";
      if (seasonCycleId === "") return base;
      const params = new URLSearchParams();
      params.set("seasonCycleId", seasonCycleId);
      return `${base}?${params.toString()}`;
    },
    athleteSportMetricsFootballCompetitionAssessment: (
      entityId: string,
      athleteId: string,
      assessmentId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/football/competition-assessments/${encodeURIComponent(assessmentId)}`,
    athleteSportMetricsFootballCompetitionAssessmentSubmit: (
      entityId: string,
      athleteId: string,
      assessmentId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/football/competition-assessments/${encodeURIComponent(assessmentId)}/submit`,
    athleteSportMetricsFootballCoachPracticeRatings: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/football/coach-practice-ratings`,
    athleteSportMetricsBasketballWeeklySummary: (
      entityId: string,
      athleteId: string,
      query: { trainingPlanVersionId: string },
    ) => {
      const base =
        `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/basketball/weekly-summary`;
      const params = new URLSearchParams();
      params.set("trainingPlanVersionId", query.trainingPlanVersionId);
      return `${base}?${params.toString()}`;
    },
    athleteSportMetricsBasketballWeeklySummaryHistory: (
      entityId: string,
      athleteId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/basketball/weekly-summary/history`,
    athleteSportMetricsBasketballCoachPracticeRatings: (
      entityId: string,
      athleteId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/basketball/coach-practice-ratings`,
    athleteSportMetricsBasketballCompetitionAssessments: (
      entityId: string,
      athleteId: string,
      query?: { seasonCycleId?: string },
    ) => {
      const base =
        `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/basketball/competition-assessments`;
      const seasonCycleId = query?.seasonCycleId?.trim() ?? "";
      if (seasonCycleId === "") return base;
      const params = new URLSearchParams();
      params.set("seasonCycleId", seasonCycleId);
      return `${base}?${params.toString()}`;
    },
    athleteSportMetricsBasketballCompetitionAssessment: (
      entityId: string,
      athleteId: string,
      assessmentId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/basketball/competition-assessments/${encodeURIComponent(assessmentId)}`,
    athleteSportMetricsBasketballCompetitionAssessmentSubmit: (
      entityId: string,
      athleteId: string,
      assessmentId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/basketball/competition-assessments/${encodeURIComponent(assessmentId)}/submit`,
    athleteSportMetricsGolfCoachPracticeRatings: (
      entityId: string,
      athleteId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/golf/coach-practice-ratings`,
    athleteSportMetricsGolfCompetitions: (
      entityId: string,
      athleteId: string,
      query?: { seasonCycleId?: string },
    ) => {
      const base =
        `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/golf/competitions`;
      const seasonCycleId = query?.seasonCycleId?.trim() ?? "";
      if (seasonCycleId === "") return base;
      const params = new URLSearchParams();
      params.set("seasonCycleId", seasonCycleId);
      return `${base}?${params.toString()}`;
    },
    athleteSportMetricsGolfCompetitionHistory: (
      entityId: string,
      athleteId: string,
      query: { seasonCycleId: string },
    ) => {
      const base =
        `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/golf/competitions/history`;
      const params = new URLSearchParams();
      params.set("seasonCycleId", query.seasonCycleId);
      return `${base}?${params.toString()}`;
    },
    athleteSportMetricsGolfCompetition: (
      entityId: string,
      athleteId: string,
      competitionId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/golf/competitions/${encodeURIComponent(competitionId)}`,
    athleteSportMetricsGolfCompetitionSubmit: (
      entityId: string,
      athleteId: string,
      competitionId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/golf/competitions/${encodeURIComponent(competitionId)}/submit`,
    athleteSportMetricsGolfCompetitionCoachAssessments: (
      entityId: string,
      athleteId: string,
      competitionId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/sport-metrics/golf/competitions/${encodeURIComponent(competitionId)}/coach-assessments`,
    athleteWearableProviders: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/wearables/providers`,
    athleteWearableConnections: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/wearables/connections`,
    athleteWearableConnect: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/wearables/connect`,
    athleteWearableConnectionRefresh: (
      entityId: string,
      athleteId: string,
      connectionId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/wearables/connections/${encodeURIComponent(connectionId)}/refresh`,
    athleteWearableConnectionIngest: (
      entityId: string,
      athleteId: string,
      connectionId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/wearables/connections/${encodeURIComponent(connectionId)}/ingest`,
    /** GET/POST — training plan level validation (coach review). */
    athleteTrainingPlanLevelValidation: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-generation/level-validation`,
    athleteTrainingPlanReadiness: (
      entityId: string,
      athleteId: string,
      query?: {
        generationDomain?: string;
        seasonCycleId?: string | null;
        sportCode?: string | null;
      },
    ) => {
      const base =
        `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-generation/readiness`;
      const params = new URLSearchParams();
      if (query?.generationDomain) {
        params.set("generationDomain", query.generationDomain);
      }
      if (query?.seasonCycleId) {
        params.set("seasonCycleId", query.seasonCycleId);
      }
      const sportCode = query?.sportCode?.trim() ?? "";
      if (sportCode !== "") {
        params.set("sportCode", sportCode);
      }
      const text = params.toString();
      return text ? `${base}?${text}` : base;
    },
    athleteTrainingPlanWorkloadAssessment: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-generation/workload-assessment`,
    athleteTrainingPlanWorkloadAssessmentLatest: (
      entityId: string,
      athleteId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-generation/workload-assessment/latest`,
    athleteTrainingPlanUpstreamPlanningContext: (
      entityId: string,
      athleteId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-generation/upstream-planning-context`,
    athleteTrainingPlanPlanningContextLock: (
      entityId: string,
      athleteId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-generation/planning-context/lock`,
    athleteTrainingPlanCompleteness: (
      entityId: string,
      athleteId: string,
      query?: { sportCode?: string | null },
    ) => {
      const base =
        `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-generation/completeness`;
      const sportCode = query?.sportCode?.trim() ?? "";
      if (sportCode === "") return base;
      const params = new URLSearchParams();
      params.set("sportCode", sportCode);
      return `${base}?${params.toString()}`;
    },
    athleteTrainingPlanExecute: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-generation/execute`,
    athleteTrainingPlanGenerationJobs: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-generation/jobs`,
    athleteTrainingPlanGenerationJobById: (
      entityId: string,
      athleteId: string,
      jobId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-generation/jobs/${encodeURIComponent(jobId)}`,
    athleteTrainingPlanPersistDraft: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-generation/persist-draft`,
    athleteTrainingPlanLatestDomainDraft: (
      entityId: string,
      athleteId: string,
      generationDomain: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-generation/domain-drafts/latest?generationDomain=${encodeURIComponent(generationDomain)}`,
    athleteTrainingPlanDomainDraftRevisionContext: (
      entityId: string,
      athleteId: string,
      generationDomain: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-generation/domain-drafts/revision-context?generationDomain=${encodeURIComponent(generationDomain)}`,
    athleteTrainingPlanDomainDraftRevisionOptions: (
      entityId: string,
      athleteId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-generation/domain-drafts/revision-options`,
    athleteTrainingPlanDomainHistory: (
      entityId: string,
      athleteId: string,
      generationDomain: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-management/domains/${encodeURIComponent(generationDomain)}/history`,
    athleteTrainingPlanDomainHistoryDetail: (
      entityId: string,
      athleteId: string,
      generationDomain: string,
      domainPlanId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-management/domains/${encodeURIComponent(generationDomain)}/history/${encodeURIComponent(domainPlanId)}`,
    athleteTrainingPlanSubmitReview: (
      entityId: string,
      athleteId: string,
      planId: string,
      versionId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plans/${encodeURIComponent(planId)}/versions/${encodeURIComponent(versionId)}/submit-review`,
    athleteTrainingPlanHeadApprove: (
      entityId: string,
      athleteId: string,
      planId: string,
      versionId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plans/${encodeURIComponent(planId)}/versions/${encodeURIComponent(versionId)}/head-approve`,
    athleteTrainingPlanDomainApprove: (
      entityId: string,
      athleteId: string,
      planId: string,
      versionId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plans/${encodeURIComponent(planId)}/versions/${encodeURIComponent(versionId)}/domain-approve`,
    athleteTrainingPlanRequestRevision: (
      entityId: string,
      athleteId: string,
      planId: string,
      versionId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plans/${encodeURIComponent(planId)}/versions/${encodeURIComponent(versionId)}/request-revision`,
    athleteTrainingPlanRelease: (
      entityId: string,
      athleteId: string,
      planId: string,
      versionId: string,
    ) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plans/${encodeURIComponent(planId)}/versions/${encodeURIComponent(versionId)}/release`,
    athleteTrainingPlanSkillsRevise: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-generation/skills/revise`,
    athleteTrainingPlanNutritionRevise: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-generation/nutrition/revise`,
    athleteTrainingPlanSandcRevise: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-generation/sandc/revise`,
    athleteWeeklyPlanJournal: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/weekly-plan-journal`,
    athleteTodayPlan: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/today-plan`,
    athleteFynAssistantQuery: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/fyn-assistant/query`,
    athleteFynAssistantHistory: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/fyn-assistant/history`,
    athleteTrainingPlanDomainSummary: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-management/domain-summary`,
    athleteTrainingPlanWorkspace: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-management/workspace`,
    athleteTrainingPlanNextCycle: (entityId: string, athleteId: string) =>
      `/entities/${encodeURIComponent(entityId)}/athletes/${encodeURIComponent(athleteId)}/training-plan-management/next-cycle`,
  },
  academies: {
    root: "/academies",
    me: "/academies/me",
    meCoaches: "/academies/me/coaches",
    meCoachFunctions: "/academies/me/coach-functions",
    meAthletes: "/academies/me/athletes",
    meCoach: (coachUserId: string) =>
      `/academies/me/coaches/${encodeURIComponent(coachUserId)}`,
    athletes: (academyId: string) =>
      `/academies/${encodeURIComponent(academyId)}/athletes`,
    coaches: (academyId: string) =>
      `/academies/${encodeURIComponent(academyId)}/coaches`,
  },
  nutrition: {
    usdaSearch: (q: string) =>
      `/nutrition/usda/search?q=${encodeURIComponent(q.trim())}`,
  },
  nutritionCatalog: {
    root: "/nutrition-catalog",
    byId: (id: string) => `/nutrition-catalog/${encodeURIComponent(id)}`,
    bySource: (sourceSystem: string, sourceFoodCode: string) =>
      `/nutrition-catalog/source/${encodeURIComponent(sourceSystem)}/${encodeURIComponent(sourceFoodCode)}`,
  },
  exerciseCatalog: {
    root: "/exercise-catalog",
    byId: (id: string) => `/exercise-catalog/${encodeURIComponent(id)}`,
    bySource: (sourceSystem: string, sourceExternalId: string) =>
      `/exercise-catalog/source/${encodeURIComponent(sourceSystem)}/${encodeURIComponent(sourceExternalId)}`,
  },
  rag: {
    appAnswer: "/rag/app/answer",
  },
  me: {
    /** GET — bootstrap app context (`user`, `academy`, `access`, …). Replaces legacy `/app/access-context`. */
    appContext: "/me/app-context",
  },
  chat: {
    athleteCoaches: "/api/chat/athlete/coaches",
    coachAthletes: "/api/chat/coach/athletes",
    conversations: "/api/chat/conversations",
    unreadCount: "/api/chat/unread-count",
    conversationMessages: (conversationId: string) =>
      `/api/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
  },
  /** Coach module — Slice 1 dashboard APIs. */
  coach: {
    meDashboard: "/coach/me/dashboard",
    assignedAthletes: "/coach/me/assigned-athletes",
  },
  trainingSessions: {
    plannedSessionAdherenceEvents: (plannedSessionId: string) =>
      `/training-sessions/planned-sessions/${encodeURIComponent(plannedSessionId)}/adherence-events`,
  },
  trainingPlans: {
    byId: (planId: string) => `/training-plans/${encodeURIComponent(planId)}`,
  },
  trainingPlanManagement: {
    versions: (planId: string) =>
      `/training-plan-management/${encodeURIComponent(planId)}/versions`,
    activeDetail: (planId: string, generationDomain?: string) => {
      const base = `/training-plan-management/${encodeURIComponent(planId)}/active/detail`;
      const domain = generationDomain?.trim() ?? "";
      if (domain === "") return base;
      return `${base}?generationDomain=${encodeURIComponent(domain)}`;
    },
  },
  athletes: {
    me: "/athletes/me",
  },
  seasonCycles: {
    root: "/season-cycles",
    byEntity: (entityId: string) =>
      `/season-cycles/entity/${encodeURIComponent(entityId)}`,
    byId: (seasonCycleId: string) =>
      `/season-cycles/${encodeURIComponent(seasonCycleId)}`,
    phase: "/season-cycles/phase",
    phaseById: (phaseId: string) =>
      `/season-cycles/phases/${encodeURIComponent(phaseId)}`,
    phases: (seasonCycleId: string) =>
      `/season-cycles/${encodeURIComponent(seasonCycleId)}/phases`,
  },
  goals: {
    root: "/goals",
    byAthlete: (athleteId: string) =>
      `/goals/athlete/${encodeURIComponent(athleteId)}`,
    byId: (goalId: string) => `/goals/${encodeURIComponent(goalId)}`,
    patchStatus: (goalId: string) =>
      `/goals/${encodeURIComponent(goalId)}/status`,
  },
  goalLibrary: (query: {
    sport: string;
    seasonPhase?: string | null;
    level?: string | null;
    categoryKey?: string | null;
  }) => {
    const params = new URLSearchParams();
    params.set("sport", query.sport);
    const seasonPhase = query.seasonPhase?.trim() ?? "";
    if (seasonPhase !== "") params.set("seasonPhase", seasonPhase);
    const level = query.level?.trim() ?? "";
    if (level !== "") params.set("level", level);
    const categoryKey = query.categoryKey?.trim() ?? "";
    if (categoryKey !== "") params.set("categoryKey", categoryKey);
    return `/goal-library?${params.toString()}`;
  },
} as const;
