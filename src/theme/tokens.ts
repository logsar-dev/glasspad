export type GlassStrength = "off" | "light" | "medium" | "heavy";

export interface GlassStrengthOption {
  value: GlassStrength;
  label: string;
}

export const GLASS_STRENGTH_OPTIONS: readonly GlassStrengthOption[] = [
  { value: "off", label: "Clear" },
  { value: "light", label: "Light" },
  { value: "medium", label: "Medium" },
  { value: "heavy", label: "Heavy" },
] as const;

export const DARK_GLASS_TOKENS = {
  surfaceTint: "--surface-tint",
  surfaceTintElevated: "--surface-tint-elevated",
  surfaceTintControl: "--surface-tint-control",
  textPrimary: "--text-primary",
  textSecondary: "--text-secondary",
  borderSubtle: "--border-subtle",
  borderStrong: "--border-strong",
} as const;

export type ThemeTokenName = keyof typeof DARK_GLASS_TOKENS;

export function cssVar(token: ThemeTokenName): string {
  return `var(${DARK_GLASS_TOKENS[token]})`;
}

export function isGlassStrength(value: string): value is GlassStrength {
  return GLASS_STRENGTH_OPTIONS.some((option) => option.value === value);
}
