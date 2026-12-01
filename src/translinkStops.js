import lookups from "./translinkLookups.json";

const radiansPerDegree = Math.PI / 180;
const earthRadiusMeters = 6371000;

function readStop(ref, row) {
  const [stopId, name, lat, lng, routes] = row;
  return { ref, stopId, name, lat, lng, routes };
}

export function getTranslinkStop(stopNumber) {
  const ref = String(stopNumber ?? "").trim();
  // Saved stops use the public stop number, while Trip Updates use the GTFS ID.
  return Object.hasOwn(lookups.stops, ref) ? readStop(ref, lookups.stops[ref]) : null;
}

export function getNearbyTranslinkStops(latitude, longitude) {
  const nearby = [];
  const latitudeRadians = latitude * radiansPerDegree;

  // Use great-circle distance so the 500 m radius works in every direction.
  for (const [ref, row] of Object.entries(lookups.stops)) {
    const stopLatitude = row[2] * radiansPerDegree;
    const deltaLatitude = stopLatitude - latitudeRadians;
    const deltaLongitude = (row[3] - longitude) * radiansPerDegree;
    const haversine = Math.sin(deltaLatitude / 2) ** 2 +
      Math.cos(latitudeRadians) * Math.cos(stopLatitude) * Math.sin(deltaLongitude / 2) ** 2;
    const distance = 2 * earthRadiusMeters * Math.asin(Math.sqrt(Math.min(1, haversine)));
    if (distance <= 500) {
      nearby.push({ ...readStop(ref, row), distance });
    }
  }

  return nearby.sort((a, b) => a.distance - b.distance);
}
