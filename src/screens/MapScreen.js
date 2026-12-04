import * as Location from "expo-location";
import * as Battery from "expo-battery";
import { useIsFocused } from "@react-navigation/native";
import { useEffect, useRef, useState } from "react";
import {ActivityIndicator, Alert, AppState, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,} from "react-native";
import MapView, { Marker } from "react-native-maps";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { firebase_auth } from "../firebaseConfig";
import { useAppTheme } from "../theme";
import { defaultPreferences, formatTimestamp } from "../units";
import { routeNames } from "../translinkRoutes";
import { fetchTranslinkFeed, getUpcomingArrivals } from "../translinkRealtime";
import { getNearbyTranslinkStops, getTranslinkStop } from "../translinkStops";
import { useSavedStops, saveFavourite, removeFavourite } from "../savedStops";

// default map area if gps is unavailable
const defaultRegion = {
  latitude: 49.2827,
  longitude: -123.1207,
  latitudeDelta: 0.04,
  longitudeDelta: 0.04,
};

// check that the coordinates are valid
function validCoordinates(lat, lng) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  );
}

// check if two stops are the same one
function isSameStop(first, second) {
  if (!first || !second) return false;
  // compare stop numbers first
  if (first.ref && second.ref) return String(first.ref) === String(second.ref);
  if (first.stopId && second.stopId) return first.stopId === second.stopId;
  return (
    validCoordinates(first.lat, first.lng) &&
    first.lat === second.lat &&
    first.lng === second.lng
  );
}

// don't use a feed older than 5 minutes
function isFeedOld(feed) {
  if (!feed.header) return false;
  const timestamp = Number(feed.header.timestamp);
  return (
    Number.isFinite(timestamp) &&
    timestamp > 0 &&
    Date.now() - timestamp * 1000 > 300000
  );
}

// name to show for a saved stop
function getSavedName(fav) {
  if (fav.customName) {
    return fav.customName;
  }
  if (fav.name) {
    return fav.name;
  }
  return "Saved stop";
}

// map screen
export default function MapScreen({ preferences = defaultPreferences }) {
  const palette = useAppTheme();
  const styles = createStyles(palette);
  const user = firebase_auth.currentUser;
  const uid = user ? user.uid : null;
  const accent = palette.accent;
  const dark = palette.dark;
  const tint = palette.tint;
  const isFocused = useIsFocused();

  // map and location
  const [currentLocation, setCurrentLocation] = useState(null);
  const [stops, setStops] = useState([]);
  const [selectedStop, setSelectedStop] = useState(null);
  const [region, setRegion] = useState(defaultRegion);
  const [locating, setLocating] = useState(true);
  const [locationError, setLocationError] = useState("");
  const locatingRef = useRef(false);
  const locationMounted = useRef(false);
  const [appState, setAppState] = useState(AppState.currentState || "active");

  // live bus data
  const [buses, setBuses] = useState([]);
  const [busError, setBusError] = useState(false);
  const [arrivalResult, setArrivalResult] = useState(null);
  const [clock, setClock] = useState(Date.now());
  const [batteryLevel, setBatteryLevel] = useState(1);
  const isBatteryLow = batteryLevel <= 0.2;
  const conservePower = palette.powerSaving || isBatteryLow;
  const activeScreen = isFocused && appState === "active";

  // saved stops, also used by the schedule screen
  const savedStops = useSavedStops(uid);
  const favourites = savedStops.items;
  const savedFavourite = favourites.find((fav) =>
    isSameStop(fav, selectedStop),
  );

  // live arrivals need the stop id, not the stop number
  let officialSelected = null;
  if (selectedStop) {
    officialSelected = getTranslinkStop(selectedStop.ref);
  }

  let stopId = null;
  if (officialSelected) {
    stopId = officialSelected.stopId;
  }

  let currentArrivals = null;
  if (arrivalResult && arrivalResult.stopId === stopId) {
    currentArrivals = arrivalResult;
  }

  // save and edit form
  const [formStop, setFormStop] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [customName, setCustomName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const writeLock = useRef(false);
  const busy = saving || deletingId !== null;

  // get the location and nearby stops
  async function updateLocation() {
    if (locatingRef.current) return;
    locatingRef.current = true;
    setLocating(true);
    setLocationError("");

    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        if (locationMounted.current) {
          setCurrentLocation(null);
          setStops([]);
          setBuses([]);
          setLocationError(
            "Location permission denied. You can still view saved stops.",
          );
        }
        return;
      }

      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const latitude = location.coords.latitude;
      const longitude = location.coords.longitude;
      if (!validCoordinates(latitude, longitude))
        throw new Error("Invalid coordinates.");
      if (!locationMounted.current) return;

      setCurrentLocation(location);
      setRegion({
        latitude,
        longitude,
        latitudeDelta: 0.01,
        longitudeDelta: 0.01,
      });
      setStops(getNearbyTranslinkStops(latitude, longitude));
    } catch (error) {
      if (locationMounted.current) {
        setCurrentLocation(null);
        setStops([]);
        setBuses([]);
        setLocationError(
          "Current location unavailable. Try refreshing your location.",
        );
      }
    } finally {
      locatingRef.current = false;
      if (locationMounted.current) setLocating(false);
    }
  }

  useEffect(() => {
    locationMounted.current = true;
    updateLocation();
    return () => {
      locationMounted.current = false;
    };
  }, []);

  // watch the battery level and app state
  useEffect(() => {
    let active = true;
    function updateBattery(level) {
      if (active && Number.isFinite(level) && level >= 0 && level <= 1) {
        setBatteryLevel(level);
      }
    }
    Battery.getBatteryLevelAsync()
      .then(updateBattery)
      .catch(() => {});
    const subscription = Battery.addBatteryLevelListener((event) => {
      updateBattery(event.batteryLevel);
    });
    const appSubscription = AppState.addEventListener("change", setAppState);
    return () => {
      active = false;
      subscription.remove();
      appSubscription.remove();
    };
  }, []);

  // update the countdown every 15 seconds
  useEffect(() => {
    if (!activeScreen || !stopId) return;
    setClock(Date.now());
    const timer = setInterval(() => setClock(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [activeScreen, stopId]);

  // load live bus positions
  const lat = currentLocation ? currentLocation.coords.latitude : null;
  const lng = currentLocation ? currentLocation.coords.longitude : null;

  useEffect(() => {
    setBuses([]);
    setBusError(false);
  }, [lat, lng, activeScreen]);

  useEffect(() => {
    if (!activeScreen || !validCoordinates(lat, lng)) return;

    let active = true;
    let timer;
    let timeout;
    let controller;

    async function loadBuses() {
      controller = new AbortController();
      // give up after 15 seconds
      timeout = setTimeout(() => controller.abort(), 15000);

      try {
        const feed = await fetchTranslinkFeed("gtfsposition", controller.signal);
        if (!active) return;
        if (controller.signal.aborted) throw new Error("Request timed out.");
        if (isFeedOld(feed)) throw new Error("TransLink feed is out of date.");

        const list = [];
        const entities = feed.entity || [];
        for (let i = 0; i < entities.length; i++) {
          const entity = entities[i];
          if (entity.isDeleted || !entity.vehicle || !entity.vehicle.position) {
            continue;
          }

          const position = entity.vehicle.position;
          if (!validCoordinates(position.latitude, position.longitude)) {
            continue;
          }

          // only keep buses near the user
          if (
            Math.abs(position.latitude - lat) < 0.01 &&
            Math.abs(position.longitude - lng) < 0.015
          ) {
            let routeId = "";
            if (entity.vehicle.trip) {
              routeId = entity.vehicle.trip.routeId;
            }

            let label = entity.id;
            if (entity.vehicle.vehicle && entity.vehicle.vehicle.label) {
              label = entity.vehicle.vehicle.label;
            }

            list.push({
              id: entity.id,
              label: label,
              route: routeNames[routeId] || routeId || "Bus",
              lat: position.latitude,
              lng: position.longitude,
            });
          }
        }
        setBuses(list);
        setBusError(false);
      } catch (error) {
        if (active) {
          console.log("Vehicle positions failed:", error.message);
          setBuses([]);
          setBusError(true);
        }
      } finally {
        clearTimeout(timeout);
        // wait for this one to finish before loading again
        if (active) {
          timer = setTimeout(loadBuses, conservePower ? 30000 : 10000);
        }
      }
    }

    loadBuses();

    // stop loading when leaving the screen
    return () => {
      active = false;
      if (controller) controller.abort();
      clearTimeout(timer);
      clearTimeout(timeout);
    };
  }, [activeScreen, lat, lng, conservePower]);

  // load live arrivals for the selected stop
  useEffect(() => {
    setArrivalResult(null);
  }, [stopId, activeScreen]);

  useEffect(() => {
    if (!activeScreen || !stopId) return;

    let active = true;
    let timer;
    let timeout;
    let controller;

    async function loadArrivals() {
      controller = new AbortController();
      // give up after 15 seconds
      timeout = setTimeout(() => controller.abort(), 15000);

      try {
        const feed = await fetchTranslinkFeed(
          "gtfsrealtime",
          controller.signal,
        );
        if (!active) return;
        if (controller.signal.aborted) throw new Error("Request timed out.");
        if (isFeedOld(feed)) throw new Error("TransLink feed is out of date.");

        const now = Date.now();
        setClock(now);
        setArrivalResult({
          stopId: stopId,
          now: now,
          arrivals: getUpcomingArrivals(feed, stopId, now),
        });
      } catch (error) {
        if (active) {
          console.log("Live arrivals failed:", error.message);
          setArrivalResult({ stopId: stopId, error: true });
        }
      } finally {
        clearTimeout(timeout);
        // wait for this one to finish before loading again
        if (active) {
          timer = setTimeout(loadArrivals, conservePower ? 60000 : 30000);
        }
      }
    }

    loadArrivals();

    // stop loading when the stop changes or leaving the screen
    return () => {
      active = false;
      if (controller) controller.abort();
      clearTimeout(timer);
      clearTimeout(timeout);
    };
  }, [activeScreen, stopId, conservePower]);

  // show a saved stop on the map
  function showFavourite(fav) {
    if (validCoordinates(fav.lat, fav.lng)) {
      setRegion({
        latitude: fav.lat,
        longitude: fav.lng,
        latitudeDelta: 0.005,
        longitudeDelta: 0.005,
      });
    }
    setSelectedStop(fav);
  }

  function openSaveForm(stop, favourite = null) {
    if (busy || !uid || writeLock.current) return;
    if (!favourite && (!stop || !getTranslinkStop(stop.ref))) {
      Alert.alert(
        "Stop unavailable",
        "This stop is not in the current TransLink lookup.",
      );
      return;
    }
    // keep a copy so tapping the map can't change the form
    setFormStop(stop);

    if (favourite) {
      setEditingId(favourite.id);
      setCustomName(favourite.customName || "");
      setDescription(favourite.description || "");
    } else {
      setEditingId(null);
      setCustomName("");
      setDescription("");
    }
  }

  function closeSaveForm() {
    if (writeLock.current) return;
    setFormStop(null);
    setEditingId(null);
    setCustomName("");
    setDescription("");
  }

  async function submitFavourite() {
    if (!formStop || !uid || busy || writeLock.current) return;
    writeLock.current = true;
    setSaving(true);

    try {
      // create or update the saved stop
      await saveFavourite(uid, formStop, customName, description, editingId);
      // firestore updates both screens, so just close the form
      setFormStop(null);
      setEditingId(null);
      setCustomName("");
      setDescription("");
    } catch (error) {
      console.log("Save stop failed:", error.code || error.message);
      Alert.alert(
        "Save failed",
        "Could not save the bus stop. Check your connection and Firestore permissions.",
      );
    } finally {
      writeLock.current = false;
      setSaving(false);
    }
  }

  function confirmDelete(fav) {
    if (busy || !uid || writeLock.current) return;
    Alert.alert(
      "Remove saved stop?",
      "Remove " +
        getSavedName(fav) +
        " from your favourites? Existing commutes will keep their boarding stop.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => deleteFavourite(fav.id),
        },
      ],
    );
  }

  async function deleteFavourite(id) {
    if (!uid || writeLock.current) return;
    writeLock.current = true;
    setDeletingId(id);
    try {
      // only removes the saved stop, not any commutes
      await removeFavourite(uid, id);
    } catch (error) {
      console.log("Delete stop failed:", error.code || error.message);
      Alert.alert("Remove failed", "Could not remove the saved stop.");
    } finally {
      writeLock.current = false;
      setDeletingId(null);
    }
  }

  // hide arrivals that already passed
  let visibleArrivals = [];
  let freshArrivals = false;
  if (currentArrivals && currentArrivals.arrivals) {
    visibleArrivals = currentArrivals.arrivals.filter(
      (arrival) => arrival.time >= clock,
    );
  }
  if (currentArrivals && currentArrivals.now) {
    freshArrivals = clock - currentArrivals.now <= 120000;
  }

  let officialName = "Bus stop";
  if (officialSelected && officialSelected.name) {
    officialName = officialSelected.name;
  } else if (selectedStop && selectedStop.name) {
    officialName = selectedStop.name;
  }

  // pick what to show for live arrivals
  let arrivalContent;
  if (!stopId) {
    arrivalContent = (
      <Text style={styles.smallText}>
        This stop could not be matched to the current TransLink lookup.
      </Text>
    );
  } else if (!currentArrivals) {
    arrivalContent = (
      <ActivityIndicator
        color={accent}
        accessibilityLabel="Loading live arrivals"
      />
    );
  } else if (currentArrivals.error || !freshArrivals) {
    arrivalContent = (
      <Text style={styles.smallText}>
        Live arrivals are unavailable right now.
      </Text>
    );
  } else if (visibleArrivals.length === 0) {
    arrivalContent = (
      <Text style={styles.smallText}>
        No live arrival estimates for this stop.
      </Text>
    );
  } else {
    arrivalContent = visibleArrivals.map((arrival) => {
      const minutes = Math.max(
        0,
        Math.ceil((arrival.time - clock) / 60000),
      );
      let minutesText = minutes + " min";
      if (minutes === 0) {
        minutesText = "Due";
      }

      let estimateText = "Arrival estimate";
      if (arrival.kind === "departure") {
        estimateText = "Departure estimate";
      }

      let destination = "Destination unavailable";
      if (arrival.destination) {
        destination = arrival.destination;
      }

      return (
        <View key={arrival.id} style={styles.arrivalRow}>
          <Text
            style={[
              styles.routeBadge,
              { backgroundColor: tint, color: dark },
            ]}
          >
            {arrival.route}
          </Text>
          <View style={styles.flex}>
            <Text style={styles.destination}>
              {destination}
            </Text>
            <Text style={styles.smallText}>
              {estimateText}
            </Text>
          </View>
          <Text style={[styles.buttonText, { color: dark }]}>
            {minutesText}
          </Text>
        </View>
      );
    });
  }

  // text for the remove button
  let removeButtonText = "Remove";
  if (savedFavourite && deletingId === savedFavourite.id) {
    removeButtonText = "Removing...";
  }

  // pick what to show under the arrivals
  let saveContent;
  if (savedStops.loading) {
    saveContent = (
      <ActivityIndicator
        color={accent}
        accessibilityLabel="Loading saved stops"
      />
    );
  } else if (savedStops.error) {
    saveContent = (
      <Pressable
        onPress={savedStops.retry}
        accessibilityRole="button"
        style={styles.textButton}
      >
        <Text style={[styles.linkText, { color: dark }]}>
          Saved stops unavailable · Retry
        </Text>
      </Pressable>
    );
  } else if (savedFavourite) {
    saveContent = (
      <>
        <View style={styles.savedStatus}>
          <Ionicons name="star" size={18} color={dark} />
          <Text style={[styles.linkText, { color: dark }]}>
            Saved to your stops
          </Text>
        </View>
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            style={[styles.actionButton, { backgroundColor: tint }]}
            onPress={() =>
              openSaveForm(savedFavourite, savedFavourite)
            }
          >
            <Ionicons name="create-outline" size={19} color={dark} />
            <Text style={[styles.linkText, { color: dark }]}>
              Edit
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            style={[styles.actionButton, styles.removeButton]}
            onPress={() => confirmDelete(savedFavourite)}
          >
            <Ionicons
              name="trash-outline"
              size={18}
              color={palette.danger}
            />
            <Text style={styles.removeText}>
              {removeButtonText}
            </Text>
          </Pressable>
        </View>
      </>
    );
  } else {
    saveContent = (
      <Pressable
        accessibilityRole="button"
        disabled={busy || !officialSelected || !uid}
        style={[
          styles.primaryButton,
          { backgroundColor: palette.primary },
          (busy || !officialSelected || !uid) && styles.dimmed,
        ]}
        onPress={() => openSaveForm(officialSelected)}
      >
        <Ionicons name="star-outline" size={20} color="white" />
        <Text style={styles.primaryText}>Save stop</Text>
      </Pressable>
    );
  }

  // pick what to show for saved stops
  let favouriteContent;
  if (savedStops.loading) {
    favouriteContent = (
      <ActivityIndicator
        color={accent}
        accessibilityLabel="Loading saved stops"
      />
    );
  } else if (savedStops.error) {
    favouriteContent = (
      <>
        <Text style={styles.smallText}>{savedStops.error}</Text>
        <Pressable
          onPress={savedStops.retry}
          accessibilityRole="button"
          style={styles.textButton}
        >
          <Text style={[styles.linkText, { color: dark }]}>
            Try again
          </Text>
        </Pressable>
      </>
    );
  } else if (favourites.length === 0) {
    favouriteContent = (
      <Text style={styles.emptyText}>
        Select a bus stop on the map or below to save it for later. Your
        saved stops also appear in Schedule.
      </Text>
    );
  } else {
    favouriteContent = favourites.map((fav) => {
      const savedName = getSavedName(fav);
      const hasCustomName = Boolean(fav.customName);
      const hasDescription = Boolean(fav.description);

      let routes = "Unavailable";
      if (fav.routes) {
        routes = fav.routes;
      }

      let deleteIcon = (
        <Ionicons name="trash-outline" size={20} color={palette.danger} />
      );
      if (deletingId === fav.id) {
        deleteIcon = <ActivityIndicator color={accent} />;
      }

      return (
        <View key={fav.id} style={styles.favouriteCard}>
          <Pressable
            accessibilityRole="button"
            onPress={() => showFavourite(fav)}
            style={styles.favouriteHeader}
          >
            <View style={[styles.stopIcon, { backgroundColor: tint }]}>
              <Ionicons name="star" size={20} color={accent} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.favouriteTitle}>{savedName}</Text>
              {hasCustomName && (
                <Text style={styles.smallText}>{fav.name}</Text>
              )}
              <Text style={styles.smallText}>
                Stop #{fav.ref} · Routes: {routes}
              </Text>
              {!fav.available && (
                <Text style={styles.removeText}>
                  No longer in the TransLink lookup
                </Text>
              )}
            </View>
            <Ionicons
              name="chevron-forward"
              size={17}
              color={palette.muted}
            />
          </Pressable>
          {hasDescription && (
            <Text style={styles.description}>{fav.description}</Text>
          )}
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              onPress={() => showFavourite(fav)}
              style={styles.textButton}
            >
              <Text style={[styles.linkText, { color: dark }]}>
                View arrivals
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={"Edit " + savedName}
              disabled={busy}
              onPress={() => openSaveForm(fav, fav)}
              style={styles.iconButton}
            >
              <Ionicons name="create-outline" size={21} color={dark} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={"Remove " + savedName}
              disabled={busy}
              onPress={() => confirmDelete(fav)}
              style={styles.iconButton}
            >
              {deleteIcon}
            </Pressable>
          </View>
        </View>
      );
    });
  }

  // routes for the selected stop
  let routesText = "Unavailable";
  if (officialSelected && officialSelected.routes) {
    routesText = officialSelected.routes;
  } else if (selectedStop && selectedStop.routes) {
    routesText = selectedStop.routes;
  }

  let stopNumberText = "Unavailable";
  if (selectedStop && selectedStop.ref) {
    stopNumberText = selectedStop.ref;
  }

  // check which extra details we have
  let hasSavedName = false;
  let hasSavedDescription = false;
  if (savedFavourite) {
    hasSavedName = Boolean(savedFavourite.customName);
    hasSavedDescription = Boolean(savedFavourite.description);
  }

  let showLastChecked = false;
  if (currentArrivals && currentArrivals.now && !currentArrivals.error) {
    showLastChecked = freshArrivals;
  }

  let refreshText = "Refresh nearby stops";
  if (locating) {
    refreshText = "Getting location...";
  }

  // selected stop details, or the stop lists
  let cardContent;
  if (selectedStop) {
    cardContent = (
      <>
        {/* selected stop details */}
        <View style={styles.detailsHeader}>
          <View style={styles.flex}>
            {hasSavedName && (
              <Text style={[styles.alias, { color: dark }]}>
                {savedFavourite.customName}
              </Text>
            )}
            <Text style={styles.stopName}>{officialName}</Text>
            <Text style={styles.smallText}>
              Stop #{stopNumberText}
            </Text>
            <Text style={styles.smallText}>
              Routes: {routesText}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close stop details"
            style={styles.iconButton}
            onPress={() => setSelectedStop(null)}
          >
            <Ionicons
              name="close-outline"
              size={25}
              color={palette.muted}
            />
          </Pressable>
        </View>

        <ScrollView
          key={stopId || selectedStop.ref || selectedStop.id}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {hasSavedDescription && (
            <Text style={styles.description}>
              {savedFavourite.description}
            </Text>
          )}
          <Text style={styles.heading}>Live arrivals</Text>
          {arrivalContent}
          {showLastChecked && (
              <Text style={styles.smallText}>
                Last checked:{" "}
                {formatTimestamp(
                  currentArrivals.now,
                  preferences.timeFormat,
                  true,
                )}
              </Text>
            )}

          {saveContent}
        </ScrollView>
      </>
    );
  } else {
    cardContent = (
      <ScrollView
        key="stops"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.sectionHeader}>
          <Text style={styles.heading}>My saved stops</Text>
          <Text style={styles.smallText}>{favourites.length} saved</Text>
        </View>
        {favouriteContent}

        <View style={styles.sectionHeader}>
          <Text style={styles.heading}>Nearby stops</Text>
          <Text style={styles.smallText}>Within 500 m</Text>
        </View>
        {currentLocation && stops.length === 0 && (
          <Text style={styles.emptyText}>
            No bus stops within 500 m of your location.
          </Text>
        )}
        {!currentLocation && !locating && (
          <Text style={styles.emptyText}>
            Allow location access or refresh GPS to find nearby stops.
          </Text>
        )}
        {stops.map((stop) => (
          <Pressable
            key={stop.ref}
            accessibilityRole="button"
            style={styles.nearbyRow}
            onPress={() => setSelectedStop(stop)}
          >
            <Ionicons name="bus-outline" size={21} color={accent} />
            <View style={styles.flex}>
              <Text style={styles.nearbyTitle}>{stop.name}</Text>
              <Text style={styles.smallText}>
                #{stop.ref} · {Math.round(stop.distance)} m · {stop.routes}
              </Text>
            </View>
            <Ionicons
              name="chevron-forward"
              size={16}
              color={palette.muted}
            />
          </Pressable>
        ))}
        <Pressable
          accessibilityRole="button"
          disabled={locating}
          style={styles.textButton}
          onPress={updateLocation}
        >
          <Text style={[styles.linkText, { color: dark }]}>
            {refreshText}
          </Text>
        </Pressable>
      </ScrollView>
    );
  }

  // message under the top panel
  let noticeText = "Live vehicle positions unavailable.";
  if (locationError) {
    noticeText = locationError;
  } else if (locating) {
    noticeText = "Getting current location...";
  }

  // text for the save button in the form
  let saveButtonText = "Save changes";
  if (saving) {
    saveButtonText = "Saving...";
  } else if (editingId === null) {
    saveButtonText = "Save stop";
  }

  // battery icon and text for the top panel
  let batteryIcon = "battery-full-outline";
  let batteryColor = accent;
  if (isBatteryLow) {
    batteryIcon = "battery-dead-outline";
    batteryColor = palette.danger;
  }

  let powerText = "Low battery";
  if (palette.powerSaving) {
    powerText = "Power saving mode";
  }

  // text shown in the save and edit form
  let formTitle = "Edit saved stop";
  if (editingId === null) {
    formTitle = "Save bus stop";
  }

  let formName = "Bus stop";
  let formRef = "";
  let formRoutes = "Unavailable";
  if (formStop) {
    formRef = formStop.ref;
    if (formStop.name) {
      formName = formStop.name;
    }
    if (formStop.routes) {
      formRoutes = formStop.routes;
    }
  }

  // saved stops get a gold pin, so leave them out here
  const regularStops = stops.filter(
    (stop) => !favourites.some((fav) => isSameStop(fav, stop)),
  );

  // ui
  return (
    <View style={styles.container}>
      {/* key remakes the map when the theme changes */}
      <MapView
        key={palette.powerSaving ? "dark-map" : "light-map"}
        userInterfaceStyle={palette.powerSaving ? "dark" : "light"}
        style={styles.map}
        region={region}
        onRegionChangeComplete={(nextRegion) => setRegion(nextRegion)}
        showsUserLocation={activeScreen && currentLocation !== null}
      >
        {currentLocation && (
          <Marker
            coordinate={{ latitude: lat, longitude: lng }}
            title="Your location"
          />
        )}

        {/* bus stop pins */}
        {regularStops.map((stop) => (
          <Marker
            key={stop.stopId}
            coordinate={{ latitude: stop.lat, longitude: stop.lng }}
            accessibilityLabel={stop.name}
            pinColor={accent}
            onPress={() => setSelectedStop(stop)}
          />
        ))}

        {/* gold pins for saved stops */}
        {favourites
          .filter((fav) => validCoordinates(fav.lat, fav.lng))
          .map((fav) => (
            <Marker
              key={fav.id}
              coordinate={{ latitude: fav.lat, longitude: fav.lng }}
              accessibilityLabel={getSavedName(fav)}
              pinColor="gold"
              zIndex={1}
              onPress={() => showFavourite(fav)}
            />
          ))}

        {/* live bus markers */}
        {buses.map((bus) => (
          <Marker
            key={bus.id}
            coordinate={{ latitude: bus.lat, longitude: bus.lng }}
            title={"Route " + bus.route}
            description={"Bus " + bus.label}
          >
            <View style={styles.bus} collapsable={false}>
              <Text style={styles.busIcon}>🚌</Text>
              <Text style={styles.busText}>{bus.route}</Text>
            </View>
          </Marker>
        ))}
      </MapView>

      {/* battery and location status */}
      <View style={styles.topPanel}>
        <View style={styles.statusCard}>
          <Ionicons
            name={batteryIcon}
            size={20}
            color={batteryColor}
          />
          <View style={styles.flex}>
            <Text style={styles.batteryText}>
              Battery {Math.round(batteryLevel * 100)}%
            </Text>
            {conservePower && (
              <Text style={styles.smallText}>
                {powerText} · slower live updates
              </Text>
            )}
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh current location"
          disabled={locating}
          onPress={updateLocation}
          style={styles.locateButton}
        >
          {locating ? (
            <ActivityIndicator color={accent} />
          ) : (
            <Ionicons name="locate-outline" size={23} color={accent} />
          )}
        </Pressable>
      </View>
      {(locationError || busError || locating) && (
        <View style={styles.statusNotice}>
          <Text style={styles.smallText}>
            {noticeText}
          </Text>
          {locationError !== "" && (
            <Pressable
              onPress={updateLocation}
              disabled={locating}
              accessibilityRole="button"
            >
              <Text style={[styles.linkText, { color: dark }]}>Retry GPS</Text>
            </Pressable>
          )}
        </View>
      )}

      {/* bottom card */}
      <View style={[styles.card, selectedStop && styles.detailsCard]}>
        {cardContent}

        {/* translink requires this credit */}
        <Text style={styles.attribution}>
          Route and arrival data used in this product or service is provided by
          permission of TransLink. TransLink assumes no responsibility for the
          accuracy or currency of the Data used in this product or service.
        </Text>
      </View>

      {/* save and edit form */}
      <Modal
        visible={formStop !== null}
        transparent
        animationType={palette.powerSaving ? "none" : "fade"}
        onRequestClose={closeSaveForm}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.modalCard}>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.detailsHeader}>
                <Text style={styles.modalTitle}>
                  {formTitle}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close save form"
                  disabled={saving}
                  onPress={closeSaveForm}
                  style={styles.iconButton}
                >
                  <Ionicons
                    name="close-outline"
                    size={25}
                    color={palette.muted}
                  />
                </Pressable>
              </View>
              <View style={[styles.formStop, { backgroundColor: tint }]}>
                <Text style={styles.favouriteTitle}>
                  {formName}
                </Text>
                <Text style={styles.smallText}>
                  Stop #{formRef} · Routes: {formRoutes}
                </Text>
              </View>
              <Text style={styles.fieldLabel}>Custom name (optional)</Text>
              <TextInput
                accessibilityLabel="Custom stop name"
                style={styles.input}
                placeholder="e.g. School bus"
                placeholderTextColor={palette.placeholder}
                keyboardAppearance={palette.powerSaving ? "dark" : "light"}
                value={customName}
                onChangeText={setCustomName}
                maxLength={60}
                editable={!saving}
              />
              <Text style={styles.smallText}>
                Leave blank to use the official stop name.
              </Text>
              <Text style={styles.fieldLabel}>Description (optional)</Text>
              <TextInput
                accessibilityLabel="Stop description"
                style={[styles.input, styles.descriptionInput]}
                placeholder="e.g. My usual bus to SFU"
                placeholderTextColor={palette.placeholder}
                keyboardAppearance={palette.powerSaving ? "dark" : "light"}
                value={description}
                onChangeText={setDescription}
                maxLength={240}
                multiline
                editable={!saving}
              />
              <Text style={styles.smallText}>
                Your saved stops are available in Schedule when choosing a
                boarding stop.
              </Text>
              <Pressable
                accessibilityRole="button"
                disabled={saving}
                onPress={submitFavourite}
                style={[
                  styles.primaryButton,
                  { backgroundColor: palette.primary },
                  saving && styles.dimmed,
                ]}
              >
                {saving && <ActivityIndicator color="white" />}
                <Text style={styles.primaryText}>
                  {saveButtonText}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={saving}
                onPress={closeSaveForm}
                style={[styles.textButton, styles.cancelButton]}
              >
                <Text style={[styles.linkText, { color: dark }]}>Cancel</Text>
              </Pressable>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

// styles use the theme colors
function createStyles(palette) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: palette.background },
    map: { flex: 1 },
    flex: { flex: 1, minWidth: 0 },
    dimmed: { opacity: 0.55 },
    topPanel: {
      position: "absolute",
      top: 60,
      left: 16,
      right: 16,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    statusCard: {
      flex: 1,
      backgroundColor: palette.surface,
      borderRadius: 12,
      padding: 10,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.border,
    },
    batteryText: { fontSize: 13, color: palette.text, fontWeight: "700" },
    locateButton: {
      backgroundColor: palette.surface,
      borderRadius: 12,
      width: 46,
      height: 46,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.border,
    },
    statusNotice: {
      position: "absolute",
      top: 136,
      left: 16,
      right: 16,
      backgroundColor: palette.surface,
      padding: 10,
      borderRadius: 10,
      gap: 4,
    },

    // bottom card and stop details
    card: {
      position: "absolute",
      left: 16,
      right: 16,
      bottom: 16,
      height: "43%",
      backgroundColor: palette.surface,
      borderRadius: 20,
      padding: 14,
      elevation: 4,
      shadowColor: "#000",
      shadowOpacity: 0.15,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 3 },
    },
    detailsCard: { height: "52%" },
    detailsHeader: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
      marginBottom: 8,
    },
    sectionHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 6,
      marginTop: 4,
      marginBottom: 8,
    },
    heading: {
      fontSize: 16,
      fontWeight: "700",
      color: palette.text,
      marginVertical: 4,
    },
    stopName: { fontSize: 17, fontWeight: "700", color: palette.text },
    alias: { fontSize: 16, fontWeight: "700", marginBottom: 3 },
    smallText: { fontSize: 12, color: palette.muted, marginTop: 2 },
    emptyText: {
      fontSize: 13,
      color: palette.muted,
      lineHeight: 18,
      marginBottom: 8,
    },
    description: {
      color: palette.muted,
      fontSize: 13,
      lineHeight: 18,
      marginVertical: 5,
    },
    arrivalRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 9,
      paddingVertical: 11,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: palette.border,
    },
    routeBadge: {
      borderRadius: 8,
      paddingVertical: 5,
      paddingHorizontal: 9,
      fontWeight: "700",
      minWidth: 38,
      textAlign: "center",
    },
    destination: { color: palette.text, fontSize: 13, fontWeight: "600" },
    buttonText: {
      fontSize: 15,
      fontWeight: "700",
      fontVariant: ["tabular-nums"],
    },
    attribution: {
      color: palette.muted,
      fontSize: 10,
      lineHeight: 13,
      marginTop: 8,
    },

    // saved and nearby stops
    favouriteCard: {
      borderRadius: 12,
      backgroundColor: palette.surfaceAlt,
      padding: 10,
      marginBottom: 8,
    },
    favouriteHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
    favouriteTitle: { fontSize: 14, fontWeight: "700", color: palette.text },
    stopIcon: {
      width: 35,
      height: 35,
      borderRadius: 10,
      alignItems: "center",
      justifyContent: "center",
    },
    nearbyRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: palette.border,
    },
    nearbyTitle: { fontSize: 13, fontWeight: "600", color: palette.text },
    savedStatus: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 5,
      marginTop: 12,
    },
    actions: {
      flexDirection: "row",
      alignItems: "center",
      gap: 7,
      marginTop: 5,
    },
    actionButton: {
      flex: 1,
      minHeight: 44,
      borderRadius: 10,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 5,
    },
    removeButton: {
      borderWidth: 1,
      borderColor: palette.dangerBorder,
      backgroundColor: palette.surface,
    },
    removeText: { fontSize: 12, color: palette.danger, fontWeight: "600" },
    iconButton: {
      minWidth: 44,
      minHeight: 44,
      alignItems: "center",
      justifyContent: "center",
    },
    textButton: { flexGrow: 1, minHeight: 44, justifyContent: "center" },
    linkText: { fontSize: 13, fontWeight: "700" },
    primaryButton: {
      minHeight: 48,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
      flexDirection: "row",
      gap: 8,
      marginTop: 12,
      padding: 10,
    },
    primaryText: { color: palette.onPrimary, fontWeight: "700", fontSize: 14 },

    // save and edit form
    modalBackdrop: {
      flex: 1,
      backgroundColor: "#00000066",
      justifyContent: "center",
      padding: 20,
    },
    modalCard: {
      backgroundColor: palette.surface,
      borderRadius: 20,
      padding: 16,
      maxHeight: "90%",
    },
    modalTitle: {
      flex: 1,
      fontSize: 20,
      fontWeight: "700",
      color: palette.text,
      paddingTop: 8,
    },
    formStop: { padding: 10, borderRadius: 10, marginBottom: 6 },
    fieldLabel: {
      fontSize: 13,
      fontWeight: "600",
      color: palette.text,
      marginTop: 12,
      marginBottom: 5,
    },
    input: {
      minHeight: 46,
      backgroundColor: palette.surfaceAlt,
      color: palette.text,
      padding: 10,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 10,
      fontSize: 15,
    },
    descriptionInput: { minHeight: 80, textAlignVertical: "top" },
    cancelButton: { alignItems: "center" },

    // live bus marker
    bus: {
      alignItems: "center",
      backgroundColor: palette.surface,
      borderRadius: 3,
      paddingHorizontal: 1,
    },
    busIcon: { fontSize: 11, lineHeight: 13 },
    busText: {
      color: palette.text,
      fontSize: 7,
      fontWeight: "bold",
      lineHeight: 8,
    },
  });
}
