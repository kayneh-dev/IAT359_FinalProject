// metro vancouver cities and their coordinates
export const cities = [
  { name: "Burnaby", lat: 49.26636, lng: -122.95263 },
  { name: "Coquitlam", lat: 49.2846, lng: -122.78217 },
  { name: "Delta", lat: 49.08917, lng: -123.05322 },
  { name: "Langley", lat: 49.10107, lng: -122.65883 },
  { name: "Lions Bay", lat: 49.45218, lng: -123.2376 },
  { name: "Maple Ridge", lat: 49.21939, lng: -122.60193 },
  { name: "New Westminster", lat: 49.20678, lng: -122.91092 },
  { name: "North Vancouver", lat: 49.31636, lng: -123.06934 },
  { name: "Pitt Meadows", lat: 49.22119, lng: -122.68965 },
  { name: "Port Coquitlam", lat: 49.26637, lng: -122.76932 },
  { name: "Port Moody", lat: 49.28124, lng: -122.82457 },
  { name: "Richmond", lat: 49.17003, lng: -123.13683 },
  { name: "Surrey", lat: 49.10635, lng: -122.82509 },
  { name: "Tsawwassen", lat: 49.01667, lng: -123.08333 },
  { name: "UBC", lat: 49.26418, lng: -123.239 },
  { name: "Vancouver", lat: 49.24966, lng: -123.11934 },
  { name: "West Vancouver", lat: 49.3286, lng: -123.16019 },
  { name: "White Rock", lat: 49.02049, lng: -122.79507 },
];

// get the closest city name, or null if none are nearby
export function findClosestCity(lat, lng) {
  let closestName = null;
  // ignore cities more than about 50 km away
  let closestDistance = 0.45;

  for (let i = 0; i < cities.length; i++) {
    const city = cities[i];
    const latDifference = city.lat - lat;
    // longitude degrees are shorter than latitude degrees here
    const lngDifference = (city.lng - lng) * 0.65;
    const distance = Math.sqrt(
      latDifference * latDifference + lngDifference * lngDifference,
    );

    if (distance < closestDistance) {
      closestName = city.name;
      closestDistance = distance;
    }
  }

  return closestName;
}
