# IAT359_FinalProject

commutecast app for 359

npm install then npx expo start
need firebase config in src/firebaseConfig.js first or it crashes

The Map tab uses a bundled TransLink GTFS stop list. To update it, download
[TransLink's static GTFS ZIP](https://gtfs-static.translink.ca/gtfs/google_transit.zip)
and run `python scripts/build-translink-lookups.py path/to/google_transit.zip`.
Commit the regenerated `src/translinkLookups.json` with the update.
