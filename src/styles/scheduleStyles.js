import { StyleSheet, Platform } from "react-native";

// styles use the theme colors
export default function createStyles(palette) {
  return StyleSheet.create({
    placeToggle: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      minHeight: 44,
      borderRadius: 10,
      paddingHorizontal: 11,
      paddingVertical: 8,
    },

    placeOption: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      minHeight: 54,
      paddingVertical: 8,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: palette.border,
    },

    placeIcon: {
      width: 34,
      height: 34,
      borderRadius: 10,
      alignItems: "center",
      justifyContent: "center",
    },

    placeCategoryRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
    },

    placeCategory: {
      flexGrow: 1,
      minWidth: 56,
      minHeight: 58,
      gap: 4,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 10,
      padding: 8,
      alignItems: "center",
      justifyContent: "center",
    },

    placeModal: {
      flex: 1,
      backgroundColor: palette.background,
    },

    placeModalContent: {
      paddingHorizontal: 16,
      paddingTop: Platform.OS === "android" ? 36 : 20,
      paddingBottom: 36,
    },

    screen: {
      flex: 1,
      backgroundColor: palette.background,
    },

    scrollContent: {
      paddingBottom: 36,
    },

    header: {
      paddingTop: 64,
      paddingHorizontal: 20,
      paddingBottom: 20,
      backgroundColor: palette.surface,
    },

    title: {
      fontSize: 28,
      fontWeight: "bold",
    },

    subtitle: {
      color: palette.muted,
      marginTop: 5,
    },

    dashboard: {
      paddingHorizontal: 20,
      paddingTop: 16,
      gap: 14,
    },

    card: {
      backgroundColor: palette.surface,
      borderRadius: 20,
      padding: 16,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.border,
      gap: 12,
    },

    rowBetween: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },

    flex: {
      flex: 1,
    },

    sectionTitle: {
      fontSize: 17,
      fontWeight: "700",
      color: palette.text,
    },

    smallText: {
      fontSize: 12,
      color: palette.muted,
      marginTop: 3,
    },

    primaryButton: {
      minHeight: 52,
      borderRadius: 14,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      padding: 12,
    },

    primaryText: {
      fontSize: 15,
      fontWeight: "700",
      color: palette.onPrimary,
    },

    dimmed: {
      opacity: 0.55,
    },

    iconButton: {
      minWidth: 44,
      minHeight: 44,
      alignItems: "center",
      justifyContent: "center",
    },

    field: {
      gap: 6,
    },

    fieldLabel: {
      fontSize: 13,
      fontWeight: "600",
      color: palette.text,
    },

    input: {
      minHeight: 46,
      backgroundColor: palette.surfaceAlt,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 11,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: palette.text,
      fontSize: 15,
    },

    helperText: {
      fontSize: 11,
      color: palette.muted,
      lineHeight: 16,
    },

    locationInputRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },

    locationInput: {
      flex: 1,
      minWidth: 0,
    },

    searchButton: {
      width: 46,
      height: 46,
      borderRadius: 11,
      alignItems: "center",
      justifyContent: "center",
    },

    locationAction: {
      flexDirection: "row",
      alignItems: "center",
      gap: 7,
      minHeight: 32,
    },

    resultsBox: {
      backgroundColor: palette.surface,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 12,
      paddingHorizontal: 10,
    },

    resultsTitle: {
      fontSize: 12,
      fontWeight: "700",
      color: palette.muted,
      paddingTop: 10,
      paddingBottom: 5,
    },

    resultRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 9,
      paddingVertical: 12,
    },

    resultDivider: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: palette.border,
    },

    resultName: {
      fontSize: 13,
      fontWeight: "600",
      color: palette.text,
    },

    selectedLocation: {
      padding: 11,
      borderRadius: 11,
      gap: 4,
    },

    clearLocation: {
      minHeight: 36,
      justifyContent: "center",
      alignSelf: "flex-start",
    },

    locationStatus: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
    },

    boardingSection: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: palette.border,
      paddingTop: 12,
      gap: 9,
    },

    routeOptions: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
    },

    routeOption: {
      minHeight: 44,
      minWidth: 44,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 12,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 10,
    },

    // keep all seven days in one row
    daysRow: {
      flexDirection: "row",
      flexWrap: "nowrap",
      gap: 4,
    },

    dayButton: {
      flex: 1,
      minWidth: 0,
      minHeight: 44,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 10,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 0,
    },

    dayText: {
      fontSize: 12,
      fontWeight: "600",
      color: palette.muted,
    },

    selectedText: {
      color: palette.onPrimary,
    },

    allButton: {
      minHeight: 44,
      justifyContent: "center",
      borderWidth: 1,
      borderRadius: 10,
      paddingHorizontal: 10,
    },

    refreshButton: {
      width: 44,
      height: 44,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 22,
    },

    commuteHeader: {
      flexDirection: "row",
      alignItems: "center",
      flexWrap: "wrap",
      gap: 10,
    },

    commuteIcon: {
      width: 44,
      height: 44,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
    },

    commuteName: {
      fontSize: 17,
      fontWeight: "700",
      color: palette.text,
    },

    commuteTime: {
      fontSize: 25,
      fontWeight: "700",
      fontVariant: ["tabular-nums"],
    },

    routeRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 7,
    },

    routeText: {
      flex: 1,
      color: palette.text,
      fontSize: 14,
    },

    repeatBox: {
      backgroundColor: palette.surfaceAlt,
      borderRadius: 11,
      padding: 10,
      gap: 6,
    },

    repeatRow: {
      flexDirection: "row",
      flexWrap: "nowrap",
      gap: 4,
    },

    repeatChip: {
      flex: 1,
      minWidth: 0,
      alignItems: "center",
      borderRadius: 7,
      paddingVertical: 6,
      backgroundColor: palette.chip,
    },

    repeatText: {
      fontSize: 11,
      color: palette.muted,
    },

    actionsRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 9,
    },

    actionButton: {
      flexGrow: 1,
      flexBasis: 100,
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingHorizontal: 8,
      borderRadius: 10,
    },

    deleteButton: {
      borderWidth: 1,
      borderColor: palette.dangerBorder,
      backgroundColor: palette.surface,
    },

    linkText: {
      fontSize: 13,
      fontWeight: "700",
    },

    deleteText: {
      fontSize: 13,
      fontWeight: "700",
      color: palette.danger,
    },

    emptyCard: {
      backgroundColor: palette.surface,
      borderRadius: 20,
      padding: 22,
      alignItems: "center",
      gap: 8,
    },

    emptyTitle: {
      fontSize: 17,
      fontWeight: "700",
      color: palette.text,
      textAlign: "center",
    },

    emptyText: {
      fontSize: 13,
      color: palette.muted,
      textAlign: "center",
    },

    textAction: {
      minHeight: 44,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 8,
    },

    errorText: {
      color: palette.danger,
      fontSize: 13,
      textAlign: "center",
    },
  });
}
