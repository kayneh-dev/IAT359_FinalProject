import { useRef, useState, useEffect } from "react";
import {
  getDocs,
  collection,
  addDoc,
  updateDoc,
  doc,
  deleteDoc,
} from "firebase/firestore";
import { useIsFocused } from "@react-navigation/native";
import {
  Alert,
  ActivityIndicator,
  Pressable,
  Text,
  View,
  ScrollView,
} from "react-native";
import * as Location from "expo-location";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { validCoordinates } from "../coordinates";
import { defaultPreferences, formatTime } from "../units";
import { useAppTheme } from "../theme";
import createStyles from "../styles/scheduleStyles";
import { firebase_auth, db } from "../firebaseConfig";
import { useSavedStops } from "../savedStops";
import {
  useSavedPlaces,
  PLACE_CATEGORIES,
  removePlace,
} from "../savedPlaces";
import {
  findPhotonLocations,
  openLocationAttribution,
} from "../components/schedule/locationSearch";
import { getTranslinkStop } from "../translinkStops";
import { getStopRoutes } from "../components/schedule/stopRoutes";
import FormField from "../components/schedule/FormField";
import LocationField from "../components/schedule/LocationField";
import BoardingStopField from "../components/schedule/BoardingStopField";
import SavedPlacesPanel from "../components/schedule/SavedPlacesPanel";
import SavedPlaceEditor from "../components/schedule/SavedPlaceEditor";

// day ids match javascript dates, sunday is 0
const WEEKDAYS = [
  { id: 1, label: "Mon" },
  { id: 2, label: "Tue" },
  { id: 3, label: "Wed" },
  { id: 4, label: "Thu" },
  { id: 5, label: "Fri" },
  { id: 6, label: "Sat" },
  { id: 0, label: "Sun" },
];

// turn day ids into text
function dayLabels(days) {
  if (!Array.isArray(days) || days.length === 0) {
    return "No days selected";
  }

  return WEEKDAYS.filter((day) => days.includes(day.id))
    .map((day) => day.label)
    .join(", ");
}

// get saved coordinates, older commutes may not have them
function getSavedLocation(commute, field) {
  const latitude = commute[field + "Latitude"];
  const longitude = commute[field + "Longitude"];

  if (!validCoordinates(latitude, longitude)) {
    return null;
  }

  return {
    latitude: latitude,
    longitude: longitude,
    address: commute[field + "Address"] || "",
  };
}

export default function ScheduleScreen({ preferences = defaultPreferences }) {
  const palette = useAppTheme();
  const styles = createStyles(palette);
  const scrollRef = useRef(null);

  const user = firebase_auth.currentUser;
  const uid = user ? user.uid : null;

  // saved stops and places
  const savedStops = useSavedStops(uid);
  const savedPlaces = useSavedPlaces(uid);

  // null means the place editor is closed
  const [placeEditor, setPlaceEditor] = useState(null);
  const [deletingPlace, setDeletingPlace] = useState(false);
  const placeDeleteLock = useRef(false);

  const accent = palette.accent;
  const dark = palette.dark;
  const tint = palette.tint;

  // form inputs
  const [formOpen, setFormOpen] = useState(false);

  const [name, setName] = useState("");
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [time, setTime] = useState("");

  const [days, setDays] = useState([1, 2, 3, 4, 5]);

  const [editingId, setEditingId] = useState(null);

  // coordinates for from and to
  const [originLocation, setOriginLocation] = useState(null);

  const [destinationLocation, setDestinationLocation] = useState(null);

  // search results and which input they are for
  const [locationResults, setLocationResults] = useState({
    field: null,
    items: [],
  });

  // which location search is running
  const [locationTask, setLocationTask] = useState(null);

  // optional boarding stop and route
  const [boardingStopNumber, setBoardingStopNumber] = useState("");
  const [preferredRoute, setPreferredRoute] = useState("");

  // data from firestore
  const [commutes, setCommutes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [error, setError] = useState("");

  // null means show all days
  const [filterDay, setFilterDay] = useState(null);

  const busy =
    saving ||
    deletingId !== null ||
    locationTask !== null ||
    deletingPlace ||
    placeEditor !== null;

  async function loadCommutes() {
    setLoading(true);
    setError("");

    if (!uid) {
      setCommutes([]);
      setError("Please sign in to view your commutes.");
      setLoading(false);
      return;
    }

    try {
      // get the user's saved commutes
      const snapshot = await getDocs(collection(db, "users", uid, "commutes"));

      // turn the documents into an array
      const list = snapshot.docs.map((item) => ({
        id: item.id,
        ...item.data(),
      }));

      // sort by departure time
      list.sort((a, b) => (a.time || "").localeCompare(b.time || ""));

      setCommutes(list);
    } catch (err) {
      console.log("Load commutes failed:", err);

      setError("Could not load commutes: " + err.message);
    } finally {
      setLoading(false);
    }
  }

  const isFocused = useIsFocused();

  // reload commutes when the screen opens
  useEffect(() => {
    if (!isFocused) {
      return;
    }

    loadCommutes();
  }, [isFocused, uid]);

  function clearLocationResults() {
    setLocationResults({
      field: null,
      items: [],
    });
  }

  // reset the form
  function clearForm() {
    setName("");
    setOrigin("");
    setDestination("");
    setTime("");

    setDays([1, 2, 3, 4, 5]);

    setOriginLocation(null);
    setDestinationLocation(null);
    clearBoardingStop();

    clearLocationResults();

    setEditingId(null);
  }

  // close the form
  function closeForm() {
    clearForm();
    setFormOpen(false);
  }

  function scrollToTop() {
    if (scrollRef.current) {
      scrollRef.current.scrollTo({ y: 0, animated: true });
    }
  }

  // open the form for a new commute
  function openForm() {
    clearForm();

    // start with the filtered day selected
    if (filterDay !== null) {
      setDays([filterDay]);
    }

    setFormOpen(true);

    scrollToTop();
  }

  // select or unselect a day
  function toggleDay(id) {
    if (days.includes(id)) {
      setDays(days.filter((day) => day !== id));
    } else {
      setDays([...days, id]);
    }
  }

  function openPlaceEditor(place = null) {
    if (busy || !uid) {
      return;
    }

    if (!place) {
      setPlaceEditor({ id: null, name: "", category: "other", location: null });
      return;
    }

    setPlaceEditor({
      id: place.id,
      name: place.name,
      category: place.category,
      location: {
        latitude: place.latitude,
        longitude: place.longitude,
        address: place.address,
      },
    });
  }

  // save a location picked in the commute form
  function saveSelectedPlace(label, location) {
    if (busy || !uid || !location) {
      return;
    }

    // guess the category from the label, like "Home"
    let category = "other";
    for (let i = 0; i < PLACE_CATEGORIES.length; i++) {
      const item = PLACE_CATEGORIES[i];
      if (item.label.toLowerCase() === label.trim().toLowerCase()) {
        category = item.id;
      }
    }

    const placeName = label.trim() || location.address || "";

    setPlaceEditor({
      id: null,
      name: placeName.slice(0, 60),
      category: category,
      location: {
        latitude: location.latitude,
        longitude: location.longitude,
        address: location.address || "Current location (GPS)",
      },
    });
  }

  async function deletePlace(id) {
    if (placeDeleteLock.current) {
      return;
    }
    placeDeleteLock.current = true;
    setDeletingPlace(true);
    try {
      await removePlace(uid, id);
    } catch (error) {
      Alert.alert(
        "Delete failed",
        "Could not remove this saved place. Try again.",
      );
    } finally {
      placeDeleteLock.current = false;
      setDeletingPlace(false);
    }
  }

  function confirmDeletePlace(place) {
    if (busy || !uid) {
      return;
    }
    Alert.alert(
      "Delete saved place",
      "Remove " + place.name + "? Existing commutes will not change.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => deletePlace(place.id),
        },
      ],
    );
  }

  // copy a saved place into the commute
  function selectSavedPlace(field, place) {
    if (busy || !validCoordinates(place.latitude, place.longitude)) {
      return;
    }
    const location = {
      latitude: place.latitude,
      longitude: place.longitude,
      address: place.address,
    };
    if (field === "origin") {
      setOrigin(place.name);
      // a new origin may need a new boarding stop
      if (
        !originLocation ||
        originLocation.latitude !== location.latitude ||
        originLocation.longitude !== location.longitude
      ) {
        clearBoardingStop();
      }
      setOriginLocation(location);
    } else {
      setDestination(place.name);
      setDestinationLocation(location);
    }
    clearLocationResults();
  }

  // clear the stop and route together
  function clearBoardingStop() {
    setBoardingStopNumber("");
    setPreferredRoute("");
  }

  // a new stop has different routes
  function selectBoardingStop(stop) {
    setBoardingStopNumber(stop.ref);
    setPreferredRoute("");
  }

  // clear old coordinates when the origin changes
  function changeOrigin(text) {
    setOrigin(text);
    setOriginLocation(null);
    clearBoardingStop();
    clearLocationResults();
  }

  // clear old coordinates when the destination changes
  function changeDestination(text) {
    setDestination(text);
    setDestinationLocation(null);
    clearLocationResults();
  }

  // save the picked location
  function selectLocation(field, location) {
    if (field === "origin") {
      setOriginLocation(location);
      clearBoardingStop();
    } else {
      setDestinationLocation(location);
    }

    clearLocationResults();
  }

  // remove the location but keep the text
  function clearLinkedLocation(field) {
    if (field === "origin") {
      setOriginLocation(null);
      clearBoardingStop();
    } else {
      setDestinationLocation(null);
    }

    clearLocationResults();
  }

  // search for a place or address
  async function searchLocation(field) {
    if (busy) {
      return;
    }
    let query = destination.trim();
    if (field === "origin") {
      query = origin.trim();
    }
    if (!query) {
      Alert.alert("Enter a location", "Enter a place name or address first.");
      return;
    }

    setLocationTask(field);
    clearLinkedLocation(field);
    try {
      const results = await findPhotonLocations(query);
      if (results.length === 0) {
        Alert.alert(
          "Location not found",
          "Try entering the full place name or street address.",
        );
        return;
      }
      setLocationResults({ field: field, items: results });
    } catch (err) {
      console.log("Location search failed:", err.message);
      Alert.alert(
        "Search failed",
        "Could not retrieve locations. Check your connection and try again.",
      );
    } finally {
      setLocationTask(null);
    }
  }

  // use gps for the origin
  async function useCurrentLocation() {
    if (busy) {
      return;
    }

    setLocationTask("gps");
    clearLocationResults();

    try {
      // ask for location permission
      const { status } = await Location.requestForegroundPermissionsAsync();

      if (status !== "granted") {
        Alert.alert(
          "Permission denied",
          "Please allow location access to use your current location.",
        );

        return;
      }

      // get the current coordinates
      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      const latitude = location.coords.latitude;

      const longitude = location.coords.longitude;

      if (!validCoordinates(latitude, longitude)) {
        throw new Error("Invalid location coordinates.");
      }

      // keep the label if there is one
      setOrigin(origin.trim() || "Current location");
      clearBoardingStop();

      // save the coordinates
      setOriginLocation({
        latitude: latitude,
        longitude: longitude,
        address: "Device location",
      });
    } catch (err) {
      console.log("Current location failed:", err.message);

      Alert.alert(
        "Location unavailable",
        "Could not retrieve your current location. Try searching for an address instead.",
      );
    } finally {
      setLocationTask(null);
    }
  }

  // check the form before saving
  async function saveCommute() {
    if (busy || loading) {
      return;
    }

    // make sure the user is signed in
    if (!uid) {
      Alert.alert("Sign in required", "Please sign in first.");

      return;
    }

    // check the required fields
    if (!name.trim() || !origin.trim() || !destination.trim()) {
      Alert.alert(
        "Missing information",
        "Enter a name, origin, and destination.",
      );

      return;
    }

    // time has to be in 24 hour HH:MM format
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time.trim())) {
      Alert.alert("Invalid time", "Use 24-hour time, such as 08:30 or 17:15.");

      return;
    }

    // need at least one day
    if (days.length === 0) {
      Alert.alert("Select days", "Choose at least one day.");

      return;
    }

    // check the stop and route are real
    const boardingStop = getTranslinkStop(boardingStopNumber);
    if (boardingStopNumber && !boardingStop) {
      Alert.alert(
        "Invalid boarding stop",
        "Select a new stop or remove the saved stop.",
      );
      return;
    }
    if (
      preferredRoute &&
      !getStopRoutes(boardingStop).includes(preferredRoute)
    ) {
      Alert.alert(
        "Invalid route",
        "Select a route available at this stop, or Any route.",
      );
      return;
    }

    // warn if the destination has no coordinates
    if (!destinationLocation) {
      Alert.alert(
        "Destination not linked",
        "You can save this commute without coordinates, but destination-specific weather will not be available.",
        [
          {
            text: "Go back",
            style: "cancel",
          },
          {
            text: "Save anyway",
            onPress: writeCommute,
          },
        ],
      );

      return;
    }

    await writeCommute();
  }

  // save the commute to firestore
  async function writeCommute() {
    if (!uid || busy || loading) {
      return;
    }

    const boardingStop = getTranslinkStop(boardingStopNumber);

    // empty values for anything that wasn't picked
    let originLatitude = null;
    let originLongitude = null;
    let originAddress = "";
    if (originLocation) {
      originLatitude = originLocation.latitude;
      originLongitude = originLocation.longitude;
      originAddress = originLocation.address || "";
    }

    let destinationLatitude = null;
    let destinationLongitude = null;
    let destinationAddress = "";
    if (destinationLocation) {
      destinationLatitude = destinationLocation.latitude;
      destinationLongitude = destinationLocation.longitude;
      destinationAddress = destinationLocation.address || "";
    }

    let stopRef = null;
    let stopId = null;
    let stopName = "";
    let route = "";
    if (boardingStop) {
      stopRef = boardingStop.ref;
      stopId = boardingStop.stopId;
      stopName = boardingStop.name;
      route = preferredRoute;
    }

    // the commute document, HomeScreen reads these fields too
    const commuteData = {
      name: name.trim(),
      origin: origin.trim(),
      destination: destination.trim(),
      time: time.trim(),
      days: days,
      originLatitude: originLatitude,
      originLongitude: originLongitude,
      originAddress: originAddress,
      destinationLatitude: destinationLatitude,
      destinationLongitude: destinationLongitude,
      destinationAddress: destinationAddress,
      boardingStopNumber: stopRef,
      boardingStopId: stopId,
      boardingStopName: stopName,
      preferredRoute: route,
    };

    setSaving(true);

    try {
      if (editingId === null) {
        // add a new commute
        await addDoc(collection(db, "users", uid, "commutes"), commuteData);
      } else {
        // update the old one
        await updateDoc(
          doc(db, "users", uid, "commutes", editingId),
          commuteData,
        );
      }

      // show all days if the filter would hide it
      if (filterDay !== null && !days.includes(filterDay)) {
        setFilterDay(null);
      }

      closeForm();

      // reload the list
      await loadCommutes();
    } catch (err) {
      console.log("Save commute failed:", err);

      Alert.alert("Save failed", err.message);
    } finally {
      setSaving(false);
    }
  }

  function editCommute(commute) {
    // fill the form with this commute
    setName(commute.name || "");
    setOrigin(commute.origin || "");
    setDestination(commute.destination || "");
    setTime(commute.time || "");

    if (Array.isArray(commute.days)) {
      setDays(commute.days);
    } else {
      setDays([1, 2, 3, 4, 5]);
    }

    // get the saved coordinates
    setOriginLocation(getSavedLocation(commute, "origin"));

    setDestinationLocation(getSavedLocation(commute, "destination"));

    // get the saved stop and route
    setBoardingStopNumber(String(commute.boardingStopNumber || ""));
    setPreferredRoute(String(commute.preferredRoute || ""));

    clearLocationResults();

    setEditingId(commute.id);
    setFormOpen(true);

    scrollToTop();
  }

  // confirm before deleting
  function confirmDelete(commute) {
    Alert.alert("Delete commute", "Delete " + commute.name + "?", [
      {
        text: "Cancel",
        style: "cancel",
      },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => removeCommute(commute.id),
      },
    ]);
  }

  async function removeCommute(id) {
    if (!uid || busy) {
      return;
    }

    setDeletingId(id);

    try {
      // delete it from firestore
      await deleteDoc(doc(db, "users", uid, "commutes", id));

      // close the form if we were editing it
      if (editingId === id) {
        closeForm();
      }

      await loadCommutes();
    } catch (err) {
      console.log("Delete commute failed:", err);

      Alert.alert("Delete failed", err.message);
    } finally {
      setDeletingId(null);
    }
  }

  // filter the commutes by day
  let visibleCommutes = commutes;
  if (filterDay !== null) {
    visibleCommutes = commutes.filter(
      (commute) =>
        Array.isArray(commute.days) && commute.days.includes(filterDay),
    );
  }

  const selectedDay = WEEKDAYS.find((day) => day.id === filterDay);

  // tapping the selected day again shows all days
  function pressFilterDay(id) {
    if (filterDay === id) {
      setFilterDay(null);
    } else {
      setFilterDay(id);
    }
  }

  let filterLabel = "All days";
  if (selectedDay) {
    filterLabel = selectedDay.label;
  }

  // search results only show under the field that was searched
  let originResults = [];
  let destinationResults = [];
  if (locationResults.field === "origin") {
    originResults = locationResults.items;
  } else if (locationResults.field === "destination") {
    destinationResults = locationResults.items;
  }

  let formTitle = "Edit commute";
  let saveText = "Save changes";
  if (editingId === null) {
    formTitle = "Add a commute";
    saveText = "Save commute";
  }

  let saveIcon = <Ionicons name="checkmark-outline" size={20} color="white" />;
  if (saving) {
    saveIcon = <ActivityIndicator color="white" />;
    saveText = "Saving...";
  }

  // show the add button, or the form
  let formContent;
  if (!formOpen) {
    formContent = (
      <Pressable
        accessibilityRole="button"
        onPress={openForm}
        disabled={busy}
        style={({ pressed }) => [
          styles.primaryButton,
          { backgroundColor: palette.primary },

          (pressed || busy) && styles.dimmed,
        ]}
      >
        <Ionicons name="add-circle-outline" size={22} color="white" />

        <Text style={styles.primaryText}>Add commute</Text>
      </Pressable>
    );
  } else {
    formContent = (
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            {formTitle}
          </Text>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close form"
            onPress={closeForm}
            disabled={busy}
            style={styles.iconButton}
          >
            <Ionicons name="close-outline" size={25} color={palette.muted} />
          </Pressable>
        </View>

        {/* commute name */}
        <FormField
          label="Commute name"
          placeholder="e.g. School"
          value={name}
          onChangeText={setName}
          editable={!busy}
        />

        {/* from */}
        <LocationField
          label="From"
          placeholder="e.g. Home or an address"
          value={origin}
          onChangeText={changeOrigin}
          location={originLocation}
          results={originResults}
          searching={locationTask === "origin"}
          locating={locationTask === "gps"}
          disabled={busy}
          onSearch={() => searchLocation("origin")}
          onSelect={(location) => selectLocation("origin", location)}
          onClear={() => clearLinkedLocation("origin")}
          onCurrentLocation={useCurrentLocation}
          savedPlaces={savedPlaces}
          onSelectSavedPlace={(place) =>
            selectSavedPlace("origin", place)
          }
          onSavePlace={saveSelectedPlace}
          accent={accent}
          dark={dark}
          tint={tint}
        />

        {/* to */}
        <LocationField
          label="To"
          placeholder="e.g. SFU Burnaby"
          value={destination}
          onChangeText={changeDestination}
          location={destinationLocation}
          results={destinationResults}
          searching={locationTask === "destination"}
          disabled={busy}
          onSearch={() => searchLocation("destination")}
          onSelect={(location) => selectLocation("destination", location)}
          onClear={() => clearLinkedLocation("destination")}
          savedPlaces={savedPlaces}
          onSelectSavedPlace={(place) =>
            selectSavedPlace("destination", place)
          }
          onSavePlace={saveSelectedPlace}
          accent={accent}
          dark={dark}
          tint={tint}
        />

        {/* openstreetmap credit */}
        <Text
          accessibilityRole="link"
          style={[styles.helperText, { textDecorationLine: "underline" }]}
          onPress={openLocationAttribution}
        >
          Location data © OpenStreetMap contributors
        </Text>

        {/* boarding stop and route */}
        <BoardingStopField
          key={editingId || "new"}
          originLocation={originLocation}
          savedStops={savedStops}
          stopNumber={boardingStopNumber}
          preferredRoute={preferredRoute}
          onSelect={selectBoardingStop}
          onClear={clearBoardingStop}
          onRouteChange={setPreferredRoute}
          disabled={busy}
          accent={accent}
          dark={dark}
          tint={tint}
        />

        {/* departure time */}
        <FormField
          label="Departure time (24-hour)"
          placeholder="08:30"
          value={time}
          onChangeText={setTime}
          maxLength={5}
          autoCapitalize="none"
          editable={!busy}
        />

        {/* repeat days */}
        <Text style={styles.fieldLabel}>Repeat on</Text>

        <View style={styles.daysRow}>
          {WEEKDAYS.map((day) => {
            const selected = days.includes(day.id);

            return (
              <Pressable
                key={day.id}
                accessibilityRole="button"
                accessibilityState={{
                  selected,
                  disabled: busy,
                }}
                onPress={() => toggleDay(day.id)}
                disabled={busy}
                style={[
                  styles.dayButton,

                  selected && {
                    backgroundColor: palette.primary,
                    borderColor: accent,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.dayText,
                    selected && styles.selectedText,
                  ]}
                >
                  {day.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* save button */}
        <Pressable
          accessibilityRole="button"
          onPress={saveCommute}
          disabled={busy || loading}
          style={[
            styles.primaryButton,
            { backgroundColor: palette.primary },

            (busy || loading) && styles.dimmed,
          ]}
        >
          {saveIcon}

          <Text style={styles.primaryText}>
            {saveText}
          </Text>
        </Pressable>
      </View>
    );
  }

  // text for when there are no commutes to show
  let emptyTitle = "No commutes yet";
  let emptyMessage = "Add a regular trip to start planning your week.";
  let emptyButtonText = "Add a commute";
  let emptyAction = openForm;
  let emptyDisabled = busy || formOpen;
  if (filterDay !== null) {
    emptyTitle = "No commutes on " + filterLabel;
    emptyMessage = "Choose another day or view all your saved trips.";
    emptyButtonText = "Show all days";
    emptyAction = () => setFilterDay(null);
    emptyDisabled = busy;
  }

  // pick what to show in the commute list
  let commuteContent;
  if (loading) {
    commuteContent = (
      <View style={styles.emptyCard}>
        <ActivityIndicator size="large" color={accent} />
      </View>
    );
  } else if (error) {
    commuteContent = (
      <View style={styles.emptyCard}>
        <Text style={styles.errorText}>{error}</Text>

        <Pressable
          accessibilityRole="button"
          onPress={loadCommutes}
          disabled={busy}
          style={styles.textAction}
        >
          <Text style={[styles.linkText, { color: dark }]}>
            Try again
          </Text>
        </Pressable>
      </View>
    );
  } else if (visibleCommutes.length === 0) {
    commuteContent = (
      <View style={styles.emptyCard}>
        <Ionicons name="calendar-outline" size={32} color={accent} />

        <Text style={styles.emptyTitle}>{emptyTitle}</Text>

        <Text style={styles.emptyText}>{emptyMessage}</Text>

        <Pressable
          accessibilityRole="button"
          disabled={emptyDisabled}
          onPress={emptyAction}
          style={styles.textAction}
        >
          <Text style={[styles.linkText, { color: dark }]}>
            {emptyButtonText}
          </Text>
        </Pressable>
      </View>
    );
  } else {
    commuteContent = visibleCommutes.map((commute) => {
      const hasDestination = validCoordinates(
        commute.destinationLatitude,
        commute.destinationLongitude,
      );

      // show if the destination has coordinates
      let statusIcon = "information-circle-outline";
      let statusColor = palette.muted;
      let statusText = "Edit to link destination";
      if (hasDestination) {
        statusIcon = "checkmark-circle-outline";
        statusColor = dark;
        statusText = "Destination linked";
      }

      // boarding stop details
      const hasBoardingStop = Boolean(commute.boardingStopNumber);
      let stopName = commute.boardingStopName || "Saved boarding stop";
      const stop = getTranslinkStop(commute.boardingStopNumber);
      if (stop && stop.name) {
        stopName = stop.name;
      }

      let routeText = "Any route";
      if (commute.preferredRoute) {
        routeText = "Route " + commute.preferredRoute;
      }

      let deleteText = "Delete";
      if (deletingId === commute.id) {
        deleteText = "Deleting...";
      }

      return (
        <View key={commute.id} style={styles.card}>
          {/* name and time */}
          <View style={styles.commuteHeader}>
            <View
              style={[styles.commuteIcon, { backgroundColor: tint }]}
            >
              <Ionicons
                name="calendar-outline"
                size={23}
                color={accent}
              />
            </View>

            <View style={styles.flex}>
              <Text style={styles.commuteName}>{commute.name}</Text>

              <Text style={styles.smallText}>Planned departure</Text>
            </View>

            <Text style={[styles.commuteTime, { color: dark }]}>
              {formatTime(commute.time, preferences.timeFormat)}
            </Text>
          </View>

          {/* from and to */}
          <View style={styles.routeRow}>
            <Ionicons
              name="location-outline"
              size={19}
              color={accent}
            />

            <Text style={styles.routeText}>
              {commute.origin} → {commute.destination}
            </Text>
          </View>

          {/* destination status */}
          <View style={styles.locationStatus}>
            <Ionicons name={statusIcon} size={17} color={statusColor} />
            <Text style={[styles.smallText, { color: statusColor }]}>
              {statusText}
            </Text>
          </View>

          {/* boarding stop */}
          {hasBoardingStop && (
            <View
              style={[
                styles.selectedLocation,
                { backgroundColor: tint },
              ]}
            >
              <View style={styles.routeRow}>
                <Ionicons name="bus-outline" size={20} color={accent} />
                <View style={styles.flex}>
                  <Text style={styles.resultName}>
                    {stopName}
                  </Text>
                  <Text style={styles.smallText}>
                    Stop #{commute.boardingStopNumber} ·{" "}
                    {routeText}
                  </Text>
                </View>
              </View>
            </View>
          )}

          {/* repeat days */}
          <View style={styles.repeatBox}>
            <Text style={styles.fieldLabel}>Repeat days</Text>

            <View
              style={styles.repeatRow}
              accessible
              accessibilityLabel={"Repeats: " + dayLabels(commute.days)}
            >
              {WEEKDAYS.map((day) => {
                const selected =
                  Array.isArray(commute.days) &&
                  commute.days.includes(day.id);

                return (
                  <View
                    key={day.id}
                    style={[
                      styles.repeatChip,

                      selected && {
                        backgroundColor: tint,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.repeatText,

                        selected && {
                          color: dark,
                          fontWeight: "700",
                        },
                      ]}
                    >
                      {day.label}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>

          {/* edit and delete buttons */}
          <View style={styles.actionsRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={"Edit " + commute.name}
              onPress={() => editCommute(commute)}
              disabled={busy}
              style={[
                styles.actionButton,
                { backgroundColor: tint },

                busy && styles.dimmed,
              ]}
            >
              <Ionicons name="create-outline" size={18} color={dark} />

              <Text style={[styles.linkText, { color: dark }]}>
                Edit
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={"Delete " + commute.name}
              onPress={() => confirmDelete(commute)}
              disabled={busy}
              style={[
                styles.actionButton,
                styles.deleteButton,

                busy && styles.dimmed,
              ]}
            >
              <Ionicons
                name="trash-outline"
                size={18}
                color={palette.danger}
              />

              <Text style={styles.deleteText}>
                {deleteText}
              </Text>
            </Pressable>
          </View>
        </View>
      );
    });
  }

  // ui
  return (
    <>
      <ScrollView
        ref={scrollRef}
        style={styles.screen}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scrollContent}
      >
        {/* header */}
        <View style={styles.header}>
          <Text style={[styles.title, { color: accent }]}>Schedule</Text>

          <Text style={styles.subtitle}>
            Save your regular trips for easy access.
          </Text>
        </View>

        {/* main content */}
        <View style={styles.dashboard}>
          {formContent}

          {/* saved places, hidden while the form is open */}
          {!formOpen && (
            <SavedPlacesPanel
              savedPlaces={savedPlaces}
              onAdd={() => openPlaceEditor()}
              onEdit={openPlaceEditor}
              onDelete={confirmDeletePlace}
              disabled={busy || !uid}
              accent={accent}
              dark={dark}
              tint={tint}
            />
          )}

          {/* day filter */}
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <View style={styles.flex}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>
                  Filter by day
                </Text>

                <Text style={styles.smallText}>
                  Find your regular trips for each day.
                </Text>
              </View>

              {/* all days button */}
              <Pressable
                accessibilityRole="button"
                accessibilityState={{
                  selected: filterDay === null,
                }}
                onPress={() => setFilterDay(null)}
                disabled={busy}
                style={[
                  styles.allButton,
                  { borderColor: accent },

                  filterDay === null && {
                    backgroundColor: palette.primary,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.dayText,
                    { color: dark },

                    filterDay === null && styles.selectedText,
                  ]}
                >
                  All days
                </Text>
              </Pressable>
            </View>

            {/* one button per day */}
            <View style={styles.daysRow}>
              {WEEKDAYS.map((day) => {
                const selected = filterDay === day.id;

                return (
                  <Pressable
                    key={day.id}
                    accessibilityRole="button"
                    accessibilityLabel={"Show " + day.label + " commutes"}
                    accessibilityState={{
                      selected,
                      disabled: busy,
                    }}
                    disabled={busy}
                    onPress={() => pressFilterDay(day.id)}
                    style={[
                      styles.dayButton,

                      selected && {
                        backgroundColor: palette.primary,
                        borderColor: accent,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.dayText, selected && styles.selectedText]}
                    >
                      {day.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* saved commutes header */}
          <View style={styles.rowBetween}>
            <View style={styles.flex}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                Saved commutes
              </Text>

              {!loading && !error && (
                <Text style={styles.smallText}>
                  {visibleCommutes.length} of {commutes.length} saved ·{" "}
                  {filterLabel}
                </Text>
              )}
            </View>

            {/* refresh button */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Refresh saved commutes"
              onPress={loadCommutes}
              disabled={busy || loading}
              style={[styles.refreshButton, { backgroundColor: tint }]}
            >
              <Ionicons name="refresh-outline" size={22} color={accent} />
            </Pressable>
          </View>

          {/* saved commutes list */}
          {commuteContent}
        </View>
      </ScrollView>
      {placeEditor && (
        <SavedPlaceEditor
          uid={uid}
          initial={placeEditor}
          onClose={() => setPlaceEditor(null)}
          accent={accent}
          dark={dark}
          tint={tint}
        />
      )}
    </>
  );
}
