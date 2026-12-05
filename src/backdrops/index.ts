import studioAtelierUrl from "./studio-atelier.svg";
import studioCourtyardUrl from "./studio-courtyard.svg";
import studioMonolithUrl from "./studio-monolith.svg";

export type BackdropKind = "none" | "studio" | "grid" | "minimal" | "image";
export type BackdropFit = "cover" | "contain";
export type StudioBackdropId = "atelier" | "monolith" | "courtyard";

export interface BackdropSettings {
  kind: BackdropKind;
  studioId: StudioBackdropId;
  minimalColor: string;
  imageFilename: string | null;
  fit: BackdropFit;
  /** Dim scrim percentage over reference/studio backdrop (0-80). */
  dim: number;
}

export const MIN_BACKDROP_DIM = 0;
export const MAX_BACKDROP_DIM = 80;
export const DEFAULT_BACKDROP_DIM = 25;

export const STUDIO_BACKDROPS: readonly {
  id: StudioBackdropId;
  label: string;
  url: string;
}[] = [
  { id: "atelier", label: "Atelier", url: studioAtelierUrl },
  { id: "monolith", label: "Monolith", url: studioMonolithUrl },
  { id: "courtyard", label: "Courtyard", url: studioCourtyardUrl },
];

export const MINIMAL_COLORS: readonly { value: string; label: string }[] = [
  { value: "#191e28", label: "Slate" },
  { value: "#161618", label: "Charcoal" },
  { value: "#2c2824", label: "Warm Stone" },
  { value: "#172538", label: "Deep Navy" },
  { value: "#e9edf4", label: "Soft Paper" },
];

export const DEFAULT_BACKDROP_SETTINGS: BackdropSettings = {
  kind: "none",
  studioId: "atelier",
  minimalColor: "#191e28",
  imageFilename: null,
  fit: "cover",
  dim: DEFAULT_BACKDROP_DIM,
};

export function clampBackdropDim(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_BACKDROP_DIM;
  }
  return Math.min(
    MAX_BACKDROP_DIM,
    Math.max(MIN_BACKDROP_DIM, Math.round(value)),
  );
}

function isBackdropKind(value: unknown): value is BackdropKind {
  return (
    value === "none" ||
    value === "studio" ||
    value === "grid" ||
    value === "minimal" ||
    value === "image"
  );
}

function isStudioBackdropId(value: unknown): value is StudioBackdropId {
  return value === "atelier" || value === "monolith" || value === "courtyard";
}

function isBackdropFit(value: unknown): value is BackdropFit {
  return value === "cover" || value === "contain";
}

export function normalizeBackdropSettings(raw: unknown): BackdropSettings {
  if (raw === null || typeof raw !== "object") {
    return { ...DEFAULT_BACKDROP_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const kind = isBackdropKind(obj.kind)
    ? obj.kind
    : DEFAULT_BACKDROP_SETTINGS.kind;
  const studioId = isStudioBackdropId(obj.studioId)
    ? obj.studioId
    : DEFAULT_BACKDROP_SETTINGS.studioId;
  const minimalColor =
    typeof obj.minimalColor === "string" &&
    /^#[0-9a-fA-F]{6}$/.test(obj.minimalColor.trim())
      ? obj.minimalColor.trim()
      : DEFAULT_BACKDROP_SETTINGS.minimalColor;
  const imageFilename =
    typeof obj.imageFilename === "string" && obj.imageFilename.trim().length > 0
      ? obj.imageFilename.trim()
      : null;
  const fit = isBackdropFit(obj.fit) ? obj.fit : DEFAULT_BACKDROP_SETTINGS.fit;
  const dim =
    typeof obj.dim === "number"
      ? clampBackdropDim(obj.dim)
      : DEFAULT_BACKDROP_SETTINGS.dim;

  return { kind, studioId, minimalColor, imageFilename, fit, dim };
}

export function studioBackdropUrl(studioId: StudioBackdropId): string {
  return (
    STUDIO_BACKDROPS.find((item) => item.id === studioId)?.url ??
    studioAtelierUrl
  );
}

export interface ClassifiedDroppedPaths {
  notePaths: string[];
  workspacePaths: string[];
  imagePaths: string[];
  unsupportedPaths: string[];
}

export function classifyDroppedPaths(
  paths: readonly string[],
): ClassifiedDroppedPaths {
  const result: ClassifiedDroppedPaths = {
    notePaths: [],
    workspacePaths: [],
    imagePaths: [],
    unsupportedPaths: [],
  };

  for (const path of paths) {
    const dotIndex = path.lastIndexOf(".");
    const ext = dotIndex >= 0 ? path.slice(dotIndex + 1).toLowerCase() : "";
    if (ext === "md" || ext === "txt") {
      result.notePaths.push(path);
    } else if (ext === "json") {
      result.workspacePaths.push(path);
    } else if (
      ext === "png" ||
      ext === "jpg" ||
      ext === "jpeg" ||
      ext === "webp"
    ) {
      result.imagePaths.push(path);
    } else {
      result.unsupportedPaths.push(path);
    }
  }

  return result;
}
