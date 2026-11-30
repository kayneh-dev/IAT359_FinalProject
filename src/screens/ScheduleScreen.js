import { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import * as Location from "expo-location";

import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  updateDoc,
} from "firebase/firestore";

import { db, firebase_auth } from "../firebaseConfig";
import { themes } from "../theme";

// ==========================================
// THEME COLOURS
// ==========================================

// Match the colours used on HomeScreen.
const palettes = {
  [themes.red]: {
    primary: "#CC0633",
    dark: "#A6192E",
    tint: "#FCEEF1",
  },
  [themes.blue]: {
    primary: "#245C7C",
    dark: "#17435E",
    tint: "#EAF3F8",
  },
  [themes.green]: {
    primary: "#24613C",
    dark: "#19472C",
    tint: "#EDF5EF",
  },
};

// ==========================================
// WEEKDAY DATA
// ==========================================

// JavaScript Date uses 0 for Sunday and 1 for Monday.
const WEEKDAYS = [
  { id: 1, label: "Mon" },
  { id: 2, label: "Tue" },
  { id: 3, label: "Wed" },
  { id: 4, label: "Thu" },
  { id: 5, label: "Fri" },
  { id: 6, label: "Sat" },
  { id: 0, label: "Sun" },
];

// Convert weekday IDs into readable text.
function dayLabels(days) {
  if (!Array.isArray(days) || !days.length) {
    return "No days selected";
  }

  return WEEKDAYS.filter((day) => days.includes(day.id))
    .map((day) => day.label)
    .join(", ");
}

// ==========================================
// LOCATION HELPER FUNCTIONS
// ==========================================

// Check whether the coordinates are valid.
function validCoordinates(latitude, longitude) {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

// Expand common abbreviations before searching.
function prepareSearchQuery(query) {
  return query
    .trim()
    .replace(/\bSFU\b/gi, "Simon Fraser University")
    .replace(/\bUBC\b/gi, "University of British Columbia");
}

// Convert the Photon API result into a readable address.
function formatPhotonAddress(properties) {
  const street = [properties.housenumber, properties.street]
    .filter(Boolean)
    .join(" ");

  const parts = [
    properties.name,
    street,
    properties.district,
    properties.city ||
      properties.town ||
      properties.village ||
      properties.county,
    properties.state,
    properties.postcode,
    properties.country,
  ];

  // Remove empty values and duplicate address components.
  return [...new Set(parts.filter(Boolean))].join(", ");
}

// Retrieve previously saved coordinates from Firestore.
// Older commute documents may not contain these fields.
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

// ==========================================
// REUSABLE FORM INPUT COMPONENT
// ==========================================

function FormField({ label, ...props }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>

      <TextInput
        style={styles.input}
        accessibilityLabel={label}
        placeholderTextColor="#737373"
        {...props}
      />
    </View>
  );
}

// ==========================================
// REUSABLE LOCATION INPUT COMPONENT
// ==========================================

// This component is used for both origin and destination.
function LocationField({
  label,
  placeholder,
  value,
  onChangeText,
  location,
  results,
  searching,
  locating,
  disabled,
  onSearch,
  onSelect,
  onClear,
  onCurrentLocation,
  accent,
  dark,
  tint,
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>

      {/* Location input and search button */}
      <View style={styles.locationInputRow}>
        <TextInput
          style={[styles.input, styles.locationInput]}
          placeholder={placeholder}
          placeholderTextColor="#737373"
          accessibilityLabel={label}
          value={value}
          onChangeText={onChangeText}
          editable={!disabled}
          returnKeyType="search"
          onSubmitEditing={() => {
            if (!disabled && value.trim()) {
              onSearch();
            }
          }}
        />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Search ${label}`}
          disabled={disabled || !value.trim()}
          onPress={onSearch}
          style={[
            styles.searchButton,
            { backgroundColor: accent },

            (disabled || !value.trim()) && styles.dimmed,
          ]}
        >
          {searching ? (
            <ActivityIndicator color="white" />
          ) : (
            <Ionicons name="search-outline" size={22} color="white" />
          )}
        </Pressable>
      </View>

      {/* Use the device's GPS as the origin */}
      {onCurrentLocation && (
        <Pressable
          accessibilityRole="button"
          onPress={onCurrentLocation}
          disabled={disabled}
          style={[styles.locationAction, disabled && styles.dimmed]}
        >
          {locating ? (
            <ActivityIndicator color={accent} />
          ) : (
            <Ionicons name="locate-outline" size={20} color={accent} />
          )}

          <Text style={[styles.linkText, { color: dark }]}>
            {locating ? "Getting location..." : "Use current location"}
          </Text>
        </Pressable>
      )}

      {/* Display the search results from Photon */}
      {results.length > 0 && (
        <View style={styles.resultsBox}>
          <Text style={styles.resultsTitle}>Select a matching location</Text>

          {results.map((result, index) => (
            <Pressable
              key={result.latitude + "," + result.longitude + "-" + index}
              accessibilityRole="button"
              disabled={disabled}
              onPress={() => onSelect(result)}
              style={[styles.resultRow, index > 0 && styles.resultDivider]}
            >
              <Ionicons name="location-outline" size={22} color={accent} />

              <View style={styles.flex}>
                <Text style={styles.resultName}>
                  {result.address || "Location match " + (index + 1)}
                </Text>
              </View>

              <Ionicons name="chevron-forward" size={17} color="#54585A" />
            </Pressable>
          ))}
        </View>
      )}

      {/* Display the location selected by the user */}
      {location ? (
        <View style={[styles.selectedLocation, { backgroundColor: tint }]}>
          <View style={styles.locationAction}>
            <Ionicons name="checkmark-circle-outline" size={20} color={dark} />

            <Text style={[styles.linkText, { color: dark }]}>
              Selected location
            </Text>
          </View>

          {/* Display the address instead of raw coordinates */}
          <Text style={styles.resultName}>{location.address || value}</Text>

          <Pressable
            accessibilityRole="button"
            onPress={onClear}
            disabled={disabled}
            style={styles.clearLocation}
          >
            <Text style={[styles.linkText, { color: dark }]}>
              Change location
            </Text>
          </Pressable>
        </View>
      ) : results.length === 0 ? (
        <Text style={styles.helperText}>
          Enter a place name or address and tap search.
        </Text>
      ) : null}
    </View>
  );
}

// ==========================================
// SCHEDULE SCREEN
// ==========================================

export default function ScheduleScreen({ color }) {
  const scrollRef = useRef(null);

  const uid = firebase_auth.currentUser?.uid;

  const {
    primary: accent,
    dark,
    tint,
  } = palettes[color] ?? palettes[themes.red];

  // ==========================================
  // STATE MANAGEMENT
  // ==========================================

  // Form state
  const [formOpen, setFormOpen] = useState(false);

  const [name, setName] = useState("");
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [time, setTime] = useState("");

  const [days, setDays] = useState([1, 2, 3, 4, 5]);

  const [editingId, setEditingId] = useState(null);

  // Geographic location state
  const [originLocation, setOriginLocation] = useState(null);

  const [destinationLocation, setDestinationLocation] = useState(null);

  // Store the search results and which input they belong to.
  const [locationResults, setLocationResults] = useState({
    field: null,
    items: [],
  });

  // Track whether a location search or GPS request is running.
  const [locationTask, setLocationTask] = useState(null);

  // Firestore state
  const [commutes, setCommutes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [error, setError] = useState("");

  // Weekday filtering
  // null means all days are displayed.
  const [filterDay, setFilterDay] = useState(null);

  const busy = saving || deletingId !== null || locationTask !== null;

  // ==========================================
  // READ COMMUTES FROM FIRESTORE
  // ==========================================

  const loadCommutes = useCallback(async () => {
    setLoading(true);
    setError("");

    if (!uid) {
      setCommutes([]);
      setError("Please sign in to view your commutes.");
      setLoading(false);
      return;
    }

    try {
      // Retrieve the signed-in user's commute collection.
      const snapshot = await getDocs(collection(db, "users", uid, "commutes"));

      // Convert Firestore documents into JavaScript objects.
      const list = snapshot.docs.map((item) => ({
        id: item.id,
        ...item.data(),
      }));

      // Sort commutes by departure time.
      list.sort((a, b) => (a.time || "").localeCompare(b.time || ""));

      setCommutes(list);
    } catch (err) {
      console.log("Load commutes failed:", err);

      setError("Could not load commutes: " + err.message);
    } finally {
      setLoading(false);
    }
  }, [uid]);

  // Reload saved commutes whenever Schedule becomes active.
  useFocusEffect(
    useCallback(() => {
      loadCommutes();
    }, [loadCommutes]),
  );

  // ==========================================
  // FORM MANAGEMENT
  // ==========================================

  function clearLocationResults() {
    setLocationResults({
      field: null,
      items: [],
    });
  }

  // Reset all form inputs.
  function clearForm() {
    setName("");
    setOrigin("");
    setDestination("");
    setTime("");

    setDays([1, 2, 3, 4, 5]);

    setOriginLocation(null);
    setDestinationLocation(null);

    clearLocationResults();

    setEditingId(null);
  }

  // Close the add/edit form.
  function closeForm() {
    clearForm();
    setFormOpen(false);
  }

  // Open the form for a new commute.
  function openForm() {
    clearForm();

    // Automatically select the filtered weekday.
    if (filterDay !== null) {
      setDays([filterDay]);
    }

    setFormOpen(true);

    scrollRef.current?.scrollTo({
      y: 0,
      animated: true,
    });
  }

  // Select or deselect a weekday.
  function toggleDay(id) {
    setDays((current) =>
      current.includes(id)
        ? current.filter((day) => day !== id)
        : [...current, id],
    );
  }

  // ==========================================
  // LOCATION INPUT MANAGEMENT
  // ==========================================

  // Clear the old coordinates when the origin text changes.
  function changeOrigin(text) {
    setOrigin(text);
    setOriginLocation(null);
    clearLocationResults();
  }

  // Clear the old coordinates when the destination changes.
  function changeDestination(text) {
    setDestination(text);
    setDestinationLocation(null);
    clearLocationResults();
  }

  // Store the location selected by the user.
  function selectLocation(field, location) {
    if (field === "origin") {
      setOriginLocation(location);
    } else {
      setDestinationLocation(location);
    }

    clearLocationResults();
  }

  // Remove the linked location without deleting the text.
  function clearLinkedLocation(field) {
    if (field === "origin") {
      setOriginLocation(null);
    } else {
      setDestinationLocation(null);
    }

    clearLocationResults();
  }

  // ==========================================
  // LOCATION SEARCH / PHOTON API
  // ==========================================

  // Search for a place name or address using
  // Photon and OpenStreetMap data.
  async function searchLocation(field) {
    if (busy) return;

    // Determine which location input is being searched.
    const query = field === "origin" ? origin.trim() : destination.trim();

    if (!query) {
      Alert.alert("Enter a location", "Enter a place name or address first.");

      return;
    }

    // Expand common abbreviations such as SFU.
    const searchQuery = prepareSearchQuery(query);

    // Start the loading state.
    setLocationTask(field);

    // Remove any previously selected location.
    // This prevents incorrect old coordinates from remaining.
    clearLinkedLocation(field);

    try {
      // ==========================================
      // PREPARE THE API REQUEST
      // ==========================================

      const baseUrl = "https://photon.komoot.io/api/";

      // Restrict results to the Metro Vancouver area.
      // Bounding box format:
      // min longitude, min latitude,
      // max longitude, max latitude.
      const boundingBox = "-123.4,49.0,-122.35,49.55";

      // Construct the API request URL.
      // Limit the number of search results to 5.
      const url =
        baseUrl +
        "?q=" +
        encodeURIComponent(searchQuery) +
        "&limit=5" +
        "&lang=en" +
        "&lat=49.25" +
        "&lon=-123.0" +
        "&bbox=" +
        encodeURIComponent(boundingBox);

      // ==========================================
      // RETRIEVE LOCATION DATA
      // ==========================================

      // Send an HTTP request to the Photon server.
      const response = await fetch(url);

      // Check whether the request was successful.
      if (!response.ok) {
        throw new Error("Location server returned " + response.status);
      }

      // Convert the JSON response into a JavaScript object.
      const data = await response.json();

      // Check whether the response contains search results.
      if (!Array.isArray(data.features) || data.features.length === 0) {
        Alert.alert(
          "Location not found",
          "Try entering the full place name or street address.",
        );

        return;
      }

      // ==========================================
      // PROCESS THE RETRIEVED DATA
      // ==========================================

      const results = [];

      data.features.forEach((feature) => {
        const coordinates = feature.geometry?.coordinates;

        const properties = feature.properties || {};

        if (feature.geometry?.type !== "Point" || !Array.isArray(coordinates)) {
          return;
        }

        // GeoJSON stores longitude first,
        // followed by latitude.
        const longitude = coordinates[0];
        const latitude = coordinates[1];

        // Ignore invalid coordinates.
        if (!validCoordinates(latitude, longitude)) {
          return;
        }

        // Convert the API properties into a readable address.
        const address = formatPhotonAddress(properties);

        if (!address) {
          return;
        }

        // Add the location to the results array.
        results.push({
          latitude: latitude,
          longitude: longitude,
          address: address,
        });
      });

      if (results.length === 0) {
        Alert.alert(
          "Location not found",
          "No matching locations were found. Try a more specific search.",
        );

        return;
      }

      // ==========================================
      // UPDATE THE USER INTERFACE
      // ==========================================

      // Store the results in React state.
      // The user must select the correct location.
      setLocationResults({
        field: field,
        items: results,
      });

      console.log("Locations found:", results.length);
    } catch (err) {
      console.log("Location search failed:", err.message);

      Alert.alert(
        "Search failed",
        "Could not retrieve locations. Check your connection and try again.",
      );
    } finally {
      // Stop the loading indicator.
      setLocationTask(null);
    }
  }

  // ==========================================
  // CURRENT LOCATION / GPS
  // ==========================================

  // Expo Location is still used to access native GPS.
  // Photon is only used for manual location searches.
  async function useCurrentLocation() {
    if (busy) return;

    setLocationTask("gps");
    clearLocationResults();

    try {
      // Request permission to access the device location.
      const { status } = await Location.requestForegroundPermissionsAsync();

      if (status !== "granted") {
        Alert.alert(
          "Permission denied",
          "Please allow location access to use your current location.",
        );

        return;
      }

      // Retrieve the device's current GPS coordinates.
      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      const latitude = location.coords.latitude;

      const longitude = location.coords.longitude;

      if (!validCoordinates(latitude, longitude)) {
        throw new Error("Invalid location coordinates.");
      }

      // Keep the existing label, such as Home.
      // If the input is empty, use Current location.
      setOrigin(origin.trim() || "Current location");

      // Store the GPS coordinates in React state.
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

  // ==========================================
  // CREATE AND UPDATE COMMUTES
  // ==========================================

  async function saveCommute() {
    if (busy || loading) return;

    // Check whether the user is authenticated.
    if (!uid) {
      Alert.alert("Sign in required", "Please sign in first.");

      return;
    }

    // Validate required text fields.
    if (!name.trim() || !origin.trim() || !destination.trim()) {
      Alert.alert(
        "Missing information",
        "Enter a name, origin, and destination.",
      );

      return;
    }

    // Validate the 24-hour time format.
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time.trim())) {
      Alert.alert("Invalid time", "Use 24-hour time, such as 08:30 or 17:15.");

      return;
    }

    // At least one weekday must be selected.
    if (days.length === 0) {
      Alert.alert("Select days", "Choose at least one day.");

      return;
    }

    // A text-only commute can still be saved.
    // Destination coordinates will be needed
    // for destination-specific weather later.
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

  // Write the validated commute into Firestore.
  async function writeCommute() {
    if (!uid || busy || loading) return;

    // Prepare the commute document.
    // Keep the existing fields for HomeScreen.
    const commuteData = {
      name: name.trim(),
      origin: origin.trim(),
      destination: destination.trim(),
      time: time.trim(),
      days: [...days],

      // Origin geographic information.
      originLatitude: originLocation?.latitude ?? null,

      originLongitude: originLocation?.longitude ?? null,

      originAddress: originLocation?.address || "",

      // Destination geographic information.
      destinationLatitude: destinationLocation?.latitude ?? null,

      destinationLongitude: destinationLocation?.longitude ?? null,

      destinationAddress: destinationLocation?.address || "",
    };

    setSaving(true);

    try {
      if (editingId === null) {
        // CREATE: Add a new commute document.
        await addDoc(collection(db, "users", uid, "commutes"), commuteData);
      } else {
        // UPDATE: Modify the existing document.
        await updateDoc(
          doc(db, "users", uid, "commutes", editingId),
          commuteData,
        );
      }

      // Show all days if the saved commute does not
      // match the currently selected weekday filter.
      if (filterDay !== null && !days.includes(filterDay)) {
        setFilterDay(null);
      }

      closeForm();

      // Retrieve the updated database records.
      await loadCommutes();
    } catch (err) {
      console.log("Save commute failed:", err);

      Alert.alert("Save failed", err.message);
    } finally {
      setSaving(false);
    }
  }

  // ==========================================
  // EDIT COMMUTE
  // ==========================================

  function editCommute(commute) {
    // Fill the form with the existing commute data.
    setName(commute.name || "");
    setOrigin(commute.origin || "");
    setDestination(commute.destination || "");
    setTime(commute.time || "");

    setDays(Array.isArray(commute.days) ? [...commute.days] : [1, 2, 3, 4, 5]);

    // Retrieve previously saved geographic information.
    setOriginLocation(getSavedLocation(commute, "origin"));

    setDestinationLocation(getSavedLocation(commute, "destination"));

    clearLocationResults();

    setEditingId(commute.id);
    setFormOpen(true);

    // Return to the top of the screen.
    scrollRef.current?.scrollTo({
      y: 0,
      animated: true,
    });
  }

  // ==========================================
  // DELETE COMMUTE
  // ==========================================

  // Ask for confirmation before deleting.
  function confirmDelete(commute) {
    Alert.alert("Delete commute", `Delete "${commute.name}"?`, [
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
    if (!uid || busy) return;

    setDeletingId(id);

    try {
      // DELETE: Remove the selected Firestore document.
      await deleteDoc(doc(db, "users", uid, "commutes", id));

      // Close the form if the deleted commute
      // is currently being edited.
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

  // ==========================================
  // WEEKDAY FILTERING
  // ==========================================

  // Filter the array already retrieved from Firestore.
  // No additional database request is required.
  const visibleCommutes =
    filterDay === null
      ? commutes
      : commutes.filter(
          (commute) =>
            Array.isArray(commute.days) && commute.days.includes(filterDay),
        );

  const selectedDay = WEEKDAYS.find((day) => day.id === filterDay);

  // ==========================================
  // USER INTERFACE
  // ==========================================

  return (
    <ScrollView
      ref={scrollRef}
      style={styles.screen}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.scrollContent}
    >
      {/* ORIGINAL HEADER */}
      <View style={styles.header}>
        <Text style={[styles.title, { color: accent }]}>Schedule</Text>

        <Text style={styles.subtitle}>
          Save your regular trips for easy access.
        </Text>
      </View>

      {/* MAIN DASHBOARD */}
      <View style={styles.dashboard}>
        {/* =====================================
            ADD COMMUTE BUTTON
        ===================================== */}

        {!formOpen ? (
          <Pressable
            accessibilityRole="button"
            onPress={openForm}
            disabled={busy}
            style={({ pressed }) => [
              styles.primaryButton,
              { backgroundColor: accent },

              (pressed || busy) && styles.dimmed,
            ]}
          >
            <Ionicons name="add-circle-outline" size={22} color="white" />

            <Text style={styles.primaryText}>Add commute</Text>
          </Pressable>
        ) : (
          /* =====================================
             ADD / EDIT COMMUTE FORM
          ===================================== */

          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                {editingId === null ? "Add a commute" : "Edit commute"}
              </Text>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close form"
                onPress={closeForm}
                disabled={busy}
                style={styles.iconButton}
              >
                <Ionicons name="close-outline" size={25} color="#54585A" />
              </Pressable>
            </View>

            {/* Commute name */}
            <FormField
              label="Commute name"
              placeholder="e.g. School"
              value={name}
              onChangeText={setName}
              editable={!busy}
            />

            {/* Origin location */}
            <LocationField
              label="From"
              placeholder="e.g. Home or an address"
              value={origin}
              onChangeText={changeOrigin}
              location={originLocation}
              results={
                locationResults.field === "origin" ? locationResults.items : []
              }
              searching={locationTask === "origin"}
              locating={locationTask === "gps"}
              disabled={busy}
              onSearch={() => searchLocation("origin")}
              onSelect={(location) => selectLocation("origin", location)}
              onClear={() => clearLinkedLocation("origin")}
              onCurrentLocation={useCurrentLocation}
              accent={accent}
              dark={dark}
              tint={tint}
            />

            {/* Destination location */}
            <LocationField
              label="To"
              placeholder="e.g. SFU Burnaby"
              value={destination}
              onChangeText={changeDestination}
              location={destinationLocation}
              results={
                locationResults.field === "destination"
                  ? locationResults.items
                  : []
              }
              searching={locationTask === "destination"}
              disabled={busy}
              onSearch={() => searchLocation("destination")}
              onSelect={(location) => selectLocation("destination", location)}
              onClear={() => clearLinkedLocation("destination")}
              accent={accent}
              dark={dark}
              tint={tint}
            />

            {/* OpenStreetMap attribution */}
            <Text
              accessibilityRole="link"
              style={[styles.helperText, { textDecorationLine: "underline" }]}
              onPress={() =>
                Linking.openURL(
                  "https://www.openstreetmap.org/copyright",
                ).catch((err) =>
                  console.log("Could not open attribution:", err),
                )
              }
            >
              Location data © OpenStreetMap contributors
            </Text>

            {/* Departure time */}
            <FormField
              label="Departure time (24-hour)"
              placeholder="08:30"
              value={time}
              onChangeText={setTime}
              maxLength={5}
              autoCapitalize="none"
              editable={!busy}
            />

            {/* Recurring weekday selection */}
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
                        backgroundColor: accent,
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

            {/* Save button */}
            <Pressable
              accessibilityRole="button"
              onPress={saveCommute}
              disabled={busy || loading}
              style={[
                styles.primaryButton,
                { backgroundColor: accent },

                (busy || loading) && styles.dimmed,
              ]}
            >
              {saving ? (
                <ActivityIndicator color="white" />
              ) : (
                <Ionicons name="checkmark-outline" size={20} color="white" />
              )}

              <Text style={styles.primaryText}>
                {saving
                  ? "Saving..."
                  : editingId === null
                    ? "Save commute"
                    : "Save changes"}
              </Text>
            </Pressable>
          </View>
        )}

        {/* =====================================
            WEEKDAY FILTER
        ===================================== */}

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

            {/* All days button */}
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
                  backgroundColor: accent,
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

          {/* Individual weekday filter buttons */}
          <View style={styles.daysRow}>
            {WEEKDAYS.map((day) => {
              const selected = filterDay === day.id;

              return (
                <Pressable
                  key={day.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Show ${day.label} commutes`}
                  accessibilityState={{
                    selected,
                    disabled: busy,
                  }}
                  disabled={busy}
                  onPress={() => setFilterDay(selected ? null : day.id)}
                  style={[
                    styles.dayButton,

                    selected && {
                      backgroundColor: accent,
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

        {/* =====================================
            SAVED COMMUTES HEADER
        ===================================== */}

        <View style={styles.rowBetween}>
          <View style={styles.flex}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              Saved commutes
            </Text>

            {!loading && !error && (
              <Text style={styles.smallText}>
                {visibleCommutes.length} of {commutes.length} saved ·{" "}
                {selectedDay ? selectedDay.label : "All days"}
              </Text>
            )}
          </View>

          {/* Refresh saved commutes */}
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

        {/* =====================================
            SAVED COMMUTES LIST
        ===================================== */}

        {loading ? (
          /* Loading state */

          <View style={styles.emptyCard}>
            <ActivityIndicator size="large" color={accent} />
          </View>
        ) : error ? (
          /* Error state */

          <View style={styles.emptyCard}>
            <Text style={styles.errorText}>{error}</Text>

            <Pressable
              accessibilityRole="button"
              onPress={loadCommutes}
              disabled={busy}
              style={styles.textAction}
            >
              <Text style={[styles.linkText, { color: dark }]}>Try again</Text>
            </Pressable>
          </View>
        ) : visibleCommutes.length === 0 ? (
          /* Empty state */

          <View style={styles.emptyCard}>
            <Ionicons name="calendar-outline" size={32} color={accent} />

            <Text style={styles.emptyTitle}>
              {filterDay === null
                ? "No commutes yet"
                : `No commutes on ${selectedDay?.label}`}
            </Text>

            <Text style={styles.emptyText}>
              {filterDay === null
                ? "Add a regular trip to start planning your week."
                : "Choose another day or view all your saved trips."}
            </Text>

            <Pressable
              accessibilityRole="button"
              disabled={busy || (filterDay === null && formOpen)}
              onPress={filterDay === null ? openForm : () => setFilterDay(null)}
              style={styles.textAction}
            >
              <Text style={[styles.linkText, { color: dark }]}>
                {filterDay === null ? "Add a commute" : "Show all days"}
              </Text>
            </Pressable>
          </View>
        ) : (
          /* Display each saved commute */

          visibleCommutes.map((commute) => {
            // Check whether the destination has coordinates.
            const hasDestination = validCoordinates(
              commute.destinationLatitude,
              commute.destinationLongitude,
            );

            return (
              <View key={commute.id} style={styles.card}>
                {/* Commute name and departure time */}
                <View style={styles.commuteHeader}>
                  <View style={[styles.commuteIcon, { backgroundColor: tint }]}>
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
                    {commute.time}
                  </Text>
                </View>

                {/* Origin and destination */}
                <View style={styles.routeRow}>
                  <Ionicons name="location-outline" size={19} color={accent} />

                  <Text style={styles.routeText}>
                    {commute.origin} → {commute.destination}
                  </Text>
                </View>

                {/* Destination location status */}
                {hasDestination ? (
                  <View style={styles.locationStatus}>
                    <Ionicons
                      name="checkmark-circle-outline"
                      size={17}
                      color={dark}
                    />

                    <Text style={[styles.smallText, { color: dark }]}>
                      Destination linked
                    </Text>
                  </View>
                ) : (
                  <View style={styles.locationStatus}>
                    <Ionicons
                      name="information-circle-outline"
                      size={17}
                      color="#54585A"
                    />

                    <Text style={styles.smallText}>
                      Edit to link destination
                    </Text>
                  </View>
                )}

                {/* Recurring weekdays */}
                <View style={styles.repeatBox}>
                  <Text style={styles.fieldLabel}>Repeat days</Text>

                  <View
                    style={styles.repeatRow}
                    accessible
                    accessibilityLabel={`Repeats: ${dayLabels(commute.days)}`}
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

                  <Text style={styles.smallText}>
                    {dayLabels(commute.days)}
                  </Text>
                </View>

                {/* Edit and delete buttons */}
                <View style={styles.actionsRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Edit ${commute.name}`}
                    onPress={() => editCommute(commute)}
                    disabled={busy}
                    style={[
                      styles.actionButton,
                      { backgroundColor: tint },

                      busy && styles.dimmed,
                    ]}
                  >
                    <Ionicons name="create-outline" size={18} color={dark} />

                    <Text style={[styles.linkText, { color: dark }]}>Edit</Text>
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${commute.name}`}
                    onPress={() => confirmDelete(commute)}
                    disabled={busy}
                    style={[
                      styles.actionButton,
                      styles.deleteButton,

                      busy && styles.dimmed,
                    ]}
                  >
                    <Ionicons name="trash-outline" size={18} color="#A6192E" />

                    <Text style={styles.deleteText}>
                      {deletingId === commute.id ? "Deleting..." : "Delete"}
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })
        )}
      </View>
    </ScrollView>
  );
}

// ==========================================
// STYLES
// ==========================================

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#F2F2F2",
  },

  scrollContent: {
    paddingBottom: 36,
  },

  // ==========================================
  // HEADER
  // ==========================================

  header: {
    paddingTop: 64,
    paddingHorizontal: 20,
    paddingBottom: 20,
    backgroundColor: "white",
  },

  title: {
    fontSize: 28,
    fontWeight: "bold",
  },

  subtitle: {
    color: "#54585A",
    marginTop: 5,
  },

  // ==========================================
  // MAIN DASHBOARD
  // ==========================================

  dashboard: {
    paddingHorizontal: 20,
    paddingTop: 16,
    gap: 14,
  },

  card: {
    backgroundColor: "white",
    borderRadius: 20,
    padding: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#E0E0E0",
    gap: 12,
  },

  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },

  flex: {
    flex: 1,
  },

  sectionTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: "#000000",
  },

  smallText: {
    fontSize: 12,
    color: "#54585A",
    marginTop: 3,
  },

  // ==========================================
  // PRIMARY BUTTONS
  // ==========================================

  primaryButton: {
    minHeight: 52,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: 12,
  },

  primaryText: {
    fontSize: 15,
    fontWeight: "700",
    color: "white",
  },

  dimmed: {
    opacity: 0.55,
  },

  iconButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },

  // ==========================================
  // FORM INPUTS
  // ==========================================

  field: {
    gap: 6,
  },

  fieldLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: "#252525",
  },

  input: {
    minHeight: 46,
    backgroundColor: "#F7F7F7",
    borderWidth: 1,
    borderColor: "#D8D8D8",
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: "#000000",
    fontSize: 15,
  },

  helperText: {
    fontSize: 11,
    color: "#54585A",
    lineHeight: 16,
  },

  // ==========================================
  // LOCATION SEARCH
  // ==========================================

  locationInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },

  locationInput: {
    flex: 1,
    minWidth: 0,
  },

  searchButton: {
    width: 46,
    height: 46,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },

  locationAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    minHeight: 32,
  },

  resultsBox: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D8D8D8",
    borderRadius: 12,
    paddingHorizontal: 10,
  },

  resultsTitle: {
    fontSize: 12,
    fontWeight: "700",
    color: "#54585A",
    paddingTop: 10,
    paddingBottom: 5,
  },

  resultRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingVertical: 12,
  },

  resultDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: "#D8D8D8",
  },

  resultName: {
    fontSize: 13,
    fontWeight: "600",
    color: "#252525",
  },

  selectedLocation: {
    padding: 11,
    borderRadius: 11,
    gap: 4,
  },

  clearLocation: {
    minHeight: 36,
    justifyContent: "center",
    alignSelf: "flex-start",
  },

  locationStatus: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },

  // ==========================================
  // WEEKDAY BUTTONS AND FILTER
  // ==========================================

  // Keep all seven days in the same row.
  daysRow: {
    flexDirection: "row",
    flexWrap: "nowrap",
    gap: 4,
  },

  dayButton: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    borderWidth: 1,
    borderColor: "#D8D8D8",
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 0,
  },

  dayText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#54585A",
  },

  selectedText: {
    color: "white",
  },

  allButton: {
    minHeight: 44,
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
  },

  refreshButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
  },

  // ==========================================
  // SAVED COMMUTE CARDS
  // ==========================================

  commuteHeader: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 10,
  },

  commuteIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },

  commuteName: {
    fontSize: 17,
    fontWeight: "700",
    color: "#000000",
  },

  commuteTime: {
    fontSize: 25,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },

  routeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },

  routeText: {
    flex: 1,
    color: "#252525",
    fontSize: 14,
  },

  // ==========================================
  // RECURRING WEEKDAY INDICATORS
  // ==========================================

  repeatBox: {
    backgroundColor: "#F7F7F7",
    borderRadius: 11,
    padding: 10,
    gap: 6,
  },

  repeatRow: {
    flexDirection: "row",
    flexWrap: "nowrap",
    gap: 4,
  },

  repeatChip: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    borderRadius: 7,
    paddingVertical: 6,
    backgroundColor: "#EAEAEA",
  },

  repeatText: {
    fontSize: 11,
    color: "#54585A",
  },

  // ==========================================
  // EDIT AND DELETE BUTTONS
  // ==========================================

  actionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 9,
  },

  actionButton: {
    flexGrow: 1,
    flexBasis: 100,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 8,
    borderRadius: 10,
  },

  deleteButton: {
    borderWidth: 1,
    borderColor: "#E9CDD2",
    backgroundColor: "white",
  },

  linkText: {
    fontSize: 13,
    fontWeight: "700",
  },

  deleteText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#A6192E",
  },

  // ==========================================
  // LOADING, EMPTY, AND ERROR STATES
  // ==========================================

  emptyCard: {
    backgroundColor: "white",
    borderRadius: 20,
    padding: 22,
    alignItems: "center",
    gap: 8,
  },

  emptyTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: "#000000",
    textAlign: "center",
  },

  emptyText: {
    fontSize: 13,
    color: "#54585A",
    textAlign: "center",
  },

  textAction: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },

  errorText: {
    color: "#A6192E",
    fontSize: 13,
    textAlign: "center",
  },
});
