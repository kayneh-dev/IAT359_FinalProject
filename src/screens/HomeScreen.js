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

// Round weather values and handle missing data.
function formatWeatherValue(value, suffix) {
  return Number.isFinite(value)
    ? `${Math.round(value)}${suffix}`
    : "Unavailable";
}

// Display individual weather measurements.
function WeatherMetric({ label, value, icon, accent }) {
  return (
    <View style={styles.metric}>
      <Ionicons name={icon} size={19} color={accent} />

      <View style={styles.metricDetails}>
        <Text style={styles.metricLabel}>{label}</Text>

        <Text style={styles.metricValue}>{value}</Text>
      </View>
    </View>
  );
}

// Reusable navigation shortcut.
function QuickAction({ title, icon, onPress, accent, tint }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed }) => [styles.quickAction, pressed && styles.pressed]}
    >
      <View style={[styles.quickIcon, { backgroundColor: tint }]}>
        <Ionicons name={icon} size={21} color={accent} />
      </View>

      <Text style={styles.quickTitle}>{title}</Text>

      <Ionicons name="chevron-forward" size={16} color="#54585A" />
    </Pressable>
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
  if (preferredCity !== "Auto") {
    const selected = cities.find((city) => city.name === preferredCity);
    return selected
      ? { city: selected, description: "City selected in Settings" }
      : { city: fallback, description: "City unavailable; Vancouver fallback" };
  }

  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") {
      return {
        city: fallback,
        description: "Location permission denied; Vancouver fallback",
      };
    }
    const position = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    const { latitude, longitude } = position.coords;
    const name = validCoordinates(latitude, longitude)
      ? findClosestCity(latitude, longitude)
      : null;
    const closest = cities.find((city) => city.name === name);
    if (closest) return { city: closest, description: "Nearest city · Auto" };
    return {
      city: fallback,
      description: "No nearby city found; Vancouver fallback",
    };
  } catch {
    return {
      city: fallback,
      description: "Location unavailable; Vancouver fallback",
    };
  }
}

function getCurrentWeatherUrl(city) {
  return WEATHER_URL + "&latitude=" + city.lat + "&longitude=" + city.lng;
}

// ==========================================
// WEATHER FORECAST HELPER FUNCTIONS
// ==========================================

// Check whether the saved geographic coordinates are valid.
// Older commute documents may not contain coordinates.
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

// Open-Meteo provides forecasts in hourly intervals.
// Round the departure time to the nearest hour.
//
// For example:
// 08:15 becomes 08:00
// 08:30 becomes 09:00
// 08:45 becomes 09:00
//
// Convert the time into a Unix timestamp so that
// we can compare it with the API response.
function getForecastTimestamp(departure) {
  return Math.round(departure.getTime() / 3600000) * 3600;
}

// Create a weather API URL using the selected
// destination's latitude and longitude.
function getForecastUrl(latitude, longitude) {
  return (
    "https://api.open-meteo.com/v1/forecast" +
    "?latitude=" +
    latitude +
    "&longitude=" +
    longitude +
    "&hourly=temperature_2m,apparent_temperature,precipitation_probability,weather_code,wind_speed_10m" +
    "&timezone=GMT" +
    "&timeformat=unixtime" +
    "&forecast_days=9"
  );
}

// Retrieve the weather forecast for a specific hour.
//
// Open-Meteo returns hourly information in arrays.
// Each index corresponds to the same forecast time.
function readHourlyForecast(data, timestamp) {
  const hourly = data.hourly;

  // Check whether hourly forecast data exists.
  if (!Array.isArray(hourly?.time)) {
    throw new Error("Hourly forecast is missing");
  }

  // Find the index that matches the requested time.
  const index = hourly.time.indexOf(timestamp);

  if (index === -1) {
    throw new Error("Forecast for the requested time is unavailable");
  }

  // Retrieve each weather measurement using
  // the same index from the corresponding array.
  const weather = {
    temperature_2m: hourly.temperature_2m?.[index],

    apparent_temperature: hourly.apparent_temperature?.[index],

    precipitation_probability: hourly.precipitation_probability?.[index],

    weather_code: hourly.weather_code?.[index],

    wind_speed_10m: hourly.wind_speed_10m?.[index],
  };

  // Make sure the temperature is available.
  if (!Number.isFinite(weather.temperature_2m)) {
    throw new Error("Temperature forecast is unavailable");
  }

  return weather;
}

// Convert the forecast timestamp into readable text.
//
// Example:
// Tomorrow · 09:00 forecast
function forecastLabel(timestamp, now, timeFormat) {
  const date = new Date(timestamp * 1000);
  return (
    dateLabel(date, now) +
    " · " +
    formatTimestamp(date.getTime(), timeFormat) +
    " forecast"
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
    return "Check for weather alerts before heading out.";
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
    return "Be careful around traffic in fog.";
  }

  // Rain conditions or high precipitation probability
  if (
    (code >= 51 && code <= 67) ||
    (code >= 80 && code <= 82) ||
    (Number.isFinite(weather.precipitation_probability) &&
      weather.precipitation_probability >= 60)
  ) {
    return cold
      ? "Consider bringing an umbrella and a warm jacket."
      : "Consider bringing an umbrella or rain jacket.";
  }

  // Cold weather
  if (cold) {
    return "Consider wearing a warm jacket.";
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

  function openSchedule() {
    navigation.navigate("Schedule");
  }

  return (
    <View style={styles.card}>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionHeading}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            Upcoming bus departures
          </Text>
          {stop && (
            <>
              <Text style={[styles.destinationName, { color: dark }]}>
                {stop.name}
              </Text>
              <Text style={styles.smallText}>
                Stop #{stop.ref} ·{" "}
                {preferredRoute ? `Route ${preferredRoute}` : "All routes"}
              </Text>
            </>
          )}
        </View>
        <Ionicons name="bus-outline" size={23} color={accent} />
      </View>

      {/* A boarding stop is optional for existing and new commutes. */}
      {!stopId || invalidRoute ? (
        <>
          <Text style={styles.emptyText}>
            {invalidRoute
              ? "Your preferred route is no longer listed for this stop."
              : stopNumber
                ? "The saved stop is not in the current stop list."
                : "Link a boarding stop to this commute to see live transit estimates."}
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
          <Text style={styles.smallText}>
            Live estimates from now, not for your planned departure time.
          </Text>

          {isLoading ? (
            <ActivityIndicator color={accent} style={styles.weatherLoading} />
          ) : currentResult.status === "error" ? (
            <Text style={styles.emptyText}>
              Live transit estimates are unavailable. They will refresh
              automatically; you can also use the Home refresh button.
            </Text>
          ) : arrivals.length === 0 ? (
            <Text style={styles.emptyText}>
              No upcoming live estimates for this stop and route. This does not
              mean there is no scheduled service.
            </Text>
          ) : (
            <View style={styles.transitList}>
              {arrivals.map((arrival, index) => {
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
                      <Text style={styles.commuteName}>
                        {arrival.destination || "Destination unavailable"}
                      </Text>
                      <Text style={styles.smallText}>
                        {arrival.kind === "departure"
                          ? "Predicted departure"
                          : "Arrival estimate only"}
                      </Text>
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
            <Text style={styles.smallText}>
              Last refreshed:{" "}
              {formatTimestamp(currentResult.updatedAt, timeFormat)}
            </Text>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={openSchedule}
            style={styles.retryButton}
          >
            <Text style={[styles.linkText, { color: dark }]}>
              Change stop or route
            </Text>
          </Pressable>
        </>
      )}
      <Text style={styles.source}>
        Route and arrival data used in this product or service is provided by
        permission of TransLink. TransLink assumes no responsibility for the
        accuracy or currency of the Data used in this product or service.
      </Text>
    </View>
  );
}

// ==========================================
// SHARED WEATHER CARD
// ==========================================

// Both existing weather features now use the same visual components and
// unit preferences. Each card has its own loading, error and animation state.
function WeatherCard({
  title,
  locationName,
  subtitle,
  weather,
  weatherLoading,
  weatherError,
  isForecast = false,
  preferences,
  accent,
  dark,
  tint,
  refresh,
  children,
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
      <View style={styles.sectionHeader}>
        <View style={styles.sectionHeading}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            {title}
          </Text>
          {!!locationName && (
            <Text style={[styles.destinationName, { color: dark }]}>
              {locationName}
            </Text>
          )}
          <Text style={styles.smallText}>{subtitle}</Text>
        </View>
        <Ionicons
          name={isForecast ? "location-outline" : "locate-outline"}
          size={20}
          color={accent}
        />
      </View>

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
          {/* Temperature and weather icon */}

          <View style={styles.weatherSummary}>
            <View style={styles.weatherDetails}>
              <Text style={styles.temperature}>
                {formatTemperature(
                  weather.temperature_2m,
                  preferences.tempUnit,
                )}
              </Text>

              <Text style={styles.condition}>{weatherDisplay.label}</Text>
            </View>

            {/* Animated weather icon */}

            <View style={[styles.weatherIconBubble, { backgroundColor: tint }]}>
              <Animated.View
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{
                  transform: [
                    {
                      translateY: weatherIconOffset,
                    },
                  ],
                }}
              >
                <Ionicons name={weatherDisplay.icon} size={45} color={accent} />
              </Animated.View>
            </View>
          </View>

          {/* =================================
              ADDITIONAL WEATHER INFORMATION
          ================================= */}

          <View style={styles.metricsRow}>
            {/* Apparent temperature */}

            <WeatherMetric
              label="Feels like"
              value={formatTemperature(
                weather.apparent_temperature,
                preferences.tempUnit,
              )}
              icon="thermometer-outline"
              accent={accent}
            />

            {/* Precipitation probability is
                available in the hourly forecast */}

            {isForecast && (
              <WeatherMetric
                label="Precip. chance"
                value={formatWeatherValue(
                  weather.precipitation_probability,
                  "%",
                )}
                icon="water-outline"
                accent={accent}
              />
            )}

            {/* Wind speed */}

            <WeatherMetric
              label="Wind"
              value={formatWind(weather.wind_speed_10m, preferences.windUnit)}
              icon="speedometer-outline"
              accent={accent}
            />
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
              size={20}
              color={dark}
            />

            <View style={styles.tipDetails}>
              <Text style={[styles.tipLabel, { color: dark }]}>Travel tip</Text>

              <Text style={styles.tipText}>{weatherAdvice(weather)}</Text>
            </View>
          </View>
        </>
      ) : (
        /* Weather unavailable */

        <Text style={styles.emptyText}>Weather is unavailable.</Text>
      )}

      {children}
      <Text style={styles.source}>
        {isForecast ? "Forecast by Open-Meteo" : "Weather by Open-Meteo"}
      </Text>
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
  children,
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
              error:
                "Could not load current weather. Check your connection and try again.",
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
      title="Current weather"
      locationName={
        current?.city?.name || (preferredCity === "Auto" ? "" : preferredCity)
      }
      subtitle={
        "Current conditions · " +
        (current?.description ||
          (preferredCity === "Auto"
            ? "Finding nearest city"
            : "City selected in Settings"))
      }
      weather={current?.data}
      weatherLoading={!current || current.status === "loading"}
      weatherError={current?.error || ""}
      preferences={preferences}
      accent={accent}
      dark={dark}
      tint={tint}
      refresh={refresh}
    >
      {children}
    </WeatherCard>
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

  // Weather state
  //
  // Store the request key together with the result
  // to prevent old weather information from being
  // displayed for a newly selected destination.
  const [weatherResult, setWeatherResult] = useState({
    key: null,
    status: "loading",
    data: null,
    error: "",
  });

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

      // Retrieve commute data first.
      // Weather will be retrieved separately
      // after the next commute is determined.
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
  // RETRIEVE DESTINATION COORDINATES
  // ==========================================

  // Check whether the next commute contains
  // geographic coordinates saved by ScheduleScreen.
  const hasDestination =
    !loading &&
    !error &&
    !!next &&
    validCoordinates(next.destinationLatitude, next.destinationLongitude);

  // Retrieve the destination coordinates.
  const latitude = hasDestination ? next.destinationLatitude : null;

  const longitude = hasDestination ? next.destinationLongitude : null;

  // Find the nearest hourly forecast
  // to the planned departure time.
  const forecastTime = hasDestination
    ? getForecastTimestamp(next.nextDeparture)
    : null;

  // ==========================================
  // WEATHER REQUEST IDENTIFICATION
  // ==========================================

  // Create a unique key using the user,
  // destination coordinates, forecast time,
  // and manual refresh number.
  //
  // If any of these values change,
  // a new weather request will be made.
  const weatherKey = JSON.stringify([
    uid,
    latitude,
    longitude,
    forecastTime,
    refreshNumber,
  ]);

  // ==========================================
  // RETRIEVE DESTINATION WEATHER
  // ==========================================

  useFocusEffect(
    useCallback(() => {
      // Destination weather is independent of the city weather card.
      if (!hasDestination) return;

      let active = true;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);

      async function loadWeather() {
        // Start the weather loading state.
        setWeatherResult({
          key: weatherKey,
          status: "loading",
          data: null,
          error: "",
        });

        try {
          // Retrieve the forecast at the next commute's saved destination.
          const url = getForecastUrl(latitude, longitude);

          // ======================================
          // FETCH WEATHER DATA
          // ======================================

          // Send an HTTP request to Open-Meteo.
          const response = await fetch(url, { signal: controller.signal });

          // Check whether the request succeeded.
          if (!response.ok) {
            throw new Error("Weather server returned " + response.status);
          }

          // Convert the JSON response into
          // a JavaScript object.
          const data = await response.json();

          // ======================================
          // PROCESS WEATHER DATA
          // ======================================

          const result = readHourlyForecast(data, forecastTime);

          // Make sure the weather information exists.
          if (!result || !Number.isFinite(result.temperature_2m)) {
            throw new Error("Weather data is missing");
          }

          // ======================================
          // UPDATE WEATHER STATE
          // ======================================

          // Store the retrieved weather information.
          // React will re-render the weather card.
          if (active) {
            setWeatherResult({
              key: weatherKey,
              status: "ready",
              data: result,
              error: "",
            });
          }
        } catch (err) {
          if (active)
            console.log("Destination weather request failed:", err.message);

          if (active) {
            setWeatherResult({
              key: weatherKey,
              status: "error",
              data: null,

              error:
                "Could not load destination weather. Check your connection and try again.",
            });
          }
        } finally {
          clearTimeout(timeout);
        }
      }

      loadWeather();

      // Ignore an old response if the user
      // leaves Home or changes the commute.
      return () => {
        active = false;
        controller.abort();
        clearTimeout(timeout);
      };
    }, [hasDestination, weatherKey, latitude, longitude, forecastTime]),
  );

  // ==========================================
  // PREPARE WEATHER INFORMATION FOR THE UI
  // ==========================================

  // Only display information that belongs
  // to the current weather request.
  const weatherLoading =
    loading ||
    weatherResult.key !== weatherKey ||
    weatherResult.status === "loading";

  const weather = !weatherLoading ? weatherResult.data : null;

  const weatherError = !weatherLoading ? weatherResult.error : "";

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
      {/* ORIGINAL HOME HEADER */}
      <View style={styles.header}>
        <View style={styles.greeting}>
          <Text style={[styles.title, { color: accent }]}>
            {greeting}, {firstName}!
          </Text>

          <Text style={styles.subtitle}>Plan your day with CommuteCast.</Text>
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

            <View style={styles.heroBody}>
              <Text style={styles.heroTime}>
                {formatTime(next.time, preferences.timeFormat)}
              </Text>

              <Text style={styles.heroName}>{next.name}</Text>

              <View style={styles.heroRoute}>
                <Ionicons name="location-outline" size={18} color="white" />

                <Text style={styles.heroRouteText}>
                  {next.origin} → {next.destination}
                </Text>
              </View>

              <Text style={styles.heroCaption}>
                Your saved departure time · not a live arrival
              </Text>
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
            DESTINATION WEATHER CARD
        ===================================== */}

        {hasDestination && (
          <WeatherCard
            title="Destination weather"
            locationName={next.destination}
            subtitle={forecastLabel(forecastTime, now, preferences.timeFormat)}
            weather={weather}
            weatherLoading={weatherLoading}
            weatherError={weatherError}
            isForecast
            preferences={preferences}
            accent={accent}
            dark={dark}
            tint={tint}
            refresh={refresh}
          />
        )}

        {/* CURRENT CITY WEATHER: independent of the destination forecast. */}
        <CurrentWeatherCard
          preferences={preferences}
          refreshNumber={refreshNumber}
          refresh={refresh}
          accent={accent}
          dark={dark}
          tint={tint}
        >
          {!loading && !error && next && !hasDestination && (
            <Pressable
              accessibilityRole="button"
              onPress={() => navigation.navigate("Schedule")}
              style={styles.retryButton}
            >
              <Text style={[styles.linkText, { color: dark }]}>
                Link your destination in Schedule for a local forecast.
              </Text>
            </Pressable>
          )}
          {!loading && error && (
            <Text style={styles.smallText}>
              Commutes unavailable. Current city weather is independent.
            </Text>
          )}
        </CurrentWeatherCard>

        {/* =====================================
            QUICK NAVIGATION BUTTONS
        ===================================== */}

        <View style={styles.quickActions}>
          <QuickAction
            title="Nearby stops"
            icon="map-outline"
            accent={accent}
            tint={tint}
            onPress={() => navigation.navigate("Map")}
          />

          <QuickAction
            title="My schedule"
            icon="calendar-outline"
            accent={accent}
            tint={tint}
            onPress={() => navigation.navigate("Schedule")}
          />
        </View>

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

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#F2F2F2",
  },

  // ==========================================
  // ORIGINAL HEADER
  // ==========================================

  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingTop: 64,
    paddingHorizontal: 20,
    paddingBottom: 20,
    backgroundColor: "white",
  },

  greeting: {
    flex: 1,
  },

  title: {
    fontSize: 25,
    fontWeight: "bold",
  },

  subtitle: {
    color: "#54585A",
    marginTop: 5,
  },

  refreshButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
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
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 36,
    gap: 14,
  },

  // ==========================================
  // NEXT COMMUTE CARD
  // ==========================================

  heroCard: {
    borderRadius: 20,
    padding: 17,
  },

  heroHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },

  heroLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 1,
    gap: 7,
  },

  heroLabel: {
    color: "white",
    fontSize: 13,
    fontWeight: "700",
    flexShrink: 1,
  },

  dayChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
  },

  dayChipText: {
    color: "white",
    fontSize: 12,
    fontWeight: "600",
  },

  heroBody: {
    marginTop: 11,
    gap: 4,
  },

  heroLoading: {
    paddingVertical: 30,
  },

  heroTime: {
    color: "white",
    fontSize: 38,
    fontWeight: "700",
    letterSpacing: -1,
    fontVariant: ["tabular-nums"],
  },

  heroName: {
    color: "white",
    fontSize: 19,
    fontWeight: "700",
  },

  heroRoute: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },

  heroRouteText: {
    color: "white",
    fontSize: 14,
    flexShrink: 1,
  },

  heroCaption: {
    color: "white",
    fontSize: 12,
    marginTop: 5,
  },

  heroMessage: {
    color: "white",
    fontSize: 20,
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
    borderRadius: 20,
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
  },

  sectionTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: "#000000",
    letterSpacing: -0.3,
  },

  smallText: {
    fontSize: 12,
    color: "#54585A",
    marginTop: 3,
  },

  // ==========================================
  // LIVE TRANSIT CARD
  // ==========================================

  transitList: {
    marginTop: 8,
  },

  transitRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingVertical: 11,
  },

  transitRoute: {
    minWidth: 44,
    minHeight: 34,
    paddingHorizontal: 7,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },

  transitRouteText: {
    fontSize: 15,
    fontWeight: "700",
  },

  transitTime: {
    fontSize: 16,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },

  // ==========================================
  // DESTINATION WEATHER
  // ==========================================

  destinationName: {
    fontSize: 15,
    fontWeight: "700",
    marginTop: 4,
  },

  weatherSummary: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginVertical: 11,
  },

  weatherDetails: {
    flex: 1,
  },

  temperature: {
    fontSize: 35,
    fontWeight: "700",
    color: "#000000",
    letterSpacing: -1,
  },

  condition: {
    fontSize: 14,
    fontWeight: "600",
    color: "#54585A",
    marginTop: 1,
  },

  weatherIconBubble: {
    width: 66,
    height: 66,
    borderRadius: 33,
    alignItems: "center",
    justifyContent: "center",
  },

  weatherLoading: {
    paddingVertical: 20,
  },

  // ==========================================
  // WEATHER MEASUREMENTS
  // ==========================================

  metricsRow: {
    flexDirection: "row",
    gap: 6,
  },

  metric: {
    flex: 1,
    minWidth: 0,
    backgroundColor: "#F2F2F2",
    borderRadius: 11,
    padding: 9,
    gap: 5,
  },

  metricDetails: {
    minWidth: 0,
  },

  metricLabel: {
    color: "#54585A",
    fontSize: 11,
    marginBottom: 2,
  },

  metricValue: {
    fontSize: 14,
    fontWeight: "700",
    color: "#000000",
  },

  // ==========================================
  // WEATHER TRAVEL TIP
  // ==========================================

  weatherTip: {
    marginTop: 10,
    borderRadius: 11,
    padding: 10,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },

  tipDetails: {
    flex: 1,
  },

  tipLabel: {
    fontSize: 12,
    fontWeight: "700",
    marginBottom: 2,
  },

  tipText: {
    color: "#252525",
    fontSize: 13,
  },

  source: {
    color: "#54585A",
    fontSize: 11,
    marginTop: 9,
  },

  // ==========================================
  // QUICK NAVIGATION BUTTONS
  // ==========================================

  quickActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },

  quickAction: {
    flexGrow: 1,
    flexBasis: 140,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    borderRadius: 14,
    backgroundColor: "white",
    minHeight: 62,
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#E0E0E0",
  },

  quickIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },

  quickTitle: {
    flex: 1,
    color: "#000000",
    fontSize: 13,
    fontWeight: "700",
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
    paddingVertical: 17,
  },

  errorText: {
    color: "#A6192E",
    fontSize: 13,
  },
});
