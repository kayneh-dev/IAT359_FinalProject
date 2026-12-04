import { useState } from "react";
import {
  Alert,
  ActivityIndicator,
  View,
  Text,
  Pressable,
  TextInput,
} from "react-native";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useAppTheme } from "../../theme";
import createStyles from "../../styles/scheduleStyles";
import {
  getTranslinkStop,
  getNearbyTranslinkStops,
} from "../../translinkStops";
import { getStopRoutes } from "./stopRoutes";
import { validCoordinates } from "../../coordinates";

// pick a boarding stop and route
export default function BoardingStopField({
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
    if (official) {
      onSelect(official);
    }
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
