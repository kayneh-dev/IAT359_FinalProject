export const defaultPreferences = {
  tempUnit: "C",
  windUnit: "km/h",
  timeFormat: "24h",
  // "Auto" = closest city to your location
  city: "Auto",
};

// weather api gives celsius
export function formatTemperature(celsius, unit) {
  if (celsius === undefined) {
    return "Unavailable";
  }

  let value = celsius;
  if (unit === "F") {
    value = celsius * 1.8 + 32;
  }

  return Math.round(value) + "°" + unit;
}

// weather api gives km/h
export function formatWind(kmh, unit) {
  if (kmh === undefined) {
    return "Unavailable";
  }

  let value = kmh;
  if (unit === "mph") {
    value = kmh * 0.62;
  }

  return Math.round(value) + " " + unit;
}

// commute times are saved like "17:30"
export function formatTime(time, timeFormat) {
  if (timeFormat === "24h" || time === undefined) {
    return time;
  }

  // "17:30" -> ["17", "30"]
  const parts = time.split(":");
  let hour = Number(parts[0]);
  const minute = parts[1];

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
