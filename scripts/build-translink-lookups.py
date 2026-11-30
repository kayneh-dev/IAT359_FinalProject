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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", help="Path to TransLink's google_transit.zip")
    args = parser.parse_args()

    with ZipFile(args.archive) as archive:
        feed = next(read_rows(archive, "feed_info.txt"))
        stop_ids = {
            stop["stop_code"]: stop["stop_id"]
            for stop in read_rows(archive, "stops.txt")
            if stop["stop_code"]
        }
        route_labels = {
            route["route_id"]: route_label(route)
            for route in read_rows(archive, "routes.txt")
        }

        # Trips with the same route and destination share one label pair.
        labels = {}
        trip_labels = {}
        for trip in read_rows(archive, "trips.txt"):
            route = route_labels[trip["route_id"]]
            headsign = trip["trip_headsign"]
            if headsign.startswith(route + " "):
                headsign = headsign[len(route) + 1:]
            label = (route, headsign)
            trip_labels[trip["trip_id"]] = labels.setdefault(label, len(labels))

    output = Path(__file__).resolve().parents[1] / "src" / "translinkLookups.json"
    data = {
        "feedVersion": feed["feed_version"],
        "stopIds": stop_ids,
        "tripLabels": trip_labels,
        "labels": list(labels),
    }
    output.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
