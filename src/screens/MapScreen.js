import * as Location from "expo-location";
import * as Battery from "expo-battery";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import MapView, { Marker } from "react-native-maps";
import { addDoc, collection, deleteDoc, doc, getDocs } from "firebase/firestore";
import { db } from "../firebaseConfig";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import GtfsRealtimeBindings from "gtfs-realtime-bindings";
import { routeNames } from "../translinkRoutes";

export default function MapScreen({ color }) {
  // map stuff
  const [currentLocation, setCurrentLocation] = useState(null);
  const [stops, setStops] = useState([]);
  const [selectedStop, setSelectedStop] = useState(null);
  const [favourites, setFavourites] = useState([]);
  const [region, setRegion] = useState(null);
  const [buses, setBuses] = useState([]);
  // battery (0~1), testLow = long press test for demo
  const [batteryLevel,setBatteryLevel] = useState(1);
  const [testLow,setTestLow] = useState(false);
  // 20% or less or test on -> low
  const isBatteryLow = testLow || batteryLevel <= 0.2;

  // location permission -> my position -> stops, buses
  async function updateLocation() {
    const { status } = await Location.requestForegroundPermissionsAsync();

    if (status !== "granted") {
      alert("Location permission denied");
      return;
    }

    const location = await Location.getCurrentPositionAsync({});
    console.log(location);
    setCurrentLocation(location);
    setRegion({ latitude: location.coords.latitude, longitude: location.coords.longitude,
      latitudeDelta: 0.01, longitudeDelta: 0.01 });
    updateStops(location.coords.latitude, location.coords.longitude);
    updateBuses(location.coords.latitude, location.coords.longitude);
  }

  // bus stops in 500m (overpass api)
  async function updateStops(lat, lng) {
    const query = `[out:json];node["highway"="bus_stop"](around:500,${lat},${lng});out;`;
    const url = "https://overpass-api.de/api/interpreter?data=" + encodeURIComponent(query);

    try {
      const response = await fetch( url, { headers: { "User-Agent": "CommuteCast-student-app" }} );
      // overpass busy sometimes
      if(!response.ok){
        alert("Bus stop server is busy, try again");
        return;
      }
      const data = await response.json();
      console.log("stops found: " + data.elements.length);
      setStops(data.elements);
    } catch (error) {
      console.log(error.message);
      alert(error.message);
    }
  }

  // translink live buses, only near me
  async function updateBuses(lat, lng){
    try {
      const response = await fetch("https://gtfsapi.translink.ca/v3/gtfsposition?apikey=" + process.env.EXPO_PUBLIC_TRANSLINK_KEY);
      const buffer = await response.arrayBuffer();
      // protobuf -> decode
      const feed = GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(new Uint8Array(buffer));
      const list = [];
      feed.entity.forEach((e) => {
        if(Math.abs(e.vehicle.position.latitude - lat) < 0.01 && Math.abs(e.vehicle.position.longitude - lng) < 0.015){
          // route id -> bus number
          list.push({ label: e.vehicle.vehicle.label, route: routeNames[e.vehicle.trip.routeId] || e.vehicle.trip.routeId,
            lat: e.vehicle.position.latitude, lng: e.vehicle.position.longitude });
        }
      });
      console.log("buses found: " + list.length);
      setBuses(list);
    } catch (error) {
      console.log(error.message);
    }
  }

  // save stop to firestore (skip if already saved)
  async function saveFavourite() {
    if(favourites.filter((fav) => fav.lat === selectedStop.lat
      && fav.lng === selectedStop.lon).length > 0){
      alert("Already saved");
      return;
    }
    try {
      const docRef = await addDoc(collection(db, "favourites"), { name: selectedStop.tags.name || "", ref: selectedStop.tags.ref || "",
        routes: selectedStop.tags.route_ref || "", lat: selectedStop.lat, lng: selectedStop.lon });
      console.log("saved: " + docRef.id);
      alert("Saved " + selectedStop.tags.name);
      updateFavourites();
    } catch (error) {
      console.log(error.message);
      alert(error.message);
    }
  }

  // load saved stops
  async function updateFavourites() {
    try {
      const querySnapshot = await getDocs(collection(db, "favourites"));
      const list = [];
      querySnapshot.forEach((doc) => { list.push({ id: doc.id, ...doc.data() }); });
      setFavourites(list);
    } catch (error) {
      console.log(error.message);
    }
  }

  // go to saved stop
  function moveToFavourite(fav){
    setRegion({ latitude: fav.lat, longitude: fav.lng, latitudeDelta: 0.005, longitudeDelta: 0.005 });
  }

  // delete saved stop
  async function deleteFavourite(id){
    try {
      await deleteDoc(doc(db, "favourites", id));
      updateFavourites();
    } catch (error) {
      console.log(error.message);
      alert(error.message);
    }
  }

  useEffect( () => { 
    updateLocation(); 
    updateFavourites();
  } , [] );

  useEffect(() => {
    // battery once + listener. -1 on simulator -> 1
    async function getBattery(){
      const level = await Battery.getBatteryLevelAsync();
      if(level < 0){
        setBatteryLevel(1);
      }else{
        setBatteryLevel(level);
      }
    }
    getBattery();
    const subscription = Battery.addBatteryLevelListener((event) => {
      setBatteryLevel(event.batteryLevel);
    });
    // remove listener
    return () => subscription.remove();
  },[]);

  useEffect( () => {
    if(currentLocation === null){
      return;
    }
    // bus update 10s, low battery -> 30s
    const timer = setInterval(() => updateBuses(currentLocation.coords.latitude, currentLocation.coords.longitude), isBatteryLow ? 30000 : 10000);
    return () => clearInterval(timer);
  } , [currentLocation,isBatteryLow] );


  return (
    <View style={styles.container}>
      {currentLocation ?

        (<MapView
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

          {stops.filter((stop) => favourites.filter((fav) => fav.lat === stop.lat && fav.lng === stop.lon).length === 0)
            .map((stop) => {
            return (<Marker key={stop.id} coordinate={{ latitude: stop.lat, longitude: stop.lon }}
              title={stop.tags.name} description={stop.tags.route_ref} pinColor={color} onPress={() => setSelectedStop(stop)} />);
          })}

          {favourites.map((fav) => {
            return (<Marker key={fav.id} coordinate={{ latitude: fav.lat, longitude: fav.lng }}
              title={fav.name} pinColor="gold" zIndex={1} />);
          })}

          {buses.map((bus, i) => {

              return (<Marker key={i} coordinate={{ latitude: bus.lat, longitude: bus.lng }}
                title={"Route " + bus.route} description={"Bus " + bus.label}>
                <View style={styles.bus} collapsable={false}>
                  <Text style={styles.busIcon}>🚌</Text>
                  <Text style={styles.busText}>{bus.route}</Text>
                </View>
              </Marker>);
              
            }
          )}
        </MapView>)

        : (<Text>getting location...</Text>)}
         {/* long press -> test mode on/off */}
         <Text style={styles.batteryText} onLongPress={() => setTestLow(!testLow)}>Battery {Math.round(batteryLevel*100)}%{isBatteryLow ? " - low, buses update every 30s" : ""}{testLow ? " (test)" : ""}</Text>
      {/* bottom area: locate button + card. box-none lets touches reach the map */}
      <View style={styles.bottomArea} pointerEvents="box-none">
        <Pressable style={styles.locateButton} onPress={updateLocation}>
          <Ionicons name="locate-outline" size={24} color={color} />
        </Pressable>

        <View style={styles.card}>
          {selectedStop ? (
            // selected stop details
            <View>
              <View style={styles.cardHeader}>
                <View style={styles.rowText}>
                  <Text style={styles.stopName}>{selectedStop.tags.name || "Bus stop"}</Text>
                  <Text style={styles.stopInfo}>Bus stop · Stop #{selectedStop.tags.ref || "N/A"}</Text>
                </View>
                <Pressable onPress={() => setSelectedStop(null)} hitSlop={12}>
                  <Ionicons name="close" size={22} color={color} />
                </Pressable>
              </View>

              {/* "145;144" -> one badge each */}
              <View style={styles.badges}>
                {(selectedStop.tags.route_ref || "").split(/[;,]/).filter(Boolean).map((route) => (
                  <View key={route} style={[styles.badge, { backgroundColor: color + "1A" }]}>
                    <Text style={[styles.badgeText, { color }]}>{route.trim()}</Text>
                  </View>
                ))}
              </View>

              <Pressable style={[styles.saveButton, { borderColor: color }]} onPress={saveFavourite}>
                <Ionicons name="bookmark-outline" size={18} color={color} />
                <Text style={[styles.saveText, { color }]}>Save Stop</Text>
              </Pressable>
            </View>
          ) : (
            // saved + nearby lists
            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.heading}>Saved stops</Text>
              {favourites.length === 0 ? <Text style={styles.emptyText}>No saved stops yet.</Text> : null}
              {favourites.map((item) => (
                <View key={item.id} style={styles.row}>
                  <TouchableOpacity style={styles.rowText} onPress={() => moveToFavourite(item)}>
                    <Text style={styles.rowName}>{item.name || "Bus stop"}</Text>
                    <Text style={styles.stopInfo}>Stop #{item.ref || "N/A"}</Text>
                  </TouchableOpacity>
                  <Pressable style={[styles.deleteButton, { borderColor: color }]} onPress={() => deleteFavourite(item.id)}>
                    <Ionicons name="trash-outline" size={18} color={color} />
                  </Pressable>
                </View>
              ))}

              <Text style={[styles.heading, styles.nearbyHeading]}>Nearby stops</Text>
              {stops.length === 0 ? <Text style={styles.emptyText}>No nearby stops found.</Text> : null}
              {stops.map((item) => (
                <TouchableOpacity key={item.id} style={styles.row} onPress={() => setSelectedStop(item)}>
                  <View style={styles.rowText}>
                    <Text style={styles.rowName}>{item.tags.name || "Bus stop"}</Text>
                    <Text style={styles.stopInfo}>Stop #{item.tags.ref || "N/A"}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={color} />
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "white" },
  map: { flex: 1 },
  batteryText: { position: "absolute",top: 60,left: 16,color: "red",padding: 4,backgroundColor: "white" },
  // covers the screen, content sits at the bottom
  bottomArea: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    justifyContent: "flex-end",
    padding: 16,
  },
  locateButton: {
    alignSelf: "flex-end",
    width: 48,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "lightgrey",
    backgroundColor: "white",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  card: {
    maxHeight: "40%",
    backgroundColor: "white",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "lightgrey",
    padding: 18,
  },
  cardHeader: { flexDirection: "row", alignItems: "center" },
  stopName: { fontSize: 19, fontWeight: "bold" },
  stopInfo: { color: "grey", fontSize: 13, marginTop: 3 },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 },
  badge: { borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12 },
  badgeText: { fontSize: 15, fontWeight: "bold" },
  saveButton: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingVertical: 13,
    marginTop: 16,
  },
  saveText: { fontSize: 16, fontWeight: "bold" },
  heading: { fontSize: 17, fontWeight: "bold", marginBottom: 4 },
  nearbyHeading: { marginTop: 16 },
  emptyText: { color: "grey", paddingVertical: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "lightgrey",
  },
  rowText: { flex: 1, marginRight: 10 },
  rowName: { fontSize: 15, fontWeight: "600" },
  deleteButton: { borderWidth: 1.5, borderRadius: 10, padding: 8 },
  bus: { alignItems: "center", backgroundColor: "white", borderRadius: 3, paddingHorizontal: 1 },
  busIcon: { fontSize: 11, lineHeight: 13 },
  busText: { fontSize: 7, fontWeight: "bold", lineHeight: 8 },
});
