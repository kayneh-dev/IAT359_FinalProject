import GtfsRealtimeBindings from "gtfs-realtime-bindings";
import { routeNames } from "./translinkRoutes";
import lookups from "./translinkLookups.json";

const { FeedMessage, TripDescriptor, TripUpdate } =
  GtfsRealtimeBindings.transit_realtime;
const tripStatus = TripDescriptor.ScheduleRelationship;
const stopStatus = TripUpdate.StopTimeUpdate.ScheduleRelationship;

// ==========================================
// FETCH AND DECODE TRANSLINK DATA
// ==========================================

export async function fetchTranslinkFeed(endpoint, signal) {
  const key = process.env.EXPO_PUBLIC_TRANSLINK_KEY?.trim();
  if (!key) {
    throw new Error("TransLink API key is missing.");
  }

  const url = "https://gtfsapi.translink.ca/v3/" + endpoint;
  const response = await fetch(url + "?apikey=" + encodeURIComponent(key), {
    signal,
  });

  // An HTTP error body is not a protobuf feed.
  if (!response.ok) {
    throw new Error("TransLink returned HTTP " + response.status);
  }

  const buffer = await response.arrayBuffer();
  return FeedMessage.decode(new Uint8Array(buffer));
}

// ==========================================
// PROCESS UPCOMING TRANSIT ESTIMATES
// ==========================================

// GTFS timestamps are Unix seconds, sometimes represented as Long objects.
function eventTime(event) {
  const seconds = Number(event?.time);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
}

// Some versions of the bindings may not define every relationship enum.
function matchesStatus(value, status) {
  return status != null && value === status;
}

function getUpcomingTimes(feed, stopId, now, preferredRoute, mode) {
  const results = [];
  const wantedStop = String(stopId ?? "").trim();
  const wantedRoute = String(preferredRoute ?? "")
    .trim()
    .toUpperCase();
  if (!wantedStop) return results;

  for (const { id, isDeleted, tripUpdate } of feed.entity ?? []) {
    const trip = tripUpdate?.trip;

    // Ignore deleted entities and cancelled trips.
    if (
      isDeleted ||
      !trip ||
      matchesStatus(trip.scheduleRelationship, tripStatus.CANCELED) ||
      matchesStatus(trip.scheduleRelationship, tripStatus.DELETED)
    ) {
      continue;
    }

    const [staticRoute, headsign] =
      lookups.labels[lookups.tripLabels[trip.tripId]] ?? [];
    const route =
      routeNames[trip.routeId] || staticRoute || trip.routeId || "Bus";

    // Filter the preferred route BEFORE limiting the number of results.
    if (wantedRoute && String(route).toUpperCase() !== wantedRoute) {
      continue;
    }

    for (const stop of tripUpdate.stopTimeUpdate ?? []) {
      const assignedStopId = stop.stopTimeProperties?.assignedStopId;
      const actualStopId = assignedStopId || stop.stopId;

      if (
        String(actualStopId ?? "") !== wantedStop ||
        matchesStatus(stop.scheduleRelationship, stopStatus.SKIPPED) ||
        matchesStatus(stop.scheduleRelationship, stopStatus.NO_DATA)
      ) {
        continue;
      }

      const arrivalTime = eventTime(stop.arrival);
      const departureTime = eventTime(stop.departure);

      // Map prioritizes arrivals; Home prioritizes departures.
      // If the preferred event is missing, label the other event accurately.
      const time =
        mode === "departure"
          ? (departureTime ?? arrivalTime)
          : (arrivalTime ?? departureTime);
      const kind =
        mode === "departure"
          ? departureTime !== null
            ? "departure"
            : "arrival"
          : arrivalTime !== null
            ? "arrival"
            : "departure";

      // Do not infer times from delay-only updates without static stop_times.
      if (time === null || time < now) continue;

      results.push({
        id: id + ":" + stop.stopSequence,
        route,
        destination:
          stop.stopTimeProperties?.stopHeadsign ||
          tripUpdate.tripProperties?.tripHeadsign ||
          headsign ||
          "",
        time,
        kind,
      });
    }
  }

  // Return the next five matching predictions in chronological order.
  return results.sort((a, b) => a.time - b.time).slice(0, 5);
}

// Preserve the original MapScreen function and arguments.
export function getUpcomingArrivals(
  feed,
  stopId,
  now = Date.now(),
  preferredRoute = "",
) {
  return getUpcomingTimes(feed, stopId, now, preferredRoute, "arrival");
}

// HomeScreen uses actual departure times when the feed provides them.
export function getUpcomingDepartures(
  feed,
  stopId,
  now = Date.now(),
  preferredRoute = "",
) {
  return getUpcomingTimes(feed, stopId, now, preferredRoute, "departure");
}
