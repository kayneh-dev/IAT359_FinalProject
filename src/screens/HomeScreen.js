import { useCallback, useRef, useState } from "react";
import {AccessibilityInfo, ActivityIndicator, Animated, AppState, Pressable, ScrollView, StyleSheet, Text, View,} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { collection, getDocs } from "firebase/firestore";

import { db, firebase_auth } from "../firebaseConfig";
import { useAppTheme } from "../theme";
import * as Location from "expo-location";
import { cities, findClosestCity } from "../cities";
import {defaultPreferences, formatTemperature, formatWind, formatTime, formatTimestamp,} from "../units";
import * as Battery from "expo-battery";
import { getTranslinkStop } from "../translinkStops";
import {fetchTranslinkFeed, getUpcomingDepartures,} from "../translinkRealtime";

// one small weather measurement
function WeatherMetric({ label, value, icon, accent }) {
  const palette = useAppTheme();
  const styles = createStyles(palette);
  return (
    <View style={styles.metric}>
      <Ionicons name={icon} size={16} color={accent} />
      <Text style={styles.metricText}>
        {label} <Text style={styles.metricValue}>{value}</Text>
      </Text>
    </View>
  );
}

// weather api url, the coordinates get added later
const WEATHER_URL =
  "https://api.open-meteo.com/v1/forecast" +
  "?current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m" +
  "&timezone=America%2FVancouver";

// find which city to show weather for, vancouver is the fallback
async function resolveWeatherCity(preferredCity) {
  const fallback = cities.find((city) => city.name === "Vancouver");

  // user picked a city
  if (preferredCity !== "Auto") {
    const selected = cities.find((city) => city.name === preferredCity);

    if (selected) {
      return { city: selected, description: "" };
    }

    return {
      city: fallback,
      description: "Selected city unavailable · fallback",
    };
  }

  // auto mode uses gps
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();

    if (status !== "granted") {
      return {
        city: fallback,
        description: "Location denied · fallback",
      };
    }

    // get the current coordinates
    const position = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });

    const latitude = position.coords.latitude;
    const longitude = position.coords.longitude;

    if (!validCoordinates(latitude, longitude)) {
      throw new Error("Invalid location coordinates");
    }

    // turn the coordinates into a city name
    let cityName = "";

    try {
      const addresses = await Location.reverseGeocodeAsync({
        latitude,
        longitude,
      });

      if (addresses.length > 0 && addresses[0].city) {
        cityName = addresses[0].city.trim();
      }
    } catch (error) {
      // weather can still load if this fails
    }

    // use the nearest city as a backup name
    if (!cityName) {
      const nearestCity = findClosestCity(latitude, longitude);

      if (nearestCity) {
        cityName = "Near " + nearestCity;
      } else {
        cityName = "Current location";
      }
    }

    // send back the device coordinates
    return {
      city: {
        name: cityName,
        lat: latitude,
        lng: longitude,
      },
      description: "",
    };
  } catch (error) {
    return {
      city: fallback,
      description: "Location unavailable · fallback",
    };
  }
}

function getCurrentWeatherUrl(city) {
  return WEATHER_URL + "&latitude=" + city.lat + "&longitude=" + city.lng;
}

// check that the gps coordinates are valid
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

// turn a weather code into a label and icon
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

// give travel advice based on the weather
function weatherAdvice(weather) {
  const code = weather.weather_code;

  // cold means it feels like 5 degrees or lower
  const cold =
    Number.isFinite(weather.apparent_temperature) &&
    weather.apparent_temperature <= 5;

  // thunderstorms
  if (code >= 95) {
    return "Check weather alerts.";
  }

  // freezing rain or drizzle
  if ([56, 57, 66, 67].includes(code)) {
    return "Allow extra time for icy conditions.";
  }

  // snow
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return "Allow extra time for winter weather.";
  }

  // fog
  if (code === 45 || code === 48) {
    return "Take extra care in fog.";
  }

  // rain
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    if (cold) {
      return "Bring an umbrella and warm jacket.";
    }

    return "Bring an umbrella or rain jacket.";
  }

  // cold weather
  if (cold) {
    return "Wear a warm jacket.";
  }

  return "Check the weather before heading out.";
}

// find the next time a repeating commute happens
function getNextDeparture(commute, now) {
  // make sure the saved commute is valid
  if (!Array.isArray(commute.days) || typeof commute.time !== "string") {
    return null;
  }

  // time has to be in 24 hour HH:MM format
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(commute.time);

  if (!match) return null;

  // check today and the next seven days
  for (let offset = 0; offset <= 7; offset++) {
    const departure = new Date(now);

    departure.setDate(now.getDate() + offset);

    departure.setHours(Number(match[1]), Number(match[2]), 0, 0);

    // right weekday and not already passed
    if (
      commute.days.includes(departure.getDay()) &&
      departure.getTime() > now.getTime()
    ) {
      return departure;
    }
  }

  return null;
}

// show a date as today, tomorrow or a short date
function dateLabel(date, now) {
  if (date.toDateString() === now.toDateString()) {
    return "Today";
  }

  const tomorrow = new Date(now);

  tomorrow.setDate(now.getDate() + 1);

  if (date.toDateString() === tomorrow.toDateString()) {
    return "Tomorrow";
  }

  return date.toLocaleDateString("en-CA", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

// live buses from right now, not a schedule for later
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

  // watch the battery level and app state
  useFocusEffect(
    useCallback(() => {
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

  // load live bus times
  useFocusEffect(
    useCallback(() => {
      if (!stopId || invalidRoute || appState !== "active") return;

      let active = true;
      let timer;
      let requestTimeout;
      let controller;

      // show loading when the stop changes or on refresh
      setResult({ key: requestKey, status: "loading", arrivals: [] });

      async function refreshDepartures() {
        if (!active) return;
        controller = new AbortController();

        // give up after 15 seconds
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
          let feedSeconds = 0;
          if (feed.header) {
            feedSeconds = Number(feed.header.timestamp);
          }

          // don't use a feed older than 5 minutes
          if (
            Number.isFinite(feedSeconds) &&
            feedSeconds > 0 &&
            updatedAt - feedSeconds * 1000 > 5 * 60 * 1000
          ) {
            throw new Error("The TransLink feed is not current.");
          }

          // get the buses for this stop and route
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
        if (controller) {
          controller.abort();
        }
        clearTimeout(requestTimeout);
        clearTimeout(timer);
      };
    }, [
      stopId,
      preferredRoute,
      invalidRoute,
      requestKey,
      appState,
      palette.powerSaving,
    ]),
  );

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

// weather card using the user's units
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
  const palette = useAppTheme();
  const styles = createStyles(palette);
  const [weatherIconOffset] = useState(() => new Animated.Value(0));
  const hasShownWeatherIcon = useRef(false);
  const showWeather = Boolean(weather && !weatherLoading && !weatherError);
  const weatherDisplay = getWeatherDisplay(
    weather ? weather.weather_code : null,
  );

  useFocusEffect(
    useCallback(() => {
      // only animate the first time weather shows up
      if (palette.powerSaving || !showWeather || hasShownWeatherIcon.current) {
        return;
      }

      hasShownWeatherIcon.current = true;

      let active = true;

      // bounce the icon three times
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

      // skip if reduce motion is turned on
      AccessibilityInfo.isReduceMotionEnabled()
        .then((reduceMotion) => {
          if (active && !reduceMotion) {
            animation.start();
          }
        })
        .catch(() => {});

      // stop the animation when leaving the screen
      return () => {
        active = false;

        animation.stop();

        weatherIconOffset.setValue(0);
      };
    }, [showWeather, weatherIconOffset, palette.powerSaving]),
  );

  const hasLocationName = Boolean(locationName);
  const hasSubtitle = Boolean(subtitle);

  // pick what to show in the weather card
  let weatherContent;
  if (weatherLoading) {
    weatherContent = (
      <ActivityIndicator color={accent} style={styles.weatherLoading} />
    );
  } else if (weatherError) {
    weatherContent = (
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
    );
  } else if (weather) {
    // umbrella icon for rain, info icon for everything else
    let tipIcon = "information-circle-outline";
    if (weatherDisplay.icon === "rainy-outline") {
      tipIcon = "umbrella-outline";
    }

    weatherContent = (
      <>
        {/* temperature and measurements */}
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

        {/* travel tip */}
        <View style={[styles.weatherTip, { backgroundColor: tint }]}>
          <Ionicons name={tipIcon} size={16} color={dark} />

          <Text style={styles.tipText}>{weatherAdvice(weather)}</Text>
        </View>
      </>
    );
  } else {
    weatherContent = (
      <Text style={styles.emptyText}>Weather is unavailable.</Text>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.weatherHeader}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          Current weather
        </Text>
        {hasLocationName && (
          <View style={styles.weatherCity}>
            <Ionicons name="location-outline" size={15} color={dark} />
            <Text style={[styles.cityName, { color: dark }]}>
              {locationName}
            </Text>
          </View>
        )}
      </View>
      {/* message when we used a fallback city */}
      {hasSubtitle && <Text style={styles.smallText}>{subtitle}</Text>}

      {weatherContent}
    </View>
  );
}

// load the weather for the current city
function CurrentWeatherCard({
  preferences,
  refreshNumber,
  refresh,
  accent,
  dark,
  tint,
}) {
  const preferredCity = preferences.city;
  const requestKey = preferredCity + "|" + refreshNumber;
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

  // don't show the old city's weather while loading
  let current = null;
  if (result && result.key === requestKey) {
    current = result;
  }

  const isLoading = !current || current.status === "loading";

  let locationName = "";
  if (current && current.city) {
    locationName = current.city.name;
  } else if (preferredCity !== "Auto") {
    locationName = preferredCity;
  }

  let subtitle = "";
  if (current && current.description !== undefined) {
    subtitle = current.description;
  } else if (preferredCity === "Auto" && isLoading) {
    subtitle = "Finding nearest city…";
  }

  let weather = null;
  let weatherError = "";
  if (current) {
    weather = current.data;
    if (current.error) {
      weatherError = current.error;
    }
  }

  return (
    <WeatherCard
      locationName={locationName}
      subtitle={subtitle}
      weather={weather}
      weatherLoading={isLoading}
      weatherError={weatherError}
      preferences={preferences}
      accent={accent}
      dark={dark}
      tint={tint}
      refresh={refresh}
    />
  );
}

// home screen
export default function HomeScreen({
  navigation,
  preferences = defaultPreferences,
}) {
  const palette = useAppTheme();
  const styles = createStyles(palette);
  const insets = useSafeAreaInsets();
  const user = firebase_auth.currentUser;

  let uid = null;
  let firstName = "there";
  if (user) {
    uid = user.uid;
    if (user.displayName) {
      firstName = user.displayName.trim().split(" ")[0] || "there";
    }
  }

  // saved commutes from firestore
  const [commutes, setCommutes] = useState([]);

  const [loading, setLoading] = useState(true);

  const [error, setError] = useState("");

  // current date and time
  const [now, setNow] = useState(new Date());

  // changes when the user presses refresh
  const [refreshNumber, setRefreshNumber] = useState(0);

  // reload commutes when the screen opens or on refresh
  useFocusEffect(
    useCallback(() => {
      let active = true;

      setNow(new Date());

      async function loadCommutes() {
        setLoading(true);
        setError("");

        // make sure the user is signed in
        if (!uid) {
          if (active) {
            setError("Please sign in to view your commutes.");

            setCommutes([]);
            setLoading(false);
          }

          return;
        }

        try {
          // get the user's saved commutes
          const snapshot = await getDocs(
            collection(db, "users", uid, "commutes"),
          );

          // turn the documents into an array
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

      // weather loads separately
      loadCommutes();

      // update the time every minute
      const timer = setInterval(() => setNow(new Date()), 60000);

      // clean up when leaving the screen
      return () => {
        active = false;
        clearInterval(timer);
      };
    }, [uid, refreshNumber]),
  );

  // add the next departure time to each commute
  const upcoming = [];
  for (let i = 0; i < commutes.length; i++) {
    const nextDeparture = getNextDeparture(commutes[i], now);

    // skip commutes without a valid departure
    if (nextDeparture !== null) {
      upcoming.push({ ...commutes[i], nextDeparture: nextDeparture });
    }
  }

  // sort from earliest to latest
  upcoming.sort((a, b) => a.nextDeparture - b.nextDeparture);

  // the first one is the next commute
  const next = upcoming[0];

  // greeting based on the time of day
  const hour = now.getHours();

  let greeting = "Good evening";
  if (hour < 12) {
    greeting = "Good morning";
  } else if (hour < 17) {
    greeting = "Good afternoon";
  }

  const accent = palette.accent;
  const dark = palette.dark;
  const tint = palette.tint;

  // skip the first one since it has its own card
  const moreCommutes = upcoming.slice(1, 4);

  // reload commutes, weather and buses
  function refresh() {
    setRefreshNumber((value) => value + 1);
  }

  // pick what to show in the next commute card
  let heroContent;
  if (loading) {
    heroContent = (
      <ActivityIndicator
        color={palette.heroText}
        style={styles.heroLoading}
      />
    );
  } else if (error) {
    heroContent = (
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

          <Ionicons
            name="refresh-outline"
            size={17}
            color={palette.heroText}
          />
        </Pressable>
      </View>
    );
  } else if (next) {
    heroContent = (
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
    );
  } else {
    heroContent = (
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
            color={palette.heroText}
          />
        </Pressable>
      </View>
    );
  }

  // pick what to show in the upcoming list
  let emptyMessage = "Your regular commutes will appear here.";
  if (next) {
    emptyMessage = "No other upcoming commutes.";
  }

  let listContent;
  if (loading) {
    listContent = (
      <ActivityIndicator color={accent} style={styles.listLoading} />
    );
  } else if (error) {
    listContent = (
      <Text style={styles.emptyText}>
        Saved commutes are unavailable.
      </Text>
    );
  } else if (moreCommutes.length === 0) {
    listContent = (
      <Text style={styles.emptyText}>{emptyMessage}</Text>
    );
  } else {
    listContent = moreCommutes.map((commute, index) => (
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
    ));
  }

  return (
    <ScrollView style={styles.screen}>
      {/* header, padded below the status bar */}
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View style={styles.greeting}>
          <Text style={[styles.title, { color: accent }]}>
            {greeting}, {firstName}!
          </Text>
          {palette.powerSaving && (
            <Text style={[styles.smallText, { color: palette.dark }]}>
              Power saving mode
            </Text>
          )}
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

      {/* main content */}
      <View style={styles.dashboard}>
        {/* next planned commute */}
        <View style={[styles.heroCard, { backgroundColor: palette.hero }]}>
          <View style={styles.heroHeader}>
            <View style={styles.heroLabelRow}>
              <Ionicons
                name="calendar-outline"
                size={19}
                color={palette.heroLabel}
              />

              <Text accessibilityRole="header" style={styles.heroLabel}>
                Next planned commute
              </Text>
            </View>

            {!loading && !error && next && (
              <View
                style={[styles.dayChip, { backgroundColor: palette.heroChip }]}
              >
                <Text style={styles.dayChipText}>
                  {dateLabel(next.nextDeparture, now)}
                </Text>
              </View>
            )}
          </View>

          {heroContent}
        </View>

        {/* live buses for the next commute */}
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

        {/* current weather */}
        <CurrentWeatherCard
          preferences={preferences}
          refreshNumber={refreshNumber}
          refresh={refresh}
          accent={accent}
          dark={dark}
          tint={tint}
        />

        {/* upcoming commutes header */}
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

        {/* upcoming commutes list */}
        <View style={styles.listCard}>{listContent}</View>
      </View>
    </ScrollView>
  );
}

// styles use the theme colors
function createStyles(palette) {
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
