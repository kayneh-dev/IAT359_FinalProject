"""Build Map tab lookups from https://gtfs-static.translink.ca/gtfs/google_transit.zip."""

import argparse
import csv
import io
import json
from pathlib import Path
from zipfile import ZipFile


def read_rows(archive, name):
    with io.TextIOWrapper(archive.open(name), encoding="utf-8-sig", newline="") as source:
        yield from csv.DictReader(source)


def route_label(route):
    short_name = route["route_short_name"]
    if short_name.isdecimal():
        return str(int(short_name))
    return short_name or route["route_long_name"]


def bus_stop_routes(archive, bus_trip_routes):
    # stop_times.txt links each stop to the trips that serve it.
    routes_by_stop = {}
    for call in read_rows(archive, "stop_times.txt"):
        route = bus_trip_routes.get(call["trip_id"])
        if route and call["pickup_type"] != "1":
            routes_by_stop.setdefault(call["stop_id"], set()).add(route)
    return routes_by_stop


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", help="Path to TransLink's google_transit.zip")
    args = parser.parse_args()

    with ZipFile(args.archive) as archive:
        feed = next(read_rows(archive, "feed_info.txt"))
        routes = {
            route["route_id"]: route for route in read_rows(archive, "routes.txt")
        }

        # Trips with the same route and destination share one label pair.
        labels = {}
        trip_labels = {}
        bus_trip_routes = {}
        for trip in read_rows(archive, "trips.txt"):
            route_data = routes[trip["route_id"]]
            route = route_label(route_data)
            route_type = int(route_data["route_type"])
            # GTFS uses 3 for bus and 700–799 for extended bus types.
            if route_type == 3 or 700 <= route_type < 800:
                bus_trip_routes[trip["trip_id"]] = route
            headsign = trip["trip_headsign"]
            if headsign.startswith(route + " "):
                headsign = headsign[len(route) + 1:]
            label = (route, headsign)
            trip_labels[trip["trip_id"]] = labels.setdefault(label, len(labels))

        routes_by_stop = bus_stop_routes(archive, bus_trip_routes)
        stops = {}
        for stop in read_rows(archive, "stops.txt"):
            stop_id = stop["stop_id"]
            code = stop["stop_code"]
            if not code or stop_id not in routes_by_stop:
                continue
            stops[code] = [
                stop_id,
                stop["stop_name"],
                float(stop["stop_lat"]),
                float(stop["stop_lon"]),
                ", ".join(sorted(routes_by_stop[stop_id], key=lambda r: (not r.isdecimal(), r.zfill(5)))),
            ]

    output = Path(__file__).resolve().parents[1] / "src" / "translinkLookups.json"
    data = {
        "feedVersion": feed["feed_version"],
        "stops": stops,
        "tripLabels": trip_labels,
        "labels": list(labels),
    }
    output.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
