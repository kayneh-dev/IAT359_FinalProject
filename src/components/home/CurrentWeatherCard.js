import { useState, useCallback } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { resolveWeatherCity, getCurrentWeatherUrl } from "./weatherHelpers";
import WeatherCard from "./WeatherCard";

// load the weather for the current city
export default function CurrentWeatherCard({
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
          if (!active) {
            return;
          }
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
          if (!response.ok) {
            throw new Error("Weather server returned " + response.status);
          }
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
