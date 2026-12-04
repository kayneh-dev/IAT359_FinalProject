import { useCallback, useRef, useState } from "react";
import {ActivityIndicator, Alert, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import * as Location from "expo-location";

import {addDoc, collection, deleteDoc, doc, getDocs, updateDoc,} from "firebase/firestore";

import { db, firebase_auth } from "../firebaseConfig";
import { useAppTheme } from "../theme";
import { defaultPreferences, formatTime } from "../units";
import { getNearbyTranslinkStops, getTranslinkStop } from "../translinkStops";
import { useSavedStops } from "../savedStops";
import {DEFAULT_PLACES, PLACE_CATEGORIES, placeIcon, savePlace, removePlace, useSavedPlaces,} from "../savedPlaces";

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

// check that the coordinates are valid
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

// spell out sfu and ubc before searching
function prepareSearchQuery(query) {
  return query
    .trim()
    .replace(/\bSFU\b/gi, "Simon Fraser University")
    .replace(/\bUBC\b/gi, "University of British Columbia");
}

// join the parts, skipping empty and repeated ones
function joinParts(parts, separator) {
  const list = [];
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] && !list.includes(parts[i])) {
      list.push(parts[i]);
    }
  }
  return list.join(separator);
}

// turn a photon result into an address
function formatPhotonAddress(properties) {
  const street = joinParts([properties.housenumber, properties.street], " ");
  const city =
    properties.city ||
    properties.town ||
    properties.village ||
    properties.county;

  return joinParts(
    [
      properties.name,
      street,
      properties.district,
      city,
      properties.state,
      properties.postcode,
      properties.country,
    ],
    ", ",
  );
}

// turn the phone's address result into one line of text
function formatDeviceAddress(match) {
  if (match.formattedAddress) {
    return match.formattedAddress;
  }

  const street = joinParts([match.streetNumber, match.street], " ");
  return joinParts(
    [street, match.city, match.region, match.postalCode, match.country],
    ", ",
  );
}

// search for places using the photon api
async function findPhotonLocations(query) {
  const searchQuery = prepareSearchQuery(query);
  if (!searchQuery) return [];

  // only search around metro vancouver
  const boundingBox = "-123.4,49.0,-122.35,49.55";
  const url =
    "https://photon.komoot.io/api/?q=" +
    encodeURIComponent(searchQuery) +
    "&limit=5&lang=en&lat=49.25&lon=-123.0&bbox=" +
    encodeURIComponent(boundingBox);

  // give up after 15 seconds
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok)
      throw new Error("Location server returned " + response.status);
    const data = await response.json();
    const results = [];
    let features = [];
    if (Array.isArray(data.features)) {
      features = data.features;
    }
    for (let i = 0; i < features.length; i++) {
      const feature = features[i];
      if (!feature.geometry || feature.geometry.type !== "Point") continue;
      const coordinates = feature.geometry.coordinates;
      if (!Array.isArray(coordinates)) continue;
      // longitude comes first in this data
      const longitude = coordinates[0];
      const latitude = coordinates[1];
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

function FormField({
  label,
  placeholder,
  value,
  onChangeText,
  editable,
  maxLength,
  autoCapitalize,
}) {
  const palette = useAppTheme();
  const styles = createStyles(palette);
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>

      <TextInput
        style={styles.input}
        accessibilityLabel={label}
        placeholderTextColor={palette.placeholder}
        keyboardAppearance={palette.powerSaving ? "dark" : "light"}
        placeholder={placeholder}
        value={value}
        onChangeText={onChangeText}
        editable={editable}
        maxLength={maxLength}
        autoCapitalize={autoCapitalize}
      />
    </View>
  );
}

// used for both from and to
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
  const palette = useAppTheme();
  const styles = createStyles(palette);
  const searchDisabled = disabled || value.trim() === "";

  function submitSearch() {
    if (!searchDisabled) {
      onSearch();
    }
  }

  let searchIcon = <Ionicons name="search-outline" size={22} color="white" />;
  if (searching) {
    searchIcon = <ActivityIndicator color="white" />;
  }

  let locateIcon = <Ionicons name="locate-outline" size={20} color={accent} />;
  let locateText = "Use current location";
  if (locating) {
    locateIcon = <ActivityIndicator color={accent} />;
    locateText = "Getting location...";
  }

  // show the picked location, or a hint if there are no results
  let selectedAddress = value;
  if (location && location.address) {
    selectedAddress = location.address;
  }

  let locationContent = null;
  if (location) {
    locationContent = (
      <View style={[styles.selectedLocation, { backgroundColor: tint }]}>
        <View style={styles.locationAction}>
          <Ionicons name="checkmark-circle-outline" size={20} color={dark} />

          <Text style={[styles.linkText, { color: dark }]}>
            Selected location
          </Text>
        </View>

        {/* show the address, not coordinates */}
        <Text style={styles.resultName}>{selectedAddress}</Text>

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
    );
  } else if (results.length === 0) {
    locationContent = (
      <Text style={styles.helperText}>
        Enter a place name or address and tap search.
      </Text>
    );
  }

  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>

      {/* input and search button */}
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
          onSubmitEditing={submitSearch}
        />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={"Search " + label}
          disabled={searchDisabled}
          onPress={onSearch}
          style={[
            styles.searchButton,
            { backgroundColor: palette.primary },

            searchDisabled && styles.dimmed,
          ]}
        >
          {searchIcon}
        </Pressable>
      </View>

      {/* use gps as the origin */}
      {onCurrentLocation && (
        <Pressable
          accessibilityRole="button"
          onPress={onCurrentLocation}
          disabled={disabled}
          style={[styles.locationAction, disabled && styles.dimmed]}
        >
          {locateIcon}

          <Text style={[styles.linkText, { color: dark }]}>
            {locateText}
          </Text>
        </Pressable>
      )}

      {/* pick a saved place */}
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

      {/* search results */}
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
                  {result.address}
                </Text>
              </View>

              <Ionicons name="chevron-forward" size={17} color={palette.muted} />
            </Pressable>
          ))}
        </View>
      )}

      {/* the picked location */}
      {locationContent}
    </View>
  );
}

// dropdown of saved places and sfu campuses
function SavedPlacePicker({
  savedPlaces,
  onSelect,
  disabled,
  accent,
  dark,
  tint,
}) {
  const palette = useAppTheme();
  const styles = createStyles(palette);
  const [expanded, setExpanded] = useState(false);
  const [showAll, setShowAll] = useState(false);

  // only show four places unless view all is pressed
  let visiblePlaces = savedPlaces.items.slice(0, 4);
  if (showAll) {
    visiblePlaces = savedPlaces.items;
  }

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
        accessibilityLabel={"Select " + place.name + ", " + place.address}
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

  // pick what to show under my places
  let placesContent;
  if (savedPlaces.loading) {
    placesContent = (
      <ActivityIndicator color={accent} />
    );
  } else if (savedPlaces.error) {
    placesContent = (
      <Pressable
        onPress={savedPlaces.retry}
        disabled={disabled}
        style={styles.textAction}
      >
        <Text style={styles.errorText}>
          {savedPlaces.error} Tap to retry.
        </Text>
      </Pressable>
    );
  } else if (visiblePlaces.length === 0) {
    placesContent = (
      <Text style={styles.smallText}>
        No personal places yet. Add one in Schedule.
      </Text>
    );
  } else {
    placesContent = visiblePlaces.map((place) =>
      renderPlace(place, "personal-" + place.id),
    );
  }

  let toggleIcon = "chevron-down";
  if (expanded) {
    toggleIcon = "chevron-up";
  }

  let showAllText = "View all my places";
  if (showAll) {
    showAllText = "Show fewer";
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
          name={toggleIcon}
          size={17}
          color={dark}
        />
      </Pressable>
      {expanded && (
        <View style={styles.resultsBox}>
          <Text style={styles.resultsTitle}>My places</Text>
          {placesContent}
          {savedPlaces.items.length > 4 && (
            <Pressable
              onPress={() => setShowAll((value) => !value)}
              disabled={disabled}
              style={styles.textAction}
            >
              <Text style={[styles.linkText, { color: dark }]}>
                {showAllText}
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

// the saved places card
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
  const palette = useAppTheme();
  const styles = createStyles(palette);
  const [expanded, setExpanded] = useState(true);
  const [showAll, setShowAll] = useState(false);

  // only show three places unless view all is pressed
  let places = savedPlaces.items.slice(0, 3);
  if (showAll) {
    places = savedPlaces.items;
  }

  // pick what to show in the saved places list
  let placesContent;
  if (savedPlaces.loading) {
    placesContent = (
      <ActivityIndicator color={accent} />
    );
  } else if (savedPlaces.error) {
    placesContent = (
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
    );
  } else if (places.length === 0) {
    placesContent = (
      <Text style={styles.smallText}>
        Add Home, Work, Gym or another regular place.
      </Text>
    );
  } else {
    placesContent = places.map((place) => (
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
          accessibilityLabel={"Edit " + place.name}
          disabled={disabled}
          onPress={() => onEdit(place)}
          style={styles.iconButton}
        >
          <Ionicons name="create-outline" size={20} color={dark} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={"Delete " + place.name}
          disabled={disabled}
          onPress={() => onDelete(place)}
          style={styles.iconButton}
        >
          <Ionicons name="trash-outline" size={19} color={palette.danger} />
        </Pressable>
      </View>
    ));
  }

  let toggleIcon = "chevron-down";
  let toggleLabel = "Expand saved places";
  if (expanded) {
    toggleIcon = "chevron-up";
    toggleLabel = "Collapse saved places";
  }

  let showAllText = "View all places";
  if (showAll) {
    showAllText = "Show fewer";
  }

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
          accessibilityLabel={toggleLabel}
          accessibilityState={{ expanded }}
          onPress={() => setExpanded((value) => !value)}
          style={styles.iconButton}
        >
          <Ionicons
            name={toggleIcon}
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
          {placesContent}
          {savedPlaces.items.length > 3 && (
            <Pressable
              accessibilityRole="button"
              onPress={() => setShowAll((value) => !value)}
              style={styles.textAction}
            >
              <Text style={[styles.linkText, { color: dark }]}>
                {showAllText}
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

// popup to add or edit a saved place
function SavedPlaceEditor({ uid, initial, onClose, accent, dark, tint }) {
  const palette = useAppTheme();
  const styles = createStyles(palette);

  let initialAddress = "";
  if (initial.location && initial.location.address) {
    initialAddress = initial.location.address;
  }

  const [name, setName] = useState(initial.name || "");
  const [category, setCategory] = useState(initial.category || "other");
  const [query, setQuery] = useState(initialAddress);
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
      if (matches.length === 0)
        Alert.alert("Location not found", "Try a more specific address.");
    } catch (error) {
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
      const latitude = position.coords.latitude;
      const longitude = position.coords.longitude;
      if (!validCoordinates(latitude, longitude))
        throw new Error("Invalid location");

      // try to turn the coordinates into an address
      let address = "Current location (GPS)";
      try {
        const matches = await Location.reverseGeocodeAsync({
          latitude,
          longitude,
        });
        if (matches.length > 0) {
          address = formatDeviceAddress(matches[0]) || address;
        }
      } catch (error) {
        // gps still works if this fails
      }
      setQuery(address);
      setLocation({ latitude, longitude, address });
    } catch (error) {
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
      const place = {
        latitude: location.latitude,
        longitude: location.longitude,
        address: location.address,
        name: name,
        category: category,
      };
      await savePlace(uid, place, initial.id || null);
      onClose();
    } catch (error) {
      Alert.alert(
        "Save failed",
        "Could not save this place. Check your connection and Firestore rules.",
      );
    } finally {
      lock.current = false;
      setTask(null);
    }
  }

  function selectMatch(match) {
    setLocation(match);
    setQuery(match.address);
    setResults([]);
  }

  function clearMatch() {
    setLocation(null);
    setResults([]);
  }

  // don't close while something is still running
  function requestClose() {
    if (!lock.current) onClose();
  }

  const saveDisabled = busy || !location || name.trim() === "";

  let title = "Add saved place";
  if (initial.id) {
    title = "Edit saved place";
  }

  let saveIcon = <Ionicons name="checkmark-outline" size={20} color="white" />;
  let saveText = "Save place";
  if (task === "save") {
    saveIcon = <ActivityIndicator color="white" />;
    saveText = "Saving...";
  }

  return (
    <Modal
      visible
      animationType={palette.powerSaving ? "none" : "slide"}
      presentationStyle="pageSheet"
      onRequestClose={requestClose}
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
                {title}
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
                let iconColor = palette.muted;
                if (selected) {
                  iconColor = dark;
                }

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
                      color={iconColor}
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
              onSelect={selectMatch}
              onClear={clearMatch}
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
              disabled={saveDisabled}
              style={[
                styles.primaryButton,
                { backgroundColor: palette.primary },
                saveDisabled && styles.dimmed,
              ]}
            >
              {saveIcon}
              <Text style={styles.primaryText}>
                {saveText}
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// get the list of routes for a stop
function getStopRoutes(stop) {
  const routes = [];
  if (!stop || !stop.routes) return routes;

  const parts = stop.routes.split(",");
  for (let i = 0; i < parts.length; i++) {
    const route = parts[i].trim();
    if (route && !routes.includes(route)) {
      routes.push(route);
    }
  }
  return routes;
}

// pick a boarding stop and route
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
  const palette = useAppTheme();
  const styles = createStyles(palette);
  const [stopSearch, setStopSearch] = useState("");
  const [showAllStops, setShowAllStops] = useState(false);
  const [showAllSaved, setShowAllSaved] = useState(false);
  const selectedStop = getTranslinkStop(stopNumber);
  const routes = getStopRoutes(selectedStop);
  const selectedFavourite = savedStops.items.find(
    (stop) => stop.ref === stopNumber,
  );

  let visibleSaved = savedStops.items.slice(0, 4);
  if (showAllSaved) {
    visibleSaved = savedStops.items;
  }

  // find stops near the origin
  let latitude = null;
  let longitude = null;
  if (originLocation) {
    latitude = originLocation.latitude;
    longitude = originLocation.longitude;
  }

  let nearbyStops = [];
  if (validCoordinates(latitude, longitude)) {
    nearbyStops = getNearbyTranslinkStops(latitude, longitude);
  }

  let visibleStops = nearbyStops.slice(0, 6);
  if (showAllStops) {
    visibleStops = nearbyStops;
  }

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

  function removeStop() {
    onClear();
    setStopSearch("");
  }

  function chooseSavedStop(stop) {
    const official = getTranslinkStop(stop.ref);
    if (official) onSelect(official);
  }

  const findDisabled = disabled || stopSearch.trim() === "";
  const hasStopNumber = stopNumber !== "";
  const routeMissing =
    preferredRoute !== "" && !routes.includes(preferredRoute);

  const routeChoices = [""];
  for (let i = 0; i < routes.length; i++) {
    routeChoices.push(routes[i]);
  }

  let hasFavouriteName = false;
  if (selectedFavourite) {
    hasFavouriteName = Boolean(selectedFavourite.customName);
  }

  let savedToggleText = "Show all " + savedStops.items.length + " saved stops";
  if (showAllSaved) {
    savedToggleText = "Show fewer saved stops";
  }

  // my saved stops list
  let savedContent;
  if (savedStops.loading) {
    savedContent = (
      <ActivityIndicator
        color={accent}
        accessibilityLabel="Loading saved stops"
      />
    );
  } else if (savedStops.error) {
    savedContent = (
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
    );
  } else if (savedStops.items.length === 0) {
    savedContent = (
      <Text style={styles.helperText}>
        Save a bus stop on Map and it will appear here.
      </Text>
    );
  } else {
    savedContent = (
      <>
        <View style={styles.resultsBox}>
          {visibleSaved.map((stop, index) => {
            const stopDisabled = disabled || !stop.available;
            const hasCustomName = Boolean(stop.customName);
            const hasDescription = Boolean(stop.description);
            let savedName = "Saved stop";
            if (stop.customName) {
              savedName = stop.customName;
            } else if (stop.name) {
              savedName = stop.name;
            }

            let routesText = "Unavailable";
            if (stop.routes) {
              routesText = stop.routes;
            }

            return (
              <Pressable
                key={stop.id}
                accessibilityRole="button"
                accessibilityState={{ disabled: stopDisabled }}
                disabled={stopDisabled}
                onPress={() => chooseSavedStop(stop)}
                style={[
                  styles.resultRow,
                  index > 0 && styles.resultDivider,
                  !stop.available && styles.dimmed,
                ]}
              >
                <Ionicons name="star-outline" size={20} color={accent} />
                <View style={styles.flex}>
                  <Text style={styles.resultName}>{savedName}</Text>
                  {hasCustomName && (
                    <Text style={styles.smallText}>{stop.name}</Text>
                  )}
                  <Text style={styles.smallText}>
                    Stop #{stop.ref} · Routes: {routesText}
                  </Text>
                  {hasDescription && (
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
            );
          })}
        </View>
        {savedStops.items.length > 4 && (
          <Pressable
            accessibilityRole="button"
            disabled={disabled}
            onPress={() => setShowAllSaved((value) => !value)}
            style={styles.clearLocation}
          >
            <Text style={[styles.linkText, { color: dark }]}>
              {savedToggleText}
            </Text>
          </Pressable>
        )}
      </>
    );
  }

  let nearbyToggleText = "Show all " + nearbyStops.length + " nearby stops";
  if (showAllStops) {
    nearbyToggleText = "Show fewer stops";
  }

  // stops near the origin
  let nearbyList;
  if (visibleStops.length === 0) {
    nearbyList = (
      <Text style={styles.helperText}>
        No stops nearby. Choose a saved stop or enter a stop number.
      </Text>
    );
  } else {
    nearbyList = (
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
    );
  }

  let nearbyContent;
  if (validCoordinates(latitude, longitude)) {
    nearbyContent = (
      <>
        <Text style={styles.fieldLabel}>Nearby stops within 500 m</Text>
        {nearbyList}
        {nearbyStops.length > 6 && (
          <Pressable
            accessibilityRole="button"
            disabled={disabled}
            onPress={() => setShowAllStops((value) => !value)}
            style={styles.clearLocation}
          >
            <Text style={[styles.linkText, { color: dark }]}>
              {nearbyToggleText}
            </Text>
          </Pressable>
        )}
      </>
    );
  } else {
    nearbyContent = (
      <Text style={styles.helperText}>
        Link your origin above to see nearby stops. Saved stops and stop-number
        search work without a linked origin.
      </Text>
    );
  }

  // the picked stop, or the ways to find one
  let stopContent;
  if (selectedStop) {
    stopContent = (
      <View style={[styles.selectedLocation, { backgroundColor: tint }]}>
        <View style={styles.routeRow}>
          <Ionicons name="bus-outline" size={22} color={accent} />
          <View style={styles.flex}>
            {hasFavouriteName && (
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
          onPress={removeStop}
          style={styles.clearLocation}
        >
          <Text style={[styles.linkText, { color: dark }]}>
            Change or remove stop
          </Text>
        </Pressable>
      </View>
    );
  } else {
    stopContent = (
      <>
        {/* an old stop number might not exist anymore */}
        {hasStopNumber && (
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
        {/* stops saved on the map screen */}
        <View style={styles.locationAction}>
          <Ionicons name="star-outline" size={19} color={accent} />
          <Text style={styles.fieldLabel}>My saved stops</Text>
        </View>
        {savedContent}

        {/* search by stop number */}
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
            disabled={findDisabled}
            onPress={findStop}
            style={[
              styles.searchButton,
              { backgroundColor: palette.primary },
              findDisabled && styles.dimmed,
            ]}
          >
            <Ionicons name="search-outline" size={22} color="white" />
          </Pressable>
        </View>

        {nearbyContent}
      </>
    );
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

      {stopContent}

      {/* only show routes for this stop */}
      {selectedStop && (
        <>
          <Text style={styles.fieldLabel}>Preferred bus route</Text>
          {routeMissing && (
            <Text style={styles.errorText}>
              This route is no longer listed for the stop. Select another route
              or Any route.
            </Text>
          )}
          <View style={styles.routeOptions}>
            {routeChoices.map((route) => {
              const selected = preferredRoute === route;
              let routeText = "Any route";
              if (route !== "") {
                routeText = route;
              }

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
                    {routeText}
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

  // reload commutes when the screen opens
  useFocusEffect(
    useCallback(() => {
      loadCommutes();
    }, [uid]),
  );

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
    if (busy || !uid) return;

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
    if (busy || !uid || !location) return;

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
    if (placeDeleteLock.current) return;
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
    if (busy || !uid) return;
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
    if (busy || !validCoordinates(place.latitude, place.longitude)) return;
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
    if (busy) return;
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
    if (busy) return;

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
    if (busy || loading) return;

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
    if (!uid || busy || loading) return;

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
    if (!uid || busy) return;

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

// styles use the theme colors
function createStyles(palette) {
  return StyleSheet.create({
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

    // keep all seven days in one row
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
