import { useState } from "react";
import { Pressable, View, Text, ActivityIndicator } from "react-native";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useAppTheme } from "../../theme";
import createStyles from "../../styles/scheduleStyles";
import { placeIcon, DEFAULT_PLACES } from "../../savedPlaces";

// dropdown of saved places and sfu campuses
export default function SavedPlacePicker({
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
