import GtfsRealtimeBindings from "gtfs-realtime-bindings";
import { routeNames } from "./translinkRoutes";
import lookups from "./translinkLookups.json";

const { FeedMessage, TripDescriptor, TripUpdate } = GtfsRealtimeBindings.transit_realtime;
const tripStatus = TripDescriptor.ScheduleRelationship;
const stopStatus = TripUpdate.StopTimeUpdate.ScheduleRelationship;

export async function fetchTranslinkFeed(endpoint, signal) {
  const key = process.env.EXPO_PUBLIC_TRANSLINK_KEY?.trim();
  if (!key) {
    throw new Error("TransLink API key is missing.");
  }

  const url = "https://gtfsapi.translink.ca/v3/" + endpoint;
  const response = await fetch(url + "?apikey=" + encodeURIComponent(key), { signal });
  // An HTTP error body is not a protobuf feed.
  if (!response.ok) {
    throw new Error("TransLink returned HTTP " + response.status);
  }
  return FeedMessage.decode(new Uint8Array(await response.arrayBuffer()));
}

export function getTranslinkStopId(stopNumber) {
  const code = String(stopNumber ?? "").trim();
  return Object.hasOwn(lookups.stopIds, code) ? lookups.stopIds[code] : null;
}

export function getUpcomingArrivals(feed, stopId, now = Date.now()) {
  const arrivals = [];
  for (const { id, isDeleted, tripUpdate } of feed.entity) {
    const trip = tripUpdate?.trip;
    if (isDeleted || !trip || trip.scheduleRelationship === tripStatus.CANCELED ||
        trip.scheduleRelationship === tripStatus.DELETED) {
      continue;
    }

    const [route, headsign] = lookups.labels[lookups.tripLabels[trip.tripId]] ?? [];
    for (const stop of tripUpdate.stopTimeUpdate) {
      const assignedStopId = stop.stopTimeProperties?.assignedStopId;
      if ((assignedStopId || stop.stopId) !== stopId ||
          stop.scheduleRelationship === stopStatus.SKIPPED ||
          stop.scheduleRelationship === stopStatus.NO_DATA) {
        continue;
      }

      // Feed timestamps use Unix seconds. Some updates report only an arrival or departure.
      const time = (Number(stop.arrival?.time) || Number(stop.departure?.time)) * 1000;
      if (!Number.isFinite(time) || time < now) continue;

      arrivals.push({
        id: id + ":" + stop.stopSequence,
        route: route || routeNames[trip.routeId] || trip.routeId || "Bus",
        destination: stop.stopTimeProperties?.stopHeadsign ||
          tripUpdate.tripProperties?.tripHeadsign || headsign || "",
        time,
      });
    }
  }
  return arrivals.sort((a, b) => a.time - b.time).slice(0, 5);
}
