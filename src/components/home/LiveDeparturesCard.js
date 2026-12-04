import { useState, useRef, useEffect } from "react";
import {
  AppState,
  ActivityIndicator,
  Text,
  View,
  Pressable,
} from "react-native";
import { useIsFocused } from "@react-navigation/native";
import * as Battery from "expo-battery";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useAppTheme } from "../../theme";
import createStyles from "../../styles/homeStyles";
import { getTranslinkStop } from "../../translinkStops";
import {
  fetchTranslinkFeed,
  getUpcomingDepartures,
} from "../../translinkRealtime";
import { formatTimestamp } from "../../units";

// live buses from right now, not a schedule for later
export default function LiveDeparturesCard({
  commute,
  now,
  refreshNumber,
  navigation,
  accent,
  dark,
  tint,
  timeFormat,
}) {
  const palette = useAppTheme();
  const styles = createStyles(palette);

  // look up the stop using the saved stop number
  let stopNumber = "";
  if (commute.boardingStopNumber) {
    stopNumber = String(commute.boardingStopNumber);
  }

  const stop = getTranslinkStop(stopNumber);
  let stopId = null;
  let routes = [];
  if (stop) {
    stopId = stop.stopId;
    if (stop.routes) {
      routes = stop.routes.split(",").map((route) => route.trim());
    }
  }

  let preferredRoute = "";
  if (commute.preferredRoute) {
    preferredRoute = String(commute.preferredRoute);
  }
  const invalidRoute = preferredRoute !== "" && !routes.includes(preferredRoute);

  // keys so old results from another stop are not shown
  const expansionKey = commute.id + "|" + stopId + "|" + preferredRoute;
  const requestKey = expansionKey + "|" + refreshNumber;
  const [result, setResult] = useState(null);
  const [appState, setAppState] = useState(AppState.currentState || "active");
  const batteryLevel = useRef(1);

  // shows two buses first, can expand to see all
  const [expandedKey, setExpandedKey] = useState(null);
  const expanded = expandedKey === expansionKey;

  const isFocused = useIsFocused();

  // watch the battery level and app state
  useEffect(() => {
    if (!isFocused) {
      return;
    }

    let active = true;
    setAppState(AppState.currentState || "active");

    // a bad reading should not count as low battery
    function updateBattery(level) {
      if (Number.isFinite(level) && level >= 0 && level <= 1) {
        batteryLevel.current = level;
      } else {
        batteryLevel.current = 1;
      }
    }

    Battery.getBatteryLevelAsync()
      .then((level) => {
        if (active) {
          updateBattery(level);
        }
      })
      .catch(() => {});

    const batterySubscription = Battery.addBatteryLevelListener((event) => {
      updateBattery(event.batteryLevel);
    });
    const appSubscription = AppState.addEventListener("change", setAppState);

    return () => {
      active = false;
      batterySubscription.remove();
      appSubscription.remove();
    };
  }, [isFocused]);

  // load live bus times
  useEffect(() => {
    if (!isFocused) {
      return;
    }

    if (!stopId || invalidRoute || appState !== "active") {
      return;
    }

    let active = true;
    let timer;

    // show loading when the stop changes or on refresh
    setResult({ key: requestKey, status: "loading", arrivals: [] });

    async function refreshDepartures() {
      if (!active) {
        return;
      }
      try {
        const feed = await fetchTranslinkFeed("gtfsrealtime");
        if (!active) {
          return;
        }

        const updatedAt = Date.now();
        // get the buses for this stop and route
        const arrivals = getUpcomingDepartures(
          feed,
          stopId,
          updatedAt,
          preferredRoute,
        );

        setResult({ key: requestKey, status: "ready", arrivals, updatedAt });
      } catch (err) {
        if (!active) {
          return;
        }
        console.log("Home transit request failed:", err.message);
        setResult({ key: requestKey, status: "error", arrivals: [] });
      } finally {
        // refresh every 30 seconds, or 60 to save battery
        if (active) {
          let delay = 30000;
          if (palette.powerSaving || batteryLevel.current <= 0.2) {
            delay = 60000;
          }
          timer = setTimeout(refreshDepartures, delay);
        }
      }
    }

    refreshDepartures();

    // stop refreshing when leaving the screen
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    isFocused,
    stopId,
    preferredRoute,
    invalidRoute,
    requestKey,
    appState,
    palette.powerSaving,
  ]);

  // ignore results from an old stop or route
  let currentResult = null;
  if (result && result.key === requestKey) {
    currentResult = result;
  }

  const isLoading = !currentResult || currentResult.status === "loading";

  let currentTime = now.getTime();
  let arrivals = [];
  if (currentResult) {
    if (currentResult.updatedAt) {
      currentTime = Math.max(currentTime, currentResult.updatedAt);
    }
    arrivals = currentResult.arrivals.filter((item) => item.time >= currentTime);
  }

  let visibleArrivals = arrivals.slice(0, 2);
  if (expanded) {
    visibleArrivals = arrivals;
  }
  const canExpand = arrivals.length > 2;

  function openSchedule() {
    navigation.navigate("Schedule");
  }

  function toggleDepartures() {
    if (expanded) {
      setExpandedKey(null);
    } else {
      setExpandedKey(expansionKey);
    }
  }

  // pick what to show in the departures list
  let departureContent;
  if (isLoading) {
    departureContent = (
      <ActivityIndicator color={accent} style={styles.weatherLoading} />
    );
  } else if (currentResult.status === "error") {
    departureContent = (
      <Text style={styles.emptyText}>
        Live departures unavailable. Retrying automatically.
      </Text>
    );
  } else if (arrivals.length === 0) {
    departureContent = (
      <Text style={styles.emptyText}>No live predictions available.</Text>
    );
  } else {
    departureContent = (
      <View style={styles.transitList}>
        {visibleArrivals.map((arrival, index) => {
          const minutes = Math.ceil((arrival.time - currentTime) / 60000);
          return (
            <View
              key={arrival.id}
              style={[
                styles.transitRow,
                index > 0 && styles.commuteDivider,
              ]}
            >
              <View
                style={[styles.transitRoute, { backgroundColor: tint }]}
              >
                <Text style={[styles.transitRouteText, { color: dark }]}>
                  {arrival.route}
                </Text>
              </View>
              <View style={styles.commuteDetails}>
                <Text style={styles.transitDestination}>
                  {arrival.destination || "Destination unavailable"}
                </Text>
                {arrival.kind !== "departure" && (
                  <Text style={styles.smallText}>
                    Arrival estimate only
                  </Text>
                )}
              </View>
              <Text style={[styles.transitTime, { color: dark }]}>
                {minutes <= 1 ? "Due" : minutes + " min"}
              </Text>
            </View>
          );
        })}
      </View>
    );
  }

  // message to show when there is no usable stop
  let stopMessage = "Choose a boarding stop in Schedule.";
  if (invalidRoute) {
    stopMessage = "Preferred route unavailable at this stop.";
  } else if (stopNumber) {
    stopMessage = "Saved stop unavailable.";
  }

  return (
    <View style={styles.card}>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionHeading}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            Live bus departures
          </Text>
        </View>
        <Ionicons name="bus-outline" size={21} color={accent} />
      </View>

      {stop && (
        <View style={styles.stopHeader}>
          <View style={styles.sectionHeading}>
            <Text style={[styles.stopName, { color: dark }]}>{stop.name}</Text>
            <Text style={styles.smallText}>
              #{stop.ref} ·{" "}
              {preferredRoute ? "Route " + preferredRoute : "All routes"}
            </Text>
          </View>
          {!invalidRoute && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Change boarding stop or route in Schedule"
              onPress={openSchedule}
              style={({ pressed }) => [
                styles.compactAction,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.linkText, { color: dark }]}>Change</Text>
              <Ionicons name="chevron-forward" size={14} color={dark} />
            </Pressable>
          )}
        </View>
      )}

      {/* boarding stop is optional */}
      {!stopId || invalidRoute ? (
        <>
          <Text style={styles.emptyText}>{stopMessage}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={openSchedule}
            style={styles.retryButton}
          >
            <Text style={[styles.linkText, { color: dark }]}>
              Edit boarding stop in Schedule
            </Text>
          </Pressable>
        </>
      ) : (
        <>
          {departureContent}

          {currentResult && currentResult.status === "ready" && (
            <View style={styles.transitFooter}>
              <Text style={styles.updateTime}>
                Updated {formatTimestamp(currentResult.updatedAt, timeFormat)}
              </Text>
              {canExpand && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  accessibilityLabel={
                    expanded
                      ? "Show fewer departures"
                      : "View all " + arrivals.length + " departures"
                  }
                  onPress={toggleDepartures}
                  style={({ pressed }) => [
                    styles.compactAction,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.linkText, { color: dark }]}>
                    {expanded ? "Show less" : "View all (" + arrivals.length + ")"}
                  </Text>
                  <Ionicons
                    name={expanded ? "chevron-up" : "chevron-down"}
                    size={14}
                    color={dark}
                  />
                </Pressable>
              )}
            </View>
          )}
        </>
      )}
    </View>
  );
}
