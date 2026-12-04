import * as Location from "expo-location";
import { cities, findClosestCity } from "../../cities";
import { validCoordinates } from "../../coordinates";

// weather api url, the coordinates get added later
export const WEATHER_URL =
  "https://api.open-meteo.com/v1/forecast" +
  "?current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m" +
  "&timezone=America%2FVancouver";

// find which city to show weather for, vancouver is the fallback
export async function resolveWeatherCity(preferredCity) {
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

export function getCurrentWeatherUrl(city) {
  return WEATHER_URL + "&latitude=" + city.lat + "&longitude=" + city.lng;
}

// turn a weather code into a label and icon
export function getWeatherDisplay(code) {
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
export function weatherAdvice(weather) {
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
