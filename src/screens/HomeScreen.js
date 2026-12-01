import { useCallback, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { useFocusEffect } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { collection, getDocs } from "firebase/firestore";

import { db, firebase_auth } from "../firebaseConfig";
import { themes } from "../theme";
import * as Location from "expo-location";
import { cities, findClosestCity } from "../cities";
import {
  defaultPreferences,
  formatTemperature,
  formatWind,
  formatTime,
  formatTimestamp,
} from "../units";
import * as Battery from "expo-battery";
import { getTranslinkStop } from "../translinkStops";
import {
  fetchTranslinkFeed,
  getUpcomingDepartures,
} from "../translinkRealtime";

// ==========================================
// THEME COLOURS
// ==========================================

// Keep the existing Settings themes.
// The default palette uses the official SFU colours.
const homePalettes = {
  [themes.red]: {
    primary: "#CC0633",
    dark: "#A6192E",
    tint: "#FCEEF1",
  },

  [themes.blue]: {
    primary: "#245C7C",
    dark: "#17435E",
    tint: "#EAF3F8",
  },

  [themes.green]: {
    primary: "#24613C",
    dark: "#19472C",
    tint: "#EDF5EF",
  },
};

// ==========================================
// REUSABLE UI COMPONENTS
// ==========================================

// Compact inline weather measurement, without a separate metric box.
function WeatherMetric({ label, value, icon, accent }) {
  return (
    <View style={styles.metric}>
      <Ionicons name={icon} size={16} color={accent} />
      <Text style={styles.metricText}>
        {label} <Text style={styles.metricValue}>{value}</Text>
      </Text>
    </View>
  );
}

// ==========================================
// WEATHER API
// ==========================================

// Current city weather uses the teammate's city reference coordinates.
const WEATHER_URL =
  "https://api.open-meteo.com/v1/forecast" +
  "?current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m" +
  "&timezone=America%2FVancouver";

// Manual city selection does not request GPS. Auto uses the nearest city.
// Vancouver is a clearly identified fallback, not a detected location.
async function resolveWeatherCity(preferredCity) {
  const fallback = cities.find((city) => city.name === "Vancouver");

  // Manual city selection
  if (preferredCity !== "Auto") {
    const selected = cities.find((city) => city.name === preferredCity);

    return selected
      ? { city: selected, description: "" }
      : {
          city: fallback,
          description: "Selected city unavailable · fallback",
        };
  }

  // Automatic location detection
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();

    if (status !== "granted") {
      return {
        city: fallback,
        description: "Location denied · fallback",
      };
    }

    // Retrieve the device's current coordinates
    const position = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });

    const { latitude, longitude } = position.coords;

    if (!validCoordinates(latitude, longitude)) {
      throw new Error("Invalid location coordinates");
    }

    // Convert GPS coordinates into a city name
    let cityName = "";

    try {
      const addresses = await Location.reverseGeocodeAsync({
        latitude,
        longitude,
      });

      cityName = addresses[0]?.city?.trim() || "";
    } catch {
      // Weather can still load if reverse geocoding fails.
    }

    // Use the nearest city only as a backup label
    if (!cityName) {
      const nearestCity = findClosestCity(latitude, longitude);

      cityName = nearestCity ? `Near ${nearestCity}` : "Current location";
    }

    // Retrieve weather using the device's coordinates
    return {
      city: {
        name: cityName,
        lat: latitude,
        lng: longitude,
      },
      description: "",
    };
  } catch {
    return {
      city: fallback,
      description: "Location unavailable · fallback",
    };
  }
}

function getCurrentWeatherUrl(city) {
  return WEATHER_URL + "&latitude=" + city.lat + "&longitude=" + city.lng;
}

// ==========================================
// LOCATION VALIDATION
// ==========================================

// Validate the GPS coordinates used for automatic city detection.
function validCoordinates(latitude, longitude) {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

// ==========================================
// WEATHER CONDITIONS AND ICONS
// ==========================================

// Convert Open-Meteo weather codes into
// readable descriptions and corresponding icons.
function getWeatherDisplay(code) {
  if (code === 0) {
    return {
      label: "Clear sky",
      icon: "sunny-outline",
    };
  }

  if (code === 1 || code === 2) {
    return {
      label: "Partly cloudy",
      icon: "partly-sunny-outline",
    };
  }

  if (code === 3) {
    return {
      label: "Overcast",
      icon: "cloud-outline",
    };
  }

  if (code === 45 || code === 48) {
    return {
      label: "Foggy",
      icon: "reorder-three-outline",
    };
  }

  if (code >= 51 && code <= 67) {
    return {
      label: "Rain or drizzle",
      icon: "rainy-outline",
    };
  }

  if (code >= 71 && code <= 77) {
    return {
      label: "Snow",
      icon: "snow-outline",
    };
  }

  if (code >= 80 && code <= 82) {
    return {
      label: "Rain showers",
      icon: "rainy-outline",
    };
  }

  if (code === 85 || code === 86) {
    return {
      label: "Snow showers",
      icon: "snow-outline",
    };
  }

  if (code >= 95) {
    return {
      label: "Thunderstorm",
      icon: "thunderstorm-outline",
    };
  }

  return {
    label: "Conditions unavailable",
    icon: "help-circle-outline",
  };
}

// ==========================================
// WEATHER-BASED TRAVEL ADVICE
// ==========================================

// Generate advice using the retrieved weather conditions.
function weatherAdvice(weather) {
  const code = weather.weather_code;

  // Check whether the apparent temperature is
  // 5 degrees Celsius or lower.
  const cold =
    Number.isFinite(weather.apparent_temperature) &&
    weather.apparent_temperature <= 5;

  // Thunderstorms
  if (code >= 95) {
    return "Check weather alerts.";
  }

  // Freezing rain or drizzle
  if ([56, 57, 66, 67].includes(code)) {
    return "Allow extra time for icy conditions.";
  }

  // Snow conditions
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return "Allow extra time for winter weather.";
  }

  // Fog
  if (code === 45 || code === 48) {
    return "Take extra care in fog.";
  }

  // Rain conditions
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return cold
      ? "Bring an umbrella and warm jacket."
      : "Bring an umbrella or rain jacket.";
  }

  // Cold weather
  if (cold) {
    return "Wear a warm jacket.";
  }

  return "Check the weather before heading out.";
}

// ==========================================
// COMMUTE DATE AND TIME LOGIC
// ==========================================

// Find the next occurrence of a recurring commute.
// The calculation uses the device's local time.
function getNextDeparture(commute, now) {
  // Make sure the saved commute contains valid data.
  if (!Array.isArray(commute.days) || typeof commute.time !== "string") {
    return null;
  }

  // Check the 24-hour time format.
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(commute.time);

  if (!match) return null;

  // Check today and the next seven days.
  for (let offset = 0; offset <= 7; offset++) {
    const departure = new Date(now);

    departure.setDate(now.getDate() + offset);

    departure.setHours(Number(match[1]), Number(match[2]), 0, 0);

    // Check whether the weekday matches
    // and the departure has not passed.
    if (
      commute.days.includes(departure.getDay()) &&
      departure.getTime() > now.getTime()
    ) {
      return departure;
    }
  }

  return null;
}

// Convert a date into Today, Tomorrow,
// or a readable future date.
function dateLabel(date, now) {
  const sameDay = (a, b) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  if (sameDay(date, now)) {
    return "Today";
  }

  const tomorrow = new Date(now);

  tomorrow.setDate(now.getDate() + 1);

  if (sameDay(date, tomorrow)) {
    return "Tomorrow";
  }

  return date.toLocaleDateString("en-CA", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

// ==========================================
// LIVE TRANSIT CARD
// ==========================================

// Live information describes buses from the current time.
// It is not a timetable forecast for a future planned commute.
function LiveDeparturesCard({
  commute,
  now,
  refreshNumber,
  navigation,
  accent,
  dark,
  tint,
  timeFormat,
}) {
  // Resolve the current GTFS stop ID from the saved public stop number.
  const stopNumber = String(commute.boardingStopNumber ?? "");
  const stop = getTranslinkStop(stopNumber);
  const stopId = stop?.stopId ?? null;
  const preferredRoute = String(commute.preferredRoute ?? "");
  const routes = (stop?.routes || "").split(",").map((route) => route.trim());
  const invalidRoute = !!preferredRoute && !routes.includes(preferredRoute);

  // Identify the request so a previous stop's predictions cannot appear here.
  const requestKey = JSON.stringify([
    commute.id,
    stopId,
    preferredRoute,
    refreshNumber,
  ]);
  const [result, setResult] = useState(null);
  const [appState, setAppState] = useState(AppState.currentState ?? "active");
  const batteryLevel = useRef(1);

  // Show the next two predictions first; expand to see all available buses.
  // Keep the expansion tied to the current stop and route.
  const [expandedKey, setExpandedKey] = useState(null);
  const expansionKey = JSON.stringify([commute.id, stopId, preferredRoute]);
  const expanded = expandedKey === expansionKey;

  // ==========================================
  // NATIVE BATTERY AND APP STATE
  // ==========================================

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setAppState(AppState.currentState ?? "active");

      // An unavailable battery reading should not trigger low-power mode.
      function updateBattery(level) {
        batteryLevel.current =
          Number.isFinite(level) && level >= 0 && level <= 1 ? level : 1;
      }

      Battery.getBatteryLevelAsync()
        .then((level) => {
          if (active) updateBattery(level);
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
    }, []),
  );

  // ==========================================
  // FETCH LIVE TRANSIT ESTIMATES
  // ==========================================

  useFocusEffect(
    useCallback(() => {
      if (!stopId || invalidRoute || appState !== "active") return;

      let active = true;
      let timer;
      let requestTimeout;
      let controller;

      // Show a loading indicator when switching stops or manually refreshing.
      setResult({ key: requestKey, status: "loading", arrivals: [] });

      async function refreshDepartures() {
        if (!active) return;
        controller = new AbortController();

        // A timed-out download should not keep the card loading forever.
        requestTimeout = setTimeout(() => controller.abort(), 15000);

        try {
          const feed = await fetchTranslinkFeed(
            "gtfsrealtime",
            controller.signal,
          );
          if (!active) return;
          if (controller.signal.aborted)
            throw new Error("Transit request timed out.");

          const updatedAt = Date.now();
          const feedSeconds = Number(feed.header?.timestamp);

          // Avoid presenting an old feed as a fresh prediction.
          if (
            Number.isFinite(feedSeconds) &&
            feedSeconds > 0 &&
            updatedAt - feedSeconds * 1000 > 5 * 60 * 1000
          ) {
            throw new Error("The TransLink feed is not current.");
          }

          // Route filtering happens inside the helper, before taking five results.
          const arrivals = getUpcomingDepartures(
            feed,
            stopId,
            updatedAt,
            preferredRoute,
          );

          setResult({ key: requestKey, status: "ready", arrivals, updatedAt });
        } catch (err) {
          if (!active) return;
          console.log("Home transit request failed:", err.message);
          setResult({ key: requestKey, status: "error", arrivals: [] });
        } finally {
          clearTimeout(requestTimeout);
          // Wait for the download to finish before scheduling the next request.
          // Low battery: refresh once per minute instead of every 30 seconds.
          if (active) {
            timer = setTimeout(
              refreshDepartures,
              batteryLevel.current <= 0.2 ? 60000 : 30000,
            );
          }
        }
      }

      refreshDepartures();

      // Stop polling when leaving Home, changing the stop, or backgrounding the app.
      return () => {
        active = false;
        controller?.abort();
        clearTimeout(requestTimeout);
        clearTimeout(timer);
      };
    }, [stopId, preferredRoute, invalidRoute, requestKey, appState]),
  );

  // Ignore predictions belonging to a previously selected stop or route.
  const currentResult = result?.key === requestKey ? result : null;
  const isLoading = !currentResult || currentResult.status === "loading";
  const currentTime = Math.max(now.getTime(), currentResult?.updatedAt || 0);
  const arrivals = (currentResult?.arrivals || []).filter(
    (item) => item.time >= currentTime,
  );

  const visibleArrivals = expanded ? arrivals : arrivals.slice(0, 2);
  const canExpand = arrivals.length > 2;

  function openSchedule() {
    navigation.navigate("Schedule");
  }

  function toggleDepartures() {
    setExpandedKey((current) =>
      current === expansionKey ? null : expansionKey,
    );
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
              {preferredRoute ? `Route ${preferredRoute}` : "All routes"}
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

      {/* A boarding stop is optional for existing and new commutes. */}
      {!stopId || invalidRoute ? (
        <>
          <Text style={styles.emptyText}>
            {invalidRoute
              ? "Preferred route unavailable at this stop."
              : stopNumber
                ? "Saved stop unavailable."
                : "Choose a boarding stop in Schedule."}
          </Text>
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
          {isLoading ? (
            <ActivityIndicator color={accent} style={styles.weatherLoading} />
          ) : currentResult.status === "error" ? (
            <Text style={styles.emptyText}>
              Live departures unavailable. Retrying automatically.
            </Text>
          ) : arrivals.length === 0 ? (
            <Text style={styles.emptyText}>No live predictions available.</Text>
          ) : (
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
                      {minutes <= 1 ? "Due" : `${minutes} min`}
                    </Text>
                  </View>
                );
              })}
            </View>
          )}

          {currentResult?.status === "ready" && (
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
                      : `View all ${arrivals.length} departures`
                  }
                  onPress={toggleDepartures}
                  style={({ pressed }) => [
                    styles.compactAction,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.linkText, { color: dark }]}>
                    {expanded ? "Show less" : `View all (${arrivals.length})`}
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
      {/* <Text style={styles.source}>Transit data by TransLink</Text> */}
    </View>
  );
}

// ==========================================
// CURRENT WEATHER CARD UI
// ==========================================

// Display current city weather using the existing unit preferences.
function WeatherCard({
  locationName,
  subtitle,
  weather,
  weatherLoading,
  weatherError,
  preferences,
  accent,
  dark,
  tint,
  refresh,
}) {
  const [weatherIconOffset] = useState(() => new Animated.Value(0));
  const hasShownWeatherIcon = useRef(false);
  const showWeather = Boolean(weather && !weatherLoading && !weatherError);
  const weatherDisplay = getWeatherDisplay(weather?.weather_code);

  // ==========================================
  // WEATHER ICON ANIMATION
  // ==========================================

  useFocusEffect(
    useCallback(() => {
      // Only animate the first time
      // weather information appears.
      if (!showWeather || hasShownWeatherIcon.current) {
        return;
      }

      hasShownWeatherIcon.current = true;

      let active = true;

      // Animate the weather icon three times.
      const animation = Animated.loop(
        Animated.sequence([
          Animated.timing(weatherIconOffset, {
            toValue: -5,
            duration: 500,
            useNativeDriver: true,
          }),

          Animated.timing(weatherIconOffset, {
            toValue: 0,
            duration: 500,
            useNativeDriver: true,
          }),
        ]),
        {
          iterations: 3,
        },
      );

      // Respect the user's accessibility settings.
      AccessibilityInfo.isReduceMotionEnabled()
        .then((reduceMotion) => {
          if (active && !reduceMotion) {
            animation.start();
          }
        })
        .catch(() => {});

      // Stop the animation when leaving Home.
      return () => {
        active = false;

        animation.stop();

        weatherIconOffset.setValue(0);
      };
    }, [showWeather, weatherIconOffset]),
  );

  return (
    <View style={styles.card}>
      <View style={styles.weatherHeader}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          Current weather
        </Text>
        {!!locationName && (
          <View style={styles.weatherCity}>
            <Ionicons name="location-outline" size={15} color={dark} />
            <Text style={[styles.cityName, { color: dark }]}>
              {locationName}
            </Text>
          </View>
        )}
      </View>
      {/* Retain useful fallback notices when automatic location is unavailable. */}
      {!!subtitle && <Text style={styles.smallText}>{subtitle}</Text>}

      {weatherLoading ? (
        /* Weather loading state */

        <ActivityIndicator color={accent} style={styles.weatherLoading} />
      ) : weatherError ? (
        /* Weather error state */

        <View style={styles.weatherLoading}>
          <Text style={styles.errorText}>{weatherError}</Text>

          <Pressable
            accessibilityRole="button"
            onPress={refresh}
            style={styles.retryButton}
          >
            <Text style={[styles.linkText, { color: dark }]}>Try again</Text>
          </Pressable>
        </View>
      ) : weather ? (
        /* Display retrieved weather information */

        <>
          {/* Temperature and measurements share one flexible row. */}
          <View style={styles.weatherSummary}>
            <View style={styles.weatherMain}>
              <Animated.View
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{ transform: [{ translateY: weatherIconOffset }] }}
              >
                <Ionicons name={weatherDisplay.icon} size={36} color={accent} />
              </Animated.View>
              <View style={styles.weatherDetails}>
                <Text style={styles.temperature}>
                  {formatTemperature(
                    weather.temperature_2m,
                    preferences.tempUnit,
                  )}
                </Text>
                <Text style={styles.condition}>{weatherDisplay.label}</Text>
              </View>
            </View>
            <View style={styles.metricsColumn}>
              <WeatherMetric
                label="Feels like"
                value={formatTemperature(
                  weather.apparent_temperature,
                  preferences.tempUnit,
                )}
                icon="thermometer-outline"
                accent={accent}
              />
              <WeatherMetric
                label="Wind"
                value={formatWind(weather.wind_speed_10m, preferences.windUnit)}
                icon="speedometer-outline"
                accent={accent}
              />
            </View>
          </View>

          {/* =================================
              WEATHER-BASED TRAVEL TIP
          ================================= */}

          <View style={[styles.weatherTip, { backgroundColor: tint }]}>
            <Ionicons
              name={
                weatherDisplay.icon === "rainy-outline"
                  ? "umbrella-outline"
                  : "information-circle-outline"
              }
              size={16}
              color={dark}
            />

            <Text style={styles.tipText}>{weatherAdvice(weather)}</Text>
          </View>
        </>
      ) : (
        /* Weather unavailable */

        <Text style={styles.emptyText}>Weather is unavailable.</Text>
      )}

      {/* <Text style={styles.source}>Weather by Open-Meteo</Text> */}
    </View>
  );
}

// ==========================================
// CURRENT CITY WEATHER (TEAMMATE FEATURE)
// ==========================================

function CurrentWeatherCard({
  preferences,
  refreshNumber,
  refresh,
  accent,
  dark,
  tint,
}) {
  const preferredCity = preferences.city;
  const requestKey = JSON.stringify([preferredCity, refreshNumber]);
  const [result, setResult] = useState(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      let timeout;
      const controller = new AbortController();
      setResult({ key: requestKey, status: "loading", data: null });

      async function loadCurrentWeather() {
        let location;
        try {
          location = await resolveWeatherCity(preferredCity);
          if (!active) return;
          setResult({
            key: requestKey,
            status: "loading",
            ...location,
            data: null,
          });
          timeout = setTimeout(() => controller.abort(), 15000);
          const response = await fetch(getCurrentWeatherUrl(location.city), {
            signal: controller.signal,
          });
          if (!response.ok)
            throw new Error("Weather server returned " + response.status);
          const data = await response.json();
          if (!data.current || !Number.isFinite(data.current.temperature_2m)) {
            throw new Error("Current weather data is missing");
          }
          if (active) {
            setResult({
              key: requestKey,
              status: "ready",
              ...location,
              data: data.current,
            });
          }
        } catch (error) {
          if (active) {
            console.log("Current city weather request failed:", error.message);
            setResult({
              key: requestKey,
              status: "error",
              ...location,
              data: null,
              error: "Current weather unavailable.",
            });
          }
        } finally {
          clearTimeout(timeout);
        }
      }
      loadCurrentWeather();
      return () => {
        active = false;
        controller.abort();
        clearTimeout(timeout);
      };
    }, [preferredCity, requestKey]),
  );

  // Do not display the previous city's weather while a new city is loading.
  const current = result?.key === requestKey ? result : null;
  return (
    <WeatherCard
      locationName={
        current?.city?.name || (preferredCity === "Auto" ? "" : preferredCity)
      }
      subtitle={
        current?.description ??
        (preferredCity === "Auto" && (!current || current.status === "loading")
          ? "Finding nearest city…"
          : "")
      }
      weather={current?.data}
      weatherLoading={!current || current.status === "loading"}
      weatherError={current?.error || ""}
      preferences={preferences}
      accent={accent}
      dark={dark}
      tint={tint}
      refresh={refresh}
    />
  );
}

// ==========================================
// HOME SCREEN
// ==========================================

export default function HomeScreen({
  navigation,
  color,
  preferences = defaultPreferences,
}) {
  const insets = useSafeAreaInsets();
  const user = firebase_auth.currentUser;

  const uid = user?.uid;

  const firstName = user?.displayName?.trim().split(" ")[0] || "there";

  // ==========================================
  // STATE MANAGEMENT
  // ==========================================

  // Firestore commute state
  const [commutes, setCommutes] = useState([]);

  const [loading, setLoading] = useState(true);

  const [error, setError] = useState("");

  // Current date and time
  const [now, setNow] = useState(new Date());

  // Used to trigger a manual refresh.
  const [refreshNumber, setRefreshNumber] = useState(0);

  // ==========================================
  // RETRIEVE COMMUTES FROM FIRESTORE
  // ==========================================

  // Reload commute information whenever Home
  // becomes active or the refresh button is pressed.
  useFocusEffect(
    useCallback(() => {
      let active = true;

      setNow(new Date());

      async function loadCommutes() {
        setLoading(true);
        setError("");

        // Check whether the user is authenticated.
        if (!uid) {
          if (active) {
            setError("Please sign in to view your commutes.");

            setCommutes([]);
            setLoading(false);
          }

          return;
        }

        try {
          // Retrieve the authenticated user's
          // saved commute documents.
          const snapshot = await getDocs(
            collection(db, "users", uid, "commutes"),
          );

          // Convert the Firestore documents
          // into a JavaScript array.
          const list = snapshot.docs.map((item) => ({
            id: item.id,
            ...item.data(),
          }));

          if (active) {
            setCommutes(list);
          }
        } catch (err) {
          console.log("Home commutes failed:", err);

          if (active) {
            setError("Could not load commutes: " + err.message);
          }
        } finally {
          if (active) {
            setLoading(false);
          }
        }
      }

      // Retrieve commute data. Current city weather loads independently.
      loadCommutes();

      // Update the current time every minute.
      const timer = setInterval(() => setNow(new Date()), 60000);

      // Cleanup when leaving the Home screen.
      return () => {
        active = false;
        clearInterval(timer);
      };
    }, [uid, refreshNumber]),
  );

  // ==========================================
  // CALCULATE UPCOMING COMMUTES
  // ==========================================

  // Calculate the next departure for every saved commute.
  const upcoming = useMemo(() => {
    return (
      commutes

        // Add the calculated next departure.
        .map((commute) => ({
          ...commute,

          nextDeparture: getNextDeparture(commute, now),
        }))

        // Remove commutes without a valid departure.
        .filter((commute) => commute.nextDeparture !== null)

        // Sort from earliest to latest.
        .sort((a, b) => a.nextDeparture - b.nextDeparture)
    );
  }, [commutes, now]);

  // The first item is the next planned commute.
  const next = upcoming[0];

  // ==========================================
  // PERSONALIZED GREETING
  // ==========================================

  const hour = now.getHours();

  const greeting =
    hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  // ==========================================
  // ACTIVE COLOUR THEME
  // ==========================================

  const palette = homePalettes[color] ?? homePalettes[themes.red];

  const { primary: accent, dark, tint } = palette;

  // Exclude the first commute because
  // it already has its own card.
  const moreCommutes = upcoming.slice(1, 4);

  // Refresh both Firestore and weather information.
  function refresh() {
    setRefreshNumber((value) => value + 1);
  }

  // ==========================================
  // USER INTERFACE
  // ==========================================

  return (
    <ScrollView style={styles.screen}>
      {/* Compact header, respecting the device's status bar and notch. */}
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View style={styles.greeting}>
          <Text style={[styles.title, { color: accent }]}>
            {greeting}, {firstName}!
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh weather, commutes and transit"
          onPress={refresh}
          style={({ pressed }) => [
            styles.refreshButton,

            {
              backgroundColor: accent + "14",
              opacity: pressed ? 0.65 : 1,
            },
          ]}
        >
          <Ionicons name="refresh-outline" size={24} color={accent} />
        </Pressable>
      </View>

      {/* MAIN DASHBOARD CONTENT */}
      <View style={styles.dashboard}>
        {/* =====================================
            NEXT PLANNED COMMUTE
        ===================================== */}

        <View style={[styles.heroCard, { backgroundColor: accent }]}>
          <View style={styles.heroHeader}>
            <View style={styles.heroLabelRow}>
              <Ionicons name="calendar-outline" size={19} color="white" />

              <Text accessibilityRole="header" style={styles.heroLabel}>
                Next planned commute
              </Text>
            </View>

            {!loading && !error && next && (
              <View style={[styles.dayChip, { backgroundColor: dark }]}>
                <Text style={styles.dayChipText}>
                  {dateLabel(next.nextDeparture, now)}
                </Text>
              </View>
            )}
          </View>

          {loading ? (
            /* Loading commute information */

            <ActivityIndicator color="white" style={styles.heroLoading} />
          ) : error ? (
            /* Commute loading error */

            <View style={styles.heroBody}>
              <Text style={styles.heroMessage}>
                Couldn't load your commutes.
              </Text>

              <Pressable
                accessibilityRole="button"
                onPress={refresh}
                style={styles.heroLink}
              >
                <Text style={styles.heroLinkText}>Try again</Text>

                <Ionicons name="refresh-outline" size={17} color="white" />
              </Pressable>
            </View>
          ) : next ? (
            /* Display the next planned commute */

            <View style={styles.heroSummary}>
              <Text style={styles.heroTime}>
                {formatTime(next.time, preferences.timeFormat)}
              </Text>
              <View style={styles.heroDetails}>
                <Text style={styles.heroName}>{next.name}</Text>
                <Text style={styles.heroRouteText}>
                  {next.origin} → {next.destination}
                </Text>
              </View>
            </View>
          ) : (
            /* No saved commutes */

            <View style={styles.heroBody}>
              <Text style={styles.heroMessage}>Ready for your next trip?</Text>

              <Text style={styles.heroRouteText}>
                Add a regular commute to start planning your day.
              </Text>

              <Pressable
                accessibilityRole="button"
                onPress={() => navigation.navigate("Schedule")}
                style={styles.heroLink}
              >
                <Text style={styles.heroLinkText}>Add a commute</Text>

                <Ionicons
                  name="arrow-forward-outline"
                  size={19}
                  color="white"
                />
              </Pressable>
            </View>
          )}
        </View>

        {/* =====================================
            LIVE TRANSIT FOR THE NEXT COMMUTE
        ===================================== */}
        {!loading && !error && next && (
          <LiveDeparturesCard
            key={uid + ":" + next.id}
            commute={next}
            now={now}
            refreshNumber={refreshNumber}
            navigation={navigation}
            accent={accent}
            dark={dark}
            tint={tint}
            timeFormat={preferences.timeFormat}
          />
        )}

        {/* =====================================
            CURRENT WEATHER CARD
        ===================================== */}
        <CurrentWeatherCard
          preferences={preferences}
          refreshNumber={refreshNumber}
          refresh={refresh}
          accent={accent}
          dark={dark}
          tint={tint}
        />

        {/* Map and Schedule remain accessible through the bottom tabs. */}
        {/* =====================================
            QUICK NAVIGATION SHORTCUTS
        ===================================== */}

        {/* <View style={styles.quickActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Nearby stops"
            onPress={() => navigation.navigate("Map")}
            style={({ pressed }) => [
              styles.quickAction,
              pressed && styles.pressed,
            ]}
          >
            <View style={[styles.quickIcon, { backgroundColor: tint }]}>
              <Ionicons name="map-outline" size={21} color={accent} />
            </View>

            <Text style={styles.quickTitle}>Nearby stops</Text>

            <Ionicons name="chevron-forward" size={15} color="#54585A" />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="My schedule"
            onPress={() => navigation.navigate("Schedule")}
            style={({ pressed }) => [
              styles.quickAction,
              pressed && styles.pressed,
            ]}
          >
            <View style={[styles.quickIcon, { backgroundColor: tint }]}>
              <Ionicons name="calendar-outline" size={21} color={accent} />
            </View>

            <Text style={styles.quickTitle}>My schedule</Text>

            <Ionicons name="chevron-forward" size={15} color="#54585A" />
          </Pressable>
        </View> */}

        {/* =====================================
            UPCOMING COMMUTES SECTION HEADER
        ===================================== */}

        <View style={styles.sectionHeader}>
          <View style={styles.sectionHeading}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              More upcoming commutes
            </Text>

            {!loading && !error && (
              <Text style={styles.smallText}>
                {commutes.length} saved in total
              </Text>
            )}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View all saved commutes"
            onPress={() => navigation.navigate("Schedule")}
            style={styles.viewAll}
          >
            <Text style={[styles.linkText, { color: dark }]}>View all</Text>

            <Ionicons name="chevron-forward" size={15} color={dark} />
          </Pressable>
        </View>

        {/* =====================================
            UPCOMING COMMUTES LIST
        ===================================== */}

        <View style={styles.listCard}>
          {loading ? (
            /* Loading state */

            <ActivityIndicator color={accent} style={styles.listLoading} />
          ) : error ? (
            /* Error state */

            <Text style={styles.emptyText}>
              Saved commutes are unavailable.
            </Text>
          ) : moreCommutes.length === 0 ? (
            /* Empty state */

            <Text style={styles.emptyText}>
              {next
                ? "No other upcoming commutes."
                : "Your regular commutes will appear here."}
            </Text>
          ) : (
            /* Display the additional commutes */

            moreCommutes.map((commute, index) => (
              <View
                key={commute.id}
                style={[styles.commuteRow, index > 0 && styles.commuteDivider]}
              >
                <View style={[styles.commuteIcon, { backgroundColor: tint }]}>
                  <Ionicons name="calendar-outline" size={21} color={accent} />
                </View>

                <View style={styles.commuteDetails}>
                  <Text style={styles.commuteName}>{commute.name}</Text>

                  <Text style={styles.routeText}>
                    {commute.origin} → {commute.destination}
                  </Text>

                  <Text style={styles.smallText}>
                    {dateLabel(commute.nextDeparture, now)}
                  </Text>
                </View>

                <Text style={[styles.commuteTime, { color: dark }]}>
                  {formatTime(commute.time, preferences.timeFormat)}
                </Text>
              </View>
            ))
          )}
        </View>
      </View>
    </ScrollView>
  );
}

// ==========================================
// STYLES
// ==========================================

// const styles = StyleSheet.create({
//   screen: {
//     flex: 1,
//     backgroundColor: "#F2F2F2",
//   },

//   // ==========================================
//   // COMPACT HEADER
//   // ==========================================

//   header: {
//     flexDirection: "row",
//     alignItems: "center",
//     gap: 10,
//     paddingHorizontal: 16,
//     paddingBottom: 8,
//     backgroundColor: "white",
//   },

//   greeting: { flex: 1, minWidth: 0 },
//   title: { fontSize: 22, fontWeight: "bold" },
//   refreshButton: {
//     width: 44,
//     height: 44,
//     borderRadius: 22,
//     alignItems: "center",
//     justifyContent: "center",
//   },
//   pressed: { opacity: 0.68 },

//   // ==========================================
//   // MAIN DASHBOARD
//   // ==========================================

//   dashboard: {
//     paddingHorizontal: 14,
//     paddingTop: 8,
//     paddingBottom: 28,
//     gap: 9,
//   },

//   // ==========================================
//   // NEXT COMMUTE CARD
//   // ==========================================

//   heroCard: { borderRadius: 16, padding: 12 },
//   heroHeader: {
//     flexDirection: "row",
//     alignItems: "center",
//     justifyContent: "space-between",
//     flexWrap: "wrap",
//     gap: 6,
//   },
//   heroLabelRow: {
//     flexDirection: "row",
//     alignItems: "center",
//     flexShrink: 1,
//     gap: 6,
//   },
//   heroLabel: { color: "white", fontSize: 13, fontWeight: "700", flexShrink: 1 },
//   dayChip: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
//   dayChipText: { color: "white", fontSize: 12, fontWeight: "600" },
//   heroSummary: {
//     flexDirection: "row",
//     flexWrap: "wrap",
//     alignItems: "center",
//     gap: 10,
//     marginTop: 7,
//   },
//   heroTime: {
//     color: "white",
//     fontSize: 30,
//     fontWeight: "700",
//     letterSpacing: -0.7,
//     fontVariant: ["tabular-nums"],
//     flexShrink: 1,
//     maxWidth: "100%",
//   },
//   heroDetails: {
//     flexGrow: 1,
//     flexShrink: 1,
//     flexBasis: 140,
//     minWidth: 0,
//     gap: 2,
//   },
//   heroName: { color: "white", fontSize: 16, fontWeight: "700" },
//   heroRouteText: { color: "white", fontSize: 12, flexShrink: 1 },
//   heroBody: { marginTop: 7, gap: 4 },
//   heroLoading: { paddingVertical: 15 },
//   heroMessage: { color: "white", fontSize: 17, fontWeight: "700" },
//   heroLink: {
//     minHeight: 44,
//     flexDirection: "row",
//     alignItems: "center",
//     gap: 8,
//     alignSelf: "flex-start",
//   },
//   heroLinkText: {
//     color: "white",
//     fontWeight: "700",
//     fontSize: 14,
//     textDecorationLine: "underline",
//   },

//   // ==========================================
//   // GENERAL CARD AND SECTION STYLES
//   // ==========================================

//   card: {
//     backgroundColor: "white",
//     borderRadius: 16,
//     padding: 12,
//     borderWidth: StyleSheet.hairlineWidth,
//     borderColor: "#E0E0E0",
//   },
//   sectionHeader: {
//     flexDirection: "row",
//     alignItems: "center",
//     justifyContent: "space-between",
//     gap: 8,
//   },
//   sectionHeading: { flex: 1, minWidth: 0 },
//   sectionTitle: {
//     fontSize: 16,
//     fontWeight: "700",
//     color: "#000000",
//     flexShrink: 1,
//   },
//   smallText: { fontSize: 12, color: "#54585A", marginTop: 2 },

//   // ==========================================
//   // LIVE TRANSIT CARD
//   // ==========================================

//   stopHeader: {
//     flexDirection: "row",
//     alignItems: "center",
//     gap: 8,
//     marginTop: 2,
//   },
//   stopName: { fontSize: 14, fontWeight: "700" },
//   transitList: { marginTop: 2 },
//   transitRow: {
//     flexDirection: "row",
//     alignItems: "center",
//     gap: 8,
//     paddingVertical: 5,
//   },
//   transitRoute: {
//     minWidth: 40,
//     minHeight: 28,
//     maxWidth: "38%",
//     paddingHorizontal: 6,
//     paddingVertical: 3,
//     borderRadius: 7,
//     alignItems: "center",
//     justifyContent: "center",
//   },
//   transitRouteText: { fontSize: 14, fontWeight: "700", textAlign: "center" },
//   transitDestination: { fontSize: 14, fontWeight: "600", color: "#000000" },
//   transitTime: {
//     fontSize: 16,
//     fontWeight: "700",
//     fontVariant: ["tabular-nums"],
//   },
//   transitFooter: {
//     flexDirection: "row",
//     flexWrap: "wrap",
//     alignItems: "center",
//     justifyContent: "space-between",
//     gap: 4,
//     marginTop: 2,
//   },
//   updateTime: { color: "#54585A", fontSize: 12, flexShrink: 1 },
//   compactAction: {
//     minHeight: 44,
//     minWidth: 44,
//     maxWidth: "100%",
//     flexDirection: "row",
//     alignItems: "center",
//     justifyContent: "center",
//     gap: 3,
//     paddingHorizontal: 4,
//   },

//   // ==========================================
//   // CURRENT WEATHER CARD
//   // ==========================================

//   weatherHeader: {
//     flexDirection: "row",
//     flexWrap: "wrap",
//     alignItems: "center",
//     justifyContent: "space-between",
//     gap: 5,
//   },
//   weatherCity: {
//     flexDirection: "row",
//     alignItems: "center",
//     gap: 3,
//     maxWidth: "100%",
//   },
//   cityName: { fontSize: 12, fontWeight: "600", flexShrink: 1 },
//   // Wrap instead of clipping on narrow screens or with larger text settings.
//   weatherSummary: {
//     flexDirection: "row",
//     flexWrap: "wrap",
//     alignItems: "center",
//     gap: 8,
//     marginVertical: 7,
//   },
//   weatherMain: {
//     flexDirection: "row",
//     alignItems: "center",
//     gap: 7,
//     flexGrow: 1,
//     flexShrink: 1,
//     flexBasis: 140,
//     minWidth: 0,
//   },
//   weatherDetails: { flex: 1, minWidth: 0 },
//   temperature: {
//     fontSize: 30,
//     fontWeight: "700",
//     color: "#000000",
//     letterSpacing: -0.7,
//   },
//   condition: { fontSize: 12, fontWeight: "600", color: "#54585A" },
//   weatherLoading: { paddingVertical: 12 },
//   metricsColumn: {
//     flexGrow: 1,
//     flexShrink: 1,
//     flexBasis: 118,
//     minWidth: 0,
//     gap: 5,
//   },
//   metric: { flexDirection: "row", alignItems: "center", gap: 5 },
//   metricText: { color: "#54585A", fontSize: 12, flexShrink: 1 },
//   metricValue: { fontWeight: "700", color: "#000000" },
//   weatherTip: {
//     marginTop: 2,
//     borderRadius: 8,
//     padding: 7,
//     flexDirection: "row",
//     alignItems: "center",
//     gap: 6,
//   },
//   tipText: { flex: 1, color: "#252525", fontSize: 12 },
//   source: { color: "#54585A", fontSize: 11, marginTop: 5 },

//   // ==========================================
//   // ACTION LINKS
//   // ==========================================

//   viewAll: {
//     flexDirection: "row",
//     alignItems: "center",
//     gap: 3,
//     minHeight: 44,
//     paddingVertical: 5,
//   },
//   linkText: { fontSize: 13, fontWeight: "700", flexShrink: 1 },
//   retryButton: {
//     minHeight: 44,
//     alignSelf: "flex-start",
//     justifyContent: "center",
//   },

//   // ==========================================
//   // UPCOMING COMMUTES LIST
//   // ==========================================

//   listCard: {
//     backgroundColor: "white",
//     borderRadius: 16,
//     paddingHorizontal: 13,
//     borderWidth: StyleSheet.hairlineWidth,
//     borderColor: "#E0E0E0",
//   },

//   listLoading: {
//     paddingVertical: 20,
//   },

//   commuteRow: {
//     flexDirection: "row",
//     alignItems: "center",
//     gap: 9,
//     paddingVertical: 13,
//   },

//   commuteDivider: {
//     borderTopWidth: StyleSheet.hairlineWidth,
//     borderColor: "#D8D8D8",
//   },

//   commuteIcon: {
//     width: 38,
//     height: 38,
//     borderRadius: 11,
//     alignItems: "center",
//     justifyContent: "center",
//   },

//   commuteDetails: {
//     flex: 1,
//   },

//   commuteName: {
//     fontSize: 15,
//     fontWeight: "700",
//     color: "#000000",
//   },

//   routeText: {
//     fontSize: 13,
//     color: "#54585A",
//     marginTop: 3,
//   },

//   commuteTime: {
//     fontSize: 16,
//     fontWeight: "700",
//     fontVariant: ["tabular-nums"],
//   },

//   // ==========================================
//   // QUICK NAVIGATION SHORTCUTS
//   // ==========================================

//   quickActions: {
//     flexDirection: "row",
//     flexWrap: "wrap",
//     gap: 10,
//   },

//   quickAction: {
//     flexGrow: 1,
//     flexShrink: 1,
//     flexBasis: 140,
//     backgroundColor: "white",
//     borderRadius: 16,
//     padding: 12,
//     minHeight: 60,
//     flexDirection: "row",
//     alignItems: "center",
//     gap: 8,
//     borderWidth: StyleSheet.hairlineWidth,
//     borderColor: "#E0E0E0",
//   },

//   quickIcon: {
//     width: 34,
//     height: 34,
//     borderRadius: 10,
//     alignItems: "center",
//     justifyContent: "center",
//   },

//   quickTitle: {
//     flex: 1,
//     fontSize: 13,
//     fontWeight: "700",
//     color: "#000000",
//   },

//   // ==========================================
//   // EMPTY AND ERROR STATES
//   // ==========================================

//   emptyText: {
//     color: "#54585A",
//     fontSize: 13,
//     paddingVertical: 10,
//   },

//   errorText: {
//     color: "#A6192E",
//     fontSize: 13,
//   },
// });

// Bigger UI here
const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#F2F2F2",
  },

  // ==========================================
  // HEADER
  // ==========================================

  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: "white",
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

  // ==========================================
  // MAIN DASHBOARD
  // ==========================================

  dashboard: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 28,
    gap: 12,
  },

  // ==========================================
  // NEXT COMMUTE CARD
  // ==========================================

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
    color: "white",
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
    color: "white",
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
    color: "white",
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
    color: "white",
    fontSize: 18,
    fontWeight: "700",
  },

  heroRouteText: {
    color: "white",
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
    color: "white",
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
    color: "white",
    fontWeight: "700",
    fontSize: 14,
    textDecorationLine: "underline",
  },

  // ==========================================
  // GENERAL CARD AND SECTION STYLES
  // ==========================================

  card: {
    backgroundColor: "white",
    borderRadius: 18,
    padding: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#E0E0E0",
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
    color: "#000000",
    flexShrink: 1,
  },

  smallText: {
    fontSize: 12,
    color: "#54585A",
    marginTop: 2,
  },

  // ==========================================
  // LIVE TRANSIT CARD
  // ==========================================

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
    color: "#000000",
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
    color: "#54585A",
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

  // ==========================================
  // CURRENT WEATHER CARD
  // ==========================================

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

  // Wrap instead of clipping on smaller screens.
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
    color: "#000000",
    letterSpacing: -0.7,
  },

  condition: {
    fontSize: 13,
    fontWeight: "600",
    color: "#54585A",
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
    color: "#54585A",
    fontSize: 13,
    flexShrink: 1,
  },

  metricValue: {
    fontWeight: "700",
    color: "#000000",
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
    color: "#252525",
    fontSize: 13,
  },

  source: {
    color: "#54585A",
    fontSize: 11,
    marginTop: 5,
  },

  // ==========================================
  // ACTION LINKS
  // ==========================================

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

  // ==========================================
  // UPCOMING COMMUTES LIST
  // ==========================================

  listCard: {
    backgroundColor: "white",
    borderRadius: 16,
    paddingHorizontal: 13,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#E0E0E0",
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
    borderColor: "#D8D8D8",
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
    color: "#000000",
  },

  routeText: {
    fontSize: 13,
    color: "#54585A",
    marginTop: 3,
  },

  commuteTime: {
    fontSize: 16,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },

  // ==========================================
  // EMPTY AND ERROR STATES
  // ==========================================

  emptyText: {
    color: "#54585A",
    fontSize: 13,
    paddingVertical: 10,
  },

  errorText: {
    color: "#A6192E",
    fontSize: 13,
  },
});
