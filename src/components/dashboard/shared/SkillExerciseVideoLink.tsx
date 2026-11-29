import {
  SKILL_VIDEO_CORRELATION_LABELS,
  skillMediaVideoUrlFromUnknown,
  skillVideoCorrelationFromMetadata,
  skillVideoHref,
} from "@/lib/skillExerciseVideo";

/**
 * One external Skills video link plus its correlation code.
 * Reuses the S&C text-link treatment. Non-YouTube pages open directly.
 * A missing URL shows "Video unavailable." and never a correlation code.
 */
export function SkillExerciseVideoLink({
  mediaVideoUrl,
  sportSpecificMetadata,
}: {
  mediaVideoUrl?: unknown;
  sportSpecificMetadata?: unknown;
}) {
  const exactUrl = skillMediaVideoUrlFromUnknown(mediaVideoUrl);
  const href = skillVideoHref(exactUrl);
  if (!href) {
    return <p className="text-xs font-medium text-textSecondary">Video unavailable.</p>;
  }
  const code = skillVideoCorrelationFromMetadata(sportSpecificMetadata, exactUrl);

  return (
    <div className="min-w-0 space-y-1">
      <p className="text-xs font-medium text-textSecondary">Video</p>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary underline-offset-2 hover:underline"
        >
          Video
        </a>
        {code ? (
          <span className="text-xs font-medium text-textSecondary" title={SKILL_VIDEO_CORRELATION_LABELS[code]}>
            {code}
          </span>
        ) : null}
      </div>
    </div>
  );
}
