import { paths } from "@/config/endpoints";
import { adaptBackendSuccess } from "@/lib/api/adaptBackendSuccess";
import {
  apiRequest,
  isNormalizedApiError,
  type NormalizedApiError,
} from "@/lib/apiClient";
import type { GenerationDomain } from "@/lib/coachAuthority";
import { applySkillVideoFields, normalizeSkillExerciseVideoRecord } from "@/lib/skillExerciseVideo";
import type { TrainingPlanPendingRevisionRequest } from "@/types/trainingPlanWorkspace";

type AnyRecord = Record<string, unknown>;
const TRAINING_PLAN_EXECUTE_TIMEOUT_MS = 480_000;
/** Persist-draft POST can carry large planner payloads after AI generation. */
const TRAINING_PLAN_PERSIST_DRAFT_TIMEOUT_MS = 480_000;
/** Latest-domain-draft GET can return large day/session graphs. */
const TRAINING_PLAN_LATEST_DOMAIN_DRAFT_TIMEOUT_MS = 60_000;
/** Active/detail can return large persisted plan graphs and is needed for assistant plan viewing. */
const TRAINING_PLAN_ACTIVE_DETAIL_TIMEOUT_MS = 60_000;
/** Locked upstream context can aggregate season, workload, and goals after multi-domain plans exist. */
const TRAINING_PLAN_UPSTREAM_CONTEXT_TIMEOUT_MS = 60_000;
/** Domain summary aggregates per-domain plan status for Head Coach submitted-plan review. */
const TRAINING_PLAN_DOMAIN_SUMMARY_TIMEOUT_MS = 60_000;
/** Level-validation-related readiness/completeness reads should tolerate slow pre-MVP demo data assembly. */
const TRAINING_PLAN_READINESS_TIMEOUT_MS = 60_000;
const TRAINING_PLAN_COMPLETENESS_TIMEOUT_MS = 60_000;
const TRAINING_PLAN_WORKLOAD_ASSESSMENT_TIMEOUT_MS = 60_000;
/** Weekly journal and today plan on athlete/coach dashboards can be slow for large plans. */
const ATHLETE_DASHBOARD_PLAN_FETCH_TIMEOUT_MS = 240_000;
type WorkloadAssessmentValue =
  | string
  | number
  | boolean
  | Array<string | number | boolean>;

function asRecord(value: unknown): AnyRecord | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as AnyRecord;
}

function collectRecords(value: unknown): AnyRecord[] {
  const out: AnyRecord[] = [];
  const seen = new Set<AnyRecord>();

  function visit(node: unknown): void {
    const record = asRecord(node);
    if (!record || seen.has(record)) return;
    seen.add(record);
    out.push(record);

    for (const child of Object.values(record)) {
      if (Array.isArray(child)) {
        for (const item of child) visit(item);
      } else {
        visit(child);
      }
    }
  }

  visit(value);
  return out;
}

function readStringKey(records: AnyRecord[], keys: readonly string[]): string | null {
  for (const key of keys) {
    for (const record of records) {
      const value = record[key];
      if (typeof value !== "string") continue;
      const trimmed = value.trim();
      if (trimmed !== "") return trimmed;
    }
  }
  return null;
}

function readNumberKey(records: AnyRecord[], keys: readonly string[]): number | null {
  for (const key of keys) {
    for (const record of records) {
      const value = record[key];
      if (typeof value === "number" && Number.isFinite(value)) {
        return value;
      }
    }
  }
  return null;
}

function readBooleanKey(records: AnyRecord[], keys: string[]): boolean | null {
  for (const key of keys) {
    for (const record of records) {
      const value = record[key];
      if (typeof value === "boolean") {
        return value;
      }
    }
  }
  return null;
}

function readStringListKey(records: AnyRecord[], keys: string[]): string[] {
  for (const key of keys) {
    for (const record of records) {
      const value = record[key];
      if (!Array.isArray(value)) continue;
      const items = value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter((item) => item !== "");
      return items;
    }
  }
  return [];
}

function readScalarText(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return String(value);
  return null;
}

function serializeExactValue(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  try {
    const text = JSON.stringify(value);
    return typeof text === "string" && text.trim() !== "" ? text : null;
  } catch {
    return null;
  }
}

function readBlockerListKey(records: AnyRecord[], keys: string[]): string[] {
  for (const key of keys) {
    for (const record of records) {
      const value = record[key];
      if (!Array.isArray(value)) continue;
      const items = value
        .map((item) => {
          const scalar = readScalarText(item);
          if (scalar) return scalar;
          const nestedRecords = collectRecords(item);
          return readStringKey(nestedRecords, [
            "message",
            "reason",
            "description",
            "detail",
            "blocker",
            "label",
            "name",
            "code",
          ]) ?? serializeExactValue(item);
        })
        .filter((item): item is string => typeof item === "string" && item.trim() !== "")
        .filter((item, index, arr) => arr.indexOf(item) === index);
      return items;
    }
  }
  return [];
}

function readDetailValue(value: unknown): WorkloadAssessmentValue | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed === "" ? undefined : trimmed;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (!Array.isArray(value)) return undefined;

  const items = value
    .filter((item): item is string | number | boolean => (
      typeof item === "string" || typeof item === "number" || typeof item === "boolean"
    ))
    .map((item) => (typeof item === "string" ? item.trim() : item))
    .filter((item) => item !== "");

  return items.length > 0 ? items : undefined;
}

function assertIds(entityId: string, athleteId: string): {
  entityId: string;
  athleteId: string;
} {
  const e = entityId.trim();
  const a = athleteId.trim();
  if (e === "" || a === "") {
    throw {
      message: "entity id and athlete id are required",
      status: 400,
      code: "ENTITY_OR_ATHLETE_ID_REQUIRED",
    } satisfies NormalizedApiError;
  }
  return { entityId: e, athleteId: a };
}

export type CoachAthleteTrainingPlanReadiness = {
  readinessStatus: string | null;
  planningEligibilityStatus: string | null;
  validatedLevel: string | null;
  validationStatus: string | null;
  appCompleteness: string | null;
  isReady: boolean | null;
  canGenerate: boolean | null;
  /** Backend ownership / gate for this readiness request scope. */
  canGeneratePlan: boolean | null;
  canGenerateCurrentDomainPlan: boolean | null;
  blockers: string[];
  missingRequiredFields: string[];
  /** When backend echoes athlete sport context for generation requests */
  sportCode: string | null;
};

export type CoachAthleteTrainingPlanWorkloadAssessment = {
  /** Optional; parsed when API includes athlete scoping */
  athleteId: string | null;
  workloadClassification: {
    sportCode: string | null;
    ageBand: string | null;
    validatedLevel: string | null;
    weeklyTrainingHours: number | null;
    recommendedMinHours: number | null;
    recommendedMaxHours: number | null;
    status: string | null;
    reason: string | null;
    recommendation: string | null;
  } | null;
  assessmentStatus: string | null;
  readinessLevel: string | null;
  workloadFlags: WorkloadAssessmentValue | null;
  restrictionSummary: string | null;
  explanation: string | null;
  additionalDetails: Record<string, WorkloadAssessmentValue>;
  rawPayloadText: string | null;
};

export type CoachAthleteUpstreamPlanningContext = {
  planningContextLocked: boolean;
  upstreamPlanningContextLocked: boolean;
  planWindow: {
    startDate: string | null;
    endDate: string | null;
  } | null;
  seasonCycleId: string | null;
  goalIds: string[];
  startDate: string | null;
  endDate: string | null;
  phase: string | null;
  workloadSummary: {
    weeklyTrainingHours: number | null;
    recommendedMinHours: number | null;
    recommendedMaxHours: number | null;
    status: string | null;
    sportCode: string | null;
    validatedLevel: string | null;
  };
  season: {
    phaseName: string | null;
    phaseCode: string | null;
    seasonCycleId: string | null;
    sport: string | null;
  } | null;
  workload: {
    weeklyTrainingHours: number | null;
    recommendedMinHours: number | null;
    recommendedMaxHours: number | null;
    status: string | null;
    sportCode: string | null;
    sport: string | null;
    ageBand: string | null;
    validatedLevel: string | null;
    classificationStatus: string | null;
    trainingLoadStatus: string | null;
    recommendedRange: {
      minHours: number | null;
      maxHours: number | null;
      label: string | null;
    } | null;
    restrictionSummary: string | null;
    summary: string | null;
  } | null;
  goals: Array<{
    goalId: string | null;
    goalName: string | null;
    name: string | null;
    description: string | null;
    successCriteria: string | null;
  }>;
  planningContext: {
    seasonCycleId: string | null;
    goalIds: string[];
    lockedGoalIds: string[];
    startDate: string | null;
    endDate: string | null;
    phase: string | null;
    validatedLevel: string | null;
    season: {
      phaseName: string | null;
      phaseCode: string | null;
      seasonCycleId: string | null;
      sport: string | null;
    } | null;
    workload: {
      weeklyTrainingHours: number | null;
      recommendedMinHours: number | null;
      recommendedMaxHours: number | null;
      status: string | null;
      sportCode: string | null;
      sport: string | null;
      ageBand: string | null;
      validatedLevel: string | null;
      classificationStatus: string | null;
      trainingLoadStatus: string | null;
      recommendedRange: {
        minHours: number | null;
        maxHours: number | null;
        label: string | null;
      } | null;
      restrictionSummary: string | null;
      summary: string | null;
    } | null;
    goals: Array<{
      goalId: string | null;
      goalName: string | null;
      name: string | null;
      description: string | null;
      successCriteria: string | null;
    }>;
  };
  blockers: string[];
  raw: unknown;
};

function safeJsonPreview(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  try {
    const text = JSON.stringify(value, null, 2);
    return typeof text === "string" && text.trim() !== "" ? text : null;
  } catch {
    return null;
  }
}

export type CoachAthleteTrainingPlanCompleteness = {
  completenessStatus: string | null;
  summary: string | null;
  missingRequiredFields: string[];
};

export type TrainingPlanGenerationDomain = GenerationDomain;
export type TrainingPlanStatus =
  | "AI_GENERATED"
  | "ASSISTANT_COACH_APPROVED"
  | "HEAD_COACH_APPROVED"
  | "ACTIVE";

function readTrainingPlanGenerationDomain(
  value: string | null | undefined,
): TrainingPlanGenerationDomain | null {
  const normalized = value?.trim().toUpperCase() ?? "";
  if (normalized === "SKILLS" || normalized === "NUTRITION" || normalized === "S_AND_C") {
    return normalized;
  }
  return null;
}

export type CoachAthleteTrainingPlanExecuteResult = {
  executionDecision: {
    executed: boolean | null;
    reason: string | null;
  } | null;
  completenessDecision: {
    canGenerate: boolean | null;
    missingRequirements: string[];
  } | null;
  generatedPlannerCandidate: unknown;
  generationContextSnapshot: unknown;
  raw: unknown;
};

export type TrainingPlanGenerationJobStatus =
  | "QUEUED"
  | "RUNNING"
  | "COMPLETED"
  | "FAILED";

export type TrainingPlanGenerationJobStage = string | null;

export type CoachAthleteTrainingPlanGenerationJob = {
  jobId: string | null;
  domain: TrainingPlanGenerationDomain | null;
  status: TrainingPlanGenerationJobStatus | null;
  progressPercent: number | null;
  progressStage: TrainingPlanGenerationJobStage;
  progressMessage: string | null;
  errorMessage: string | null;
  raw: unknown;
};

export type CoachAthleteTrainingPlanPersistDraftResult = {
  trainingPlanId: string | null;
  trainingPlanVersionId: string | null;
  versionNumber: number | null;
  status: string | null;
  daysCreated: number | null;
  sessionsCreated: number | null;
  itemsPersisted: number | null;
  raw: unknown;
};

export type CoachAthleteGeneratedDraftItem = {
  order: number | null;
  itemType: string | null;
  skillCode?: string | null;
  exerciseCatalogItemId: string | null;
  nutritionCatalogItemId: string | null;
  primaryGoalId: string | null;
  primaryGoalName: string | null;
  label: string | null;
  summary: string | null;
  serving: string | null;
  quantity: number | null;
  unit: string | null;
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  fiber: number | null;
  timing: string | null;
  sets: string | null;
  durationMinutes: number | null;
  reps: string | null;
  intensity: string | null;
  notes: string | null;
  /** Response-only YouTube URLs on S&C exercises; omit when empty. */
  videos?: string[];
  /** Exact Skills video URL from the backend, or "" when the exercise has no video. */
  mediaVideoUrl?: string;
  /** Backend sport metadata. videoCorrelation is CH, CM, or CL only when a video URL exists. */
  sportSpecificMetadata?: Record<string, unknown>;
};

export type CoachAthleteGeneratedDraftSession = {
  sessionIndex: number | null;
  title: string | null;
  objective: string | null;
  plannedDurationMinutes: number | null;
  intensity: string | null;
  items: CoachAthleteGeneratedDraftItem[];
};

export type CoachAthleteGeneratedDraftDay = {
  dayIndex: number | null;
  date: string | null;
  /** Backend weekday label when the plan sends one separately from `date`. */
  weekday: string | null;
  dayFocus: string | null;
  notes: string | null;
  /** Authoritative rest-day flag from the backend; missing/non-boolean values parse as null. */
  isRestDay: boolean | null;
  estimatedDailyCalories: number | null;
  targetCalorieMin: number | null;
  targetCalorieMax: number | null;
  calorieAdequacyStatus: string | null;
  estimatedCarbohydrateGrams: number | null;
  targetCarbohydrateMinGrams: number | null;
  targetCarbohydrateMaxGrams: number | null;
  estimatedProteinGrams: number | null;
  targetProteinMinGrams: number | null;
  targetProteinMaxGrams: number | null;
  estimatedFatGrams: number | null;
  targetFatMinGrams: number | null;
  targetFatMaxGrams: number | null;
  estimatedFiberGrams: number | null;
  targetFiberMinGrams: number | null;
  targetFiberMaxGrams: number | null;
  macroAdequacyStatus: string | null;
  sessions: CoachAthleteGeneratedDraftSession[];
};

export type CoachAthleteLatestDomainDraftRevision = {
  feedback: string | null;
  changeSummary: string[];
};

export type CoachAthleteLatestDomainDraft = {
  trainingPlanId: string | null;
  trainingPlanVersionId: string | null;
  versionNumber: number | null;
  status: string | null;
  source: string | null;
  revision: CoachAthleteLatestDomainDraftRevision | null;
  durationDays: number | null;
  daysCreated: number | null;
  sessionsCreated: number | null;
  itemsPersisted: number | null;
  days: CoachAthleteGeneratedDraftDay[];
  raw: unknown;
};

export type CoachAthleteDomainDraftRevisionContextRef = {
  generationDomain: TrainingPlanGenerationDomain | null;
  trainingPlanId: string | null;
  trainingPlanVersionId: string | null;
  versionId: string | null;
  versionNumber: number | null;
  status: string | null;
  raw: unknown;
};

export type CoachAthleteDomainDraftRevisionChangeOption = {
  changeType: string | null;
  label: string | null;
  description: string | null;
  raw: unknown;
};

export type CoachAthleteDomainDraftRevisionContext = {
  generationDomain: TrainingPlanGenerationDomain | null;
  draft: CoachAthleteLatestDomainDraft | null;
  ref: CoachAthleteDomainDraftRevisionContextRef | null;
  status: string | null;
  version: unknown;
  targetMap: unknown;
  planningBriefSummary: unknown;
  lockedPlanningContextSummary: unknown;
  allowedChangeTypes: string[];
  changeOptions: CoachAthleteDomainDraftRevisionChangeOption[];
  requiredInput: unknown;
  raw: unknown;
};

/**
 * Identifies the draft slot a coach wants revision options for. `tags` is UI-defaulted to [].
 * `itemKey` and `currentId` are optional: ADD_ITEM requests target a whole SESSION/meal and omit
 * these item-level fields entirely (the backend rejects them when sent as null).
 */
export type CoachAthleteDomainDraftRevisionOptionTarget = {
  dayKey: string | null;
  sessionKey: string | null;
  itemKey?: string | null;
  itemType: string | null;
  currentId?: string | null;
  label: string | null;
  tags: string[];
};

/**
 * Domain-specific `itemType` sent on ADD_ITEM SESSION targets so the backend knows what kind of
 * item is being added: SKILLS → "SKILL", NUTRITION → "NUTRITION", S_AND_C → "EXERCISE".
 */
export function domainDraftAddItemTargetItemType(
  domain: TrainingPlanGenerationDomain,
): string {
  if (domain === "NUTRITION") return "NUTRITION";
  if (domain === "S_AND_C") return "EXERCISE";
  return "SKILL";
}

export type CoachAthleteDomainDraftRevisionOptionSource = "DB" | "CATALOG" | "CURRENT_PLAN";

/**
 * Which kind of revision option the backend should return. REPLACEMENT swaps an existing item;
 * ADD_ITEM returns approved additions (drills / catalog food items / exercises) for a session.
 */
export type CoachAthleteDomainDraftRevisionOptionKind = "REPLACEMENT" | "ADD_ITEM";

/** A single DB/catalog/current-plan backed replacement option ranked by the backend. */
export type CoachAthleteDomainDraftRevisionOption = {
  id: string;
  rank: number | null;
  label: string;
  domain: string | null;
  optionKind: string;
  source: CoachAthleteDomainDraftRevisionOptionSource;
  score: number | null;
  reason: string | null;
  goalIds: string[];
  targetTags: string[];
  safetyTags: string[];
  levelTags: string[];
  /** Explicit Skills drill identity supplied by the backend. */
  skillCode?: string;
  /** Explicit Skills catalog identity supplied by the backend. */
  catalogItemId?: string;
  /**
   * Authoritative catalog reference for Nutrition options, taken from the backend's explicit
   * top-level `nutritionCatalogItemId` field. Never inferred from `metadata`, `label`, or `id`.
   */
  nutritionCatalogItemId?: string;
  /** Authoritative catalog reference for S&C options. */
  exerciseCatalogItemId?: string;
  /**
   * Complete canonical food item for a Nutrition option, supplied by the backend. For ADD_ITEM /
   * REPLACE_ITEM this is submitted verbatim as the revision patch's `item` (identity, serving, and
   * every nutrition value preserved). Absent when the backend does not supply one, which blocks
   * Apply Revision. Never rebuilt from `label` or `metadata`.
   */
  item?: TrainingPlanRevisionPatchItem | null;
  metadata: unknown;
};

export type CoachAthleteDomainDraftRevisionOptionsResult = {
  generationDomain: TrainingPlanGenerationDomain | null;
  target: CoachAthleteDomainDraftRevisionOptionTarget | null;
  options: CoachAthleteDomainDraftRevisionOption[];
};

export type FetchCoachAthleteDomainDraftRevisionOptionsPayload = {
  generationDomain: TrainingPlanGenerationDomain;
  trainingPlanId: string;
  trainingPlanVersionId: string;
  target: CoachAthleteDomainDraftRevisionOptionTarget;
  coachRequest: string;
  optionKind?: CoachAthleteDomainDraftRevisionOptionKind;
  limit?: number;
};

/** When persist-draft times out client-side but the draft exists, map latest draft → persist result shape. */
export function persistDraftResultFromLatestDomainDraft(
  draft: CoachAthleteLatestDomainDraft,
): CoachAthleteTrainingPlanPersistDraftResult {
  return {
    trainingPlanId: draft.trainingPlanId,
    trainingPlanVersionId: draft.trainingPlanVersionId,
    versionNumber: draft.versionNumber,
    status: draft.status,
    daysCreated: draft.daysCreated,
    sessionsCreated: draft.sessionsCreated,
    itemsPersisted: draft.itemsPersisted,
    raw: draft.raw,
  };
}

export type CoachPersistedTrainingPlanGoal = {
  goalId: string | null;
  goalName: string | null;
  goalType: string | null;
  goalCategory: string | null;
};

export type CoachPersistedTrainingPlan = {
  id: string;
  athleteId: string | null;
  entityId: string | null;
  seasonCycleId: string | null;
  name: string | null;
  description: string | null;
  status: string | null;
  planSource: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  goals: CoachPersistedTrainingPlanGoal[];
  raw: unknown;
};

export type CoachPersistedTrainingPlanVersion = {
  id: string;
  trainingPlanId: string;
  versionNumber: number | null;
  startDate: string | null;
  endDate: string | null;
  source: string | null;
  status: string | null;
  isActiveVersion: boolean | null;
  isApproved: boolean | null;
  createdAt: string | null;
  updatedAt: string | null;
  raw: unknown;
};

export type TrainingPlanConstraintComplianceStatus =
  | "COMPLIANT"
  | "APPLIED"
  | "PARTIAL_EVIDENCE"
  | "NOT_AVAILABLE"
  | string;

export type TrainingPlanConstraintComplianceSummary = {
  status: TrainingPlanConstraintComplianceStatus | null;
  detectedConstraints: unknown[];
  appliedInPlan: unknown[];
  evidence: unknown[];
  raw: unknown;
};

export type CoachTrainingPlanDomainHistoryRow = {
  planId: string | null;
  domainPlanId: string | null;
  versionId: string | null;
  versionNumber: number | null;
  domain: TrainingPlanGenerationDomain | null;
  weekStartDate: string | null;
  weekEndDate: string | null;
  status: string | null;
  releasedAt: string | null;
  releasedBy: string | null;
  viewOnly: boolean | null;
  raw: unknown;
};

export type CoachTrainingPlanDomainHistoryDetail = CoachTrainingPlanDomainHistoryRow & {
  planContent: CoachPersistedTrainingPlanActiveDetail;
};

export type GovernedTrainingPlanWorkflowAction =
  | "SUBMIT_REVIEW"
  | "HEAD_APPROVE"
  | "REQUEST_REVISION"
  | "RELEASE";

export type DomainPlanSummaryItem = {
  trainingPlanId: string | null;
  versionId: string | null;
  latestVersionId: string | null;
  approvedVersionId: string | null;
  activeVersionId: string | null;
  versionNumber: number | null;
  status: string | null;
  generationDomain: string | null;
};

export type DomainPlanSummary = {
  SKILLS: DomainPlanSummaryItem;
  NUTRITION: DomainPlanSummaryItem;
  S_AND_C: DomainPlanSummaryItem;
};

export type WeeklyJournalDomainStatus = "RELEASED" | "NOT_RELEASED";

export type CoachPersistedTrainingPlanDetailSection = {
  key: string;
  items: CoachAthleteGeneratedDraftItem[];
  raw: unknown;
};

export type CoachPersistedTrainingPlanDetailSession = {
  id: string;
  trainingDayId: string | null;
  title: string | null;
  description: string | null;
  plannedStartTime: string | null;
  plannedEndTime: string | null;
  plannedDurationMinutes: number | null;
  sessionOrder: number | null;
  sessionType: string | null;
  assignedCoachId: string | null;
  objective: string | null;
  intensity: string | null;
  sessionStructureSections: CoachPersistedTrainingPlanDetailSection[];
  sessionStructureRaw: unknown;
};

export type CoachPersistedTrainingPlanDetailDay = {
  id: string;
  date: string | null;
  /** Backend weekday label when the plan sends one separately from `date`. */
  weekday: string | null;
  dayIndex: number | null;
  weekNumber: number | null;
  isRestDay: boolean | null;
  plannedLoadMinutes: number | null;
  notes: string | null;
  trainingPlanVersionId: string | null;
  sessions: CoachPersistedTrainingPlanDetailSession[];
};

export type CoachPersistedTrainingPlanActiveDetail = {
  selectedVersionRule: string | null;
  generationDomain: string | null;
  allowedActions: GovernedTrainingPlanWorkflowAction[];
  releaseMode: string | null;
  pendingRevisionRequest?: TrainingPlanPendingRevisionRequest | null;
  constraintComplianceSummary: TrainingPlanConstraintComplianceSummary | null;
  plan: CoachPersistedTrainingPlan;
  version: CoachPersistedTrainingPlanVersion;
  days: CoachPersistedTrainingPlanDetailDay[];
  raw: unknown;
};

export type AthleteWeeklyPlanJournalDomainEntry = {
  status: WeeklyJournalDomainStatus;
  planId: string | null;
  versionId: string | null;
  planGeneratorCoachProfileId?: string | null;
};

export type AthleteWeeklyPlanJournalDay = {
  date: string;
  dayNumber: number;
  skills: unknown[];
  nutrition: unknown[];
  sandc: unknown[];
};

export type AthleteWeeklyPlanJournal = {
  athleteId: string;
  entityId: string;
  weekStartDate: string;
  weekEndDate: string;
  domains: Record<TrainingPlanGenerationDomain, AthleteWeeklyPlanJournalDomainEntry>;
  days: AthleteWeeklyPlanJournalDay[];
  raw: unknown;
};

export type AthleteTodayPlan = {
  athleteId: string;
  entityId: string;
  date: string;
  domains: Record<TrainingPlanGenerationDomain, AthleteWeeklyPlanJournalDomainEntry>;
  skills: unknown[];
  nutrition: unknown[];
  sandc: unknown[];
  raw: unknown;
};

/** Structured item carried inside a deterministic {@link TrainingPlanRevisionPatch}. */
export type TrainingPlanRevisionPatchItem = {
  /** Skills item operations identify the DB-backed drill; canonical metadata remains backend-owned. */
  skillCode?: string;
  catalogItemId?: string;
  exerciseCatalogItemId?: string;
  durationMinutes?: number;
  sets?: number;
  reps?: string | number;
  nutritionCatalogItemId?: string | null;
  itemType?: string | null;
  label?: string | null;
  serving?: string | null;
  calories?: number | null;
  protein?: number | null;
  carbs?: number | null;
  fat?: number | null;
  fiber?: number | null;
  timing?: string | null;
  notes?: string | null;
  /** Exact Skills video URL returned for a replacement or saved drill. "" clears a previous video. */
  mediaVideoUrl?: string;
  /** Other sport metadata plus videoCorrelation when the replacement has a video. */
  sportSpecificMetadata?: Record<string, unknown>;
};

/**
 * Deterministic item-level serving adjustment for a Nutrition UPDATE_ITEM patch. The backend
 * recomputes calories/macros from `targetQuantity` + `servingUnit`; the frontend never calculates
 * them. `targetQuantity` is always > 0.
 */
export type NutritionServingAdjustment = {
  targetQuantity: number;
  servingUnit: string;
};

/**
 * Deterministic single-operation revision patch. This is the executable source of truth the backend
 * applies; `coachFeedback` is only a human-readable summary. Item operations carry `dayIndex`,
 * `sessionIndex`, `itemIndex` (all 1-based per the backend contract). ADD_ITEM / REPLACE_ITEM carry
 * `item`; Nutrition UPDATE_ITEM carries a `servingAdjustment` (never a replacement `item`). The
 * shared shape retains `session` for domains that support UPDATE_SESSION; Nutrition does not.
 */
export type TrainingPlanRevisionPatch = {
  operation: string;
  dayIndex: number;
  sessionIndex: number;
  itemIndex?: number;
  item?: TrainingPlanRevisionPatchItem;
  servingAdjustment?: NutritionServingAdjustment;
  session?: Record<string, unknown>;
};

export type SandCRevisionPatchItem = {
  exerciseCatalogItemId: string;
  durationMinutes?: number;
  sets?: number;
  reps?: number;
};

type SandCExistingItemRevisionPatch = {
  type: "UPDATE_ITEM";
  dayIndex: number;
  sessionIndex: number;
  itemIndex: number;
  item: SandCRevisionPatchItem;
};

type SandCRemoveItemRevisionPatch = {
  type: "REMOVE_ITEM";
  dayIndex: number;
  sessionIndex: number;
  itemIndex: number;
  item: {
    exerciseCatalogItemId: string;
  };
};

type SandCAddItemRevisionPatch = {
  type: "ADD_ITEM";
  dayIndex: number;
  sessionIndex: number;
  item: {
    exerciseCatalogItemId: string;
    durationMinutes: number;
    sets: number;
    reps: number;
  };
};

export type SandCRevisionPatch =
  | SandCAddItemRevisionPatch
  | SandCRemoveItemRevisionPatch
  | SandCExistingItemRevisionPatch;

/** Deterministic Rest Day revision patch for Skills and S&C (canonical backend `action` contract). */
export type RestDayRevisionPatch =
  | {
      action: "ADD_TRAINING_TO_REST_DAY";
      restDayIndex: number;
      trainingDayIndex: number;
      sessionIndex: number;
    }
  | {
      action: "MAKE_DAY_REST_DAY";
      dayIndex: number;
    }
  | {
      action: "MOVE_REST_DAY";
      restDayIndex: number;
      trainingDayIndex: number;
    };

export type TrainingPlanRevisePayload = {
  trainingPlanId: string;
  versionId: string;
  coachFeedback: string;
  /**
   * Optional structured patch. When present (Nutrition, Skills, or S&C deterministic
   * single-patch flow) it is the executable source of truth.
   */
  revisionPatch?: TrainingPlanRevisionPatch | SandCRevisionPatch | RestDayRevisionPatch | null;
};

export type SandCRevisionSubmission = Omit<
  TrainingPlanRevisePayload,
  "revisionPatch"
> & {
  revisionPatch: SandCRevisionPatch;
};

export type TrainingPlanReviseResult = {
  planId: string | null;
  versionId: string | null;
  versionNumber: number | null;
  generationDomain: TrainingPlanGenerationDomain | null;
  generatedPlannerCandidate?: CoachAthleteLatestDomainDraft | null;
  detail: CoachPersistedTrainingPlanActiveDetail | null;
  raw: unknown;
};

export type PlanningContextLockPayload = {
  planWindow: {
    startDate: string;
    endDate: string;
  };
};

export type TrainingPlanRequestRevisionResult = {
  coachFeedback: string | null;
  warnings: string[];
  authority: unknown;
  raw: unknown;
};

function readStringLike(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return typeof value === "boolean" ? String(value) : null;
}

const NUTRITION_SERVING_TEXT_KEYS = [
  "serving",
  "servingSize",
  "portion",
  "portions",
  "amount",
  "plannedQuantity",
  "prescribedQuantity",
];
const NUTRITION_QUANTITY_KEYS = [
  "quantity",
  "servingQuantity",
  "servingSize",
  "portion",
  "portions",
  "amount",
  "plannedQuantity",
  "prescribedQuantity",
];

function readFirstArray(records: AnyRecord[], keys: string[]): unknown[] {
  for (const key of keys) {
    for (const record of records) {
      const value = record[key];
      if (Array.isArray(value)) return value;
    }
  }
  return [];
}

/**
 * Priority-ordered alias lists for each Nutrition nutrient. The backend may emit a scaled runtime
 * value (e.g. `caloriesKcal`, `proteinG`) alongside an older unscaled base field (e.g. `calories`).
 * The parser normalizes each nutrient to a single canonical value using the FIRST finite numeric
 * value in this order — scaled/runtime aliases win over base fields so the parsed item is never
 * stale. The frontend performs no nutrient math; it only selects which key to read.
 */
const NUTRITION_NUTRIENT_ALIAS_PRIORITY = {
  calories: ["caloriesKcal", "calories", "kcal", "energyKcal"],
  protein: ["proteinG", "proteinGrams", "protein"],
  carbs: ["carbohydrateG", "carbsG", "carbsGrams", "carbs", "carbohydratesGrams", "carbohydrates"],
  fat: ["fatG", "fatGrams", "fat"],
  fiber: ["fiberG", "fiberGrams", "fibreG", "fiber", "dietaryFiberGrams", "dietaryFiber"],
} as const;

export function parseGeneratedDraftItem(value: unknown): CoachAthleteGeneratedDraftItem | null {
  const record = asRecord(value);
  if (!record) return null;
  const item: CoachAthleteGeneratedDraftItem = {
    order: readNumberKey([record], ["order", "itemOrder", "orderIndex", "index"]),
    itemType: readStringKey([record], ["itemType"]),
    skillCode: readStringKey([record], ["skillCode"]),
    exerciseCatalogItemId: readStringKey([record], ["exerciseCatalogItemId"]),
    nutritionCatalogItemId: readStringKey([record], ["nutritionCatalogItemId"]),
    primaryGoalId: readStringKey([record], ["primaryGoalId"]),
    primaryGoalName: readStringKey([record], ["primaryGoalName"]),
    label: readStringKey([record], ["label", "name", "title"]),
    summary: readStringKey([record], ["summary", "description", "objective"]),
    serving: readStringKey([record], NUTRITION_SERVING_TEXT_KEYS),
    quantity: readNumberKey([record], NUTRITION_QUANTITY_KEYS),
    unit: readStringKey([record], ["unit"]),
    calories: readNumberKey([record], NUTRITION_NUTRIENT_ALIAS_PRIORITY.calories),
    protein: readNumberKey([record], NUTRITION_NUTRIENT_ALIAS_PRIORITY.protein),
    carbs: readNumberKey([record], NUTRITION_NUTRIENT_ALIAS_PRIORITY.carbs),
    fat: readNumberKey([record], NUTRITION_NUTRIENT_ALIAS_PRIORITY.fat),
    fiber: readNumberKey([record], NUTRITION_NUTRIENT_ALIAS_PRIORITY.fiber),
    timing: readStringKey([record], ["timing"]),
    sets: readStringLike(record.sets),
    durationMinutes: readNumberKey([record], ["durationMinutes"]),
    reps: readStringLike(record.reps),
    intensity: readStringKey([record], ["intensity"]),
    notes: readStringKey([record], ["notes"]),
  };
  const videos = readStringListKey([record], ["videos"]).slice(0, 3);
  if (videos.length > 0) {
    item.videos = videos;
  }
  const withSkillVideo = applySkillVideoFields(item, record);
  return (
    item.order !== null ||
    item.itemType ||
    item.skillCode ||
    item.exerciseCatalogItemId ||
    item.nutritionCatalogItemId ||
    item.primaryGoalId ||
    item.primaryGoalName ||
    item.label ||
    item.summary ||
    item.serving ||
    item.quantity !== null ||
    item.unit ||
    item.calories !== null ||
    item.protein !== null ||
    item.carbs !== null ||
    item.fat !== null ||
    item.fiber !== null ||
    item.timing ||
    item.sets ||
    item.durationMinutes !== null ||
    item.reps ||
    item.intensity ||
    item.notes
  )
    ? withSkillVideo
    : null;
}

function parseGeneratedDraftSession(
  value: unknown,
): CoachAthleteGeneratedDraftSession | null {
  const record = asRecord(value);
  if (!record) return null;
  const items = readFirstArray([record], ["items"])
    .map(parseGeneratedDraftItem)
    .filter((item): item is CoachAthleteGeneratedDraftItem => item !== null)
    .sort(
      (left, right) =>
        (left.order ?? Number.MAX_SAFE_INTEGER) - (right.order ?? Number.MAX_SAFE_INTEGER),
    );
  const session: CoachAthleteGeneratedDraftSession = {
    sessionIndex: readNumberKey([record], ["sessionIndex", "index"]),
    title: readStringKey([record], ["title", "label", "name"]),
    objective: readStringKey([record], ["objective", "summary", "description"]),
    plannedDurationMinutes: readNumberKey([record], ["plannedDurationMinutes", "durationMinutes"]),
    intensity: readStringKey([record], ["intensity"]),
    items,
  };
  return (
    session.sessionIndex !== null ||
    session.title ||
    session.objective ||
    session.plannedDurationMinutes !== null ||
    session.intensity ||
    session.items.length > 0
  )
    ? session
    : null;
}

function parseGeneratedDraftDay(value: unknown): CoachAthleteGeneratedDraftDay | null {
  const record = asRecord(value);
  if (!record) return null;
  const sessions = readFirstArray([record], ["sessions"])
    .map(parseGeneratedDraftSession)
    .filter((session): session is CoachAthleteGeneratedDraftSession => session !== null)
    .sort((left, right) => (left.sessionIndex ?? Number.MAX_SAFE_INTEGER) - (right.sessionIndex ?? Number.MAX_SAFE_INTEGER));
  const day: CoachAthleteGeneratedDraftDay = {
    dayIndex: readNumberKey([record], ["dayIndex", "dayNumber", "index"]),
    date: readStringKey([record], ["date", "dayDate"]),
    weekday: readStringKey([record], ["weekday", "dayOfWeek", "dayName"]),
    dayFocus: readStringKey([record], ["dayFocus"]),
    notes: readStringKey([record], ["notes"]),
    isRestDay: readBooleanKey([record], ["isRestDay"]),
    estimatedDailyCalories: readNumberKey([record], ["estimatedDailyCalories"]),
    targetCalorieMin: readNumberKey([record], ["targetCalorieMin"]),
    targetCalorieMax: readNumberKey([record], ["targetCalorieMax"]),
    calorieAdequacyStatus: readStringKey([record], ["calorieAdequacyStatus"]),
    estimatedCarbohydrateGrams: readNumberKey([record], ["estimatedCarbohydrateGrams"]),
    targetCarbohydrateMinGrams: readNumberKey([record], ["targetCarbohydrateMinGrams"]),
    targetCarbohydrateMaxGrams: readNumberKey([record], ["targetCarbohydrateMaxGrams"]),
    estimatedProteinGrams: readNumberKey([record], ["estimatedProteinGrams"]),
    targetProteinMinGrams: readNumberKey([record], ["targetProteinMinGrams"]),
    targetProteinMaxGrams: readNumberKey([record], ["targetProteinMaxGrams"]),
    estimatedFatGrams: readNumberKey([record], ["estimatedFatGrams"]),
    targetFatMinGrams: readNumberKey([record], ["targetFatMinGrams"]),
    targetFatMaxGrams: readNumberKey([record], ["targetFatMaxGrams"]),
    estimatedFiberGrams: readNumberKey([record], ["estimatedFiberGrams"]),
    targetFiberMinGrams: readNumberKey([record], ["targetFiberMinGrams"]),
    targetFiberMaxGrams: readNumberKey([record], ["targetFiberMaxGrams"]),
    macroAdequacyStatus: readStringKey([record], ["macroAdequacyStatus"]),
    sessions,
  };
  return (
    day.dayIndex !== null ||
    day.date ||
    day.weekday ||
    day.dayFocus ||
    day.notes ||
    day.isRestDay !== null ||
    day.estimatedDailyCalories !== null ||
    day.targetCalorieMin !== null ||
    day.targetCalorieMax !== null ||
    day.calorieAdequacyStatus ||
    day.estimatedCarbohydrateGrams !== null ||
    day.targetCarbohydrateMinGrams !== null ||
    day.targetCarbohydrateMaxGrams !== null ||
    day.estimatedProteinGrams !== null ||
    day.targetProteinMinGrams !== null ||
    day.targetProteinMaxGrams !== null ||
    day.estimatedFatGrams !== null ||
    day.targetFatMinGrams !== null ||
    day.targetFatMaxGrams !== null ||
    day.estimatedFiberGrams !== null ||
    day.targetFiberMinGrams !== null ||
    day.targetFiberMaxGrams !== null ||
    day.macroAdequacyStatus ||
    day.sessions.length > 0
  )
    ? day
    : null;
}

function parseLatestDomainDraftRevision(
  value: unknown,
): CoachAthleteLatestDomainDraftRevision | null {
  const record = asRecord(value);
  if (!record) return null;
  const revision: CoachAthleteLatestDomainDraftRevision = {
    feedback: readStringKey([record], ["feedback", "coachFeedback"]),
    changeSummary: readStringListKey([record], ["changeSummary"]),
  };
  return revision.feedback || revision.changeSummary.length > 0 ? revision : null;
}

function parseLatestDomainDraftPayload(data: unknown): CoachAthleteLatestDomainDraft {
  const records = collectRecords(data);
  const days = readFirstArray(records, ["days"])
    .map(parseGeneratedDraftDay)
    .filter((day): day is CoachAthleteGeneratedDraftDay => day !== null)
    .sort((left, right) => (left.dayIndex ?? Number.MAX_SAFE_INTEGER) - (right.dayIndex ?? Number.MAX_SAFE_INTEGER));
  const revision =
    records
      .map((record) => parseLatestDomainDraftRevision(record.revision))
      .find((value) => value !== null) ?? null;

  return {
    trainingPlanId: readStringKey(records, ["trainingPlanId"]),
    trainingPlanVersionId: readStringKey(records, [
      "trainingPlanVersionId",
      "versionId",
    ]),
    versionNumber: readNumberKey(records, ["versionNumber"]),
    status: readStringKey(records, ["status"]),
    source: readStringKey(records, ["source"]),
    revision,
    durationDays: readNumberKey(records, ["durationDays"]),
    daysCreated: readNumberKey(records, ["daysCreated"]),
    sessionsCreated: readNumberKey(records, ["sessionsCreated"]),
    itemsPersisted: readNumberKey(records, ["itemsPersisted"]),
    days,
    raw: data,
  };
}

function parseDomainDraftRevisionContextRef(
  value: unknown,
  fallbackDraft: CoachAthleteLatestDomainDraft | null,
  fallbackDomain: TrainingPlanGenerationDomain,
): CoachAthleteDomainDraftRevisionContextRef | null {
  const record = asRecord(value);
  if (!record && fallbackDraft === null) return null;
  const records = record ? [record] : [];
  const generationDomain =
    readTrainingPlanGenerationDomain(readStringKey(records, ["generationDomain", "domain"])) ??
    fallbackDomain;
  const trainingPlanVersionId =
    readStringKey(records, ["trainingPlanVersionId", "versionId"]) ??
    fallbackDraft?.trainingPlanVersionId ??
    null;
  return {
    generationDomain,
    trainingPlanId:
      readStringKey(records, ["trainingPlanId", "planId"]) ??
      fallbackDraft?.trainingPlanId ??
      null,
    trainingPlanVersionId,
    versionId: readStringKey(records, ["versionId"]) ?? trainingPlanVersionId,
    versionNumber: readNumberKey(records, ["versionNumber"]) ?? fallbackDraft?.versionNumber ?? null,
    status: readStringKey(records, ["status"]) ?? fallbackDraft?.status ?? null,
    raw: value ?? fallbackDraft?.raw ?? null,
  };
}

function parseDomainDraftRevisionChangeOption(
  value: unknown,
): CoachAthleteDomainDraftRevisionChangeOption | null {
  const record = asRecord(value);
  if (!record) {
    const label = readScalarText(value);
    return label === null
      ? null
      : {
          changeType: label,
          label,
          description: null,
          raw: value,
        };
  }
  const label = readStringKey([record], ["label", "name", "title", "changeType", "type"]);
  const changeType = readStringKey([record], ["changeType", "type", "value", "key"]) ?? label;
  return changeType || label || readStringKey([record], ["description", "summary"])
    ? {
        changeType,
        label,
        description: readStringKey([record], ["description", "summary"]),
        raw: value,
      }
    : null;
}

function parseDomainDraftRevisionContextPayload(
  data: unknown,
  fallbackDomain: TrainingPlanGenerationDomain,
): CoachAthleteDomainDraftRevisionContext {
  const adapted = adaptBackendSuccess(data);
  const adaptedRecord = asRecord(adapted) ?? {};
  const record = asRecord(adaptedRecord.data) ?? adaptedRecord;
  const records = [record];
  const draftRecord = asRecord(record.draft);
  const draft =
    draftRecord !== null || readStringKey(records, ["trainingPlanId", "trainingPlanVersionId"])
      ? parseLatestDomainDraftPayload(draftRecord ?? record)
      : null;
  const ref = parseDomainDraftRevisionContextRef(record.ref, draft, fallbackDomain);
  const allowedChangeTypes = readStringListKey(records, [
    "allowedChangeTypes",
    "changeTypes",
    "allowedChanges",
  ]);
  const changeOptions = readFirstArray(records, ["changeOptions", "allowedChangeOptions", "options"])
    .map(parseDomainDraftRevisionChangeOption)
    .filter(
      (option): option is CoachAthleteDomainDraftRevisionChangeOption => option !== null,
    );

  return {
    generationDomain:
      readTrainingPlanGenerationDomain(readStringKey(records, ["generationDomain", "domain"])) ??
      ref?.generationDomain ??
      fallbackDomain,
    draft,
    ref,
    status: readStringKey(records, ["status"]) ?? ref?.status ?? draft?.status ?? null,
    version: record.version ?? draftRecord?.version ?? null,
    targetMap: record.targetMap ?? null,
    planningBriefSummary: record.planningBriefSummary ?? null,
    lockedPlanningContextSummary: record.lockedPlanningContextSummary ?? null,
    allowedChangeTypes,
    changeOptions,
    requiredInput: record.requiredInput ?? null,
    raw: adapted,
  };
}

/** Hard cap on ranked revision options rendered to a coach. */
const MAX_DOMAIN_DRAFT_REVISION_OPTIONS = 4;

const DOMAIN_DRAFT_REVISION_OPTION_SOURCES: CoachAthleteDomainDraftRevisionOptionSource[] = [
  "DB",
  "CATALOG",
  "CURRENT_PLAN",
];

function parseDomainDraftRevisionOptionTarget(
  value: unknown,
): CoachAthleteDomainDraftRevisionOptionTarget | null {
  const record = asRecord(value);
  if (!record) return null;
  const records = [record];
  return {
    dayKey: readStringKey(records, ["dayKey"]),
    sessionKey: readStringKey(records, ["sessionKey"]),
    itemKey: readStringKey(records, ["itemKey"]),
    itemType: readStringKey(records, ["itemType"]),
    currentId: readStringKey(records, ["currentId"]),
    label: readStringKey(records, ["label"]),
    tags: readStringListKey(records, ["tags"]),
  };
}

/**
 * Parses the backend's complete canonical `option.item` for a Nutrition option into a
 * {@link TrainingPlanRevisionPatchItem}, preserving identity, serving, and every nutrition value.
 * Returns null when the option carries no item object, so ADD_ITEM / REPLACE_ITEM submission can be
 * blocked. Nothing is rebuilt from `label` or `metadata`.
 */
function parseNutritionRevisionOptionItem(
  value: unknown,
): TrainingPlanRevisionPatchItem | null {
  const record = asRecord(value);
  if (!record) return null;
  const records = [record];
  return applySkillVideoFields(
    {
      skillCode: readStringKey(records, ["skillCode"]) ?? undefined,
      catalogItemId: readStringKey(records, ["catalogItemId"]) ?? undefined,
      nutritionCatalogItemId: readStringKey(records, ["nutritionCatalogItemId"]),
      itemType: readStringKey(records, ["itemType"]),
      label: readStringKey(records, ["label"]),
      serving: readStringKey(records, ["serving"]),
      calories: readNumberKey(records, ["calories"]),
      protein: readNumberKey(records, ["protein"]),
      carbs: readNumberKey(records, ["carbs"]),
      fat: readNumberKey(records, ["fat"]),
      fiber: readNumberKey(records, ["fiber"]),
      timing: readStringKey(records, ["timing"]),
      notes: readStringKey(records, ["notes"]),
    },
    record,
  );
}

/**
 * Parses one backend revision option. Returns null unless `id`, `label`, and `optionKind`
 * are present and `source` is one of DB / CATALOG / CURRENT_PLAN. `optionKind` is preserved
 * verbatim so both REPLACEMENT and ADD_ITEM options flow through unchanged. Static action codes
 * are never synthesized here; only DB/catalog/current-plan backed entries survive.
 */
function revisionOptionRawField(record: AnyRecord, keys: readonly string[]): unknown {
  for (const key of keys) {
    if (key in record) return record[key];
  }
  return undefined;
}

/** TEMPORARY: diagnose Nutrition revision-option drops. Remove after the payload shape is confirmed. */
function logRevisionOptionParseDecision(
  record: AnyRecord | null,
  accepted: boolean,
  rejectedField: string | null,
): void {
  console.info("[revision-options] parseDomainDraftRevisionOption", {
    id: record === null ? undefined : revisionOptionRawField(record, ["id", "optionId"]),
    label: record === null ? undefined : revisionOptionRawField(record, ["label", "name", "title"]),
    optionKind: record === null ? undefined : revisionOptionRawField(record, ["optionKind", "kind"]),
    source: record === null ? undefined : revisionOptionRawField(record, ["source"]),
    accepted,
    rejectedField,
  });
}

function parseDomainDraftRevisionOption(
  value: unknown,
): CoachAthleteDomainDraftRevisionOption | null {
  const record = asRecord(value);
  if (!record) {
    logRevisionOptionParseDecision(null, false, "option");
    return null;
  }
  const records = [record];
  const id = readStringKey(records, ["id", "optionId"]);
  const label = readStringKey(records, ["label", "name", "title"]);
  const optionKind = readStringKey(records, ["optionKind", "kind"]);
  if (id === null || label === null || optionKind === null) {
    const rejectedField = id === null ? "id" : label === null ? "label" : "optionKind";
    logRevisionOptionParseDecision(record, false, rejectedField);
    return null;
  }
  const source = readStringKey(records, ["source"]);
  const normalizedSource = source ? (source.trim().toUpperCase() as CoachAthleteDomainDraftRevisionOptionSource) : null;
  if (normalizedSource === null || !DOMAIN_DRAFT_REVISION_OPTION_SOURCES.includes(normalizedSource)) {
    logRevisionOptionParseDecision(record, false, "source");
    return null;
  }
  logRevisionOptionParseDecision(record, true, null);
  const domain = readStringKey(records, ["domain", "generationDomain"]);
  const explicitExerciseCatalogItemId = readStringKey(records, ["exerciseCatalogItemId"]);
  const exerciseCatalogItemId =
    explicitExerciseCatalogItemId ??
    (domain === "S_AND_C" && optionKind === "ADD_ITEM" && normalizedSource === "CATALOG"
      ? id
      : undefined);
  return {
    id,
    rank: readNumberKey(records, ["rank"]),
    label,
    domain,
    optionKind,
    source: normalizedSource,
    score: readNumberKey(records, ["score"]),
    reason: readStringKey(records, ["reason", "explanation"]),
    goalIds: readStringListKey(records, ["goalIds"]),
    targetTags: readStringListKey(records, ["targetTags"]),
    safetyTags: readStringListKey(records, ["safetyTags"]),
    levelTags: readStringListKey(records, ["levelTags"]),
    skillCode: readStringKey(records, ["skillCode"]) ?? undefined,
    catalogItemId: readStringKey(records, ["catalogItemId"]) ?? undefined,
    // Preserve the backend's explicit catalog reference verbatim (no metadata/label/id inference).
    nutritionCatalogItemId: readStringKey(records, ["nutritionCatalogItemId"]) ?? undefined,
    // S&C catalog ADD_ITEM options use their top-level option id as the authoritative exercise id.
    exerciseCatalogItemId,
    // Preserve the backend's complete canonical food item verbatim for ADD_ITEM / REPLACE_ITEM.
    item: parseNutritionRevisionOptionItem(record.item),
    metadata: record.metadata ?? null,
  };
}

function parseDomainDraftRevisionOptionsPayload(
  data: unknown,
  fallbackDomain: TrainingPlanGenerationDomain,
): CoachAthleteDomainDraftRevisionOptionsResult {
  const adapted = adaptBackendSuccess(data);
  const adaptedRecord = asRecord(adapted) ?? {};
  const record = asRecord(adaptedRecord.data) ?? adaptedRecord;
  const records = [record];
  const rawOptions = readFirstArray(records, ["options"]);
  // TEMPORARY: raw Nutrition revision-options payload. Remove with the per-option parse log.
  console.info("[revision-options] raw options", rawOptions);
  const parsed = rawOptions
    .map(parseDomainDraftRevisionOption)
    .filter(
      (option): option is CoachAthleteDomainDraftRevisionOption => option !== null,
    );
  const hasAllRanks = parsed.length > 0 && parsed.every((option) => option.rank !== null);
  const ordered = hasAllRanks
    ? [...parsed].sort((left, right) => (left.rank ?? 0) - (right.rank ?? 0))
    : parsed;
  return {
    generationDomain:
      readTrainingPlanGenerationDomain(readStringKey(records, ["generationDomain", "domain"])) ??
      fallbackDomain,
    target: parseDomainDraftRevisionOptionTarget(record.target),
    options: ordered.slice(0, MAX_DOMAIN_DRAFT_REVISION_OPTIONS),
  };
}

function assertPlanId(planId: string): string {
  const trimmed = planId.trim();
  if (trimmed === "") {
    throw {
      message: "training plan id is required",
      status: 400,
      code: "TRAINING_PLAN_ID_REQUIRED",
    } satisfies NormalizedApiError;
  }
  return trimmed;
}

function assertGenerationDomain(
  generationDomain: string,
): TrainingPlanGenerationDomain {
  const normalized = generationDomain.trim().toUpperCase();
  if (
    normalized === "SKILLS" ||
    normalized === "NUTRITION" ||
    normalized === "S_AND_C"
  ) {
    return normalized;
  }
  throw {
    message:
      "generationDomain is required for coach training plan detail requests",
    status: 400,
    code: "TRAINING_PLAN_GENERATION_DOMAIN_REQUIRED",
  } satisfies NormalizedApiError;
}

function assertDomainPlanId(domainPlanId: string): string {
  const trimmed = domainPlanId.trim();
  if (trimmed === "") {
    throw {
      message: "domain plan id is required",
      status: 400,
      code: "TRAINING_PLAN_DOMAIN_PLAN_ID_REQUIRED",
    } satisfies NormalizedApiError;
  }
  return trimmed;
}

function assertVersionId(versionId: string): string {
  const trimmed = versionId.trim();
  if (trimmed === "") {
    throw {
      message: "training plan version id is required",
      status: 400,
      code: "TRAINING_PLAN_VERSION_ID_REQUIRED",
    } satisfies NormalizedApiError;
  }
  return trimmed;
}

function normalizeGovernedTrainingPlanWorkflowAction(
  value: string,
): GovernedTrainingPlanWorkflowAction | null {
  const normalized = value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (normalized === "SUBMIT_REVIEW" || normalized === "SUBMIT_FOR_REVIEW") {
    return "SUBMIT_REVIEW";
  }
  if (normalized === "HEAD_APPROVE") {
    return "HEAD_APPROVE";
  }
  if (normalized === "REQUEST_REVISION" || normalized === "REQUEST_REVIEW_REVISION") {
    return "REQUEST_REVISION";
  }
  if (normalized === "RELEASE" || normalized === "RELEASE_TO_ATHLETE") {
    return "RELEASE";
  }
  return null;
}

function parseGovernedTrainingPlanWorkflowActionList(
  value: unknown,
): GovernedTrainingPlanWorkflowAction[] {
  if (!Array.isArray(value)) return [];
  const out = new Set<GovernedTrainingPlanWorkflowAction>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const normalized = normalizeGovernedTrainingPlanWorkflowAction(item);
    if (normalized) out.add(normalized);
  }
  return Array.from(out);
}

function parsePersistedTrainingPlanGoal(value: unknown): CoachPersistedTrainingPlanGoal | null {
  const record = asRecord(value);
  if (!record) return null;
  const goalRecord = asRecord(record.goal);
  return {
    goalId:
      readStringKey([record], ["goalId"]) ||
      readStringKey(goalRecord ? [goalRecord] : [], ["id"]),
    goalName:
      readStringKey(goalRecord ? [goalRecord] : [], ["goalName", "name"]) ||
      null,
    goalType: readStringKey(goalRecord ? [goalRecord] : [], ["goalType"]) || null,
    goalCategory:
      readStringKey(goalRecord ? [goalRecord] : [], ["goalCategory"]) || null,
  };
}

function parsePersistedTrainingPlanPayload(
  data: unknown,
  fallbackPlanId?: string,
): CoachPersistedTrainingPlan {
  const record = asRecord(data) ?? {};
  const id =
    readStringKey([record], ["id", "planId", "trainingPlanId"]) ||
    (fallbackPlanId?.trim() || null);
  if (!id) {
    throw {
      message: "Persisted training plan payload missing id",
      status: 500,
      code: "TRAINING_PLAN_PAYLOAD_INVALID",
      details: data,
    } satisfies NormalizedApiError;
  }
  const goals = Array.isArray(record.goals)
    ? record.goals
        .map(parsePersistedTrainingPlanGoal)
        .filter((goal): goal is CoachPersistedTrainingPlanGoal => goal !== null)
    : [];
  return {
    id,
    athleteId: readStringKey([record], ["athleteId"]),
    entityId: readStringKey([record], ["entityId"]),
    seasonCycleId: readStringKey([record], ["seasonCycleId"]),
    name: readStringKey([record], ["name"]),
    description: readStringKey([record], ["description"]),
    status: readStringKey([record], ["status"]),
    planSource: readStringKey([record], ["planSource", "source"]),
    createdAt: readStringKey([record], ["createdAt"]),
    updatedAt: readStringKey([record], ["updatedAt"]),
    goals,
    raw: data,
  };
}

function parsePersistedTrainingPlanVersion(
  value: unknown,
  fallbackPlanId?: string,
): CoachPersistedTrainingPlanVersion | null {
  const record = asRecord(value);
  if (!record) return null;
  const id = readStringKey([record], ["id", "versionId"]);
  const trainingPlanId =
    readStringKey([record], ["trainingPlanId", "planId"]) ||
    (fallbackPlanId?.trim() || null);
  if (!id || !trainingPlanId) return null;
  return {
    id,
    trainingPlanId,
    versionNumber: readNumberKey([record], ["versionNumber"]),
    startDate: readStringKey([record], ["startDate"]),
    endDate: readStringKey([record], ["endDate"]),
    source: readStringKey([record], ["source"]),
    status: readStringKey([record], ["status"]),
    isActiveVersion: readBooleanKey([record], ["isActiveVersion"]),
    isApproved: readBooleanKey([record], ["isApproved"]),
    createdAt: readStringKey([record], ["createdAt"]),
    updatedAt: readStringKey([record], ["updatedAt"]),
    raw: value,
  };
}

function parsePersistedTrainingPlanVersionsPayload(
  data: unknown,
): CoachPersistedTrainingPlanVersion[] {
  if (!Array.isArray(data)) return [];
  return data.reduce<CoachPersistedTrainingPlanVersion[]>((acc, item) => {
    const parsed = parsePersistedTrainingPlanVersion(item);
    if (parsed !== null) acc.push(parsed);
    return acc;
  }, []);
}

function parsePersistedTrainingPlanDetailSection(
  key: string,
  value: unknown,
): CoachPersistedTrainingPlanDetailSection | null {
  const record = asRecord(value);
  if (!record) return null;
  const items = Array.isArray(record.items)
    ? record.items
        .map(parseGeneratedDraftItem)
        .filter((item): item is CoachAthleteGeneratedDraftItem => item !== null)
    : [];
  if (items.length === 0) return null;
  return { key, items, raw: value };
}

function parsePersistedTrainingPlanDetailSession(
  value: unknown,
): CoachPersistedTrainingPlanDetailSession | null {
  const record = asRecord(value);
  if (!record) return null;
  const id = readStringKey([record], ["id"]);
  if (!id) return null;
  const sessionStructure = asRecord(record.sessionStructure);
  const candidateMetadata = asRecord(sessionStructure?.candidateMetadata);
  const sessionStructureSections = sessionStructure
    ? Object.entries(sessionStructure)
        .filter(([key]) => key !== "candidateMetadata")
        .map(([key, nextValue]) => parsePersistedTrainingPlanDetailSection(key, nextValue))
        .filter((section): section is CoachPersistedTrainingPlanDetailSection => section !== null)
    : [];
  return {
    id,
    trainingDayId: readStringKey([record], ["trainingDayId"]),
    title: readStringKey([record], ["name", "title"]),
    description: readStringKey([record], ["description"]),
    plannedStartTime: readStringKey([record], ["plannedStartTime"]),
    plannedEndTime: readStringKey([record], ["plannedEndTime"]),
    plannedDurationMinutes: readNumberKey([record], ["plannedDurationMinutes"]),
    sessionOrder: readNumberKey([record], ["sessionOrder", "order"]),
    sessionType: readStringKey([record], ["sessionType"]),
    assignedCoachId: readStringKey([record], ["assignedCoachId"]),
    objective: readStringKey(candidateMetadata ? [candidateMetadata] : [], ["objective"]),
    intensity: readStringKey(candidateMetadata ? [candidateMetadata] : [], ["intensity"]),
    sessionStructureSections,
    sessionStructureRaw: record.sessionStructure,
  };
}

function parsePersistedTrainingPlanDetailDay(
  value: unknown,
): CoachPersistedTrainingPlanDetailDay | null {
  const record = asRecord(value);
  if (!record) return null;
  const id = readStringKey([record], ["id"]);
  if (!id) return null;
  const sessions = Array.isArray(record.sessions)
    ? record.sessions
        .map(parsePersistedTrainingPlanDetailSession)
        .filter((session): session is CoachPersistedTrainingPlanDetailSession => session !== null)
    : [];
  return {
    id,
    date: readStringKey([record], ["date", "dayDate"]),
    weekday: readStringKey([record], ["weekday", "dayOfWeek", "dayName"]),
    dayIndex: readNumberKey([record], ["dayIndex"]),
    weekNumber: readNumberKey([record], ["weekNumber"]),
    isRestDay: readBooleanKey([record], ["isRestDay"]),
    plannedLoadMinutes: readNumberKey([record], ["plannedLoadMinutes"]),
    notes: readStringKey([record], ["notes"]),
    trainingPlanVersionId: readStringKey([record], ["trainingPlanVersionId"]),
    sessions,
  };
}

function readConstraintComplianceList(value: unknown): unknown[] {
  const source = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  return source.filter((item) => item !== null && item !== undefined);
}

function parseConstraintComplianceSummary(
  value: unknown,
): TrainingPlanConstraintComplianceSummary | null {
  const record = asRecord(value);
  if (!record) return null;
  const summary: TrainingPlanConstraintComplianceSummary = {
    status: readStringKey([record], ["status"]),
    detectedConstraints: readConstraintComplianceList(record.detectedConstraints),
    appliedInPlan: readConstraintComplianceList(record.appliedInPlan),
    evidence: readConstraintComplianceList(record.evidence),
    raw: value,
  };
  const hasAnyField =
    summary.status !== null ||
    summary.detectedConstraints.length > 0 ||
    summary.appliedInPlan.length > 0 ||
    summary.evidence.length > 0;
  return hasAnyField ? summary : null;
}

function parseCoachTrainingPlanDomainHistoryRow(
  value: unknown,
): CoachTrainingPlanDomainHistoryRow | null {
  const record = asRecord(value);
  if (!record) return null;
  const planId = readStringKey([record], ["planId"]);
  const domainPlanId = readStringKey([record], ["domainPlanId"]);
  const versionId = readStringKey([record], ["versionId"]);
  return {
    planId,
    domainPlanId,
    versionId,
    versionNumber: readNumberKey([record], ["versionNumber"]),
    domain: readTrainingPlanGenerationDomain(readStringKey([record], ["domain"])),
    weekStartDate: readStringKey([record], ["weekStartDate"]),
    weekEndDate: readStringKey([record], ["weekEndDate"]),
    status: readStringKey([record], ["status"]),
    releasedAt: readStringKey([record], ["releasedAt"]),
    releasedBy: readStringKey([record], ["releasedBy"]),
    viewOnly: readBooleanKey([record], ["viewOnly"]),
    raw: value,
  };
}

function parseCoachTrainingPlanDomainHistoryPayload(
  value: unknown,
): CoachTrainingPlanDomainHistoryRow[] {
  const adapted = adaptBackendSuccess(value);
  const adaptedRecord = asRecord(adapted);
  const source = Array.isArray(adapted)
    ? adapted
    : Array.isArray(adaptedRecord?.data)
      ? adaptedRecord.data
      : [];
  return source
    .map(parseCoachTrainingPlanDomainHistoryRow)
    .filter((row): row is CoachTrainingPlanDomainHistoryRow => row !== null);
}

function parseCoachTrainingPlanDomainHistoryDetailPayload(
  value: unknown,
  fallbackDomainPlanId: string,
): CoachTrainingPlanDomainHistoryDetail {
  const adapted = adaptBackendSuccess(value);
  const adaptedRecord = asRecord(adapted) ?? {};
  const record = asRecord(adaptedRecord.data) ?? adaptedRecord;
  const planContent = asRecord(record.planContent);
  if (planContent === null) {
    throw {
      message: "Historical training plan detail payload missing planContent",
      status: 500,
      code: "TRAINING_PLAN_HISTORY_DETAIL_PAYLOAD_INVALID",
      details: value,
    } satisfies NormalizedApiError;
  }
  const row = parseCoachTrainingPlanDomainHistoryRow(record);
  const detail = parsePersistedTrainingPlanActiveDetailPayload(
    planContent,
    readStringKey([record], ["planId"]) ?? undefined,
  );
  return {
    ...(row ?? {
      planId: readStringKey([record], ["planId"]),
      domainPlanId: readStringKey([record], ["domainPlanId"]) ?? fallbackDomainPlanId,
      versionId: readStringKey([record], ["versionId"]),
      versionNumber: readNumberKey([record], ["versionNumber"]),
      domain: readTrainingPlanGenerationDomain(readStringKey([record], ["domain"])),
      weekStartDate: readStringKey([record], ["weekStartDate"]),
      weekEndDate: readStringKey([record], ["weekEndDate"]),
      status: readStringKey([record], ["status"]),
      releasedAt: readStringKey([record], ["releasedAt"]),
      releasedBy: readStringKey([record], ["releasedBy"]),
      viewOnly: readBooleanKey([record], ["viewOnly"]),
      raw: adapted,
    }),
    domainPlanId: row?.domainPlanId ?? fallbackDomainPlanId,
    planContent: {
      ...detail,
      allowedActions: [],
    },
  };
}

function parsePersistedTrainingPlanActiveDetailPayload(
  data: unknown,
  fallbackPlanId?: string,
): CoachPersistedTrainingPlanActiveDetail {
  const root = asRecord(data) ?? {};
  const nested = asRecord(root.data);
  const record = nested ?? root;
  const plan = parsePersistedTrainingPlanPayload(record.plan, fallbackPlanId);
  const version = parsePersistedTrainingPlanVersion(record.version, plan.id);
  if (version === null) {
    throw {
      message: "Persisted training plan detail payload missing version",
      status: 500,
      code: "TRAINING_PLAN_DETAIL_PAYLOAD_INVALID",
      details: data,
    } satisfies NormalizedApiError;
  }
  const pendingRevisionRequestRecord = asRecord(record.pendingRevisionRequest);
  return {
    selectedVersionRule: readStringKey([record], ["selectedVersionRule"]),
    generationDomain: readStringKey([record], ["generationDomain"]),
    allowedActions: parseGovernedTrainingPlanWorkflowActionList(record.allowedActions),
    releaseMode: readStringKey([record], ["releaseMode"]),
    pendingRevisionRequest:
      pendingRevisionRequestRecord === null
        ? null
        : {
            feedback: readStringKey([pendingRevisionRequestRecord], ["feedback"]),
            requestedAt: readStringKey([pendingRevisionRequestRecord], ["requestedAt"]),
            requestedBy: readStringKey([pendingRevisionRequestRecord], ["requestedBy"]),
            actorRole: readStringKey([pendingRevisionRequestRecord], ["actorRole"]),
          },
    constraintComplianceSummary: parseConstraintComplianceSummary(
      record.constraintComplianceSummary,
    ),
    plan,
    version: {
      ...version,
      status: version.status ?? plan.status,
    },
    days: Array.isArray(record.days)
      ? record.days
          .map(parsePersistedTrainingPlanDetailDay)
          .filter((day): day is CoachPersistedTrainingPlanDetailDay => day !== null)
      : [],
    raw: data,
  };
}

function parseTrainingPlanReviseResult(
  data: unknown,
  fallbackPayload: TrainingPlanRevisePayload,
  fallbackDomain: TrainingPlanGenerationDomain,
): TrainingPlanReviseResult {
  const adapted = adaptBackendSuccess(data);
  let detail: CoachPersistedTrainingPlanActiveDetail | null = null;

  try {
    detail = parsePersistedTrainingPlanActiveDetailPayload(adapted, fallbackPayload.trainingPlanId);
  } catch {
    detail = null;
  }

  const records = collectRecords(adapted);
  const planId =
    detail?.plan.id ??
    readStringKey(records, ["trainingPlanId", "planId"]) ??
    fallbackPayload.trainingPlanId;
  const versionId =
    detail?.version.id ??
    readStringKey(records, [
      "trainingPlanVersionId",
      "versionId",
      "latestVersionId",
      "selectedVersionId",
    ]) ??
    fallbackPayload.versionId;
  const versionNumber =
    detail?.version.versionNumber ?? readNumberKey(records, ["versionNumber"]);
  const candidateValue =
    records.find((record) => "generatedPlannerCandidate" in record)
      ?.generatedPlannerCandidate ?? null;
  const candidateRecord = asRecord(candidateValue);
  const revisionValue =
    records.find((record) => "revision" in record)?.revision ??
    candidateRecord?.revision ??
    null;
  const generatedPlannerCandidate =
    candidateRecord !== null
      ? parseLatestDomainDraftPayload({
          ...candidateRecord,
          trainingPlanId: planId,
          trainingPlanVersionId: versionId,
          versionNumber,
          status:
            readStringKey(records, ["status"]) ??
            readStringKey([candidateRecord], ["status"]) ??
            "AI_GENERATED",
          revision: revisionValue,
        })
      : null;

  return {
    planId,
    versionId,
    versionNumber,
    generationDomain:
      readTrainingPlanGenerationDomain(detail?.generationDomain) ??
      readTrainingPlanGenerationDomain(readStringKey(records, ["generationDomain"])) ??
      fallbackDomain,
    generatedPlannerCandidate,
    detail,
    raw: data,
  };
}

function normalizeWeeklyJournalDomainStatus(
  value: unknown,
): WeeklyJournalDomainStatus {
  const normalized = typeof value === "string" ? value.trim().toUpperCase() : "";
  return normalized === "RELEASED" ? "RELEASED" : "NOT_RELEASED";
}

function parseWeeklyJournalDomainEntry(value: unknown): AthleteWeeklyPlanJournalDomainEntry {
  const record = asRecord(value) ?? {};
  return {
    status: normalizeWeeklyJournalDomainStatus(record.status),
    planId: readStringLike(record.planId),
    versionId: readStringLike(record.versionId),
    planGeneratorCoachProfileId: readStringLike(record.planGeneratorCoachProfileId),
  };
}

function parseWeeklyJournalDay(value: unknown): AthleteWeeklyPlanJournalDay | null {
  const record = asRecord(value);
  if (!record) return null;
  const date = readStringLike(record.date);
  const dayNumber = readNumberKey([record], ["dayNumber"]);
  if (date === null || dayNumber === null) return null;
  return {
    date,
    dayNumber,
    skills: Array.isArray(record.skills)
      ? record.skills.map(normalizeSkillExerciseVideoRecord)
      : [],
    nutrition: Array.isArray(record.nutrition) ? record.nutrition : [],
    sandc: Array.isArray(record.sandc) ? record.sandc : [],
  };
}

function parseAthleteWeeklyPlanJournalPayload(data: unknown): AthleteWeeklyPlanJournal {
  const root = asRecord(data) ?? {};
  const record = asRecord(root.data) ?? root;
  const domainsRecord = asRecord(record.domains) ?? {};
  return {
    athleteId: readStringLike(record.athleteId) ?? "",
    entityId: readStringLike(record.entityId) ?? "",
    weekStartDate: readStringLike(record.weekStartDate) ?? "",
    weekEndDate: readStringLike(record.weekEndDate) ?? "",
    domains: {
      SKILLS: parseWeeklyJournalDomainEntry(domainsRecord.SKILLS),
      NUTRITION: parseWeeklyJournalDomainEntry(domainsRecord.NUTRITION),
      S_AND_C: parseWeeklyJournalDomainEntry(domainsRecord.S_AND_C),
    },
    days: Array.isArray(record.days)
      ? record.days
          .map(parseWeeklyJournalDay)
          .filter((day): day is AthleteWeeklyPlanJournalDay => day !== null)
      : [],
    raw: data,
  };
}

function parseAthleteTodayPlanPayload(data: unknown): AthleteTodayPlan {
  const root = asRecord(data) ?? {};
  const record = asRecord(root.data) ?? root;
  const domainsRecord = asRecord(record.domains) ?? {};
  const dayRecord =
    asRecord(record.day) ??
    asRecord(record.today) ??
    asRecord(record.todayPlan) ??
    record;

  return {
    athleteId: readStringLike(record.athleteId) ?? "",
    entityId: readStringLike(record.entityId) ?? "",
    date: readStringLike(dayRecord.date) ?? readStringLike(record.date) ?? "",
    domains: {
      SKILLS: parseWeeklyJournalDomainEntry(domainsRecord.SKILLS),
      NUTRITION: parseWeeklyJournalDomainEntry(domainsRecord.NUTRITION),
      S_AND_C: parseWeeklyJournalDomainEntry(domainsRecord.S_AND_C),
    },
    skills: Array.isArray(dayRecord.skills)
      ? dayRecord.skills.map(normalizeSkillExerciseVideoRecord)
      : [],
    nutrition: Array.isArray(dayRecord.nutrition) ? dayRecord.nutrition : [],
    sandc: Array.isArray(dayRecord.sandc) ? dayRecord.sandc : [],
    raw: data,
  };
}

function parseTrainingPlanRequestRevisionPayload(
  data: unknown,
): TrainingPlanRequestRevisionResult {
  const records = collectRecords(data);
  const requestRevisionRecord = records
    .map((record) => asRecord(record.requestRevision))
    .find((record) => record !== null) ?? null;
  return {
    coachFeedback: requestRevisionRecord
      ? readStringKey([requestRevisionRecord], ["coachFeedback", "feedback"])
      : null,
    warnings: readStringListKey(records, ["warnings"]),
    authority:
      records.find((record) => "authority" in record)?.authority ??
      asRecord(data)?.authority ??
      null,
    raw: data,
  };
}

function assertRevisePayload(
  payload: TrainingPlanRevisePayload,
  code: string,
): TrainingPlanRevisePayload {
  const trainingPlanId = payload.trainingPlanId.trim();
  const versionId = payload.versionId.trim();
  const coachFeedback = payload.coachFeedback.trim();
  if (trainingPlanId === "" || versionId === "" || coachFeedback === "") {
    throw {
      message: "trainingPlanId, versionId, and coachFeedback are required",
      status: 400,
      code,
    } satisfies NormalizedApiError;
  }
  const normalized: TrainingPlanRevisePayload = { trainingPlanId, versionId, coachFeedback };
  // Pass a structured patch through untouched when supplied. The API layer never fabricates or
  // narrows shared operations; domain-specific callers enforce their own supported contracts.
  if (payload.revisionPatch !== undefined && payload.revisionPatch !== null) {
    normalized.revisionPatch = payload.revisionPatch;
  }
  return normalized;
}

export function parseReadinessPayload(data: unknown): CoachAthleteTrainingPlanReadiness {
  const records = collectRecords(data);
  return {
    readinessStatus: readStringKey(records, ["readinessStatus", "status", "state"]),
    planningEligibilityStatus: readStringKey(records, [
      "planningEligibilityStatus",
      "planningEligibility",
      "eligibilityStatus",
    ]),
    validatedLevel: readStringKey(records, ["validatedLevel"]),
    validationStatus: readStringKey(records, ["validationStatus"]),
    appCompleteness: readStringKey(records, [
      "appCompleteness",
      "planningInputCompleteness",
      "completenessStatus",
    ]),
    isReady: readBooleanKey(records, ["isReady", "ready"]),
    canGenerate: readBooleanKey(records, ["canGenerate"]),
    canGeneratePlan: readBooleanKey(records, ["canGeneratePlan"]),
    canGenerateCurrentDomainPlan: readBooleanKey(records, [
      "canGenerateCurrentDomainPlan",
    ]),
    blockers: readBlockerListKey(records, ["blockers"]),
    missingRequiredFields: readStringListKey(records, ["missingRequiredFields"]),
    sportCode: readStringKey(records, [
      "sportCode",
      "athleteSportCode",
      "primarySport",
      "disciplineSportCode",
    ]),
  };
}

type ParsedUpstreamWorkload = NonNullable<CoachAthleteUpstreamPlanningContext["workload"]>;

function parseUpstreamWorkloadRecord(
  workloadRecord: AnyRecord,
): ParsedUpstreamWorkload {
  const nestedRecommendedRange = asRecord(workloadRecord.recommendedRange);
  return {
    weeklyTrainingHours: readNumberKey([workloadRecord], [
      "weeklyTrainingHours",
      "currentWeeklyTrainingHours",
    ]),
    recommendedMinHours:
      readNumberKey([workloadRecord], [
        "recommendedMinHours",
        "recommendedMinimumHours",
      ]) ??
      readNumberKey(nestedRecommendedRange ? [nestedRecommendedRange] : [], [
        "minHours",
        "minimumHours",
      ]),
    recommendedMaxHours:
      readNumberKey([workloadRecord], [
        "recommendedMaxHours",
        "recommendedMaximumHours",
      ]) ??
      readNumberKey(nestedRecommendedRange ? [nestedRecommendedRange] : [], [
        "maxHours",
        "maximumHours",
      ]),
    status: readStringKey([workloadRecord], [
      "status",
      "trainingLoadStatus",
      "workloadStatus",
    ]),
    sportCode: readStringKey([workloadRecord], ["sportCode", "athleteSportCode"]),
    sport: readStringKey([workloadRecord], ["sport"]),
    ageBand: readStringKey([workloadRecord], ["ageBand"]),
    validatedLevel: readStringKey([workloadRecord], ["validatedLevel"]),
    classificationStatus: readStringKey([workloadRecord], [
      "classificationStatus",
      "workloadClassification",
    ]),
    trainingLoadStatus: readStringKey([workloadRecord], [
      "trainingLoadStatus",
      "status",
      "workloadStatus",
    ]),
    recommendedRange: {
      minHours:
        readNumberKey([workloadRecord], ["recommendedRangeMinHours"]) ??
        readNumberKey(nestedRecommendedRange ? [nestedRecommendedRange] : [], [
          "minHours",
          "minimumHours",
        ]) ??
        readNumberKey([workloadRecord], [
          "recommendedMinHours",
          "recommendedMinimumHours",
        ]),
      maxHours:
        readNumberKey([workloadRecord], ["recommendedRangeMaxHours"]) ??
        readNumberKey(nestedRecommendedRange ? [nestedRecommendedRange] : [], [
          "maxHours",
          "maximumHours",
        ]) ??
        readNumberKey([workloadRecord], [
          "recommendedMaxHours",
          "recommendedMaximumHours",
        ]),
      label:
        readStringKey([workloadRecord], ["recommendedRangeLabel"]) ??
        readStringKey(nestedRecommendedRange ? [nestedRecommendedRange] : [], ["label"]),
    },
    restrictionSummary: readStringKey([workloadRecord], ["restrictionSummary"]),
    summary: readStringKey([workloadRecord], ["summary", "workloadSummary"]),
  };
}

function mergeUpstreamWorkloadRecords(
  workloads: ParsedUpstreamWorkload[],
): ParsedUpstreamWorkload | null {
  if (workloads.length === 0) return null;

  const merged: ParsedUpstreamWorkload = {
    weeklyTrainingHours: null,
    recommendedMinHours: null,
    recommendedMaxHours: null,
    status: null,
    sportCode: null,
    sport: null,
    ageBand: null,
    validatedLevel: null,
    classificationStatus: null,
    trainingLoadStatus: null,
    recommendedRange: { minHours: null, maxHours: null, label: null },
    restrictionSummary: null,
    summary: null,
  };

  for (const workload of workloads) {
    if (workload.weeklyTrainingHours !== null && merged.weeklyTrainingHours === null) {
      merged.weeklyTrainingHours = workload.weeklyTrainingHours;
    }
    if (workload.recommendedMinHours !== null && merged.recommendedMinHours === null) {
      merged.recommendedMinHours = workload.recommendedMinHours;
    }
    if (workload.recommendedMaxHours !== null && merged.recommendedMaxHours === null) {
      merged.recommendedMaxHours = workload.recommendedMaxHours;
    }
    if (workload.status !== null && merged.status === null) {
      merged.status = workload.status;
    }
    if (workload.sportCode !== null && merged.sportCode === null) {
      merged.sportCode = workload.sportCode;
    }
    if (workload.sport !== null && merged.sport === null) {
      merged.sport = workload.sport;
    }
    if (workload.ageBand !== null && merged.ageBand === null) {
      merged.ageBand = workload.ageBand;
    }
    if (workload.validatedLevel !== null && merged.validatedLevel === null) {
      merged.validatedLevel = workload.validatedLevel;
    }
    if (workload.classificationStatus !== null && merged.classificationStatus === null) {
      merged.classificationStatus = workload.classificationStatus;
    }
    if (workload.trainingLoadStatus !== null && merged.trainingLoadStatus === null) {
      merged.trainingLoadStatus = workload.trainingLoadStatus;
    }
    if (
      workload.restrictionSummary !== null &&
      merged.restrictionSummary === null
    ) {
      merged.restrictionSummary = workload.restrictionSummary;
    }
    if (workload.summary !== null && merged.summary === null) {
      merged.summary = workload.summary;
    }
    if (workload.recommendedRange !== null && merged.recommendedRange !== null) {
      if (
        workload.recommendedRange.minHours !== null &&
        merged.recommendedRange.minHours === null
      ) {
        merged.recommendedRange.minHours = workload.recommendedRange.minHours;
      }
      if (
        workload.recommendedRange.maxHours !== null &&
        merged.recommendedRange.maxHours === null
      ) {
        merged.recommendedRange.maxHours = workload.recommendedRange.maxHours;
      }
      if (
        workload.recommendedRange.label !== null &&
        merged.recommendedRange.label === null
      ) {
        merged.recommendedRange.label = workload.recommendedRange.label;
      }
    }
  }

  const hasData =
    merged.weeklyTrainingHours !== null ||
    merged.recommendedMinHours !== null ||
    merged.recommendedMaxHours !== null ||
    merged.status !== null ||
    merged.sportCode !== null ||
    merged.sport !== null ||
    merged.ageBand !== null ||
    merged.validatedLevel !== null ||
    merged.classificationStatus !== null ||
    merged.trainingLoadStatus !== null ||
    merged.restrictionSummary !== null ||
    merged.summary !== null ||
    merged.recommendedRange?.minHours != null ||
    merged.recommendedRange?.maxHours != null ||
    merged.recommendedRange?.label != null;

  return hasData ? merged : null;
}

export function parseUpstreamPlanningContextPayload(
  data: unknown,
): CoachAthleteUpstreamPlanningContext {
  const records = collectRecords(data);
  const root = asRecord(data) ?? {};
  const nested = asRecord(root.data);
  const record = nested ?? root;
  const planningContextRecord =
    asRecord(record.planningContext) ??
    records
      .map((candidate) => asRecord(candidate.planningContext))
      .find((candidate) => candidate !== null) ??
    null;
  const planWindowRecord =
    asRecord(record.planWindow) ??
    records
      .map((candidate) => asRecord(candidate.planWindow))
      .find((candidate) => candidate !== null) ??
    null;
  const planWindowStartDate = readStringKey(
    planWindowRecord ? [planWindowRecord] : [],
    ["startDate", "planStartDate", "trainingPlanStartDate"],
  );
  const planWindowEndDate = readStringKey(
    planWindowRecord ? [planWindowRecord] : [],
    ["endDate", "planEndDate", "trainingPlanEndDate"],
  );
  const planningContextLocked =
    readBooleanKey(records, ["planningContextLocked"]) ??
    readBooleanKey(records, [
      "upstreamPlanningContextLocked",
      "locked",
    ]) ??
    false;
  const upstreamPlanningContextLocked =
    readBooleanKey(records, [
      "upstreamPlanningContextLocked",
      "planningContextLocked",
      "locked",
    ]) ?? false;
  const seasonRecord =
    asRecord(planningContextRecord?.season) ??
    asRecord(record.season) ??
    records
      .map((candidate) => asRecord(candidate.season))
      .find((candidate) => candidate !== null) ??
    null;
  const workloadRecordCandidates: AnyRecord[] = [];
  const pushWorkloadCandidate = (value: unknown): void => {
    const candidate = asRecord(value);
    if (candidate === null) return;
    if (!workloadRecordCandidates.includes(candidate)) {
      workloadRecordCandidates.push(candidate);
    }
  };
  pushWorkloadCandidate(planningContextRecord?.workload);
  pushWorkloadCandidate(record.workloadSummary);
  pushWorkloadCandidate(record.workload);
  pushWorkloadCandidate(record.workloadAssessment);
  for (const candidate of records) {
    pushWorkloadCandidate(candidate.workloadSummary);
    pushWorkloadCandidate(candidate.workload);
    pushWorkloadCandidate(candidate.workloadAssessment);
    pushWorkloadCandidate(candidate.workloadClassification);
  }
  const goalArray =
    readFirstArray(
      planningContextRecord ? [planningContextRecord] : [],
      ["goals"],
    ).length > 0
      ? readFirstArray(planningContextRecord ? [planningContextRecord] : [], ["goals"])
      : readFirstArray(records, ["goals"]);
  const goals = goalArray
    .map((value) => {
      const goalRecord = asRecord(value);
      if (!goalRecord) return null;
      return {
        goalId: readStringKey([goalRecord], ["goalId", "id"]),
        goalName: readStringKey([goalRecord], ["goalName"]),
        name: readStringKey([goalRecord], ["name"]),
        description: readStringKey([goalRecord], ["description"]),
        successCriteria: readStringKey([goalRecord], ["successCriteria"]),
      };
    })
    .filter(
      (
        goal,
      ): goal is {
        goalId: string | null;
        goalName: string | null;
        name: string | null;
        description: string | null;
        successCriteria: string | null;
      } =>
        goal !== null &&
        (goal.goalId !== null ||
          goal.goalName !== null ||
          goal.name !== null ||
          goal.description !== null ||
          goal.successCriteria !== null),
    );
  const selectedGoalIds = readStringListKey(
    planningContextRecord ? [planningContextRecord] : records,
    ["goalIds", "selectedGoalIds", "trainingGoalIds"],
  );
  const lockedGoalIds = readStringListKey(
    planningContextRecord ? [planningContextRecord] : records,
    ["lockedGoalIds"],
  );
  const goalIds =
    selectedGoalIds.length > 0
      ? selectedGoalIds
      : goals
          .map((goal) => goal.goalId ?? "")
          .filter((goalId) => goalId !== "");
  const parsedSeason =
    seasonRecord !== null
      ? {
          phaseName: readStringKey([seasonRecord], ["phaseName", "name"]),
          phaseCode: readStringKey([seasonRecord], ["phaseCode", "phase"]),
          seasonCycleId: readStringKey([seasonRecord], ["seasonCycleId", "seasonId"]),
          sport: readStringKey([seasonRecord], ["sport"]),
        }
      : null;
  const parsedWorkload = mergeUpstreamWorkloadRecords(
    workloadRecordCandidates.map((workloadRecord) =>
      parseUpstreamWorkloadRecord(workloadRecord),
    ),
  );
  const seasonCycleId = readStringKey(
    planningContextRecord ? [planningContextRecord] : records,
    ["seasonCycleId", "selectedSeasonCycleId", "seasonId"],
  );
  const phase =
    readStringKey(seasonRecord ? [seasonRecord] : [], ["phaseName", "phaseCode", "phase"]) ??
    readStringKey(planningContextRecord ? [planningContextRecord] : records, [
      "phase",
      "currentPhase",
      "phaseType",
    ]);
  const startDate =
    planWindowStartDate ??
    readStringKey(planningContextRecord ? [planningContextRecord] : records, [
      "startDate",
      "planStartDate",
      "trainingPlanStartDate",
    ]);
  const endDate =
    planWindowEndDate ??
    readStringKey(planningContextRecord ? [planningContextRecord] : records, [
      "endDate",
      "planEndDate",
      "trainingPlanEndDate",
    ]);
  const validatedLevel =
    readStringKey(planningContextRecord ? [planningContextRecord] : records, ["validatedLevel"]) ??
    readStringKey(records, ["validatedLevel"]) ??
    readStringKey(
      records
        .map((candidate) => asRecord(candidate.levelValidation))
        .filter((candidate): candidate is AnyRecord => candidate !== null),
      ["validatedLevel"],
    ) ??
    parsedWorkload?.validatedLevel ??
    null;

  return {
    planningContextLocked,
    upstreamPlanningContextLocked,
    planWindow:
      planWindowStartDate !== null || planWindowEndDate !== null
        ? { startDate: planWindowStartDate, endDate: planWindowEndDate }
        : null,
    seasonCycleId,
    goalIds,
    startDate,
    endDate,
    phase,
    workloadSummary: {
      weeklyTrainingHours: parsedWorkload?.weeklyTrainingHours ?? null,
      recommendedMinHours: parsedWorkload?.recommendedMinHours ?? null,
      recommendedMaxHours: parsedWorkload?.recommendedMaxHours ?? null,
      status: parsedWorkload?.status ?? null,
      sportCode: parsedWorkload?.sportCode ?? null,
      validatedLevel: validatedLevel,
    },
    season: parsedSeason,
    workload: parsedWorkload,
    goals,
    planningContext: {
      seasonCycleId,
      goalIds,
      lockedGoalIds,
      startDate,
      endDate,
      phase,
      validatedLevel,
      season: parsedSeason,
      workload: parsedWorkload,
      goals,
    },
    blockers: readBlockerListKey(records, ["blockers", "missingRequirements"]),
    raw: data,
  };
}

export function isUpstreamPlanningContextLocked(
  context: CoachAthleteUpstreamPlanningContext | null | undefined,
): boolean {
  return (
    context?.planningContextLocked === true ||
    context?.upstreamPlanningContextLocked === true
  );
}

function parseWorkloadAssessmentPayload(
  data: unknown,
): CoachAthleteTrainingPlanWorkloadAssessment {
  const records = collectRecords(data);
  const workloadClassificationRecord =
    records
      .map((record) => asRecord(record.workloadClassification))
      .find((record) => record !== null) ??
    records
      .map((record) => asRecord(record.primary))
      .map((primary) => asRecord(primary?.workloadClassification))
      .find((record) => record !== null) ??
    records.find(
      (record) =>
        typeof record.weeklyTrainingHours === "number" &&
        (typeof record.status === "string" ||
          typeof record.recommendedMinHours === "number"),
    ) ??
    null;
  const knownKeys = new Set([
    "athleteId",
    "workloadClassification",
    "sportCode",
    "ageBand",
    "validatedLevel",
    "weeklyTrainingHours",
    "recommendedMinHours",
    "recommendedMaxHours",
    "assessmentStatus",
    "status",
    "reason",
    "recommendation",
    "readinessLevel",
    "workloadFlags",
    "restrictionSummary",
    "explanation",
    "data",
    "success",
  ]);
  const additionalDetails: Record<string, WorkloadAssessmentValue> = {};

  for (const record of records) {
    for (const [key, value] of Object.entries(record)) {
      if (knownKeys.has(key) || key in additionalDetails) continue;
      const detailValue = readDetailValue(value);
      if (detailValue !== undefined) {
        additionalDetails[key] = detailValue;
      }
    }
  }

  return {
    athleteId: readStringKey(records, ["athleteId"]),
    workloadClassification: workloadClassificationRecord
      ? {
          sportCode: readStringKey([workloadClassificationRecord], ["sportCode"]),
          ageBand: readStringKey([workloadClassificationRecord], ["ageBand"]),
          validatedLevel: readStringKey([workloadClassificationRecord], ["validatedLevel"]),
          weeklyTrainingHours:
            typeof workloadClassificationRecord.weeklyTrainingHours === "number" &&
            Number.isFinite(workloadClassificationRecord.weeklyTrainingHours)
              ? workloadClassificationRecord.weeklyTrainingHours
              : null,
          recommendedMinHours:
            typeof workloadClassificationRecord.recommendedMinHours === "number" &&
            Number.isFinite(workloadClassificationRecord.recommendedMinHours)
              ? workloadClassificationRecord.recommendedMinHours
              : null,
          recommendedMaxHours:
            typeof workloadClassificationRecord.recommendedMaxHours === "number" &&
            Number.isFinite(workloadClassificationRecord.recommendedMaxHours)
              ? workloadClassificationRecord.recommendedMaxHours
              : null,
          status: readStringKey([workloadClassificationRecord], ["status"]),
          reason: readStringKey([workloadClassificationRecord], ["reason"]),
          recommendation: readStringKey([workloadClassificationRecord], ["recommendation"]),
        }
      : null,
    assessmentStatus: readStringKey(records, ["assessmentStatus"]),
    readinessLevel: readStringKey(records, ["readinessLevel"]),
    workloadFlags:
      records
        .map((record) => readDetailValue(record.workloadFlags))
        .find((value) => value !== undefined) ?? null,
    restrictionSummary: readStringKey(records, ["restrictionSummary"]),
    explanation: readStringKey(records, ["explanation"]),
    additionalDetails,
    rawPayloadText: safeJsonPreview(data),
  };
}

function parseCompletenessPayload(data: unknown): CoachAthleteTrainingPlanCompleteness {
  const records = collectRecords(data);
  return {
    completenessStatus: readStringKey(records, [
      "completenessStatus",
      "planningInputCompleteness",
      "appCompleteness",
      "status",
      "state",
    ]),
    summary: readStringKey(records, ["summary", "message", "description"]),
    missingRequiredFields: readStringListKey(records, ["missingRequiredFields"]),
  };
}

function parseExecutePayload(data: unknown): CoachAthleteTrainingPlanExecuteResult {
  const records = collectRecords(data);
  const executionDecisionRecord = records
    .map((record) => asRecord(record.executionDecision))
    .find((record) => record !== null) ?? null;
  const completenessDecisionRecord = records
    .map((record) => asRecord(record.completenessDecision))
    .find((record) => record !== null) ?? null;
  const generatedPlannerCandidate =
    records.find((record) => "generatedPlannerCandidate" in record)
      ?.generatedPlannerCandidate ?? null;
  const generationContextSnapshot =
    records.find((record) => "generationContextSnapshot" in record)
      ?.generationContextSnapshot ?? null;

  return {
    executionDecision: executionDecisionRecord
      ? {
          executed: readBooleanKey([executionDecisionRecord], ["executed"]),
          reason: readStringKey([executionDecisionRecord], ["reason"]),
        }
      : null,
    completenessDecision: completenessDecisionRecord
      ? {
          canGenerate: readBooleanKey([completenessDecisionRecord], ["canGenerate"]),
          missingRequirements: readBlockerListKey(
            [completenessDecisionRecord],
            ["missingRequirements"],
          ),
        }
      : null,
    generatedPlannerCandidate,
    generationContextSnapshot,
    raw: data,
  };
}

function parseTrainingPlanGenerationJobPayload(
  data: unknown,
): CoachAthleteTrainingPlanGenerationJob {
  const records = collectRecords(data);
  const rawDomain =
    readStringKey(records, ["domain", "generationDomain"])
    ?? readStringKey(records, ["jobDomain"]);
  const normalizedDomain =
    rawDomain === "SKILLS" || rawDomain === "NUTRITION" || rawDomain === "S_AND_C"
      ? rawDomain
      : null;
  const rawStatus = readStringKey(records, ["status", "jobStatus"]);
  const normalizedStatus =
    rawStatus === "QUEUED" ||
    rawStatus === "RUNNING" ||
    rawStatus === "COMPLETED" ||
    rawStatus === "FAILED"
      ? rawStatus
      : null;
  const progressPercent = readNumberKey(records, ["progressPercent"]);
  const nestedError = records
    .map((record) => asRecord(record.error))
    .find((record) => record !== null) ?? null;
  const errorMessage =
    readStringKey(records, ["errorMessage"])
    ?? readStringKey(nestedError ? [nestedError] : [], ["errorMessage", "message"]);

  return {
    jobId: readStringKey(records, ["jobId"]),
    domain: normalizedDomain,
    status: normalizedStatus,
    progressPercent:
      typeof progressPercent === "number"
      && Number.isFinite(progressPercent)
      && progressPercent >= 0
      && progressPercent <= 100
        ? progressPercent
        : null,
    progressStage: readStringKey(records, ["progressStage", "stage"]),
    progressMessage: readStringKey(records, ["progressMessage", "message"]),
    errorMessage,
    raw: data,
  };
}

function parsePersistDraftPayload(data: unknown): CoachAthleteTrainingPlanPersistDraftResult {
  const records = collectRecords(data);
  return {
    trainingPlanId: readStringKey(records, ["trainingPlanId"]),
    trainingPlanVersionId: readStringKey(records, ["trainingPlanVersionId"]),
    versionNumber: readNumberKey(records, ["versionNumber"]),
    status: readStringKey(records, ["status"]),
    daysCreated: readNumberKey(records, ["daysCreated"]),
    sessionsCreated: readNumberKey(records, ["sessionsCreated"]),
    itemsPersisted: readNumberKey(records, ["itemsPersisted"]),
    raw: data,
  };
}

export async function fetchCoachAthleteTrainingPlanReadiness(
  entityId: string,
  athleteId: string,
  options?: {
    generationDomain?: TrainingPlanGenerationDomain;
    seasonCycleId?: string | null;
    sportCode?: string | null;
  },
): Promise<CoachAthleteTrainingPlanReadiness> {
  const ids = assertIds(entityId, athleteId);
  const seasonCycleId = options?.seasonCycleId?.trim() || null;
  const sportCode = options?.sportCode?.trim() || null;
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanReadiness(ids.entityId, ids.athleteId, {
      generationDomain: options?.generationDomain,
      seasonCycleId,
      sportCode,
    }),
    {
      method: "GET",
      cache: "no-store",
      timeoutMs: TRAINING_PLAN_READINESS_TIMEOUT_MS,
    },
  );
  return parseReadinessPayload(adaptBackendSuccess(raw));
}

export async function fetchCoachAthleteUpstreamPlanningContext(
  entityId: string,
  athleteId: string,
): Promise<CoachAthleteUpstreamPlanningContext> {
  const ids = assertIds(entityId, athleteId);
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanUpstreamPlanningContext(
      ids.entityId,
      ids.athleteId,
    ),
    {
      method: "GET",
      cache: "no-store",
      timeoutMs: TRAINING_PLAN_UPSTREAM_CONTEXT_TIMEOUT_MS,
    },
  );
  return parseUpstreamPlanningContextPayload(adaptBackendSuccess(raw));
}

function parseDomainPlanSummaryItem(data: unknown): DomainPlanSummaryItem {
  const record = asRecord(data) ?? {};
  return {
    trainingPlanId: readStringKey([record], ["trainingPlanId", "planId"]),
    versionId: readStringKey([record], ["versionId", "currentVersionId"]),
    latestVersionId: readStringKey([record], ["latestVersionId"]),
    approvedVersionId: readStringKey([record], ["approvedVersionId"]),
    activeVersionId: readStringKey([record], ["activeVersionId"]),
    versionNumber: readNumberKey([record], ["versionNumber"]),
    status: readStringKey([record], [
      "status",
      "planStatus",
      "versionStatus",
      "currentVersionStatus",
      "latestVersionStatus",
    ]),
    generationDomain: readStringKey([record], ["generationDomain"]),
  };
}

function parseDomainPlanSummaryPayload(data: unknown): DomainPlanSummary {
  const root = asRecord(data) ?? {};
  const nested = asRecord(root.data) ?? root;
  const domains = asRecord(nested.domains) ?? nested;
  const emptyItem: DomainPlanSummaryItem = {
    trainingPlanId: null,
    versionId: null,
    latestVersionId: null,
    approvedVersionId: null,
    activeVersionId: null,
    versionNumber: null,
    status: null,
    generationDomain: null,
  };
  return {
    SKILLS: domains.SKILLS ? parseDomainPlanSummaryItem(domains.SKILLS) : emptyItem,
    NUTRITION: domains.NUTRITION ? parseDomainPlanSummaryItem(domains.NUTRITION) : emptyItem,
    S_AND_C: domains.S_AND_C ? parseDomainPlanSummaryItem(domains.S_AND_C) : emptyItem,
  };
}

export async function fetchDomainPlanSummary(
  entityId: string,
  athleteId: string,
): Promise<DomainPlanSummary> {
  const ids = assertIds(entityId, athleteId);
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanDomainSummary(ids.entityId, ids.athleteId),
    {
      method: "GET",
      cache: "no-store",
      timeoutMs: TRAINING_PLAN_DOMAIN_SUMMARY_TIMEOUT_MS,
    },
  );
  return parseDomainPlanSummaryPayload(adaptBackendSuccess(raw));
}

export async function lockCoachAthletePlanningContext(
  entityId: string,
  athleteId: string,
  payload: PlanningContextLockPayload,
): Promise<CoachAthleteUpstreamPlanningContext> {
  const ids = assertIds(entityId, athleteId);
  const startDate = payload.planWindow.startDate.trim();
  const endDate = payload.planWindow.endDate.trim();
  if (startDate === "" || endDate === "") {
    throw {
      message: "planWindow.startDate and planWindow.endDate are required",
      status: 400,
      code: "PLANNING_CONTEXT_LOCK_PLAN_WINDOW_REQUIRED",
    } satisfies NormalizedApiError;
  }
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanPlanningContextLock(
      ids.entityId,
      ids.athleteId,
    ),
    {
      method: "POST",
      timeoutMs: 30_000,
      body: JSON.stringify({
        planWindow: { startDate, endDate },
      }),
    },
  );
  return parseUpstreamPlanningContextPayload(adaptBackendSuccess(raw));
}

export async function fetchCoachAthleteTrainingPlanWorkloadAssessment(
  entityId: string,
  athleteId: string,
): Promise<CoachAthleteTrainingPlanWorkloadAssessment> {
  const ids = assertIds(entityId, athleteId);
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanWorkloadAssessment(
      ids.entityId,
      ids.athleteId,
    ),
    {
      method: "GET",
      cache: "no-store",
      timeoutMs: TRAINING_PLAN_WORKLOAD_ASSESSMENT_TIMEOUT_MS,
    },
  );
  return parseWorkloadAssessmentPayload(adaptBackendSuccess(raw));
}

/**
 * Persisted workload assessment snapshot (does not compute a new assessment).
 * 404 ⇒ no persisted run yet (`null`).
 */
export async function fetchCoachAthleteTrainingPlanWorkloadAssessmentLatest(
  entityId: string,
  athleteId: string,
): Promise<CoachAthleteTrainingPlanWorkloadAssessment | null> {
  const ids = assertIds(entityId, athleteId);
  try {
    const raw = await apiRequest(
      paths.entities.athleteTrainingPlanWorkloadAssessmentLatest(
        ids.entityId,
        ids.athleteId,
      ),
      {
        method: "GET",
        cache: "no-store",
        timeoutMs: TRAINING_PLAN_WORKLOAD_ASSESSMENT_TIMEOUT_MS,
      },
    );
    return parseWorkloadAssessmentPayload(adaptBackendSuccess(raw));
  } catch (e: unknown) {
    if (isNormalizedApiError(e) && e.status === 404) {
      return null;
    }
    throw e;
  }
}

export async function fetchCoachAthleteTrainingPlanCompleteness(
  entityId: string,
  athleteId: string,
  options?: { sportCode?: string | null },
): Promise<CoachAthleteTrainingPlanCompleteness> {
  const ids = assertIds(entityId, athleteId);
  const sportCode = options?.sportCode?.trim() || null;
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanCompleteness(ids.entityId, ids.athleteId, {
      sportCode,
    }),
    {
      method: "GET",
      cache: "no-store",
      timeoutMs: TRAINING_PLAN_COMPLETENESS_TIMEOUT_MS,
    },
  );
  return parseCompletenessPayload(adaptBackendSuccess(raw));
}

export async function executeCoachAthleteTrainingPlan(
  entityId: string,
  athleteId: string,
  payload: {
    sportCode: string;
    durationDays: 7 | 15 | 30;
    generationDomain: TrainingPlanGenerationDomain;
  },
): Promise<CoachAthleteTrainingPlanExecuteResult> {
  const ids = assertIds(entityId, athleteId);
  const sportCode = payload.sportCode.trim();
  const generationDomain = payload.generationDomain;
  if (sportCode === "") {
    throw {
      message: "sportCode is required",
      status: 400,
      code: "SPORT_CODE_REQUIRED",
    } satisfies NormalizedApiError;
  }
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanExecute(ids.entityId, ids.athleteId),
    {
      method: "POST",
      timeoutMs: TRAINING_PLAN_EXECUTE_TIMEOUT_MS,
      body: JSON.stringify({
        sportCode,
        durationDays: payload.durationDays,
        generationDomain,
      }),
    },
  );
  return parseExecutePayload(adaptBackendSuccess(raw));
}

export async function startCoachAthleteTrainingPlanGenerationJob(
  entityId: string,
  athleteId: string,
  payload: {
    sportCode: string;
    durationDays: 7 | 15 | 30;
    generationDomain: TrainingPlanGenerationDomain;
    seasonCycleId?: string | null;
    planStartDate?: string | null;
    planEndDate?: string | null;
    goalIds?: string[];
  },
): Promise<CoachAthleteTrainingPlanGenerationJob> {
  const ids = assertIds(entityId, athleteId);
  const sportCode = payload.sportCode.trim();
  const generationDomain = payload.generationDomain;
  if (sportCode === "") {
    throw {
      message: "sportCode is required",
      status: 400,
      code: "SPORT_CODE_REQUIRED",
    } satisfies NormalizedApiError;
  }
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanGenerationJobs(ids.entityId, ids.athleteId),
    {
      method: "POST",
      timeoutMs: TRAINING_PLAN_EXECUTE_TIMEOUT_MS,
      body: JSON.stringify({
        sportCode,
        durationDays: payload.durationDays,
        generationDomain,
        ...(payload.seasonCycleId?.trim()
          ? { seasonCycleId: payload.seasonCycleId.trim() }
          : {}),
        ...(payload.planStartDate?.trim()
          ? { planStartDate: payload.planStartDate.trim() }
          : {}),
        ...(payload.planEndDate?.trim()
          ? { planEndDate: payload.planEndDate.trim() }
          : {}),
        ...(payload.goalIds && payload.goalIds.length > 0
          ? { goalIds: payload.goalIds }
          : {}),
      }),
    },
  );
  return parseTrainingPlanGenerationJobPayload(adaptBackendSuccess(raw));
}

export async function fetchCoachAthleteTrainingPlanGenerationJob(
  entityId: string,
  athleteId: string,
  jobId: string,
): Promise<CoachAthleteTrainingPlanGenerationJob> {
  const ids = assertIds(entityId, athleteId);
  const normalizedJobId = jobId.trim();
  if (normalizedJobId === "") {
    throw {
      message: "jobId is required",
      status: 400,
      code: "TRAINING_PLAN_GENERATION_JOB_ID_REQUIRED",
    } satisfies NormalizedApiError;
  }
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanGenerationJobById(
      ids.entityId,
      ids.athleteId,
      normalizedJobId,
    ),
    {
      method: "GET",
      cache: "no-store",
      timeoutMs: TRAINING_PLAN_EXECUTE_TIMEOUT_MS,
    },
  );
  return parseTrainingPlanGenerationJobPayload(adaptBackendSuccess(raw));
}

export async function persistCoachAthleteTrainingPlanDraft(
  entityId: string,
  athleteId: string,
  payload: {
    generatedPlannerCandidate: unknown;
    generationContextSnapshot: unknown;
    persistenceContext: {
      seasonCycleId: string;
      startDate: string;
      endDate: string;
      goalIds?: string[];
    };
  },
): Promise<CoachAthleteTrainingPlanPersistDraftResult> {
  const ids = assertIds(entityId, athleteId);
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanPersistDraft(ids.entityId, ids.athleteId),
    {
      method: "POST",
      timeoutMs: TRAINING_PLAN_PERSIST_DRAFT_TIMEOUT_MS,
      body: JSON.stringify({
        generatedPlannerCandidate: payload.generatedPlannerCandidate,
        generationContextSnapshot: payload.generationContextSnapshot,
        persistenceContext: payload.persistenceContext,
      }),
    },
  );
  return parsePersistDraftPayload(adaptBackendSuccess(raw));
}

export async function fetchLatestDomainDraft(
  entityId: string,
  athleteId: string,
  generationDomain: TrainingPlanGenerationDomain,
  options?: { timeoutMs?: number },
): Promise<CoachAthleteLatestDomainDraft> {
  const ids = assertIds(entityId, athleteId);
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanLatestDomainDraft(
      ids.entityId,
      ids.athleteId,
      generationDomain,
    ),
    {
      method: "GET",
      cache: "no-store",
      timeoutMs: options?.timeoutMs ?? TRAINING_PLAN_LATEST_DOMAIN_DRAFT_TIMEOUT_MS,
    },
  );
  if (typeof window !== "undefined" && process.env.NODE_ENV === "development") {
    console.debug("[latest-domain-draft raw]", raw);
  }
  return parseLatestDomainDraftPayload(raw);
}

export async function fetchLatestCoachAthleteDomainDraft(
  entityId: string,
  athleteId: string,
  generationDomain: TrainingPlanGenerationDomain,
  options?: { timeoutMs?: number },
): Promise<CoachAthleteLatestDomainDraft> {
  return fetchLatestDomainDraft(entityId, athleteId, generationDomain, options);
}

export async function fetchCoachAthleteDomainDraftRevisionContext(
  entityId: string,
  athleteId: string,
  generationDomain: TrainingPlanGenerationDomain,
): Promise<CoachAthleteDomainDraftRevisionContext> {
  const ids = assertIds(entityId, athleteId);
  const domain = assertGenerationDomain(generationDomain);
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanDomainDraftRevisionContext(
      ids.entityId,
      ids.athleteId,
      domain,
    ),
    {
      method: "GET",
      cache: "no-store",
      timeoutMs: TRAINING_PLAN_LATEST_DOMAIN_DRAFT_TIMEOUT_MS,
    },
  );
  return parseDomainDraftRevisionContextPayload(raw, domain);
}

export async function fetchCoachAthleteDomainDraftRevisionOptions(
  entityId: string,
  athleteId: string,
  payload: FetchCoachAthleteDomainDraftRevisionOptionsPayload,
): Promise<CoachAthleteDomainDraftRevisionOptionsResult> {
  const ids = assertIds(entityId, athleteId);
  const domain = assertGenerationDomain(payload.generationDomain);
  const trainingPlanId = assertPlanId(payload.trainingPlanId);
  const trainingPlanVersionId = payload.trainingPlanVersionId.trim();
  if (trainingPlanVersionId === "") {
    throw {
      message: "trainingPlanVersionId is required for revision options",
      status: 400,
      code: "TRAINING_PLAN_REVISION_OPTIONS_VERSION_ID_REQUIRED",
    } satisfies NormalizedApiError;
  }
  const optionKind = payload.optionKind ?? "REPLACEMENT";
  const tags = Array.isArray(payload.target.tags) ? payload.target.tags : [];
  let target: Record<string, unknown>;
  if (optionKind === "ADD_ITEM") {
    // SESSION-level target: keep only dayKey/sessionKey/label, force a domain-specific itemType,
    // and omit item-level fields entirely. Never emit null fields — the backend rejects null
    // strings for itemKey/itemType/currentId.
    const addItemTarget: Record<string, unknown> = {
      itemType: domainDraftAddItemTargetItemType(domain),
      tags,
    };
    if (payload.target.dayKey != null) addItemTarget.dayKey = payload.target.dayKey;
    if (payload.target.sessionKey != null) addItemTarget.sessionKey = payload.target.sessionKey;
    if (payload.target.label != null) addItemTarget.label = payload.target.label;
    target = addItemTarget;
  } else {
    target = {
      dayKey: payload.target.dayKey ?? null,
      sessionKey: payload.target.sessionKey ?? null,
      itemKey: payload.target.itemKey ?? null,
      itemType: payload.target.itemType ?? null,
      label: payload.target.label ?? null,
      // Draft items have no tags source yet; the UI defaults this to [].
      tags,
    };
    // Item lookup uses itemKey. The backend derives currentId from that item, so a
    // schedule currentId must not be sent beside it.
    const itemKey = typeof payload.target.itemKey === "string" ? payload.target.itemKey.trim() : "";
    if (itemKey === "") {
      target.currentId = payload.target.currentId ?? null;
    }
  }
  const limit =
    typeof payload.limit === "number" && Number.isFinite(payload.limit) && payload.limit > 0
      ? payload.limit
      : MAX_DOMAIN_DRAFT_REVISION_OPTIONS;
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanDomainDraftRevisionOptions(
      ids.entityId,
      ids.athleteId,
    ),
    {
      method: "POST",
      cache: "no-store",
      timeoutMs: TRAINING_PLAN_LATEST_DOMAIN_DRAFT_TIMEOUT_MS,
      body: JSON.stringify({
        generationDomain: domain,
        trainingPlanId,
        trainingPlanVersionId,
        target,
        coachRequest: payload.coachRequest,
        optionKind,
        limit,
      }),
    },
  );
  return parseDomainDraftRevisionOptionsPayload(raw, domain);
}

export async function fetchPersistedTrainingPlanById(
  planId: string,
): Promise<CoachPersistedTrainingPlan> {
  const id = assertPlanId(planId);
  const raw = await apiRequest(paths.trainingPlans.byId(id), {
    method: "GET",
    cache: "no-store",
  });
  return parsePersistedTrainingPlanPayload(adaptBackendSuccess(raw));
}

export async function fetchPersistedTrainingPlanVersions(
  planId: string,
): Promise<CoachPersistedTrainingPlanVersion[]> {
  const id = assertPlanId(planId);
  const raw = await apiRequest(paths.trainingPlanManagement.versions(id), {
    method: "GET",
    cache: "no-store",
  });
  return parsePersistedTrainingPlanVersionsPayload(adaptBackendSuccess(raw));
}

export async function fetchPersistedTrainingPlanActiveDetail(
  planId: string,
  generationDomain: TrainingPlanGenerationDomain,
): Promise<CoachPersistedTrainingPlanActiveDetail> {
  const id = assertPlanId(planId);
  const domain = assertGenerationDomain(generationDomain);
  const raw = await apiRequest(paths.trainingPlanManagement.activeDetail(id, domain), {
    method: "GET",
    cache: "no-store",
    timeoutMs: TRAINING_PLAN_ACTIVE_DETAIL_TIMEOUT_MS,
  });
  if (typeof window !== "undefined") {
    console.debug("persistedActiveDetailRaw", raw);
  }
  const normalized = parsePersistedTrainingPlanActiveDetailPayload(raw, id);
  if (typeof window !== "undefined") {
    console.debug("normalizedPersistedPlan", normalized);
  }
  return normalized;
}

export async function fetchCoachTrainingPlanDomainHistory(
  entityId: string,
  athleteId: string,
  generationDomain: TrainingPlanGenerationDomain,
): Promise<CoachTrainingPlanDomainHistoryRow[]> {
  const ids = assertIds(entityId, athleteId);
  const domain = assertGenerationDomain(generationDomain);
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanDomainHistory(ids.entityId, ids.athleteId, domain),
    {
      method: "GET",
      cache: "no-store",
      timeoutMs: TRAINING_PLAN_ACTIVE_DETAIL_TIMEOUT_MS,
    },
  );
  return parseCoachTrainingPlanDomainHistoryPayload(raw);
}

export async function fetchCoachTrainingPlanDomainHistoryDetail(
  entityId: string,
  athleteId: string,
  generationDomain: TrainingPlanGenerationDomain,
  domainPlanId: string,
): Promise<CoachTrainingPlanDomainHistoryDetail> {
  const ids = assertIds(entityId, athleteId);
  const domain = assertGenerationDomain(generationDomain);
  const detailId = assertDomainPlanId(domainPlanId);
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanDomainHistoryDetail(
      ids.entityId,
      ids.athleteId,
      domain,
      detailId,
    ),
    {
      method: "GET",
      cache: "no-store",
      timeoutMs: TRAINING_PLAN_ACTIVE_DETAIL_TIMEOUT_MS,
    },
  );
  return parseCoachTrainingPlanDomainHistoryDetailPayload(raw, detailId);
}

export async function submitTrainingPlanReview(
  entityId: string,
  athleteId: string,
  planId: string,
  versionId: string,
  generationDomain: TrainingPlanGenerationDomain,
): Promise<void> {
  const ids = assertIds(entityId, athleteId);
  const trainingPlanId = assertPlanId(planId);
  const trainingPlanVersionId = assertVersionId(versionId);
  const domain = assertGenerationDomain(generationDomain);
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanSubmitReview(
      ids.entityId,
      ids.athleteId,
      trainingPlanId,
      trainingPlanVersionId,
    ),
    {
      method: "POST",
      timeoutMs: TRAINING_PLAN_EXECUTE_TIMEOUT_MS,
      body: JSON.stringify({ generationDomain: domain }),
    },
  );
  adaptBackendSuccess(raw);
}

export async function submitReview(
  entityId: string,
  athleteId: string,
  planId: string,
  versionId: string,
  generationDomain: TrainingPlanGenerationDomain,
): Promise<void> {
  await submitTrainingPlanReview(entityId, athleteId, planId, versionId, generationDomain);
}

export async function submitTrainingPlanVersionForReview(
  entityId: string,
  athleteId: string,
  planId: string,
  versionId: string,
  generationDomain: TrainingPlanGenerationDomain,
): Promise<void> {
  await submitTrainingPlanReview(entityId, athleteId, planId, versionId, generationDomain);
}

export async function headApproveTrainingPlan(
  entityId: string,
  athleteId: string,
  planId: string,
  versionId: string,
  generationDomain: TrainingPlanGenerationDomain,
): Promise<void> {
  const ids = assertIds(entityId, athleteId);
  const trainingPlanId = assertPlanId(planId);
  const trainingPlanVersionId = assertVersionId(versionId);
  const domain = assertGenerationDomain(generationDomain);
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanHeadApprove(
      ids.entityId,
      ids.athleteId,
      trainingPlanId,
      trainingPlanVersionId,
    ),
    {
      method: "POST",
      timeoutMs: TRAINING_PLAN_EXECUTE_TIMEOUT_MS,
      body: JSON.stringify({ generationDomain: domain }),
    },
  );
  adaptBackendSuccess(raw);
}

export async function headApprove(
  entityId: string,
  athleteId: string,
  planId: string,
  versionId: string,
  generationDomain: TrainingPlanGenerationDomain,
): Promise<void> {
  await headApproveTrainingPlan(entityId, athleteId, planId, versionId, generationDomain);
}

export async function domainApproveTrainingPlan(
  entityId: string,
  athleteId: string,
  planId: string,
  versionId: string,
  generationDomain: TrainingPlanGenerationDomain,
): Promise<void> {
  const ids = assertIds(entityId, athleteId);
  const trainingPlanId = assertPlanId(planId);
  const trainingPlanVersionId = assertVersionId(versionId);
  const domain = assertGenerationDomain(generationDomain);
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanDomainApprove(
      ids.entityId,
      ids.athleteId,
      trainingPlanId,
      trainingPlanVersionId,
    ),
    {
      method: "POST",
      timeoutMs: TRAINING_PLAN_EXECUTE_TIMEOUT_MS,
      body: JSON.stringify({ generationDomain: domain }),
    },
  );
  adaptBackendSuccess(raw);
}

export async function domainApprove(
  entityId: string,
  athleteId: string,
  planId: string,
  versionId: string,
  generationDomain: TrainingPlanGenerationDomain,
): Promise<void> {
  await domainApproveTrainingPlan(entityId, athleteId, planId, versionId, generationDomain);
}

export async function headApproveTrainingPlanVersion(
  entityId: string,
  athleteId: string,
  planId: string,
  versionId: string,
  generationDomain: TrainingPlanGenerationDomain,
): Promise<void> {
  await headApproveTrainingPlan(entityId, athleteId, planId, versionId, generationDomain);
}

export async function requestTrainingPlanRevision(
  entityId: string,
  athleteId: string,
  planId: string,
  versionId: string,
  generationDomain: TrainingPlanGenerationDomain,
  coachFeedback: string,
): Promise<TrainingPlanRequestRevisionResult> {
  const ids = assertIds(entityId, athleteId);
  const trainingPlanId = assertPlanId(planId);
  const trainingPlanVersionId = assertVersionId(versionId);
  const domain = assertGenerationDomain(generationDomain);
  const feedback = coachFeedback.trim();
  if (feedback === "") {
    throw {
      message: "coachFeedback is required",
      status: 400,
      code: "TRAINING_PLAN_REQUEST_REVISION_FEEDBACK_REQUIRED",
    } satisfies NormalizedApiError;
  }
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanRequestRevision(
      ids.entityId,
      ids.athleteId,
      trainingPlanId,
      trainingPlanVersionId,
    ),
    {
      method: "POST",
      timeoutMs: TRAINING_PLAN_EXECUTE_TIMEOUT_MS,
      body: JSON.stringify({
        generationDomain: domain,
        coachFeedback: feedback,
      }),
    },
  );
  return parseTrainingPlanRequestRevisionPayload(adaptBackendSuccess(raw));
}

export async function requestRevision(
  entityId: string,
  athleteId: string,
  planId: string,
  versionId: string,
  generationDomain: TrainingPlanGenerationDomain,
  coachFeedback: string,
): Promise<TrainingPlanRequestRevisionResult> {
  return requestTrainingPlanRevision(
    entityId,
    athleteId,
    planId,
    versionId,
    generationDomain,
    coachFeedback,
  );
}

export async function releaseTrainingPlanToAthlete(
  entityId: string,
  athleteId: string,
  planId: string,
  versionId: string,
  generationDomain: TrainingPlanGenerationDomain,
): Promise<void> {
  const ids = assertIds(entityId, athleteId);
  const trainingPlanId = assertPlanId(planId);
  const trainingPlanVersionId = assertVersionId(versionId);
  const domain = assertGenerationDomain(generationDomain);
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanRelease(
      ids.entityId,
      ids.athleteId,
      trainingPlanId,
      trainingPlanVersionId,
    ),
    {
      method: "POST",
      timeoutMs: TRAINING_PLAN_EXECUTE_TIMEOUT_MS,
      body: JSON.stringify({ generationDomain: domain }),
    },
  );
  adaptBackendSuccess(raw);
}

export async function release(
  entityId: string,
  athleteId: string,
  planId: string,
  versionId: string,
  generationDomain: TrainingPlanGenerationDomain,
): Promise<void> {
  await releaseTrainingPlanToAthlete(entityId, athleteId, planId, versionId, generationDomain);
}

export async function releaseTrainingPlanVersionToAthlete(
  entityId: string,
  athleteId: string,
  planId: string,
  versionId: string,
  generationDomain: TrainingPlanGenerationDomain,
): Promise<void> {
  await releaseTrainingPlanToAthlete(entityId, athleteId, planId, versionId, generationDomain);
}

export async function reviseSkillsPlan(
  entityId: string,
  athleteId: string,
  payload: TrainingPlanRevisePayload,
): Promise<TrainingPlanReviseResult> {
  const ids = assertIds(entityId, athleteId);
  const normalizedPayload = assertRevisePayload(
    payload,
    "TRAINING_PLAN_SKILLS_REVISE_INPUT_REQUIRED",
  );
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanSkillsRevise(ids.entityId, ids.athleteId),
    {
      method: "POST",
      timeoutMs: TRAINING_PLAN_EXECUTE_TIMEOUT_MS,
      body: JSON.stringify(normalizedPayload),
    },
  );
  return parseTrainingPlanReviseResult(raw, normalizedPayload, "SKILLS");
}

export async function reviseCoachAthleteSkillsTrainingPlan(
  entityId: string,
  athleteId: string,
  payload: TrainingPlanRevisePayload,
): Promise<TrainingPlanReviseResult> {
  return reviseSkillsPlan(entityId, athleteId, payload);
}

export async function reviseNutritionPlan(
  entityId: string,
  athleteId: string,
  payload: TrainingPlanRevisePayload,
): Promise<TrainingPlanReviseResult> {
  const ids = assertIds(entityId, athleteId);
  const normalizedPayload = assertRevisePayload(
    payload,
    "TRAINING_PLAN_NUTRITION_REVISE_INPUT_REQUIRED",
  );
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanNutritionRevise(ids.entityId, ids.athleteId),
    {
      method: "POST",
      timeoutMs: TRAINING_PLAN_EXECUTE_TIMEOUT_MS,
      body: JSON.stringify(normalizedPayload),
    },
  );
  return parseTrainingPlanReviseResult(raw, normalizedPayload, "NUTRITION");
}

export async function reviseSandcPlan(
  entityId: string,
  athleteId: string,
  payload: TrainingPlanRevisePayload,
): Promise<TrainingPlanReviseResult> {
  const ids = assertIds(entityId, athleteId);
  const normalizedPayload = assertRevisePayload(
    payload,
    "TRAINING_PLAN_SANDC_REVISE_INPUT_REQUIRED",
  );
  const raw = await apiRequest(
    paths.entities.athleteTrainingPlanSandcRevise(ids.entityId, ids.athleteId),
    {
      method: "POST",
      timeoutMs: TRAINING_PLAN_EXECUTE_TIMEOUT_MS,
      body: JSON.stringify(normalizedPayload),
    },
  );
  return parseTrainingPlanReviseResult(raw, normalizedPayload, "S_AND_C");
}

export async function reviseCoachAthleteSandCTrainingPlan(
  entityId: string,
  athleteId: string,
  payload: TrainingPlanRevisePayload,
): Promise<TrainingPlanReviseResult> {
  return reviseSandcPlan(entityId, athleteId, payload);
}

export async function fetchAthleteWeeklyPlanJournal(
  entityId: string,
  athleteId: string,
): Promise<AthleteWeeklyPlanJournal> {
  const ids = assertIds(entityId, athleteId);
  const url = paths.entities.athleteWeeklyPlanJournal(ids.entityId, ids.athleteId);
  if (typeof window !== "undefined" && process.env.NODE_ENV === "development") {
    console.debug("[athlete-weekly-plan-journal request]", url);
  }
  const raw = await apiRequest(url, {
    method: "GET",
    cache: "no-store",
    timeoutMs: ATHLETE_DASHBOARD_PLAN_FETCH_TIMEOUT_MS,
  });
  return parseAthleteWeeklyPlanJournalPayload(raw);
}

export async function fetchAthleteTodayPlan(
  entityId: string,
  athleteId: string,
): Promise<AthleteTodayPlan> {
  const ids = assertIds(entityId, athleteId);
  const url = paths.entities.athleteTodayPlan(ids.entityId, ids.athleteId);
  if (typeof window !== "undefined" && process.env.NODE_ENV === "development") {
    console.debug("[athlete-today-plan request]", url);
  }
  const raw = await apiRequest(url, {
    method: "GET",
    cache: "no-store",
    timeoutMs: ATHLETE_DASHBOARD_PLAN_FETCH_TIMEOUT_MS,
  });
  return parseAthleteTodayPlanPayload(raw);
}
