import { describe, expect, it } from "vitest";
import {
  clampBackdropDim,
  classifyDroppedPaths,
  DEFAULT_BACKDROP_SETTINGS,
  MAX_BACKDROP_DIM,
  MIN_BACKDROP_DIM,
  normalizeBackdropSettings,
  STUDIO_BACKDROPS,
} from "../src/backdrops";

describe("backdrop settings and file drop classification", () => {
  it("bundles 3 Studio presets and defaults to none backdrop", () => {
    expect(STUDIO_BACKDROPS).toHaveLength(3);
    expect(DEFAULT_BACKDROP_SETTINGS.kind).toBe("none");
    expect(DEFAULT_BACKDROP_SETTINGS.fit).toBe("cover");
  });

  it("clamps backdrop dim between 0 and 80%", () => {
    expect(clampBackdropDim(-10)).toBe(MIN_BACKDROP_DIM);
    expect(clampBackdropDim(0)).toBe(0);
    expect(clampBackdropDim(42.6)).toBe(43);
    expect(clampBackdropDim(80)).toBe(MAX_BACKDROP_DIM);
    expect(clampBackdropDim(100)).toBe(MAX_BACKDROP_DIM);
    expect(clampBackdropDim(Number.NaN)).toBe(DEFAULT_BACKDROP_SETTINGS.dim);
  });

  it("normalizes partial or invalid backdrop settings cleanly", () => {
    expect(
      normalizeBackdropSettings({
        kind: "image",
        studioId: "monolith",
        minimalColor: "#112233",
        imageFilename: "ref-123.webp",
        fit: "contain",
        dim: 95,
      }),
    ).toEqual({
      kind: "image",
      studioId: "monolith",
      minimalColor: "#112233",
      imageFilename: "ref-123.webp",
      fit: "contain",
      dim: 80,
    });

    expect(
      normalizeBackdropSettings({
        kind: "video",
        studioId: "unknown",
        minimalColor: "not-hex",
        fit: "stretch",
      }),
    ).toEqual(DEFAULT_BACKDROP_SETTINGS);
  });

  it("classifies dropped file paths into notes, workspace JSON, images, and unsupported", () => {
    const classified = classifyDroppedPaths([
      "/tmp/notes/todo.md",
      "/tmp/notes/draft.TXT",
      "/tmp/glassnotes-workspace.json",
      "/tmp/ref/poster.WebP",
      "/tmp/ref/photo.jpeg",
      "/tmp/archive.zip",
    ]);

    expect(classified.notePaths).toEqual([
      "/tmp/notes/todo.md",
      "/tmp/notes/draft.TXT",
    ]);
    expect(classified.workspacePaths).toEqual([
      "/tmp/glassnotes-workspace.json",
    ]);
    expect(classified.imagePaths).toEqual([
      "/tmp/ref/poster.WebP",
      "/tmp/ref/photo.jpeg",
    ]);
    expect(classified.unsupportedPaths).toEqual(["/tmp/archive.zip"]);
  });
});
