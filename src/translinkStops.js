import lookups from "./translinkLookups.json";

const radiansPerDegree = Math.PI / 180;
const earthRadiusMeters = 6371000;

// turn a row from the lookup file into a stop object
function readStop(ref, row) {
  return {
    ref: ref,
    stopId: row[0],
    name: row[1],
    lat: row[2],
    lng: row[3],
    routes: row[4],
  };
}

// find a stop by the number on the sign
export function getTranslinkStop(stopNumber) {
  const ref = String(stopNumber || "").trim();
  if (!Object.hasOwn(lookups.stops, ref)) {
    return null;
  }
  return readStop(ref, lookups.stops[ref]);
}

// find stops within 500 m, closest first
export function getNearbyTranslinkStops(latitude, longitude) {
  const nearby = [];
  const latitudeRadians = latitude * radiansPerDegree;
  const refs = Object.keys(lookups.stops);

  for (let i = 0; i < refs.length; i++) {
    const ref = refs[i];
    const row = lookups.stops[ref];

    // haversine formula for the distance between two points on earth
    const stopLatitude = row[2] * radiansPerDegree;
    const deltaLatitude = stopLatitude - latitudeRadians;
    const deltaLongitude = (row[3] - longitude) * radiansPerDegree;
    const sinLatitude = Math.sin(deltaLatitude / 2);
    const sinLongitude = Math.sin(deltaLongitude / 2);
    const haversine =
      sinLatitude * sinLatitude +
      Math.cos(latitudeRadians) *
        Math.cos(stopLatitude) *
        sinLongitude *
        sinLongitude;
    const distance =
      2 * earthRadiusMeters * Math.asin(Math.sqrt(Math.min(1, haversine)));

    if (distance <= 500) {
      const stop = readStop(ref, row);
      stop.distance = distance;
      nearby.push(stop);
    }
  }

  return nearby.sort((a, b) => a.distance - b.distance);
}
