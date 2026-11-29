export const SKILL_VIDEO_CORRELATIONS = ["CH", "CM", "CL"] as const;

export type SkillVideoCorrelation = (typeof SKILL_VIDEO_CORRELATIONS)[number];

export const SKILL_VIDEO_CORRELATION_LABELS: Record<SkillVideoCorrelation, string> = {
  CH: "Correlation High",
  CM: "Correlation Medium",
  CL: "Correlation Low",
};

type SkillVideoCarrier = {
  mediaVideoUrl?: string;
  sportSpecificMetadata?: Record<string, unknown>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isSkillVideoCorrelation(value: unknown): value is SkillVideoCorrelation {
  return value === "CH" || value === "CM" || value === "CL";
}

/** Exact backend string, including "". Non-strings are absent. */
export function skillMediaVideoUrlFromUnknown(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** Clickable http(s) URL. Empty and non-URL values are not links. */
export function skillVideoHref(mediaVideoUrl: string | undefined): string | null {
  if (typeof mediaVideoUrl !== "string") return null;
  const trimmed = mediaVideoUrl.trim();
  if (trimmed === "") return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  return trimmed;
}

/**
 * Keeps every other sport-specific property.
 * Keeps videoCorrelation only when a usable URL is present and the code is CH, CM, or CL.
 */
export function skillSportSpecificMetadataForVideo(
  metadata: unknown,
  mediaVideoUrl: string | undefined,
): Record<string, unknown> | undefined {
  if (!isRecord(metadata)) return undefined;
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (key === "videoCorrelation") continue;
    rest[key] = value;
  }
  if (skillVideoHref(mediaVideoUrl) && isSkillVideoCorrelation(metadata.videoCorrelation)) {
    rest.videoCorrelation = metadata.videoCorrelation;
  }
  return Object.keys(rest).length > 0 ? rest : undefined;
}

export function skillVideoCorrelationFromMetadata(
  metadata: unknown,
  mediaVideoUrl: string | undefined,
): SkillVideoCorrelation | null {
  if (!skillVideoHref(mediaVideoUrl) || !isRecord(metadata)) return null;
  return isSkillVideoCorrelation(metadata.videoCorrelation) ? metadata.videoCorrelation : null;
}

export function skillVideoFieldsFromUnknown(...sources: unknown[]): SkillVideoCarrier {
  let mediaVideoUrl: string | undefined;
  let metadataSource: unknown;
  let foundUrl = false;
  let foundMetadata = false;
  for (const source of sources) {
    if (!isRecord(source)) continue;
    if (!foundUrl && typeof source.mediaVideoUrl === "string") {
      mediaVideoUrl = source.mediaVideoUrl;
      foundUrl = true;
    }
    if (!foundMetadata && isRecord(source.sportSpecificMetadata)) {
      metadataSource = source.sportSpecificMetadata;
      foundMetadata = true;
    }
  }
  if (!foundUrl && !foundMetadata) return {};
  const sportSpecificMetadata = skillSportSpecificMetadataForVideo(metadataSource, mediaVideoUrl);
  return {
    ...(foundUrl ? { mediaVideoUrl } : {}),
    ...(sportSpecificMetadata ? { sportSpecificMetadata } : {}),
  };
}

/** Copies replacement video fields onto an item. An empty URL drops a stale correlation code. */
export function applySkillVideoFields<T extends object>(
  item: T,
  ...sources: unknown[]
): T {
  const fields = skillVideoFieldsFromUnknown(...sources);
  const hasUrl = Object.prototype.hasOwnProperty.call(fields, "mediaVideoUrl");
  if (!hasUrl && !fields.sportSpecificMetadata) return item;
  const next: T & SkillVideoCarrier = { ...item };
  if (hasUrl) next.mediaVideoUrl = fields.mediaVideoUrl;
  if (fields.sportSpecificMetadata) {
    next.sportSpecificMetadata = fields.sportSpecificMetadata;
  } else if (hasUrl) {
    const cleaned = skillSportSpecificMetadataForVideo(
      next.sportSpecificMetadata,
      fields.mediaVideoUrl,
    );
    if (cleaned) next.sportSpecificMetadata = cleaned;
    else delete next.sportSpecificMetadata;
  }
  return next;
}

export type SkillExerciseVideoSource = {
  key: string;
  mediaVideoUrl?: string;
  sportSpecificMetadata?: unknown;
};

/** Exercise rows from session items and nested sessionStructure.skill.items, without duplicate rows. */
export function listSkillExerciseVideoSources(sessions: unknown): SkillExerciseVideoSource[] {
  if (!Array.isArray(sessions)) return [];
  const results: SkillExerciseVideoSource[] = [];

  sessions.forEach((session, sessionIndex) => {
    if (!isRecord(session)) return;
    const structure = isRecord(session.sessionStructure) ? session.sessionStructure : null;
    const skill = structure && isRecord(structure.skill) ? structure.skill : null;
    const nested = skill && Array.isArray(skill.items) ? skill.items : [];
    const top = Array.isArray(session.items) ? session.items : [];
    const merged = new Map<string, SkillExerciseVideoSource>();

    const consider = (item: Record<string, unknown>, index: number) => {
      const mediaVideoUrl = skillMediaVideoUrlFromUnknown(item.mediaVideoUrl);
      const href = skillVideoHref(mediaVideoUrl);
      const code = typeof item.skillCode === "string" ? item.skillCode : "";
      const order = item.order ?? index;
      const key = `${sessionIndex}|${code}|${String(order)}`;
      const next: SkillExerciseVideoSource = {
        key,
        mediaVideoUrl,
        sportSpecificMetadata: item.sportSpecificMetadata,
      };
      const existing = merged.get(key);
      if (!existing || (!skillVideoHref(existing.mediaVideoUrl) && href)) {
        merged.set(key, next);
      }
    };

    nested.forEach((item, index) => {
      if (isRecord(item)) consider(item, index);
    });
    top.forEach((item, index) => {
      if (isRecord(item)) consider(item, index);
    });
    if (merged.size === 0) consider(session, 0);
    results.push(...merged.values());
  });

  return results;
}

/** Normalizes video fields on a skill exercise or session tree without dropping other properties. */
export function normalizeSkillExerciseVideoRecord(value: unknown): unknown {
  if (!isRecord(value)) return value;
  let changed = false;
  const next: Record<string, unknown> = { ...value };

  if (typeof value.mediaVideoUrl === "string" || isRecord(value.sportSpecificMetadata)) {
    const applied = applySkillVideoFields(
      {
        ...(typeof value.mediaVideoUrl === "string" ? { mediaVideoUrl: value.mediaVideoUrl } : {}),
        ...(isRecord(value.sportSpecificMetadata)
          ? { sportSpecificMetadata: value.sportSpecificMetadata }
          : {}),
      },
      value,
    );
    if (applied.mediaVideoUrl !== value.mediaVideoUrl) {
      if (typeof applied.mediaVideoUrl === "string") next.mediaVideoUrl = applied.mediaVideoUrl;
      changed = true;
    }
    const before = JSON.stringify(value.sportSpecificMetadata ?? null);
    const after = JSON.stringify(applied.sportSpecificMetadata ?? null);
    if (before !== after) {
      if (applied.sportSpecificMetadata) next.sportSpecificMetadata = applied.sportSpecificMetadata;
      else delete next.sportSpecificMetadata;
      changed = true;
    }
  }

  const sourceItems = value.items;
  if (Array.isArray(sourceItems)) {
    const items = sourceItems.map(normalizeSkillExerciseVideoRecord);
    if (items.some((item, index) => item !== sourceItems[index])) {
      next.items = items;
      changed = true;
    }
  }

  if (isRecord(value.sessionStructure)) {
    const structure = value.sessionStructure;
    const skill = isRecord(structure.skill) ? structure.skill : null;
    const skillItems = skill?.items;
    if (skill && Array.isArray(skillItems)) {
      const items = skillItems.map(normalizeSkillExerciseVideoRecord);
      if (items.some((item, index) => item !== skillItems[index])) {
        next.sessionStructure = {
          ...structure,
          skill: { ...skill, items },
        };
        changed = true;
      }
    }
  }

  return changed ? next : value;
}
