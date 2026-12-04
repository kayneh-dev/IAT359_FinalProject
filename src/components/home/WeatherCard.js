import { useState, useRef, useEffect } from "react";
import {
  Animated,
  AccessibilityInfo,
  ActivityIndicator,
  View,
  Text,
  Pressable,
} from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useAppTheme } from "../../theme";
import createStyles from "../../styles/homeStyles";
import { getWeatherDisplay, weatherAdvice } from "./weatherHelpers";
import { formatTemperature, formatWind } from "../../units";
import WeatherMetric from "./WeatherMetric";

// weather card using the user's units
export default function WeatherCard({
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

  const isFocused = useIsFocused();

  // animate the icon while the screen is open
  useEffect(() => {
    if (!isFocused) {
      return;
    }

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
  }, [isFocused, showWeather, weatherIconOffset, palette.powerSaving]);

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
