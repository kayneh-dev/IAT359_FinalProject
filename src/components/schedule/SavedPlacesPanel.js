import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useAppTheme } from "../../theme";
import createStyles from "../../styles/scheduleStyles";
import { placeIcon, DEFAULT_PLACES } from "../../savedPlaces";
import { openLocationAttribution } from "./locationSearch";

// the saved places card
export default function SavedPlacesPanel({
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
