import { StyleSheet } from "react-native";

// styles use the theme colors
export default function createStyles(palette) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: palette.background,
    },

    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 16,
      paddingBottom: 12,
      backgroundColor: palette.surface,
    },

    greeting: {
      flex: 1,
      minWidth: 0,
    },

    title: {
      fontSize: 25,
      fontWeight: "bold",
    },

    refreshButton: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: "center",
      justifyContent: "center",
    },

    pressed: {
      opacity: 0.68,
    },

    dashboard: {
      paddingHorizontal: 16,
      paddingTop: 12,
      paddingBottom: 28,
      gap: 12,
    },

    heroCard: {
      borderRadius: 18,
      padding: 16,
    },

    heroHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      flexWrap: "wrap",
      gap: 6,
    },

    heroLabelRow: {
      flexDirection: "row",
      alignItems: "center",
      flexShrink: 1,
      gap: 6,
    },

    heroLabel: {
      color: palette.heroLabel,
      fontSize: 14,
      fontWeight: "700",
      flexShrink: 1,
    },

    dayChip: {
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 8,
    },

    dayChipText: {
      color: palette.heroText,
      fontSize: 12,
      fontWeight: "600",
    },

    heroSummary: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: 10,
      marginTop: 7,
    },

    heroTime: {
      color: palette.heroText,
      fontSize: 34,
      fontWeight: "700",
      letterSpacing: -0.7,
      fontVariant: ["tabular-nums"],
      flexShrink: 1,
      maxWidth: "100%",
    },

    heroDetails: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 140,
      minWidth: 0,
      gap: 2,
    },

    heroName: {
      color: palette.heroText,
      fontSize: 18,
      fontWeight: "700",
    },

    heroRouteText: {
      color: palette.heroSecondary,
      fontSize: 13,
      flexShrink: 1,
    },

    heroBody: {
      marginTop: 7,
      gap: 4,
    },

    heroLoading: {
      paddingVertical: 15,
    },

    heroMessage: {
      color: palette.heroText,
      fontSize: 17,
      fontWeight: "700",
    },

    heroLink: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      alignSelf: "flex-start",
    },

    heroLinkText: {
      color: palette.heroText,
      fontWeight: "700",
      fontSize: 14,
      textDecorationLine: "underline",
    },

    card: {
      backgroundColor: palette.surface,
      borderRadius: 18,
      padding: 16,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.border,
    },

    sectionHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },

    sectionHeading: {
      flex: 1,
      minWidth: 0,
    },

    sectionTitle: {
      fontSize: 17,
      fontWeight: "700",
      color: palette.text,
      flexShrink: 1,
    },

    smallText: {
      fontSize: 12,
      color: palette.muted,
      marginTop: 2,
    },

    stopHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginTop: 2,
    },

    stopName: {
      fontSize: 15,
      fontWeight: "700",
    },

    transitList: {
      marginTop: 2,
    },

    transitRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingVertical: 8,
    },

    transitRoute: {
      minWidth: 44,
      minHeight: 32,
      maxWidth: "38%",
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 7,
      alignItems: "center",
      justifyContent: "center",
    },

    transitRouteText: {
      fontSize: 14,
      fontWeight: "700",
      textAlign: "center",
    },

    transitDestination: {
      fontSize: 15,
      fontWeight: "600",
      color: palette.text,
    },

    transitTime: {
      fontSize: 18,
      fontWeight: "700",
      fontVariant: ["tabular-nums"],
    },

    transitFooter: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 4,
      marginTop: 2,
    },

    updateTime: {
      color: palette.muted,
      fontSize: 12,
      flexShrink: 1,
    },

    compactAction: {
      minHeight: 44,
      minWidth: 44,
      maxWidth: "100%",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 3,
      paddingHorizontal: 4,
    },

    weatherHeader: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 5,
    },

    weatherCity: {
      flexDirection: "row",
      alignItems: "center",
      gap: 3,
      maxWidth: "100%",
    },

    cityName: {
      fontSize: 13,
      fontWeight: "600",
      flexShrink: 1,
    },

    // wrap on small screens instead of cutting off
    weatherSummary: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: 10,
      marginVertical: 10,
    },

    weatherMain: {
      flexDirection: "row",
      alignItems: "center",
      gap: 7,
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 140,
      minWidth: 0,
    },

    weatherDetails: {
      flex: 1,
      minWidth: 0,
    },

    temperature: {
      fontSize: 34,
      fontWeight: "700",
      color: palette.text,
      letterSpacing: -0.7,
    },

    condition: {
      fontSize: 13,
      fontWeight: "600",
      color: palette.muted,
    },

    weatherLoading: {
      paddingVertical: 12,
    },

    metricsColumn: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 118,
      minWidth: 0,
      gap: 5,
    },

    metric: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
    },

    metricText: {
      color: palette.muted,
      fontSize: 13,
      flexShrink: 1,
    },

    metricValue: {
      fontWeight: "700",
      color: palette.text,
    },

    weatherTip: {
      marginTop: 4,
      borderRadius: 10,
      padding: 10,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },

    tipText: {
      flex: 1,
      color: palette.text,
      fontSize: 13,
    },

    viewAll: {
      flexDirection: "row",
      alignItems: "center",
      gap: 3,
      minHeight: 44,
      paddingVertical: 5,
    },

    linkText: {
      fontSize: 13,
      fontWeight: "700",
      flexShrink: 1,
    },

    retryButton: {
      minHeight: 44,
      alignSelf: "flex-start",
      justifyContent: "center",
    },

    listCard: {
      backgroundColor: palette.surface,
      borderRadius: 16,
      paddingHorizontal: 13,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.border,
    },

    listLoading: {
      paddingVertical: 20,
    },

    commuteRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 9,
      paddingVertical: 13,
    },

    commuteDivider: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: palette.border,
    },

    commuteIcon: {
      width: 38,
      height: 38,
      borderRadius: 11,
      alignItems: "center",
      justifyContent: "center",
    },

    commuteDetails: {
      flex: 1,
    },

    commuteName: {
      fontSize: 15,
      fontWeight: "700",
      color: palette.text,
    },

    routeText: {
      fontSize: 13,
      color: palette.muted,
      marginTop: 3,
    },

    commuteTime: {
      fontSize: 16,
      fontWeight: "700",
      fontVariant: ["tabular-nums"],
    },

    emptyText: {
      color: palette.muted,
      fontSize: 13,
      paddingVertical: 10,
    },

    errorText: {
      color: palette.danger,
      fontSize: 13,
    },
  });
}
