import GtfsRealtimeBindings from "gtfs-realtime-bindings";
import { routeNames } from "./translinkRoutes";
import lookups from "./translinkLookups.json";
import { fetchBytes } from "./requests";

const realtime = GtfsRealtimeBindings.transit_realtime;
const FeedMessage = realtime.FeedMessage;
const TripDescriptor = realtime.TripDescriptor;
const TripUpdate = realtime.TripUpdate;
const tripStatus = TripDescriptor.ScheduleRelationship;
const stopStatus = TripUpdate.StopTimeUpdate.ScheduleRelationship;

// fetch translink feed and decode
export async function fetchTranslinkFeed(endpoint) {
  let key = process.env.EXPO_PUBLIC_TRANSLINK_KEY;
  if (key) {
    key = key.trim();
  }
  if (!key) {
    throw new Error("TransLink API key is missing.");
  }

  const url = "https://gtfsapi.translink.ca/v3/" + endpoint;
  const buffer = await fetchBytes(url + "?apikey=" + encodeURIComponent(key));
  const feed = FeedMessage.decode(new Uint8Array(buffer));

  // don't use a feed older than 5 minutes
  if (feed.header) {
    const seconds = Number(feed.header.timestamp);
    if (seconds > 0 && Date.now() - seconds * 1000 > 5 * 60 * 1000) {
      throw new Error("TransLink feed is out of date.");
    }
  }

  return feed;
}

// turn a feed time (in seconds) into milliseconds
function eventTime(event) {
  if (!event) {
    return null;
  }
  const seconds = Number(event.time);
  if (Number.isFinite(seconds) && seconds > 0) {
    return seconds * 1000;
  }
  return null;
}

// some statuses might not exist in the library, so check first
function matchesStatus(value, status) {
  return status !== undefined && status !== null && value === status;
}

// get the next buses for a stop, mode is "arrival" or "departure"
function getUpcomingTimes(feed, stopId, now, preferredRoute, mode) {
  const results = [];
  const wantedStop = String(stopId || "").trim();
  const wantedRoute = String(preferredRoute || "")
    .trim()
    .toUpperCase();
  if (!wantedStop) {
    return results;
  }

  const entities = feed.entity || [];
  for (let i = 0; i < entities.length; i++) {
    const entity = entities[i];
    const tripUpdate = entity.tripUpdate;
    if (entity.isDeleted || !tripUpdate || !tripUpdate.trip) {
      continue;
    }

    // skip cancelled trips
    const trip = tripUpdate.trip;
    if (
      matchesStatus(trip.scheduleRelationship, tripStatus.CANCELED) ||
      matchesStatus(trip.scheduleRelationship, tripStatus.DELETED)
    ) {
      continue;
    }

    // route number and destination from the lookup file
    const label = lookups.labels[lookups.tripLabels[trip.tripId]];
    let staticRoute;
    let headsign;
    if (label) {
      staticRoute = label[0];
      headsign = label[1];
    }
    const route =
      routeNames[trip.routeId] || staticRoute || trip.routeId || "Bus";

    // filter by route before keeping only five
    if (wantedRoute && String(route).toUpperCase() !== wantedRoute) {
      continue;
    }

    const stops = tripUpdate.stopTimeUpdate || [];
    for (let j = 0; j < stops.length; j++) {
      const stop = stops[j];

      let actualStopId = stop.stopId;
      let stopHeadsign = "";
      if (stop.stopTimeProperties) {
        actualStopId =
          stop.stopTimeProperties.assignedStopId || actualStopId;
        stopHeadsign = stop.stopTimeProperties.stopHeadsign;
      }

      if (
        String(actualStopId || "") !== wantedStop ||
        matchesStatus(stop.scheduleRelationship, stopStatus.SKIPPED) ||
        matchesStatus(stop.scheduleRelationship, stopStatus.NO_DATA)
      ) {
        continue;
      }

      const arrivalTime = eventTime(stop.arrival);
      const departureTime = eventTime(stop.departure);

      // use the time we want, or the other one if it's missing
      let time = arrivalTime;
      let kind = "arrival";
      if (mode === "departure") {
        time = departureTime;
        kind = "departure";
        if (departureTime === null) {
          time = arrivalTime;
          kind = "arrival";
        }
      } else if (arrivalTime === null) {
        time = departureTime;
        kind = "departure";
      }

      // skip missing or past times
      if (time === null || time < now) {
        continue;
      }

      let tripHeadsign = "";
      if (tripUpdate.tripProperties) {
        tripHeadsign = tripUpdate.tripProperties.tripHeadsign;
      }

      results.push({
        id: entity.id + ":" + stop.stopSequence,
        route: route,
        destination: stopHeadsign || tripHeadsign || headsign || "",
        time: time,
        kind: kind,
      });
    }
  }

  // the next five, soonest first
  return results.sort((a, b) => a.time - b.time).slice(0, 5);
}

// used by the map screen
export function getUpcomingArrivals(
  feed,
  stopId,
  now = Date.now(),
  preferredRoute = "",
) {
  return getUpcomingTimes(feed, stopId, now, preferredRoute, "arrival");
}

// used by the home screen
export function getUpcomingDepartures(
  feed,
  stopId,
  now = Date.now(),
  preferredRoute = "",
) {
  return getUpcomingTimes(feed, stopId, now, preferredRoute, "departure");
}
