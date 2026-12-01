import { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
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
import { useThemedStyles } from "../theme";
import { defaultPreferences, formatTime } from "../units";
import { getNearbyTranslinkStops, getTranslinkStop } from "../translinkStops";
import { useSavedStops } from "../savedStops";
import {
  DEFAULT_PLACES,
  PLACE_CATEGORIES,
  placeIcon,
  savePlace,
  removePlace,
  useSavedPlaces,
} from "../savedPlaces";

// ==========================================
// THEME COLOURS
// ==========================================

// Match the colours used on HomeScreen.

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

// ==========================================
// SHARED PHOTON LOCATION SEARCH
// ==========================================

async function findPhotonLocations(query) {
  const searchQuery = prepareSearchQuery(query);
  if (!searchQuery) return [];

  // Keep the same geographic search area used by the commute form.
  const boundingBox = "-123.4,49.0,-122.35,49.55";
  const url =
    "https://photon.komoot.io/api/?q=" +
    encodeURIComponent(searchQuery) +
    "&limit=5&lang=en&lat=49.25&lon=-123.0&bbox=" +
    encodeURIComponent(boundingBox);

  // Avoid leaving the form stuck in a loading state if the server is slow.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok)
      throw new Error("Location server returned " + response.status);
    const data = await response.json();
    const results = [];
    for (const feature of Array.isArray(data.features) ? data.features : []) {
      const coordinates = feature?.geometry?.coordinates;
      if (feature?.geometry?.type !== "Point" || !Array.isArray(coordinates))
        continue;
      // GeoJSON stores longitude before latitude.
      const [longitude, latitude] = coordinates;
      if (!validCoordinates(latitude, longitude)) continue;
      const address = formatPhotonAddress(feature.properties || {});
      if (address) results.push({ latitude, longitude, address });
    }
    return results;
  } finally {
    clearTimeout(timer);
  }
}

function openLocationAttribution() {
  Linking.openURL("https://www.openstreetmap.org/copyright").catch(() => {});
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
  const { palette, styles } = useThemedStyles(createStyles);
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>

      <TextInput
        style={styles.input}
        accessibilityLabel={label}
        placeholderTextColor={palette.placeholder}
        keyboardAppearance={palette.powerSaving ? "dark" : "light"}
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
  savedPlaces,
  onSelectSavedPlace,
  onSavePlace,
  accent,
  dark,
  tint,
}) {
  const { palette, styles } = useThemedStyles(createStyles);
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>

      {/* Location input and search button */}
      <View style={styles.locationInputRow}>
        <TextInput
          style={[styles.input, styles.locationInput]}
          placeholder={placeholder}
          placeholderTextColor={palette.placeholder}
          keyboardAppearance={palette.powerSaving ? "dark" : "light"}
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
            { backgroundColor: palette.primary },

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

      {/* Select an existing place without making another API request. */}
      {savedPlaces && onSelectSavedPlace && (
        <SavedPlacePicker
          savedPlaces={savedPlaces}
          onSelect={onSelectSavedPlace}
          disabled={disabled}
          accent={accent}
          dark={dark}
          tint={tint}
        />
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

              <Ionicons name="chevron-forward" size={17} color={palette.muted} />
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
          {onSavePlace && (
            <Pressable
              accessibilityRole="button"
              disabled={disabled}
              onPress={() => onSavePlace(value, location)}
              style={styles.locationAction}
            >
              <Ionicons name="bookmark-outline" size={18} color={dark} />
              <Text style={[styles.linkText, { color: dark }]}>
                Save as favourite place
              </Text>
            </Pressable>
          )}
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
// SAVED PLACE PICKER / MANAGEMENT
// ==========================================

// Both From and To use the same compact picker. The built-in campuses
// remain selectable even if the personal Firestore collection is empty.
function SavedPlacePicker({
  savedPlaces,
  onSelect,
  disabled,
  accent,
  dark,
  tint,
}) {
  const { palette, styles } = useThemedStyles(createStyles);
  const [expanded, setExpanded] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const visiblePlaces = showAll
    ? savedPlaces.items
    : savedPlaces.items.slice(0, 4);

  function choosePlace(place) {
    onSelect(place);
    setExpanded(false);
    setShowAll(false);
  }

  function renderPlace(place, key) {
    return (
      <Pressable
        key={key}
        accessibilityRole="button"
        accessibilityLabel={`Select ${place.name}, ${place.address}`}
        disabled={disabled}
        onPress={() => choosePlace(place)}
        style={styles.placeOption}
      >
        <Ionicons name={placeIcon(place.category)} size={20} color={accent} />
        <View style={styles.flex}>
          <Text style={styles.resultName}>{place.name}</Text>
          <Text style={styles.smallText}>{place.address}</Text>
        </View>
        <Ionicons name="chevron-forward" size={16} color={palette.muted} />
      </Pressable>
    );
  }

  return (
    <View style={styles.field}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded, disabled }}
        onPress={() => setExpanded((value) => !value)}
        disabled={disabled}
        style={[styles.placeToggle, { backgroundColor: tint }]}
      >
        <Ionicons name="bookmark-outline" size={19} color={dark} />
        <Text style={[styles.linkText, styles.flex, { color: dark }]}>
          Choose saved place
        </Text>
        <Ionicons
          name={expanded ? "chevron-up" : "chevron-down"}
          size={17}
          color={dark}
        />
      </Pressable>
      {expanded && (
        <View style={styles.resultsBox}>
          <Text style={styles.resultsTitle}>My places</Text>
          {savedPlaces.loading ? (
            <ActivityIndicator color={accent} />
          ) : savedPlaces.error ? (
            <Pressable
              onPress={savedPlaces.retry}
              disabled={disabled}
              style={styles.textAction}
            >
              <Text style={styles.errorText}>
                {savedPlaces.error} Tap to retry.
              </Text>
            </Pressable>
          ) : !visiblePlaces.length ? (
            <Text style={styles.smallText}>
              No personal places yet. Add one in Schedule.
            </Text>
          ) : (
            visiblePlaces.map((place) =>
              renderPlace(place, "personal-" + place.id),
            )
          )}
          {savedPlaces.items.length > 4 && (
            <Pressable
              onPress={() => setShowAll((value) => !value)}
              disabled={disabled}
              style={styles.textAction}
            >
              <Text style={[styles.linkText, { color: dark }]}>
                {showAll ? "Show fewer" : "View all my places"}
              </Text>
            </Pressable>
          )}
          <Text style={styles.resultsTitle}>SFU campuses</Text>
          {DEFAULT_PLACES.map((place) => renderPlace(place, place.id))}
        </View>
      )}
    </View>
  );
}

// Display personal saved places above the weekday filter.
function SavedPlacesPanel({
  savedPlaces,
  onAdd,
  onEdit,
  onDelete,
  disabled,
  accent,
  dark,
  tint,
}) {
  const { palette, styles } = useThemedStyles(createStyles);
  const [expanded, setExpanded] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const places = showAll ? savedPlaces.items : savedPlaces.items.slice(0, 3);

  return (
    <View style={styles.card}>
      <View style={styles.rowBetween}>
        <View style={styles.flex}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            Saved places
          </Text>
          <Text style={styles.smallText}>
            Reuse your regular origins and destinations.
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            expanded ? "Collapse saved places" : "Expand saved places"
          }
          accessibilityState={{ expanded }}
          onPress={() => setExpanded((value) => !value)}
          style={styles.iconButton}
        >
          <Ionicons
            name={expanded ? "chevron-up" : "chevron-down"}
            size={20}
            color={accent}
          />
        </Pressable>
      </View>
      {expanded && (
        <>
          <Pressable
            accessibilityRole="button"
            onPress={onAdd}
            disabled={disabled}
            style={[
              styles.placeToggle,
              { backgroundColor: tint },
              disabled && styles.dimmed,
            ]}
          >
            <Ionicons name="add-circle-outline" size={21} color={accent} />
            <Text style={[styles.linkText, { color: dark }]}>
              Add saved place
            </Text>
          </Pressable>
          {savedPlaces.loading ? (
            <ActivityIndicator color={accent} />
          ) : savedPlaces.error ? (
            <Pressable
              accessibilityRole="button"
              onPress={savedPlaces.retry}
              disabled={disabled}
              style={styles.textAction}
            >
              <Text style={styles.errorText}>
                {savedPlaces.error} Tap to retry.
              </Text>
            </Pressable>
          ) : !places.length ? (
            <Text style={styles.smallText}>
              Add Home, Work, Gym or another regular place.
            </Text>
          ) : (
            places.map((place) => (
              <View key={place.id} style={styles.placeOption}>
                <View style={[styles.placeIcon, { backgroundColor: tint }]}>
                  <Ionicons
                    name={placeIcon(place.category)}
                    size={21}
                    color={accent}
                  />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.resultName}>{place.name}</Text>
                  <Text style={styles.smallText}>{place.address}</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${place.name}`}
                  disabled={disabled}
                  onPress={() => onEdit(place)}
                  style={styles.iconButton}
                >
                  <Ionicons name="create-outline" size={20} color={dark} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${place.name}`}
                  disabled={disabled}
                  onPress={() => onDelete(place)}
                  style={styles.iconButton}
                >
                  <Ionicons name="trash-outline" size={19} color={palette.danger} />
                </Pressable>
              </View>
            ))
          )}
          {savedPlaces.items.length > 3 && (
            <Pressable
              accessibilityRole="button"
              onPress={() => setShowAll((value) => !value)}
              style={styles.textAction}
            >
              <Text style={[styles.linkText, { color: dark }]}>
                {showAll ? "Show fewer" : "View all places"}
              </Text>
            </Pressable>
          )}
          <Text style={styles.fieldLabel}>SFU campuses · built in</Text>
          {DEFAULT_PLACES.map((place) => (
            <View key={place.id} style={styles.placeOption}>
              <View style={[styles.placeIcon, { backgroundColor: tint }]}>
                <Ionicons name="school-outline" size={21} color={accent} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.resultName}>{place.name}</Text>
                <Text style={styles.smallText}>{place.address}</Text>
              </View>
            </View>
          ))}
          <Text style={styles.helperText}>
            Choose these locations in the From or To field when creating a
            commute.
          </Text>
          <Text
            accessibilityRole="link"
            onPress={openLocationAttribution}
            style={[styles.helperText, { textDecorationLine: "underline" }]}
          >
            Campus coordinates © OpenStreetMap contributors
          </Text>
        </>
      )}
    </View>
  );
}

// ==========================================
// ADD / EDIT SAVED PLACE MODAL
// ==========================================

// Keep the editor's state separate from the commute form. Opening it
// from a selected origin or destination does not clear the commute.
function SavedPlaceEditor({ uid, initial, onClose, accent, dark, tint }) {
  const { palette, styles } = useThemedStyles(createStyles);
  const [name, setName] = useState(initial.name || "");
  const [category, setCategory] = useState(initial.category || "other");
  const [query, setQuery] = useState(initial.location?.address || "");
  const [location, setLocation] = useState(initial.location || null);
  const [results, setResults] = useState([]);
  const [task, setTask] = useState(null);
  const busy = task !== null;
  const lock = useRef(false);

  function changeQuery(text) {
    setQuery(text);
    setLocation(null);
    setResults([]);
  }

  async function search() {
    if (lock.current || !query.trim()) return;
    lock.current = true;
    setTask("search");
    setLocation(null);
    setResults([]);
    try {
      const matches = await findPhotonLocations(query);
      setResults(matches);
      if (!matches.length)
        Alert.alert("Location not found", "Try a more specific address.");
    } catch {
      Alert.alert("Search failed", "Check your connection and try again.");
    } finally {
      lock.current = false;
      setTask(null);
    }
  }

  async function locate() {
    if (lock.current) return;
    lock.current = true;
    setTask("gps");
    setResults([]);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        Alert.alert(
          "Permission denied",
          "Search for an address or allow location access.",
        );
        return;
      }
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const { latitude, longitude } = position.coords;
      if (!validCoordinates(latitude, longitude))
        throw new Error("Invalid location");

      // Try the device's reverse geocoder. If no street address is
      // available, the GPS coordinates still identify the place.
      let address = "Current location (GPS)";
      try {
        const [match] = await Location.reverseGeocodeAsync({
          latitude,
          longitude,
        });
        if (match) {
          address =
            match.formattedAddress ||
            [
              [match.streetNumber, match.street].filter(Boolean).join(" "),
              match.city,
              match.region,
              match.postalCode,
              match.country,
            ]
              .filter(Boolean)
              .join(", ") ||
            address;
        }
      } catch {
        // GPS remains usable if reverse geocoding fails.
      }
      setQuery(address);
      setLocation({ latitude, longitude, address });
    } catch {
      Alert.alert(
        "Location unavailable",
        "Try searching for an address instead.",
      );
    } finally {
      lock.current = false;
      setTask(null);
    }
  }

  async function save() {
    if (lock.current) return;
    if (!name.trim() || !location) {
      Alert.alert(
        "Missing information",
        "Enter a place name and select a location.",
      );
      return;
    }
    lock.current = true;
    setTask("save");
    try {
      await savePlace(uid, { ...location, name, category }, initial.id ?? null);
      onClose();
    } catch {
      Alert.alert(
        "Save failed",
        "Could not save this place. Check your connection and Firestore rules.",
      );
    } finally {
      lock.current = false;
      setTask(null);
    }
  }

  return (
    <Modal
      visible
      animationType={palette.powerSaving ? "none" : "slide"}
      presentationStyle="pageSheet"
      onRequestClose={() => {
        if (!lock.current) onClose();
      }}
    >
      <KeyboardAvoidingView
        style={styles.placeModal}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.placeModalContent}
        >
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                {initial.id ? "Edit saved place" : "Add saved place"}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close saved place editor"
                onPress={onClose}
                disabled={busy}
                style={styles.iconButton}
              >
                <Ionicons name="close-outline" size={25} color={palette.muted} />
              </Pressable>
            </View>
            <FormField
              label="Place name"
              placeholder="e.g. Home"
              value={name}
              onChangeText={setName}
              maxLength={60}
              editable={!busy}
            />
            <Text style={styles.fieldLabel}>Category</Text>
            <View style={styles.placeCategoryRow}>
              {PLACE_CATEGORIES.map((item) => {
                const selected = category === item.id;
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected, disabled: busy }}
                    disabled={busy}
                    onPress={() => setCategory(item.id)}
                    style={[
                      styles.placeCategory,
                      selected && {
                        backgroundColor: tint,
                        borderColor: accent,
                      },
                    ]}
                  >
                    <Ionicons
                      name={item.icon}
                      size={20}
                      color={selected ? dark : palette.muted}
                    />
                    <Text style={[styles.dayText, selected && { color: dark }]}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <LocationField
              label="Address or location"
              placeholder="Search for a place or address"
              value={query}
              onChangeText={changeQuery}
              location={location}
              results={results}
              searching={task === "search"}
              locating={task === "gps"}
              disabled={busy}
              onSearch={search}
              onSelect={(match) => {
                setLocation(match);
                setQuery(match.address);
                setResults([]);
              }}
              onClear={() => {
                setLocation(null);
                setResults([]);
              }}
              onCurrentLocation={locate}
              accent={accent}
              dark={dark}
              tint={tint}
            />
            <Text style={styles.helperText}>
              Manual searches are sent to Photon. Your selected place is stored
              in your personal account.
            </Text>
            <Text
              accessibilityRole="link"
              onPress={openLocationAttribution}
              style={[styles.helperText, { textDecorationLine: "underline" }]}
            >
              Location data © OpenStreetMap contributors
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={save}
              disabled={busy || !location || !name.trim()}
              style={[
                styles.primaryButton,
                { backgroundColor: palette.primary },
                (busy || !location || !name.trim()) && styles.dimmed,
              ]}
            >
              {task === "save" ? (
                <ActivityIndicator color="white" />
              ) : (
                <Ionicons name="checkmark-outline" size={20} color="white" />
              )}
              <Text style={styles.primaryText}>
                {task === "save" ? "Saving..." : "Save place"}
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ==========================================
// BOARDING STOP SELECTION
// ==========================================

// Split the routes stored in the bundled GTFS lookup file.
function getStopRoutes(stop) {
  return [
    ...new Set(
      (stop?.routes || "")
        .split(",")
        .map((route) => route.trim())
        .filter(Boolean),
    ),
  ];
}

// Find nearby stops from the selected origin, or search by stop number.
function BoardingStopField({
  originLocation,
  stopNumber,
  preferredRoute,
  onSelect,
  onClear,
  onRouteChange,
  disabled,
  accent,
  dark,
  tint,
  savedStops,
}) {
  const { palette, styles } = useThemedStyles(createStyles);
  const [stopSearch, setStopSearch] = useState("");
  const [showAllStops, setShowAllStops] = useState(false);
  const [showAllSaved, setShowAllSaved] = useState(false);
  const selectedStop = getTranslinkStop(stopNumber);
  const routes = getStopRoutes(selectedStop);
  const selectedFavourite = savedStops.items.find(
    (stop) => stop.ref === stopNumber,
  );
  const visibleSaved = showAllSaved
    ? savedStops.items
    : savedStops.items.slice(0, 4);

  // Recalculate nearby stops only when the origin coordinates change.
  const latitude = originLocation?.latitude;
  const longitude = originLocation?.longitude;
  const nearbyStops = useMemo(() => {
    if (!validCoordinates(latitude, longitude)) return [];
    return getNearbyTranslinkStops(latitude, longitude);
  }, [latitude, longitude]);

  const visibleStops = showAllStops ? nearbyStops : nearbyStops.slice(0, 6);

  function findStop() {
    const stop = getTranslinkStop(stopSearch);
    if (!stop) {
      Alert.alert(
        "Stop not found",
        "Enter the public stop number printed on the TransLink sign.",
      );
      return;
    }
    onSelect(stop);
    setStopSearch("");
  }

  return (
    <View style={styles.boardingSection}>
      <View style={styles.rowBetween}>
        <Text style={styles.sectionTitle}>Boarding stop</Text>
        <Text style={styles.smallText}>Optional</Text>
      </View>
      <Text style={styles.helperText}>
        Choose a saved stop, a nearby stop, or enter a stop number for a
        transfer station.
      </Text>

      {/* Display the currently selected boarding stop. */}
      {selectedStop ? (
        <View style={[styles.selectedLocation, { backgroundColor: tint }]}>
          <View style={styles.routeRow}>
            <Ionicons name="bus-outline" size={22} color={accent} />
            <View style={styles.flex}>
              {!!selectedFavourite?.customName && (
                <Text style={[styles.resultName, { color: dark }]}>
                  {selectedFavourite.customName}
                </Text>
              )}
              <Text style={styles.resultName}>{selectedStop.name}</Text>
              <Text style={styles.smallText}>Stop #{selectedStop.ref}</Text>
              <Text style={styles.smallText}>
                Routes: {selectedStop.routes}
              </Text>
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={disabled}
            onPress={() => {
              onClear();
              setStopSearch("");
            }}
            style={styles.clearLocation}
          >
            <Text style={[styles.linkText, { color: dark }]}>
              Change or remove stop
            </Text>
          </Pressable>
        </View>
      ) : (
        <>
          {/* Older saved stop numbers may disappear from updated GTFS data. */}
          {!!stopNumber && (
            <View style={styles.field}>
              <Text style={styles.errorText}>
                Saved stop #{stopNumber} is no longer in the stop list.
              </Text>
              <Pressable
                accessibilityRole="button"
                disabled={disabled}
                onPress={onClear}
              >
                <Text style={[styles.linkText, { color: dark }]}>
                  Remove saved stop
                </Text>
              </Pressable>
            </View>
          )}
          {/* Saved stops from MapScreen (not limited to the origin radius). */}
          <View style={styles.locationAction}>
            <Ionicons name="star-outline" size={19} color={accent} />
            <Text style={styles.fieldLabel}>My saved stops</Text>
          </View>
          {savedStops.loading ? (
            <ActivityIndicator
              color={accent}
              accessibilityLabel="Loading saved stops"
            />
          ) : savedStops.error ? (
            <View style={styles.field}>
              <Text style={styles.errorText}>{savedStops.error}</Text>
              <Pressable
                accessibilityRole="button"
                disabled={disabled}
                onPress={savedStops.retry}
              >
                <Text style={[styles.linkText, { color: dark }]}>
                  Try again
                </Text>
              </Pressable>
            </View>
          ) : savedStops.items.length === 0 ? (
            <Text style={styles.helperText}>
              Save a bus stop on Map and it will appear here.
            </Text>
          ) : (
            <>
              <View style={styles.resultsBox}>
                {visibleSaved.map((stop, index) => (
                  <Pressable
                    key={stop.id}
                    accessibilityRole="button"
                    accessibilityState={{
                      disabled: disabled || !stop.available,
                    }}
                    disabled={disabled || !stop.available}
                    onPress={() => {
                      const official = getTranslinkStop(stop.ref);
                      if (official) onSelect(official);
                    }}
                    style={[
                      styles.resultRow,
                      index > 0 && styles.resultDivider,
                      !stop.available && styles.dimmed,
                    ]}
                  >
                    <Ionicons name="star-outline" size={20} color={accent} />
                    <View style={styles.flex}>
                      <Text style={styles.resultName}>
                        {stop.customName || stop.name || "Saved stop"}
                      </Text>
                      {!!stop.customName && (
                        <Text style={styles.smallText}>{stop.name}</Text>
                      )}
                      <Text style={styles.smallText}>
                        Stop #{stop.ref} · Routes:{" "}
                        {stop.routes || "Unavailable"}
                      </Text>
                      {!!stop.description && (
                        <Text style={styles.smallText}>{stop.description}</Text>
                      )}
                      {!stop.available && (
                        <Text style={styles.errorText}>
                          No longer in the TransLink lookup.
                        </Text>
                      )}
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={17}
                      color={palette.muted}
                    />
                  </Pressable>
                ))}
              </View>
              {savedStops.items.length > 4 && (
                <Pressable
                  accessibilityRole="button"
                  disabled={disabled}
                  onPress={() => setShowAllSaved((value) => !value)}
                  style={styles.clearLocation}
                >
                  <Text style={[styles.linkText, { color: dark }]}>
                    {showAllSaved
                      ? "Show fewer saved stops"
                      : `Show all ${savedStops.items.length} saved stops`}
                  </Text>
                </Pressable>
              )}
            </>
          )}

          {/* Search the local lookup file by public stop number. */}
          <Text style={styles.fieldLabel}>Search by stop number</Text>
          <View style={styles.locationInputRow}>
            <TextInput
              style={[styles.input, styles.locationInput]}
              placeholder="Stop number (e.g. 59314)"
              placeholderTextColor={palette.placeholder}
              keyboardAppearance={palette.powerSaving ? "dark" : "light"}
              accessibilityLabel="Public bus stop number"
              keyboardType="number-pad"
              value={stopSearch}
              onChangeText={setStopSearch}
              editable={!disabled}
              onSubmitEditing={findStop}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Find stop by number"
              disabled={disabled || !stopSearch.trim()}
              onPress={findStop}
              style={[
                styles.searchButton,
                { backgroundColor: palette.primary },
                (disabled || !stopSearch.trim()) && styles.dimmed,
              ]}
            >
              <Ionicons name="search-outline" size={22} color="white" />
            </Pressable>
          </View>

          {/* Suggest bus stops within 500 metres of the linked origin. */}
          {validCoordinates(latitude, longitude) ? (
            <>
              <Text style={styles.fieldLabel}>Nearby stops within 500 m</Text>
              {visibleStops.length === 0 ? (
                <Text style={styles.helperText}>
                  No stops nearby. Choose a saved stop or enter a stop number.
                </Text>
              ) : (
                <View style={styles.resultsBox}>
                  {visibleStops.map((stop, index) => (
                    <Pressable
                      key={stop.ref}
                      accessibilityRole="button"
                      disabled={disabled}
                      onPress={() => onSelect(stop)}
                      style={[
                        styles.resultRow,
                        index > 0 && styles.resultDivider,
                      ]}
                    >
                      <Ionicons name="bus-outline" size={20} color={accent} />
                      <View style={styles.flex}>
                        <Text style={styles.resultName}>{stop.name}</Text>
                        <Text style={styles.smallText}>
                          #{stop.ref} · {Math.round(stop.distance)} m away
                        </Text>
                        <Text style={styles.smallText}>
                          Routes: {stop.routes}
                        </Text>
                      </View>
                      <Ionicons
                        name="chevron-forward"
                        size={17}
                        color={palette.muted}
                      />
                    </Pressable>
                  ))}
                </View>
              )}
              {nearbyStops.length > 6 && (
                <Pressable
                  accessibilityRole="button"
                  disabled={disabled}
                  onPress={() => setShowAllStops((value) => !value)}
                  style={styles.clearLocation}
                >
                  <Text style={[styles.linkText, { color: dark }]}>
                    {showAllStops
                      ? "Show fewer stops"
                      : `Show all ${nearbyStops.length} nearby stops`}
                  </Text>
                </Pressable>
              )}
            </>
          ) : (
            <Text style={styles.helperText}>
              Link your origin above to see nearby stops. Saved stops and
              stop-number search work without a linked origin.
            </Text>
          )}
        </>
      )}

      {/* Only show routes that serve the selected stop. */}
      {selectedStop && (
        <>
          <Text style={styles.fieldLabel}>Preferred bus route</Text>
          {!!preferredRoute && !routes.includes(preferredRoute) && (
            <Text style={styles.errorText}>
              This route is no longer listed for the stop. Select another route
              or Any route.
            </Text>
          )}
          <View style={styles.routeOptions}>
            {["", ...routes].map((route) => {
              const selected = preferredRoute === route;
              return (
                <Pressable
                  key={route || "any"}
                  accessibilityRole="button"
                  accessibilityState={{ selected, disabled }}
                  disabled={disabled}
                  onPress={() => onRouteChange(route)}
                  style={[
                    styles.routeOption,
                    selected && {
                      backgroundColor: palette.primary,
                      borderColor: accent,
                    },
                  ]}
                >
                  <Text
                    style={[styles.dayText, selected && styles.selectedText]}
                  >
                    {route || "Any route"}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.helperText}>
            Choose the route and boarding direction that match your trip. This
            is not automatic route planning.
          </Text>
        </>
      )}
      <Text style={styles.helperText}>
        Route and stop data used in this product or service is provided by
        permission of TransLink. TransLink assumes no responsibility for the
        accuracy or currency of the Data used in this product or service.
      </Text>
    </View>
  );
}

// ==========================================
// SCHEDULE SCREEN
// ==========================================

export default function ScheduleScreen({ color, preferences = defaultPreferences }) {
  const { palette, styles } = useThemedStyles(createStyles);
  const scrollRef = useRef(null);

  const uid = firebase_auth.currentUser?.uid;

  // Read the same personal favourites collection used by MapScreen.
  const savedStops = useSavedStops(uid);
  const savedPlaces = useSavedPlaces(uid);

  // A separate editor state prevents saved-place changes from affecting
  // an unsaved commute. null means the editor is closed.
  const [placeEditor, setPlaceEditor] = useState(null);
  const [deletingPlace, setDeletingPlace] = useState(false);
  const placeDeleteLock = useRef(false);

  const { accent, dark, tint } = palette;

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

  // Optional transit information for the planned commute.
  const [boardingStopNumber, setBoardingStopNumber] = useState("");
  const [preferredRoute, setPreferredRoute] = useState("");

  // Firestore state
  const [commutes, setCommutes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [error, setError] = useState("");

  // Weekday filtering
  // null means all days are displayed.
  const [filterDay, setFilterDay] = useState(null);

  const busy =
    saving ||
    deletingId !== null ||
    locationTask !== null ||
    deletingPlace ||
    placeEditor !== null;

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
    clearBoardingStop();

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

  // ==========================================
  // PERSONAL SAVED PLACES
  // ==========================================

  function openPlaceEditor(place = null) {
    if (busy || !uid) return;
    setPlaceEditor(
      place
        ? {
            id: place.id,
            name: place.name,
            category: place.category,
            location: {
              latitude: place.latitude,
              longitude: place.longitude,
              address: place.address,
            },
          }
        : { id: null, name: "", category: "other", location: null },
    );
  }

  // Open the editor from a location already selected in the commute form.
  function saveSelectedPlace(label, location) {
    if (busy || !uid || !location) return;
    const suggestedCategory = PLACE_CATEGORIES.find(
      (item) => item.label.toLowerCase() === label.trim().toLowerCase(),
    )?.id;
    setPlaceEditor({
      id: null,
      name: (label.trim() || location.address || "").slice(0, 60),
      category: suggestedCategory || "other",
      location: {
        ...location,
        address: location.address || "Current location (GPS)",
      },
    });
  }

  function confirmDeletePlace(place) {
    if (busy || !uid) return;
    Alert.alert(
      "Delete saved place",
      `Remove "${place.name}"? Existing commutes will not change.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            if (placeDeleteLock.current) return;
            placeDeleteLock.current = true;
            setDeletingPlace(true);
            try {
              await removePlace(uid, place.id);
            } catch {
              Alert.alert(
                "Delete failed",
                "Could not remove this saved place. Try again.",
              );
            } finally {
              placeDeleteLock.current = false;
              setDeletingPlace(false);
            }
          },
        },
      ],
    );
  }

  // Copy a saved place into the commute. Do not store a dependency on
  // the place's document ID; edits and deletes will not alter old trips.
  function selectSavedPlace(field, place) {
    if (busy || !validCoordinates(place.latitude, place.longitude)) return;
    const location = {
      latitude: place.latitude,
      longitude: place.longitude,
      address: place.address,
    };
    if (field === "origin") {
      setOrigin(place.name);
      // A different origin may require a different boarding stop.
      if (
        originLocation?.latitude !== location.latitude ||
        originLocation?.longitude !== location.longitude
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

  // Remove a boarding stop and its preferred route together.
  function clearBoardingStop() {
    setBoardingStopNumber("");
    setPreferredRoute("");
  }

  // A new stop may offer a different set of routes.
  function selectBoardingStop(stop) {
    setBoardingStopNumber(stop.ref);
    setPreferredRoute("");
  }

  // Clear the old coordinates when the origin text changes.
  function changeOrigin(text) {
    setOrigin(text);
    setOriginLocation(null);
    // Ask the user to select a stop again if the origin changes.
    clearBoardingStop();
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
      clearBoardingStop();
    } else {
      setDestinationLocation(location);
    }

    clearLocationResults();
  }

  // Remove the linked location without deleting the text.
  function clearLinkedLocation(field) {
    if (field === "origin") {
      setOriginLocation(null);
      clearBoardingStop();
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
    const query = field === "origin" ? origin.trim() : destination.trim();
    if (!query) {
      Alert.alert("Enter a location", "Enter a place name or address first.");
      return;
    }

    setLocationTask(field);
    clearLinkedLocation(field);
    try {
      const results = await findPhotonLocations(query);
      if (!results.length) {
        Alert.alert(
          "Location not found",
          "Try entering the full place name or street address.",
        );
        return;
      }
      setLocationResults({ field, items: results });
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
      clearBoardingStop();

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

    // Verify the optional stop and route against the bundled GTFS data.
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

    const boardingStop = getTranslinkStop(boardingStopNumber);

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

      // Optional TransLink information. Keep the public number as well
      // as the internal GTFS ID so it can be resolved after a data update.
      boardingStopNumber: boardingStop?.ref ?? null,
      boardingStopId: boardingStop?.stopId ?? null,
      boardingStopName: boardingStop?.name ?? "",
      preferredRoute: boardingStop ? preferredRoute : "",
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

    // Restore the optional transit selection for older and newer records.
    setBoardingStopNumber(String(commute.boardingStopNumber ?? ""));
    setPreferredRoute(String(commute.preferredRoute ?? ""));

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
    <>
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
                { backgroundColor: palette.primary },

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
                  <Ionicons name="close-outline" size={25} color={palette.muted} />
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
                  locationResults.field === "origin"
                    ? locationResults.items
                    : []
                }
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
                savedPlaces={savedPlaces}
                onSelectSavedPlace={(place) =>
                  selectSavedPlace("destination", place)
                }
                onSavePlace={saveSelectedPlace}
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

              {/* Optional boarding stop and preferred route */}
              <BoardingStopField
                key={editingId ?? "new"}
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

              {/* Save button */}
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

          {/* Personal places and the default SFU campuses. Hide management
            while editing a commute to keep the form compact. */}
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
                <Text style={[styles.linkText, { color: dark }]}>
                  Try again
                </Text>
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
                onPress={
                  filterDay === null ? openForm : () => setFilterDay(null)
                }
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

                  {/* Origin and destination */}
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
                        color={palette.muted}
                      />

                      <Text style={styles.smallText}>
                        Edit to link destination
                      </Text>
                    </View>
                  )}

                  {/* Show saved transit information when available. */}
                  {!!commute.boardingStopNumber && (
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
                            {getTranslinkStop(commute.boardingStopNumber)
                              ?.name ||
                              commute.boardingStopName ||
                              "Saved boarding stop"}
                          </Text>
                          <Text style={styles.smallText}>
                            Stop #{commute.boardingStopNumber} ·{" "}
                            {commute.preferredRoute
                              ? `Route ${commute.preferredRoute}`
                              : "Any route"}
                          </Text>
                        </View>
                      </View>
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

                      <Text style={[styles.linkText, { color: dark }]}>
                        Edit
                      </Text>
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
                      <Ionicons
                        name="trash-outline"
                        size={18}
                        color={palette.danger}
                      />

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

// ==========================================
// STYLES
// ==========================================

function createStyles(palette) {
  return StyleSheet.create({
    // ==========================================
    // SAVED PLACES
    // ==========================================

    placeToggle: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      minHeight: 44,
      borderRadius: 10,
      paddingHorizontal: 11,
      paddingVertical: 8,
    },

    placeOption: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      minHeight: 54,
      paddingVertical: 8,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: palette.border,
    },

    placeIcon: {
      width: 34,
      height: 34,
      borderRadius: 10,
      alignItems: "center",
      justifyContent: "center",
    },

    placeCategoryRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
    },

    placeCategory: {
      flexGrow: 1,
      minWidth: 56,
      minHeight: 58,
      gap: 4,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 10,
      padding: 8,
      alignItems: "center",
      justifyContent: "center",
    },

    placeModal: {
      flex: 1,
      backgroundColor: palette.background,
    },

    placeModalContent: {
      paddingHorizontal: 16,
      paddingTop: Platform.OS === "android" ? 36 : 20,
      paddingBottom: 36,
    },

    screen: {
      flex: 1,
      backgroundColor: palette.background,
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
      backgroundColor: palette.surface,
    },

    title: {
      fontSize: 28,
      fontWeight: "bold",
    },

    subtitle: {
      color: palette.muted,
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
      backgroundColor: palette.surface,
      borderRadius: 20,
      padding: 16,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.border,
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
      color: palette.text,
    },

    smallText: {
      fontSize: 12,
      color: palette.muted,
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
      color: palette.onPrimary,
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
      color: palette.text,
    },

    input: {
      minHeight: 46,
      backgroundColor: palette.surfaceAlt,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 11,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: palette.text,
      fontSize: 15,
    },

    helperText: {
      fontSize: 11,
      color: palette.muted,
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
      backgroundColor: palette.surface,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 12,
      paddingHorizontal: 10,
    },

    resultsTitle: {
      fontSize: 12,
      fontWeight: "700",
      color: palette.muted,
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
      borderColor: palette.border,
    },

    resultName: {
      fontSize: 13,
      fontWeight: "600",
      color: palette.text,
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
    // BOARDING STOP AND ROUTE SELECTION
    // ==========================================

    boardingSection: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: palette.border,
      paddingTop: 12,
      gap: 9,
    },

    routeOptions: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
    },

    routeOption: {
      minHeight: 44,
      minWidth: 44,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 12,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 10,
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
      borderColor: palette.border,
      borderRadius: 10,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 0,
    },

    dayText: {
      fontSize: 12,
      fontWeight: "600",
      color: palette.muted,
    },

    selectedText: {
      color: palette.onPrimary,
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
      color: palette.text,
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
      color: palette.text,
      fontSize: 14,
    },

    // ==========================================
    // RECURRING WEEKDAY INDICATORS
    // ==========================================

    repeatBox: {
      backgroundColor: palette.surfaceAlt,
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
      backgroundColor: palette.chip,
    },

    repeatText: {
      fontSize: 11,
      color: palette.muted,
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
      borderColor: palette.dangerBorder,
      backgroundColor: palette.surface,
    },

    linkText: {
      fontSize: 13,
      fontWeight: "700",
    },

    deleteText: {
      fontSize: 13,
      fontWeight: "700",
      color: palette.danger,
    },

    // ==========================================
    // LOADING, EMPTY, AND ERROR STATES
    // ==========================================

    emptyCard: {
      backgroundColor: palette.surface,
      borderRadius: 20,
      padding: 22,
      alignItems: "center",
      gap: 8,
    },

    emptyTitle: {
      fontSize: 17,
      fontWeight: "700",
      color: palette.text,
      textAlign: "center",
    },

    emptyText: {
      fontSize: 13,
      color: palette.muted,
      textAlign: "center",
    },

    textAction: {
      minHeight: 44,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 8,
    },

    errorText: {
      color: palette.danger,
      fontSize: 13,
      textAlign: "center",
    },
  });
}
