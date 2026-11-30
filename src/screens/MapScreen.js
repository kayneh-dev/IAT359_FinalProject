import * as Location from "expo-location";
import * as Battery from "expo-battery";
import { useIsFocused } from "@react-navigation/native";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import MapView, { Marker } from "react-native-maps";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
} from "firebase/firestore";
import { db } from "../firebaseConfig";
import { routeNames } from "../translinkRoutes";
import { fetchTranslinkFeed, getUpcomingArrivals } from "../translinkRealtime";
import { getNearbyTranslinkStops, getTranslinkStop } from "../translinkStops";

function isSameStop(first, second) {
  // Older favourites can lack a matching stop number, so keep the coordinate fallback.
  if (first.stopId && second.stopId) return first.stopId === second.stopId;
  return first.lat === second.lat && first.lng === second.lng;
}

export default function MapScreen({ color }) {
  const isFocused = useIsFocused();
  const [currentLocation, setCurrentLocation] = useState(null);
  const [stops, setStops] = useState([]);
  const [selectedStop, setSelectedStop] = useState(null);
  const [arrivalResult, setArrivalResult] = useState(null);
  const [favourites, setFavourites] = useState([]);
  const [region, setRegion] = useState(null);
  const [buses, setBuses] = useState([]);
  const [batteryLevel, setBatteryLevel] = useState(1);
  const [testLow, setTestLow] = useState(false);
  const isBatteryLow = testLow || batteryLevel <= 0.2;
  const stopNumber = selectedStop?.ref;
  const stopId = selectedStop?.stopId;
  const currentArrivals =
    arrivalResult?.stopId === stopId ? arrivalResult : null;
  const stopIsSaved =
    selectedStop && favourites.some((fav) => isSameStop(fav, selectedStop));

  async function updateLocation() {
    const { status } = await Location.requestForegroundPermissionsAsync();

    if (status !== "granted") {
      alert("Location permission denied");
      return;
    }

    const location = await Location.getCurrentPositionAsync({});
    console.log(location);
    setCurrentLocation(location);
    setRegion({
      latitude: location.coords.latitude,
      longitude: location.coords.longitude,
      latitudeDelta: 0.01,
      longitudeDelta: 0.01,
    });
    // Filter the bundled TransLink stop list locally each time GPS is refreshed.
    setStops(
      getNearbyTranslinkStops(
        location.coords.latitude,
        location.coords.longitude,
      ),
    );
    updateBuses(location.coords.latitude, location.coords.longitude);
  }

  async function updateBuses(lat, lng) {
    try {
      const feed = await fetchTranslinkFeed("gtfsposition");
      const list = [];
      feed.entity.forEach((e) => {
        if (
          e.vehicle?.position &&
          Math.abs(e.vehicle.position.latitude - lat) < 0.01 &&
          Math.abs(e.vehicle.position.longitude - lng) < 0.015
        ) {
          const routeId = e.vehicle.trip?.routeId;
          list.push({
            label: e.vehicle.vehicle?.label || e.id,
            route: routeNames[routeId] || routeId || "Bus",
            lat: e.vehicle.position.latitude,
            lng: e.vehicle.position.longitude,
          });
        }
      });
      console.log("buses found: " + list.length);
      setBuses(list);
    } catch (error) {
      console.log(error.message);
    }
  }

  async function saveFavourite() {
    if (stopIsSaved) {
      alert("Already saved");
      return;
    }
    try {
      const { name, ref, routes, lat, lng } = selectedStop;
      const docRef = await addDoc(collection(db, "favourites"), {
        name,
        ref,
        routes,
        lat,
        lng,
      });
      console.log("saved: " + docRef.id);
      alert("Saved " + name);
      updateFavourites();
    } catch (error) {
      console.log(error.message);
      alert(error.message);
    }
  }

  async function updateFavourites() {
    try {
      const querySnapshot = await getDocs(collection(db, "favourites"));
      const list = querySnapshot.docs.map((snapshot) => {
        const savedStop = snapshot.data();
        // Refresh old saved stops with the official coordinates, routes, and feed ID.
        const officialStop = getTranslinkStop(savedStop.ref);
        return { ...savedStop, ...officialStop, id: snapshot.id };
      });
      setFavourites(list);
    } catch (error) {
      console.log(error.message);
    }
  }

  function showFavourite(fav) {
    setRegion({
      latitude: fav.lat,
      longitude: fav.lng,
      latitudeDelta: 0.005,
      longitudeDelta: 0.005,
    });
    setSelectedStop(fav);
  }

  async function deleteFavourite(id) {
    try {
      await deleteDoc(doc(db, "favourites", id));
      updateFavourites();
    } catch (error) {
      console.log(error.message);
      alert(error.message);
    }
  }

  useEffect(() => {
    updateLocation();
    updateFavourites();
  }, []);

  useEffect(() => {
    async function getBattery() {
      const level = await Battery.getBatteryLevelAsync();
      if (level < 0) {
        setBatteryLevel(1);
      } else {
        setBatteryLevel(level);
      }
    }
    getBattery();
    const subscription = Battery.addBatteryLevelListener((event) => {
      setBatteryLevel(event.batteryLevel);
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (currentLocation === null) {
      return;
    }
    const timer = setInterval(
      () =>
        updateBuses(
          currentLocation.coords.latitude,
          currentLocation.coords.longitude,
        ),
      isBatteryLow ? 30000 : 10000,
    );
    return () => clearInterval(timer);
  }, [currentLocation, isBatteryLow]);

  useEffect(() => {
    if (!isFocused || !stopId) return;

    const controller = new AbortController();
    let timer;

    async function refreshArrivals() {
      try {
        const feed = await fetchTranslinkFeed(
          "gtfsrealtime",
          controller.signal,
        );
        if (controller.signal.aborted) return;
        const now = Date.now();
        setArrivalResult({
          stopId,
          now,
          arrivals: getUpcomingArrivals(feed, stopId, now),
        });
      } catch {
        if (controller.signal.aborted) return;
        setArrivalResult({ stopId, error: true });
      }
      // Wait for this download to finish before starting the next refresh.
      timer = setTimeout(refreshArrivals, isBatteryLow ? 60000 : 30000);
    }

    refreshArrivals();
    // Switching stops or tabs cancels the old request so it cannot replace the new card.
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [isFocused, stopId, isBatteryLow]);

  return (
    <View style={styles.container}>
      {currentLocation ? (
        <MapView
          style={styles.map}
          region={region}
          onRegionChangeComplete={(r) => setRegion(r)}
          showsUserLocation
        >
          <Marker
            coordinate={{
              latitude: currentLocation.coords.latitude,
              longitude: currentLocation.coords.longitude,
            }}
          />

          {stops
            .filter((stop) => !favourites.some((fav) => isSameStop(fav, stop)))
            .map((stop) => {
              return (
                <Marker
                  key={stop.stopId}
                  coordinate={{ latitude: stop.lat, longitude: stop.lng }}
                  accessibilityLabel={stop.name}
                  pinColor={color}
                  onPress={() => setSelectedStop(stop)}
                />
              );
            })}

          {favourites.map((fav) => {
            return (
              <Marker
                key={fav.id}
                coordinate={{ latitude: fav.lat, longitude: fav.lng }}
                accessibilityLabel={fav.name || "Saved bus stop"}
                pinColor="gold"
                zIndex={1}
                onPress={() => showFavourite(fav)}
              />
            );
          })}

          {buses.map((bus, i) => {
            return (
              <Marker
                key={i}
                coordinate={{ latitude: bus.lat, longitude: bus.lng }}
                title={"Route " + bus.route}
                description={"Bus " + bus.label}
              >
                <View style={styles.bus} collapsable={false}>
                  <Text style={styles.busIcon}>🚌</Text>
                  <Text style={styles.busText}>{bus.route}</Text>
                </View>
              </Marker>
            );
          })}
        </MapView>
      ) : (
        <Text>getting location...</Text>
      )}
      <Text style={styles.batteryText} onLongPress={() => setTestLow(!testLow)}>
        Battery {Math.round(batteryLevel * 100)}%
        {isBatteryLow ? " - low, buses update every 30s" : ""}
        {testLow ? " (test)" : ""}
      </Text>
      <View style={[styles.card, selectedStop && styles.detailsCard]}>
        {selectedStop && (
          <View style={styles.detailsHeader}>
            <View style={styles.stopTitle}>
              <Text style={styles.stopName}>
                {selectedStop.name || "Bus stop"}
              </Text>
              {stopNumber ? (
                <Text style={styles.stopInfo}>Stop #{stopNumber}</Text>
              ) : null}
              {selectedStop.routes ? (
                <Text style={styles.stopInfo}>
                  Routes {selectedStop.routes}
                </Text>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close stop details"
              hitSlop={8}
              onPress={() => {
                setSelectedStop(null);
                setArrivalResult(null);
              }}
            >
              <Text style={[styles.buttonText, { color }]}>Close</Text>
            </Pressable>
          </View>
        )}
        {selectedStop ? (
          <ScrollView
            key={stopId || selectedStop.id}
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.heading}>Live arrivals</Text>
            {!stopId ? (
              <Text style={styles.stopInfo}>
                This stop could not be matched to TransLink.
              </Text>
            ) : !currentArrivals ? (
              <ActivityIndicator
                color={color}
                accessibilityLabel="Loading live arrivals"
              />
            ) : currentArrivals.error ? (
              <Text style={styles.stopInfo}>
                Live arrivals are unavailable right now.
              </Text>
            ) : currentArrivals.arrivals.length === 0 ? (
              <Text style={styles.stopInfo}>
                No live arrival estimates for this stop.
              </Text>
            ) : (
              currentArrivals.arrivals.map((arrival) => {
                const minutes = Math.ceil(
                  (arrival.time - currentArrivals.now) / 60000,
                );
                return (
                  <View key={arrival.id} style={styles.arrivalRow}>
                    <Text style={[styles.routeBadge, { color }]}>
                      {arrival.route}
                    </Text>
                    <Text style={styles.destination}>
                      {arrival.destination || "Destination unavailable"}
                    </Text>
                    <Text style={[styles.buttonText, { color }]}>
                      {minutes <= 1 ? "Due" : minutes + " min"}
                    </Text>
                  </View>
                );
              })
            )}
            {stopIsSaved ? (
              <Text style={styles.savedStatus}>Saved stop</Text>
            ) : (
              <Pressable
                accessibilityRole="button"
                style={[styles.button, { borderColor: color }]}
                onPress={saveFavourite}
              >
                <Text style={[styles.buttonText, { color }]}>Save Stop</Text>
              </Pressable>
            )}
          </ScrollView>
        ) : (
          <ScrollView key="stops" showsVerticalScrollIndicator={false}>
            <Text style={styles.heading}>Saved stops</Text>
            {favourites.map((item) => (
              <View key={item.id} style={styles.row}>
                <TouchableOpacity
                  style={{ flex: 1 }}
                  onPress={() => showFavourite(item)}
                >
                  <Text>
                    {item.name} ({item.ref})
                  </Text>
                </TouchableOpacity>
                <Pressable
                  style={[styles.smallButton, { borderColor: color }]}
                  onPress={() => deleteFavourite(item.id)}
                >
                  <Text style={[styles.buttonText, { color }]}>Delete</Text>
                </Pressable>
              </View>
            ))}

            <Text style={styles.heading}>Nearby stops</Text>
            {currentLocation && stops.length === 0 && (
              <Text style={styles.stopInfo}>
                No bus stops within 500 m of your location.
              </Text>
            )}
            {stops.map((item) => (
              <TouchableOpacity
                key={item.stopId}
                style={styles.row}
                onPress={() => setSelectedStop(item)}
              >
                <Text>
                  {item.name} ({item.ref})
                </Text>
              </TouchableOpacity>
            ))}

            <Pressable
              style={[styles.button, { borderColor: color }]}
              onPress={updateLocation}
            >
              <Text style={[styles.buttonText, { color }]}>Refresh stops</Text>
            </Pressable>
          </ScrollView>
        )}
        <Text style={styles.attribution}>
          Route and arrival data used in this product or service is provided by
          permission of TransLink. TransLink assumes no responsibility for the
          accuracy or currency of the Data used in this product or service.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "white" },
  map: { flex: 1 },
  batteryText: {
    position: "absolute",
    top: 60,
    left: 16,
    color: "red",
    padding: 4,
    backgroundColor: "white",
  },
  card: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 16,
    height: "40%",
    backgroundColor: "white",
    borderRadius: 16,
    padding: 16,
  },
  detailsCard: {
    height: "auto",
    maxHeight: "56%",
    elevation: 4,
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 3 },
  },
  detailsHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    marginBottom: 8,
  },
  stopTitle: { flex: 1 },
  stopName: { fontSize: 18, fontWeight: "bold" },
  stopInfo: { color: "#54585A", marginTop: 2 },
  arrivalRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#DADADA",
  },
  routeBadge: {
    backgroundColor: "#F5F5F5",
    borderRadius: 6,
    paddingVertical: 4,
    paddingHorizontal: 8,
    fontWeight: "bold",
  },
  destination: { flex: 1, color: "#222" },
  attribution: { color: "#54585A", fontSize: 11, marginTop: 10 },
  savedStatus: {
    color: "#54585A",
    fontWeight: "600",
    textAlign: "center",
    marginTop: 12,
  },
  heading: { fontSize: 16, fontWeight: "bold", marginTop: 8, marginBottom: 4 },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 6,
  },
  button: {
    borderWidth: 1.5,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
    marginTop: 10,
  },
  smallButton: {
    borderWidth: 1.5,
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 14,
  },
  buttonText: { fontWeight: "bold" },
  bus: {
    alignItems: "center",
    backgroundColor: "white",
    borderRadius: 3,
    paddingHorizontal: 1,
  },
  busIcon: { fontSize: 11, lineHeight: 13 },
  busText: { fontSize: 7, fontWeight: "bold", lineHeight: 8 },
});
