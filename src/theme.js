import { createContext, useContext, useMemo } from "react";

// Existing accent selections and their stored keys are unchanged.
export const themes = {
  red: "#B8243A",
  blue: "#6BB6E8",
  green: "#7BC47F",
};

const accentPalettes = {
  red: {
    primary: "#CC0633", dark: "#A6192E", tint: "#FCEEF1",
    bright: "#FF788E", darkTint: "#35151D", heroChip: "#56232F",
  },
  blue: {
    primary: "#245C7C", dark: "#17435E", tint: "#EAF3F8",
    bright: "#8BCDF5", darkTint: "#122D40", heroChip: "#25465B",
  },
  green: {
    primary: "#24613C", dark: "#19472C", tint: "#EDF5EF",
    bright: "#93DB99", darkTint: "#193322", heroChip: "#294C30",
  },
};

// Filled buttons retain a strong accent and white text; links and icons
// use a brighter accent in dark mode for readable contrast.
export function getAppPalette(themeKey = "red", powerSaving = false) {
  const a = accentPalettes[themeKey] ?? accentPalettes.red;
  return {
    powerSaving,
    primary: a.primary,
    accent: powerSaving ? a.bright : a.primary,
    dark: powerSaving ? a.bright : a.dark,
    tint: powerSaving ? a.darkTint : a.tint,
    hero: powerSaving ? a.darkTint : a.primary,
    heroChip: powerSaving ? a.heroChip : a.dark,
    heroLabel: powerSaving ? a.bright : "#FFFFFF",
    heroText: "#FFFFFF",
    heroSecondary: powerSaving ? "#D6D6D6" : "#FFFFFF",
    background: powerSaving ? "#000000" : "#F2F2F2",
    surface: powerSaving ? "#161616" : "#FFFFFF",
    surfaceAlt: powerSaving ? "#222222" : "#F7F7F7",
    chip: powerSaving ? "#303030" : "#EAEAEA",
    text: powerSaving ? "#F5F5F5" : "#161616",
    muted: powerSaving ? "#ACACAC" : "#54585A",
    placeholder: powerSaving ? "#A0A0A0" : "#737373",
    border: powerSaving ? "#333333" : "#D8D8D8",
    danger: powerSaving ? "#FF8585" : "#A6192E",
    dangerBorder: powerSaving ? "#65323A" : "#E9CDD2",
    onPrimary: "#FFFFFF",
  };
}

export const AppThemeContext = createContext(getAppPalette());
export function useAppTheme() {
  return useContext(AppThemeContext);
}

// Every screen and reusable form can use the same global palette.
export function useThemedStyles(createStyles) {
  const palette = useAppTheme();
  const styles = useMemo(() => createStyles(palette), [createStyles, palette]);
  return { palette, styles };
}
