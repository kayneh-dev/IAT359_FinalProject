import { cities } from "./cities";

export const defaultPreferences = {
  tempUnit: "C",
  windUnit: "km/h",
  timeFormat: "24h",
  // "Auto" = use the device location
  city: "Auto",
  // Manual app power saving; device Low Power Mode is detected separately.
  powerSaving: false,
};

// Validate preferences restored from AsyncStorage without changing their keys.
export function normalizePreferences(saved) {
  return {
    tempUnit: saved?.tempUnit === "F" ? "F" : "C",
    windUnit: saved?.windUnit === "mph" ? "mph" : "km/h",
    timeFormat: saved?.timeFormat === "12h" ? "12h" : "24h",
    powerSaving: saved?.powerSaving === true,
    city: cities.some((city) => city.name === saved?.city)
      ? saved.city
      : "Auto",
  };
}

// weather api gives celsius
export function formatTemperature(celsius, unit) {
  if (!Number.isFinite(celsius)) {
    return "Unavailable";
  }

  unit = unit === "F" ? "F" : "C";
  let value = celsius;
  if (unit === "F") {
    value = celsius * 1.8 + 32;
  }

  return Math.round(value) + "°" + unit;
}

// weather api gives km/h
export function formatWind(kmh, unit) {
  if (!Number.isFinite(kmh)) {
    return "Unavailable";
  }

  unit = unit === "mph" ? "mph" : "km/h";
  let value = kmh;
  if (unit === "mph") {
    value = kmh * 0.621371;
  }

  return Math.round(value) + " " + unit;
}

// commute times are saved like "17:30"
export function formatTime(time, timeFormat) {
  // Firestore stores HH:mm. Map refresh labels may also include seconds.
  if (
    typeof time !== "string" ||
    !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time)
  ) {
    return "Unavailable";
  }
  if (timeFormat !== "12h") return time;

  // "17:30" -> ["17", "30"]
  const parts = time.split(":");
  let hour = Number(parts[0]);
  const minute = parts.slice(1).join(":");

  let ending = "AM";
  if (hour >= 12) {
    ending = "PM";
  }

  // 13 -> 1, and 0 -> 12
  if (hour > 12) {
    hour = hour - 12;
  }
  if (hour === 0) {
    hour = 12;
  }

  return hour + ":" + minute + " " + ending;
}

// Format a millisecond timestamp using the device's local time.
// Stored commute times and transit timestamps stay unchanged.
export function formatTimestamp(timestamp, timeFormat, includeSeconds = false) {
  if (!Number.isFinite(timestamp)) return "Unavailable";
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return "Unavailable";
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  const seconds = String(date.getSeconds()).padStart(2, "0");
  return formatTime(
    hours + ":" + minutes + (includeSeconds ? ":" + seconds : ""),
    timeFormat,
  );
}
