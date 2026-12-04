import { cities } from "./cities";

// settings used before the user changes anything
export const defaultPreferences = {
  tempUnit: "C",
  windUnit: "km/h",
  timeFormat: "24h",
  // "Auto" means use the device location
  city: "Auto",
  // the app's own switch, not the phone's low power mode
  powerSaving: false,
};

// check saved preferences, use the default for anything invalid
export function normalizePreferences(saved) {
  const result = {
    tempUnit: "C",
    windUnit: "km/h",
    timeFormat: "24h",
    powerSaving: false,
    city: "Auto",
  };

  if (!saved) {
    return result;
  }

  if (saved.tempUnit === "F") {
    result.tempUnit = "F";
  }
  if (saved.windUnit === "mph") {
    result.windUnit = "mph";
  }
  if (saved.timeFormat === "12h") {
    result.timeFormat = "12h";
  }
  if (saved.powerSaving === true) {
    result.powerSaving = true;
  }
  for (let i = 0; i < cities.length; i++) {
    if (cities[i].name === saved.city) {
      result.city = saved.city;
    }
  }

  return result;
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
  // accepts HH:mm, or HH:mm:ss
  if (
    typeof time !== "string" ||
    !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time)
  ) {
    return "Unavailable";
  }
  if (timeFormat !== "12h") {
    return time;
  }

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

// turn a timestamp into a time using the phone's timezone
export function formatTimestamp(timestamp, timeFormat, includeSeconds = false) {
  if (!Number.isFinite(timestamp)) {
    return "Unavailable";
  }
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) {
    return "Unavailable";
  }
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  const seconds = String(date.getSeconds()).padStart(2, "0");

  let time = hours + ":" + minutes;
  if (includeSeconds) {
    time = time + ":" + seconds;
  }
  return formatTime(time, timeFormat);
}
