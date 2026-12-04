import { Linking } from "react-native";
import { validCoordinates } from "../../coordinates";

// spell out sfu and ubc before searching
export function prepareSearchQuery(query) {
  return query
    .trim()
    .replace(/\bSFU\b/gi, "Simon Fraser University")
    .replace(/\bUBC\b/gi, "University of British Columbia");
}

// join the parts, skipping empty and repeated ones
export function joinParts(parts, separator) {
  const list = [];
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] && !list.includes(parts[i])) {
      list.push(parts[i]);
    }
  }
  return list.join(separator);
}

// turn a photon result into an address
export function formatPhotonAddress(properties) {
  const street = joinParts([properties.housenumber, properties.street], " ");
  const city =
    properties.city ||
    properties.town ||
    properties.village ||
    properties.county;

  return joinParts(
    [
      properties.name,
      street,
      properties.district,
      city,
      properties.state,
      properties.postcode,
      properties.country,
    ],
    ", ",
  );
}

// turn the phone's address result into one line of text
export function formatDeviceAddress(match) {
  if (match.formattedAddress) {
    return match.formattedAddress;
  }

  const street = joinParts([match.streetNumber, match.street], " ");
  return joinParts(
    [street, match.city, match.region, match.postalCode, match.country],
    ", ",
  );
}

// search for places using the photon api
export async function findPhotonLocations(query) {
  const searchQuery = prepareSearchQuery(query);
  if (!searchQuery) {
    return [];
  }

  // only search around metro vancouver
  const boundingBox = "-123.4,49.0,-122.35,49.55";
  const url =
    "https://photon.komoot.io/api/?q=" +
    encodeURIComponent(searchQuery) +
    "&limit=5&lang=en&lat=49.25&lon=-123.0&bbox=" +
    encodeURIComponent(boundingBox);

  // give up after 15 seconds
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error("Location server returned " + response.status);
    }
    const data = await response.json();
    const results = [];
    let features = [];
    if (Array.isArray(data.features)) {
      features = data.features;
    }
    for (let i = 0; i < features.length; i++) {
      const feature = features[i];
      if (!feature.geometry || feature.geometry.type !== "Point") {
        continue;
      }
      const coordinates = feature.geometry.coordinates;
      if (!Array.isArray(coordinates)) {
        continue;
      }
      // longitude comes first in this data
      const longitude = coordinates[0];
      const latitude = coordinates[1];
      if (!validCoordinates(latitude, longitude)) {
        continue;
      }
      const address = formatPhotonAddress(feature.properties || {});
      if (address) {
        results.push({ latitude, longitude, address });
      }
    }
    return results;
  } finally {
    clearTimeout(timer);
  }
}

export function openLocationAttribution() {
  Linking.openURL("https://www.openstreetmap.org/copyright").catch(() => {});
}
