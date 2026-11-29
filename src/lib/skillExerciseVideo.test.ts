import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SkillExerciseVideoLink } from "@/components/dashboard/shared/SkillExerciseVideoLink";
import { skillsRevisionItemFromOption } from "@/components/dashboard/coach/CoachAthletePlanningProfileView";
import {
  applySkillVideoFields,
  listSkillExerciseVideoSources,
  normalizeSkillExerciseVideoRecord,
  skillVideoHref,
} from "@/lib/skillExerciseVideo";

const YOUTUBE = "https://www.youtube.com/watch?v=8Adhz5nrJH0";
const GOLF_DIGEST = "https://www.golfdigest.com/story/drill-video";
const TPI = "https://www.mytpi.com/improve-my-game/swing-characteristics/s-post";
const TITLEIST = "https://www.titleist.com/teamtitleist/b/tour-blog/posts/putting-drill";
const GOLF_COM = "https://golf.com/instruction/putting-drill-video/";

describe("skill video URL and correlation", () => {
  it("accepts external https pages and does not treat an empty URL as a link", () => {
    expect(skillVideoHref(YOUTUBE)).toBe(YOUTUBE);
    expect(skillVideoHref(GOLF_DIGEST)).toBe(GOLF_DIGEST);
    expect(skillVideoHref(TPI)).toBe(TPI);
    expect(skillVideoHref(TITLEIST)).toBe(TITLEIST);
    expect(skillVideoHref(GOLF_COM)).toBe(GOLF_COM);
    expect(skillVideoHref("")).toBeNull();
    expect(skillVideoHref("   ")).toBeNull();
    expect(skillVideoHref("not-a-url")).toBeNull();
  });

  it("keeps other metadata and drops correlation when the URL is empty", () => {
    const cleared = applySkillVideoFields(
      {
        mediaVideoUrl: YOUTUBE,
        sportSpecificMetadata: { videoCorrelation: "CH", focus: "setup" },
      },
      {
        mediaVideoUrl: "",
        sportSpecificMetadata: { videoCorrelation: "CM", focus: "fairway" },
      },
    );
    expect(cleared.mediaVideoUrl).toBe("");
    expect(cleared.sportSpecificMetadata).toEqual({ focus: "fairway" });
    expect(cleared.sportSpecificMetadata).not.toHaveProperty("videoCorrelation");
  });

  it("uses the replacement URL and code and does not keep the previous video", () => {
    const replacement = applySkillVideoFields(
      {
        skillCode: "OLD",
        mediaVideoUrl: "https://stale.example/video",
        sportSpecificMetadata: { videoCorrelation: "CL", area: "old" },
      },
      {
        skillCode: "FOOTBALL_SETUP_002",
        mediaVideoUrl: GOLF_DIGEST,
        sportSpecificMetadata: { videoCorrelation: "CH", area: "setup" },
      },
    );
    expect(replacement).toMatchObject({
      mediaVideoUrl: GOLF_DIGEST,
      sportSpecificMetadata: { videoCorrelation: "CH", area: "setup" },
    });
    expect(replacement.mediaVideoUrl).not.toBe("https://stale.example/video");
  });
});

describe("SkillExerciseVideoLink", () => {
  it("renders the external link and correlation code, or Video unavailable when the URL is empty", () => {
    const html = renderToStaticMarkup(
      createElement(SkillExerciseVideoLink, {
        mediaVideoUrl: TPI,
        sportSpecificMetadata: { videoCorrelation: "CM", focus: "swing" },
      }),
    );
    expect(html).toContain(`href="${TPI}"`);
    expect(html).toContain('target="_blank"');
    expect(html).toContain(">CM<");
    expect(html).toContain('title="Correlation Medium"');

    const withoutCode = renderToStaticMarkup(
      createElement(SkillExerciseVideoLink, {
        mediaVideoUrl: YOUTUBE,
        sportSpecificMetadata: { focus: "setup" },
      }),
    );
    expect(withoutCode).toContain(`href="${YOUTUBE}"`);
    expect(withoutCode).not.toContain(">CH<");
    expect(withoutCode).not.toContain(">CM<");
    expect(withoutCode).not.toContain(">CL<");

    const unavailable = renderToStaticMarkup(
      createElement(SkillExerciseVideoLink, {
        mediaVideoUrl: "",
        sportSpecificMetadata: { videoCorrelation: "CH" },
      }),
    );
    expect(unavailable).toContain("Video unavailable.");
    expect(unavailable).not.toContain("href=");
    expect(unavailable).not.toContain(">CH<");
  });
});

describe("skill exercise video locations", () => {
  it("reads session items and nested skill items once, including drills with no video", () => {
    const sources = listSkillExerciseVideoSources([
      {
        items: [{ skillCode: "FOOTBALL_SETUP_002", order: 1, mediaVideoUrl: YOUTUBE, sportSpecificMetadata: { videoCorrelation: "CH" } }],
        sessionStructure: {
          skill: {
            items: [
              { skillCode: "FOOTBALL_SETUP_002", order: 1, mediaVideoUrl: YOUTUBE, sportSpecificMetadata: { videoCorrelation: "CH" } },
              { skillCode: "FOOTBALL_FWY_005", order: 2, mediaVideoUrl: "", sportSpecificMetadata: { videoCorrelation: "CL" } },
            ],
          },
        },
      },
    ]);
    expect(sources).toHaveLength(2);
    expect(sources[0]?.mediaVideoUrl).toBe(YOUTUBE);
    expect(sources[1]?.mediaVideoUrl).toBe("");
  });

  it("clears a stale correlation on nested skill items without dropping other fields", () => {
    const session = normalizeSkillExerciseVideoRecord({
      title: "Skills session",
      items: [
        {
          skillCode: "FOOTBALL_FWY_005",
          reps: "10",
          mediaVideoUrl: "",
          sportSpecificMetadata: { videoCorrelation: "CH", focus: "fairway" },
        },
      ],
      sessionStructure: {
        skill: {
          items: [
            {
              skillCode: "FOOTBALL_SETUP_002",
              notes: "Edited instructions remain",
              mediaVideoUrl: YOUTUBE,
              sportSpecificMetadata: { videoCorrelation: "CH", focus: "setup" },
            },
          ],
        },
      },
    }) as {
      items: Array<Record<string, unknown>>;
      sessionStructure: { skill: { items: Array<Record<string, unknown>> } };
    };

    expect(session.items[0]).toMatchObject({
      reps: "10",
      mediaVideoUrl: "",
      sportSpecificMetadata: { focus: "fairway" },
    });
    expect(session.items[0]?.sportSpecificMetadata).not.toHaveProperty("videoCorrelation");
    expect(session.sessionStructure.skill.items[0]).toMatchObject({
      notes: "Edited instructions remain",
      mediaVideoUrl: YOUTUBE,
      sportSpecificMetadata: { videoCorrelation: "CH", focus: "setup" },
    });
  });
});

describe("skills replacement video fields", () => {
  it("puts the replacement URL and code on the patch item and clears them when the URL is empty", () => {
    const mapped = skillsRevisionItemFromOption({
      id: "FOOTBALL_SETUP_002",
      rank: 1,
      label: "Setup drill",
      domain: "SKILLS",
      optionKind: "REPLACEMENT",
      source: "DB",
      score: 1,
      reason: null,
      goalIds: [],
      targetTags: [],
      safetyTags: [],
      levelTags: [],
      metadata: null,
      item: {
        skillCode: "FOOTBALL_SETUP_002",
        label: "Setup drill",
        mediaVideoUrl: TITLEIST,
        sportSpecificMetadata: { videoCorrelation: "CL", focus: "setup" },
      },
    });
    expect(mapped).toMatchObject({
      skillCode: "FOOTBALL_SETUP_002",
      mediaVideoUrl: TITLEIST,
      sportSpecificMetadata: { videoCorrelation: "CL", focus: "setup" },
    });

    const cleared = skillsRevisionItemFromOption({
      id: "FOOTBALL_FWY_005",
      rank: 1,
      label: "No video",
      domain: "SKILLS",
      optionKind: "REPLACEMENT",
      source: "DB",
      score: 1,
      reason: null,
      goalIds: [],
      targetTags: [],
      safetyTags: [],
      levelTags: [],
      metadata: null,
      item: {
        skillCode: "FOOTBALL_FWY_005",
        label: "No video",
        mediaVideoUrl: "",
        sportSpecificMetadata: { videoCorrelation: "CH", focus: "fairway" },
      },
    });
    expect(cleared?.mediaVideoUrl).toBe("");
    expect(cleared?.sportSpecificMetadata).toEqual({ focus: "fairway" });
    expect(cleared).not.toHaveProperty("mediaVideoUrl", TITLEIST);
  });
});

describe("skills video presentation wiring", () => {
  const coachSource = readFileSync(
    fileURLToPath(new URL("../components/dashboard/coach/CoachAthletePlanningProfileView.tsx", import.meta.url)),
    "utf8",
  );
  const journalSource = readFileSync(
    fileURLToPath(new URL("../components/dashboard/athlete/AthleteWeeklyPlanJournalPageContent.tsx", import.meta.url)),
    "utf8",
  );
  const todaySource = readFileSync(
    fileURLToPath(new URL("../components/dashboard/athlete/AthleteTodayPlanCard.tsx", import.meta.url)),
    "utf8",
  );

  it("shows skill videos on skills surfaces and leaves the S&C video component on S&C only", () => {
    expect(coachSource).toContain('showSkillVideos: domain === "SKILLS"');
    expect(coachSource).toContain('domain === "SKILLS" ? (');
    expect(coachSource).toContain('detail.generationDomain === "SKILLS"');
    expect(coachSource).toContain('persistedPlanDisplayDomain === "SKILLS"');
    expect(coachSource).toContain('latestDraftDisplayDomain === "SKILLS"');
    expect(coachSource).toContain("<SkillExerciseVideoLink");
    expect(coachSource).toContain('showSandCVideos: domain === "S_AND_C"');
    expect(coachSource).toContain("<SandCExerciseDemonstrationVideos");
    expect(journalSource).toContain("{skillDomain ? (");
    expect(journalSource).toContain("<SkillExerciseVideoLink");
    expect(journalSource).toContain("<SandCExerciseDemonstrationVideos videos={mergedSkillItem.videos} />");
    expect(todaySource).toContain("listSkillExerciseVideoSources");
    expect(todaySource).toContain('domain.key === "SKILLS"');
  });
});
