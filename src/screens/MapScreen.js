import * as Location from "expo-location";
import * as Battery from "expo-battery";
import { useIsFocused } from "@react-navigation/native";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import MapView, { Marker } from "react-native-maps";
import { Ionicons } from "@react-native-vector-icons/ionicons";

import { firebase_auth } from "../firebaseConfig";
import { useThemedStyles } from "../theme";
import { defaultPreferences, formatTimestamp } from "../units";
import { routeNames } from "../translinkRoutes";
import { fetchTranslinkFeed, getUpcomingArrivals } from "../translinkRealtime";
import { getNearbyTranslinkStops, getTranslinkStop } from "../translinkStops";
import { useSavedStops, saveFavourite, removeFavourite } from "../savedStops";

// ==========================================
// THEME COLOURS AND HELPER FUNCTIONS
// ==========================================

// Default map area when the user's GPS is unavailable.
// This is a map centre, not the user's actual location.
const defaultRegion = {
  latitude: 49.2827,
  longitude: -123.1207,
  latitudeDelta: 0.04,
  longitudeDelta: 0.04,
};

function validCoordinates(lat, lng) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  );
}

function isSameStop(first, second) {
  if (!first || !second) return false;
  // Public stop numbers remain the main identifier when refreshing GTFS data.
  if (first.ref && second.ref) return String(first.ref) === String(second.ref);
  if (first.stopId && second.stopId) return first.stopId === second.stopId;
  return (
    validCoordinates(first.lat, first.lng) &&
    first.lat === second.lat &&
    first.lng === second.lng
  );
}

// ==========================================
// REUSABLE TRANSIT POLLING HOOK
// ==========================================

// Wait until a request finishes before starting the next one.
// This avoids overlapping downloads, and stops polling when the tab is inactive.
function useTransitPolling(enabled, endpoint, interval, onFeed, onError) {
  useEffect(() => {
    if (!enabled) return;

    let active = true;
    let timer;
    let timeout;
    let controller;

    async function refresh() {
      controller = new AbortController();
      // Prevent a stalled connection from blocking all future refreshes.
      timeout = setTimeout(() => controller.abort(), 15000);

      try {
        const feed = await fetchTranslinkFeed(endpoint, controller.signal);
        if (!active) return;
        if (controller.signal.aborted) throw new Error("Request timed out.");

        // A successful response may still contain an outdated feed.
        const timestamp = Number(feed.header?.timestamp);
        if (
          Number.isFinite(timestamp) &&
          timestamp > 0 &&
          Date.now() - timestamp * 1000 > 300000
        ) {
          throw new Error("TransLink feed is out of date.");
        }

        onFeed(feed);
      } catch (error) {
        if (active) onError(error);
      } finally {
        clearTimeout(timeout);
        if (active) timer = setTimeout(refresh, interval);
      }
    }

    refresh();

    return () => {
      active = false;
      controller?.abort();
      clearTimeout(timer);
      clearTimeout(timeout);
    };
  }, [enabled, endpoint, interval, onFeed, onError]);
}

// ==========================================
// MAP SCREEN
// ==========================================

export default function MapScreen({ color, preferences = defaultPreferences }) {
  const { palette, styles } = useThemedStyles(createStyles);
  const uid = firebase_auth.currentUser?.uid;
  const { accent, dark, tint } = palette;
  const isFocused = useIsFocused();

  // Map and native device state
  const [currentLocation, setCurrentLocation] = useState(null);
  const [stops, setStops] = useState([]);
  const [selectedStop, setSelectedStop] = useState(null);
  const [region, setRegion] = useState(defaultRegion);
  const [locating, setLocating] = useState(true);
  const [locationError, setLocationError] = useState("");
  const locatingRef = useRef(false);
  const locationMounted = useRef(false);
  const [appState, setAppState] = useState(AppState.currentState ?? "active");

  // Live transit state
  const [buses, setBuses] = useState([]);
  const [busError, setBusError] = useState(false);
  const [arrivalResult, setArrivalResult] = useState(null);
  const [clock, setClock] = useState(Date.now());
  const [batteryLevel, setBatteryLevel] = useState(1);
  const isBatteryLow = batteryLevel <= 0.2;
  const conservePower = palette.powerSaving || isBatteryLow;
  const activeScreen = isFocused && appState === "active";

  // Personal favourites shared with ScheduleScreen.
  const savedStops = useSavedStops(uid);
  const favourites = savedStops.items;
  const savedFavourite = favourites.find((fav) =>
    isSameStop(fav, selectedStop),
  );

  // Use the official GTFS ID, not the public stop number, for live arrivals.
  const officialSelected = getTranslinkStop(selectedStop?.ref);
  const stopId = officialSelected?.stopId;
  const currentArrivals =
    arrivalResult?.stopId === stopId ? arrivalResult : null;

  // Save/edit modal state
  const [formStop, setFormStop] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [customName, setCustomName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const writeLock = useRef(false);
  const busy = saving || deletingId !== null;

  // ==========================================
  // NATIVE GPS AND NEARBY STOPS
  // ==========================================

  const updateLocation = useCallback(async () => {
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
      const { latitude, longitude } = location.coords;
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
  }, []);

  useEffect(() => {
    locationMounted.current = true;
    updateLocation();
    return () => {
      locationMounted.current = false;
    };
  }, [updateLocation]);

  // ==========================================
  // BATTERY AND APPLICATION STATE
  // ==========================================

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

  // Update the countdown independently of network requests.
  useEffect(() => {
    if (!activeScreen || !stopId) return;
    setClock(Date.now());
    const timer = setInterval(() => setClock(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [activeScreen, stopId]);

  // ==========================================
  // LIVE BUS POSITIONS
  // ==========================================

  const lat = currentLocation?.coords.latitude;
  const lng = currentLocation?.coords.longitude;

  const readBuses = useCallback(
    (feed) => {
      const list = [];
      for (const entity of feed.entity ?? []) {
        const position = entity.vehicle?.position;
        if (
          entity.isDeleted ||
          !position ||
          !validCoordinates(position.latitude, position.longitude)
        )
          continue;

        // Keep the original nearby-vehicle area around the GPS location.
        if (
          Math.abs(position.latitude - lat) < 0.01 &&
          Math.abs(position.longitude - lng) < 0.015
        ) {
          const routeId = entity.vehicle.trip?.routeId;
          list.push({
            id: entity.id,
            label: entity.vehicle.vehicle?.label || entity.id,
            route: routeNames[routeId] || routeId || "Bus",
            lat: position.latitude,
            lng: position.longitude,
          });
        }
      }
      setBuses(list);
      setBusError(false);
    },
    [lat, lng],
  );

  const handleBusError = useCallback((error) => {
    console.log("Vehicle positions failed:", error.message);
    setBuses([]);
    setBusError(true);
  }, []);

  useEffect(() => {
    setBuses([]);
    setBusError(false);
  }, [lat, lng, activeScreen]);

  useTransitPolling(
    activeScreen && validCoordinates(lat, lng),
    "gtfsposition",
    conservePower ? 30000 : 10000,
    readBuses,
    handleBusError,
  );

  // ==========================================
  // LIVE ARRIVALS FOR THE SELECTED STOP
  // ==========================================

  const readArrivals = useCallback(
    (feed) => {
      const now = Date.now();
      setClock(now);
      setArrivalResult({
        stopId,
        now,
        arrivals: getUpcomingArrivals(feed, stopId, now),
      });
    },
    [stopId],
  );

  const handleArrivalError = useCallback(
    (error) => {
      console.log("Live arrivals failed:", error.message);
      setArrivalResult({ stopId, error: true });
    },
    [stopId],
  );

  useEffect(() => {
    setArrivalResult(null);
  }, [stopId, activeScreen]);

  useTransitPolling(
    activeScreen && !!stopId,
    "gtfsrealtime",
    conservePower ? 60000 : 30000,
    readArrivals,
    handleArrivalError,
  );

  // ==========================================
  // SAVED STOP MANAGEMENT
  // ==========================================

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
    if (!favourite && !getTranslinkStop(stop?.ref)) {
      Alert.alert(
        "Stop unavailable",
        "This stop is not in the current TransLink lookup.",
      );
      return;
    }
    // Capture the stop now so a later map selection cannot change the form.
    setFormStop(stop);
    setEditingId(favourite?.id ?? null);
    setCustomName(favourite?.customName ?? "");
    setDescription(favourite?.description ?? "");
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
      // CREATE or UPDATE in users/{uid}/favourites.
      await saveFavourite(uid, formStop, customName, description, editingId);
      // The shared Firestore listener updates both screens.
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
      `Remove "${fav.customName || fav.name || "Saved stop"}" from your favourites? Existing commutes will keep their boarding stop.`,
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
      // DELETE: Only remove the favourite, not any saved commute.
      await removeFavourite(uid, id);
    } catch (error) {
      console.log("Delete stop failed:", error.code || error.message);
      Alert.alert("Remove failed", "Could not remove the saved stop.");
    } finally {
      writeLock.current = false;
      setDeletingId(null);
    }
  }

  // Do not display estimates that have already passed.
  const visibleArrivals = (currentArrivals?.arrivals ?? []).filter(
    (arrival) => arrival.time >= clock,
  );
  const freshArrivals =
    currentArrivals?.now && clock - currentArrivals.now <= 120000;
  const officialName =
    officialSelected?.name || selectedStop?.name || "Bus stop";

  // ==========================================
  // USER INTERFACE
  // ==========================================

  return (
    <View style={styles.container}>
      {/* Keep the original map and marker functionality. */}
      {/* Some native providers apply the color scheme only on creation. */}
      <MapView
        key={palette.powerSaving ? "dark-map" : "light-map"}
        userInterfaceStyle={palette.powerSaving ? "dark" : "light"}
        style={styles.map}
        region={region}
        onRegionChangeComplete={(nextRegion) => setRegion(nextRegion)}
        showsUserLocation={activeScreen && !!currentLocation}
      >
        {currentLocation && (
          <Marker
            coordinate={{ latitude: lat, longitude: lng }}
            title="Your location"
          />
        )}

        {/* Regular bus stop pins */}
        {stops
          .filter((stop) => !favourites.some((fav) => isSameStop(fav, stop)))
          .map((stop) => (
            <Marker
              key={stop.stopId}
              coordinate={{ latitude: stop.lat, longitude: stop.lng }}
              accessibilityLabel={stop.name}
              pinColor={accent}
              onPress={() => setSelectedStop(stop)}
            />
          ))}

        {/* Keep gold pins for saved stops. */}
        {favourites
          .filter((fav) => validCoordinates(fav.lat, fav.lng))
          .map((fav) => (
            <Marker
              key={fav.id}
              coordinate={{ latitude: fav.lat, longitude: fav.lng }}
              accessibilityLabel={
                fav.customName || fav.name || "Saved bus stop"
              }
              pinColor="gold"
              zIndex={1}
              onPress={() => showFavourite(fav)}
            />
          ))}

        {/* Live vehicle markers */}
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

      {/* Battery indicator and location status */}
      <View style={styles.topPanel}>
        <View style={styles.statusCard}>
          <Ionicons
            name={
              isBatteryLow ? "battery-dead-outline" : "battery-full-outline"
            }
            size={20}
            color={isBatteryLow ? palette.danger : accent}
          />
          <View style={styles.flex}>
            <Text style={styles.batteryText}>
              Battery {Math.round(batteryLevel * 100)}%
            </Text>
            {conservePower && (
              <Text style={styles.smallText}>
                {palette.powerSaving ? "Power saving mode" : "Low battery"} ·
                slower live updates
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
            {locationError ||
              (locating
                ? "Getting current location..."
                : "Live vehicle positions unavailable.")}
          </Text>
          {locationError && (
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

      {/* Bottom card, preserving the original map/list layout. */}
      <View style={[styles.card, selectedStop && styles.detailsCard]}>
        {selectedStop ? (
          <>
            {/* SELECTED STOP DETAILS */}
            <View style={styles.detailsHeader}>
              <View style={styles.flex}>
                {!!savedFavourite?.customName && (
                  <Text style={[styles.alias, { color: dark }]}>
                    {savedFavourite.customName}
                  </Text>
                )}
                <Text style={styles.stopName}>{officialName}</Text>
                <Text style={styles.smallText}>
                  Stop #{selectedStop.ref || "Unavailable"}
                </Text>
                <Text style={styles.smallText}>
                  Routes:{" "}
                  {officialSelected?.routes ||
                    selectedStop.routes ||
                    "Unavailable"}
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
              {!!savedFavourite?.description && (
                <Text style={styles.description}>
                  {savedFavourite.description}
                </Text>
              )}
              <Text style={styles.heading}>Live arrivals</Text>
              {!stopId ? (
                <Text style={styles.smallText}>
                  This stop could not be matched to the current TransLink
                  lookup.
                </Text>
              ) : !currentArrivals ? (
                <ActivityIndicator
                  color={accent}
                  accessibilityLabel="Loading live arrivals"
                />
              ) : currentArrivals.error || !freshArrivals ? (
                <Text style={styles.smallText}>
                  Live arrivals are unavailable right now.
                </Text>
              ) : visibleArrivals.length === 0 ? (
                <Text style={styles.smallText}>
                  No live arrival estimates for this stop.
                </Text>
              ) : (
                visibleArrivals.map((arrival) => {
                  const minutes = Math.max(
                    0,
                    Math.ceil((arrival.time - clock) / 60000),
                  );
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
                          {arrival.destination || "Destination unavailable"}
                        </Text>
                        <Text style={styles.smallText}>
                          {arrival.kind === "departure"
                            ? "Departure estimate"
                            : "Arrival estimate"}
                        </Text>
                      </View>
                      <Text style={[styles.buttonText, { color: dark }]}>
                        {minutes === 0 ? "Due" : minutes + " min"}
                      </Text>
                    </View>
                  );
                })
              )}
              {!!currentArrivals?.now &&
                freshArrivals &&
                !currentArrivals.error && (
                  <Text style={styles.smallText}>
                    Last checked:{" "}
                    {formatTimestamp(
                      currentArrivals.now,
                      preferences.timeFormat,
                      true,
                    )}
                  </Text>
                )}

              {/* Save or edit personal information for this stop. */}
              {savedStops.loading ? (
                <ActivityIndicator
                  color={accent}
                  accessibilityLabel="Loading saved stops"
                />
              ) : savedStops.error ? (
                <Pressable
                  onPress={savedStops.retry}
                  accessibilityRole="button"
                  style={styles.textButton}
                >
                  <Text style={[styles.linkText, { color: dark }]}>
                    Saved stops unavailable · Retry
                  </Text>
                </Pressable>
              ) : savedFavourite ? (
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
                        {deletingId === savedFavourite.id
                          ? "Removing..."
                          : "Remove"}
                      </Text>
                    </Pressable>
                  </View>
                </>
              ) : (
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
              )}
            </ScrollView>
          </>
        ) : (
          /* SAVED STOPS AND NEARBY STOPS */
          <ScrollView
            key="stops"
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.sectionHeader}>
              <Text style={styles.heading}>My saved stops</Text>
              <Text style={styles.smallText}>{favourites.length} saved</Text>
            </View>
            {savedStops.loading ? (
              <ActivityIndicator
                color={accent}
                accessibilityLabel="Loading saved stops"
              />
            ) : savedStops.error ? (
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
            ) : favourites.length === 0 ? (
              <Text style={styles.emptyText}>
                Select a bus stop on the map or below to save it for later. Your
                saved stops also appear in Schedule.
              </Text>
            ) : (
              favourites.map((fav) => (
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
                      <Text style={styles.favouriteTitle}>
                        {fav.customName || fav.name || "Saved stop"}
                      </Text>
                      {!!fav.customName && (
                        <Text style={styles.smallText}>{fav.name}</Text>
                      )}
                      <Text style={styles.smallText}>
                        Stop #{fav.ref} · Routes: {fav.routes || "Unavailable"}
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
                  {!!fav.description && (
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
                      accessibilityLabel={`Edit ${fav.customName || fav.name}`}
                      disabled={busy}
                      onPress={() => openSaveForm(fav, fav)}
                      style={styles.iconButton}
                    >
                      <Ionicons name="create-outline" size={21} color={dark} />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${fav.customName || fav.name}`}
                      disabled={busy}
                      onPress={() => confirmDelete(fav)}
                      style={styles.iconButton}
                    >
                      {deletingId === fav.id ? (
                        <ActivityIndicator color={accent} />
                      ) : (
                        <Ionicons
                          name="trash-outline"
                          size={20}
                          color={palette.danger}
                        />
                      )}
                    </Pressable>
                  </View>
                </View>
              ))
            )}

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
                {locating ? "Getting location..." : "Refresh nearby stops"}
              </Text>
            </Pressable>
          </ScrollView>
        )}

        {/* Required transit data attribution */}
        <Text style={styles.attribution}>
          Route and arrival data used in this product or service is provided by
          permission of TransLink. TransLink assumes no responsibility for the
          accuracy or currency of the Data used in this product or service.
        </Text>
      </View>

      {/* =====================================
          SAVE / EDIT BUS STOP MODAL
      ===================================== */}
      <Modal
        visible={!!formStop}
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
                  {editingId === null ? "Save bus stop" : "Edit saved stop"}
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
                  {formStop?.name || "Bus stop"}
                </Text>
                <Text style={styles.smallText}>
                  Stop #{formStop?.ref} · Routes:{" "}
                  {formStop?.routes || "Unavailable"}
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
                  {saving
                    ? "Saving..."
                    : editingId === null
                      ? "Save stop"
                      : "Save changes"}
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

// ==========================================
// STYLES
// ==========================================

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

    // Bottom sheet and stop details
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

    // Saved stop cards and nearby stops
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

    // Save/edit modal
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

    // Original live vehicle marker appearance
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
