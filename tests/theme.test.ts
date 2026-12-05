import { describe, expect, it } from "vitest";
import {
  cssVar,
  DARK_GLASS_TOKENS,
  GLASS_STRENGTH_OPTIONS,
  isGlassStrength,
} from "../src/theme/tokens";

describe("theme tokens", () => {
  it("wraps theme token keys in CSS var() references", () => {
    expect(cssVar("surfaceTint")).toBe("var(--surface-tint)");
    expect(cssVar("textPrimary")).toBe("var(--text-primary)");
    expect(cssVar("borderSubtle")).toBe("var(--border-subtle)");
  });

  it("exposes all four glass strength levels in order with Clear as the Off label", () => {
    expect(GLASS_STRENGTH_OPTIONS.map((option) => option.value)).toEqual([
      "off",
      "light",
      "medium",
      "heavy",
    ]);
    expect(GLASS_STRENGTH_OPTIONS[0]?.label).toBe("Clear");
  });

  it("validates glass strength values", () => {
    expect(isGlassStrength("off")).toBe(true);
    expect(isGlassStrength("medium")).toBe(true);
    expect(isGlassStrength("ultra")).toBe(false);
    expect(DARK_GLASS_TOKENS.surfaceTint).toBe("--surface-tint");
  });
});
