import { useState, useRef } from "react";
import {
  Alert,
  ActivityIndicator,
  Modal,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  View,
  Text,
  Pressable,
} from "react-native";
import * as Location from "expo-location";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useAppTheme } from "../../theme";
import createStyles from "../../styles/scheduleStyles";
import {
  findPhotonLocations,
  formatDeviceAddress,
  openLocationAttribution,
} from "./locationSearch";
import { validCoordinates } from "../../coordinates";
import { savePlace, PLACE_CATEGORIES } from "../../savedPlaces";
import FormField from "./FormField";
import LocationField from "./LocationField";

// popup to add or edit a saved place
export default function SavedPlaceEditor({ uid, initial, onClose, accent, dark, tint }) {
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
    if (lock.current || !query.trim()) {
      return;
    }
    lock.current = true;
    setTask("search");
    setLocation(null);
    setResults([]);
    try {
      const matches = await findPhotonLocations(query);
      setResults(matches);
      if (matches.length === 0) {
        Alert.alert("Location not found", "Try a more specific address.");
      }
    } catch (error) {
      Alert.alert("Search failed", "Check your connection and try again.");
    } finally {
      lock.current = false;
      setTask(null);
    }
  }

  async function locate() {
    if (lock.current) {
      return;
    }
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
      if (!validCoordinates(latitude, longitude)) {
        throw new Error("Invalid location");
      }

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
    if (lock.current) {
      return;
    }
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
    if (!lock.current) {
      onClose();
    }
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
