import { useCallback, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import * as Location from "expo-location";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { collection, getDocs } from "firebase/firestore";
import { db, firebase_auth } from "../firebaseConfig";
import { themes } from "../theme";
import { cities, findClosestCity } from "../cities";
import { formatTemperature, formatTime, formatWind } from "../units";

// ==========================================
// THEME COLOURS
// ==========================================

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

const WEATHER_URL =
  "https://api.open-meteo.com/v1/forecast" +
  "?current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m" +
  "&timezone=America%2FVancouver";

// Convert weather codes into readable labels and icons.
function getWeatherDisplay(code) {
  if (code === 0)
    return {
      label: "Clear sky",
      icon: "sunny-outline",
    };

  if (code === 1 || code === 2)
    return {
      label: "Partly cloudy",
      icon: "partly-sunny-outline",
    };

  if (code === 3)
    return {
      label: "Overcast",
      icon: "cloud-outline",
    };

  if (code === 45 || code === 48)
    return {
      label: "Foggy",
      icon: "reorder-three-outline",
    };

  if (code >= 51 && code <= 67)
    return {
      label: "Rain or drizzle",
      icon: "rainy-outline",
    };

  if (code >= 71 && code <= 77)
    return {
      label: "Snow",
      icon: "snow-outline",
    };

  if (code >= 80 && code <= 82)
    return {
      label: "Rain showers",
      icon: "rainy-outline",
    };

  if (code === 85 || code === 86)
    return {
      label: "Snow showers",
      icon: "snow-outline",
    };

  if (code >= 95)
    return {
      label: "Thunderstorm",
      icon: "thunderstorm-outline",
    };

  return {
    label: "Conditions unavailable",
    icon: "help-circle-outline",
  };
}

// Generate travel advice based on weather conditions.
function weatherAdvice(code) {
  if (code >= 51 && code <= 67) return "Consider bringing an umbrella.";

  if (code >= 80 && code <= 82)
    return "Rain showers are possible. Bring a jacket.";

  if ((code >= 71 && code <= 77) || code === 85 || code === 86)
    return "Allow extra time for winter weather.";

  if (code === 45 || code === 48) return "Be careful around traffic in fog.";

  return "Check the forecast before heading out.";
}

// ==========================================
// COMMUTE DATE AND TIME LOGIC
// ==========================================

// Find the next occurrence of a recurring commute.
function getNextDeparture(commute, now) {
  if (!Array.isArray(commute.days) || typeof commute.time !== "string")
    return null;

  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(commute.time);

  if (!match) return null;

  for (let offset = 0; offset <= 7; offset++) {
    const departure = new Date(now);

    departure.setDate(now.getDate() + offset);

    departure.setHours(Number(match[1]), Number(match[2]), 0, 0);

    if (
      commute.days.includes(departure.getDay()) &&
      departure.getTime() > now.getTime()
    ) {
      return departure;
    }
  }

  return null;
}

// Convert a date into Today, Tomorrow, or a readable date.
function dateLabel(date, now) {
  const sameDay = (a, b) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  if (sameDay(date, now)) return "Today";

  const tomorrow = new Date(now);

  tomorrow.setDate(now.getDate() + 1);

  if (sameDay(date, tomorrow)) return "Tomorrow";

  return date.toLocaleDateString("en-CA", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

// ==========================================
// HOME SCREEN
// ==========================================

async function getClosestCity() {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") {
      return "Vancouver";
    }

    const location = await Location.getCurrentPositionAsync({});
    const closest = findClosestCity(
      location.coords.latitude,
      location.coords.longitude,
    );
    return closest || "Vancouver";
  } catch (error) {
    console.log("Location failed:", error.message);
    return "Vancouver";
  }
}

export default function HomeScreen({ navigation, color, preferences }) {
  const user = firebase_auth.currentUser;
  const uid = user?.uid;

  const firstName = user?.displayName?.trim().split(" ")[0] || "there";

  // State management
  const [commutes, setCommutes] = useState([]);
  const [weather, setWeather] = useState(null);
  const [weatherCity, setWeatherCity] = useState("Local");

  const [loading, setLoading] = useState(true);
  const [weatherLoading, setWeatherLoading] = useState(true);

  const [error, setError] = useState("");
  const [weatherError, setWeatherError] = useState("");

  const [now, setNow] = useState(new Date());
  const [refreshNumber, setRefreshNumber] = useState(0);

  // Weather icon animation
  const [weatherIconOffset] = useState(() => new Animated.Value(0));

  const hasShownWeatherIcon = useRef(false);

  const showWeather = Boolean(weather && !weatherLoading && !weatherError);

  const weatherDisplay = getWeatherDisplay(weather?.weather_code);

  // ==========================================
  // RETRIEVE COMMUTES AND WEATHER
  // ==========================================

  // Reload data whenever the Home screen becomes active
  // or the user presses the refresh button.
  useFocusEffect(
    useCallback(() => {
      let active = true;

      setNow(new Date());

      // Retrieve saved commutes from Firestore.
      async function loadCommutes() {
        setLoading(true);
        setError("");

        if (!uid) {
          if (active) {
            setError("Please sign in to view your commutes.");
            setCommutes([]);
            setLoading(false);
          }

          return;
        }

        try {
          const snapshot = await getDocs(
            collection(db, "users", uid, "commutes"),
          );

          const list = snapshot.docs.map((item) => ({
            id: item.id,
            ...item.data(),
          }));

          if (active) setCommutes(list);
        } catch (err) {
          console.log("Home commutes failed:", err);

          if (active) setError("Could not load commutes: " + err.message);
        } finally {
          if (active) setLoading(false);
        }
      }

      // Retrieve weather information from Open-Meteo.
      async function loadWeather() {
        setWeatherLoading(true);
        setWeatherError("");

        try {
          // city picked in settings, or the closest one
          let cityName = preferences.city;
          if (cityName === "Auto") {
            cityName = await getClosestCity();
          }
          if (active) setWeatherCity(cityName);

          // coordinates of that city
          const city = cities.find((item) => item.name === cityName);
          const url =
            WEATHER_URL + "&latitude=" + city.lat + "&longitude=" + city.lng;

          const response = await fetch(url);

          if (!response.ok)
            throw new Error("Weather server returned " + response.status);

          const data = await response.json();

          if (!data.current) throw new Error("Weather data is missing");

          if (active) setWeather(data.current);
        } catch (err) {
          console.log("Weather request failed:", err);

          if (active) {
            setWeather(null);
            setWeatherError("Could not load weather. Check your connection.");
          }
        } finally {
          if (active) setWeatherLoading(false);
        }
      }

      loadCommutes();
      loadWeather();

      // Update the current time every minute.
      const timer = setInterval(() => setNow(new Date()), 60000);

      // Cleanup when leaving the Home screen.
      return () => {
        active = false;
        clearInterval(timer);
      };
    }, [uid, refreshNumber, preferences.city]),
  );

  // ==========================================
  // WEATHER ICON ANIMATION
  // ==========================================

  useFocusEffect(
    useCallback(() => {
      if (!showWeather || hasShownWeatherIcon.current) return;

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
        { iterations: 3 },
      );

      // Respect the user's reduced-motion preference.
      AccessibilityInfo.isReduceMotionEnabled()
        .then((reduceMotion) => {
          if (active && !reduceMotion) animation.start();
        })
        .catch(() => {});

      return () => {
        active = false;
        animation.stop();
        weatherIconOffset.setValue(0);
      };
    }, [showWeather, weatherIconOffset]),
  );

  // ==========================================
  // CALCULATE UPCOMING COMMUTES
  // ==========================================

  const upcoming = useMemo(() => {
    return commutes
      .map((commute) => ({
        ...commute,
        nextDeparture: getNextDeparture(commute, now),
      }))
      .filter((commute) => commute.nextDeparture !== null)
      .sort((a, b) => a.nextDeparture - b.nextDeparture);
  }, [commutes, now]);

  const next = upcoming[0];

  // Personalized greeting.
  const hour = now.getHours();

  const greeting =
    hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  // Retrieve the active theme.
  const palette = homePalettes[color] ?? homePalettes[themes.red];

  const { primary: accent, dark, tint } = palette;

  // Exclude the next commute because it already has a card.
  const moreCommutes = upcoming.slice(1, 4);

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
          accessibilityLabel="Refresh weather and commutes"
          onPress={() => setRefreshNumber((value) => value + 1)}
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
        {/* NEXT PLANNED COMMUTE */}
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
            <ActivityIndicator color="white" style={styles.heroLoading} />
          ) : error ? (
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
            <View style={styles.heroBody}>
              <Text style={styles.heroTime}>{formatTime(next.time, preferences.timeFormat)}</Text>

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

        {/* WEATHER CARD */}
        <View style={styles.card}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionHeading}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                {weatherCity} weather
              </Text>

              <Text style={styles.smallText}>Current conditions</Text>
            </View>
          </View>

          {weatherLoading ? (
            <ActivityIndicator color={accent} style={styles.weatherLoading} />
          ) : weatherError ? (
            <View style={styles.weatherLoading}>
              <Text style={styles.errorText}>{weatherError}</Text>

              <Pressable
                accessibilityRole="button"
                onPress={refresh}
                style={styles.retryButton}
              >
                <Text style={[styles.linkText, { color: dark }]}>
                  Try again
                </Text>
              </Pressable>
            </View>
          ) : weather ? (
            <>
              {/* Temperature and animated weather icon */}
              <View style={styles.weatherSummary}>
                <View style={styles.weatherDetails}>
                  <Text style={styles.temperature}>
                    {formatTemperature(weather.temperature_2m, preferences.tempUnit)}
                  </Text>

                  <Text style={styles.condition}>{weatherDisplay.label}</Text>
                </View>

                <View
                  style={[styles.weatherIconBubble, { backgroundColor: tint }]}
                >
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
                    <Ionicons
                      name={weatherDisplay.icon}
                      size={45}
                      color={accent}
                    />
                  </Animated.View>
                </View>
              </View>

              {/* Additional weather information */}
              <View style={styles.metricsRow}>
                <WeatherMetric
                  label="Feels like"
                  value={formatTemperature(weather.apparent_temperature, preferences.tempUnit)}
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

              {/* Weather-based travel advice */}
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
                  <Text style={[styles.tipLabel, { color: dark }]}>
                    Travel tip
                  </Text>

                  <Text style={styles.tipText}>
                    {weatherAdvice(weather.weather_code)}
                  </Text>
                </View>
              </View>
            </>
          ) : (
            <Text style={styles.emptyText}>Weather is unavailable.</Text>
          )}

          <Text style={styles.source}>Weather by Open-Meteo</Text>
        </View>

        {/* QUICK NAVIGATION BUTTONS */}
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

        {/* UPCOMING COMMUTES SECTION HEADER */}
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

        {/* UPCOMING COMMUTES LIST */}
        <View style={styles.listCard}>
          {loading ? (
            <ActivityIndicator color={accent} style={styles.listLoading} />
          ) : error ? (
            <Text style={styles.emptyText}>
              Saved commutes are unavailable.
            </Text>
          ) : moreCommutes.length === 0 ? (
            <Text style={styles.emptyText}>
              {next
                ? "No other upcoming commutes."
                : "Your regular commutes will appear here."}
            </Text>
          ) : (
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
  // WEATHER CARD
  // ==========================================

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

  metricsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },

  metric: {
    flexGrow: 1,
    flexBasis: 112,
    backgroundColor: "#F2F2F2",
    borderRadius: 11,
    padding: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },

  metricDetails: {
    flex: 1,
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
