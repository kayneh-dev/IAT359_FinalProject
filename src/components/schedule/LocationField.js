import { Ionicons } from "@react-native-vector-icons/ionicons";
import {
  ActivityIndicator,
  View,
  Text,
  Pressable,
  TextInput,
} from "react-native";
import { useAppTheme } from "../../theme";
import createStyles from "../../styles/scheduleStyles";
import SavedPlacePicker from "./SavedPlacePicker";

// used for both from and to
export default function LocationField({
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
