import {
  Text,
  Linking,
  ScrollView,
  View,
  Pressable,
  Switch,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useIsFocused } from "@react-navigation/native";
import { useState } from "react";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useAppTheme, themes } from "../theme";
import createStyles from "../styles/settingsStyles";
import { defaultPreferences } from "../units";
import { firebase_auth } from "../firebaseConfig";
import { cities } from "../cities";
import ProfileCard from "../components/settings/ProfileCard";
import OptionRow from "../components/settings/OptionRow";

function SectionLabel({ children }) {
  const palette = useAppTheme();
  const styles = createStyles(palette);
  return (
    <Text accessibilityRole="header" style={styles.section}>
      {children}
    </Text>
  );
}

function openSource(url) {
  Linking.openURL(url).catch((error) =>
    console.log("Could not open source", error.message),
  );
}

// settings screen
export default function SettingsScreen({
  themeKey,
  setThemeKey,
  preferences = defaultPreferences,
  changePreference,
}) {
  const palette = useAppTheme();
  const styles = createStyles(palette);
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  // redraw so a new name shows up
  useIsFocused();
  const user = firebase_auth.currentUser;
  const [cityExpanded, setCityExpanded] = useState(false);
  const [aboutExpanded, setAboutExpanded] = useState(false);

  const manualPowerSaving = preferences.powerSaving === true;
  const systemLowPower = palette.systemLowPower === true;
  const effectivePowerSaving = palette.powerSaving;
  const cityLabel =
    preferences.city === "Auto" ? "Use my location" : preferences.city;

  // the phone's low power mode still applies when the switch is off
  let powerStatus = "Off · normal live updates";
  if (effectivePowerSaving) {
    if (manualPowerSaving && systemLowPower) {
      powerStatus = "Active · manual + phone";
    } else if (systemLowPower) {
      powerStatus = "Active · phone Low Power Mode";
    } else {
      powerStatus = "Active · manual";
    }
  }

  // "Use my location" goes first, then every city
  const cityOptions = [{ name: "Auto", label: "Use my location" }];
  for (let i = 0; i < cities.length; i++) {
    cityOptions.push({ name: cities[i].name, label: cities[i].name });
  }

  function chooseCity(value) {
    changePreference("city", value);
    setCityExpanded(false);
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.scrollContent}
    >
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Text accessibilityRole="header" style={styles.title}>
          Settings
        </Text>
        <Text style={styles.smallText}>Personalize your experience</Text>
      </View>

      <View style={styles.dashboard}>
        {/* account */}
        <ProfileCard
          key={user ? user.uid : "signed-out"}
          user={user}
          onChangeName={() => navigation.navigate("EditName")}
        />

        {/* appearance and battery */}
        <SectionLabel>Appearance &amp; battery</SectionLabel>
        <View style={styles.card}>
          <View style={styles.rowLabel}>
            <Ionicons
              name="color-palette-outline"
              size={21}
              color={palette.accent}
            />
            <Text style={styles.label}>Accent colour</Text>
          </View>
          <View style={styles.themeOptions}>
            {Object.keys(themes).map((key) => {
              const selected = themeKey === key;
              const swatch = themes[key];
              return (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityLabel={key + " accent colour"}
                  accessibilityState={{ selected }}
                  onPress={() => setThemeKey(key)}
                  style={({ pressed }) => [
                    styles.themeButton,
                    selected && styles.optionSelected,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={[styles.swatch, { backgroundColor: swatch }]}>
                    {selected && (
                      <Ionicons
                        name="checkmark"
                        size={20}
                        color={key === "red" ? "white" : "#161616"}
                      />
                    )}
                  </View>
                  <Text style={styles.themeText}>{key}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.divider} />
          <View style={styles.powerRow}>
            <Ionicons
              name="battery-charging-outline"
              size={25}
              color={palette.accent}
            />
            <View style={styles.flex}>
              <Text style={styles.name}>Power saving mode</Text>
              <Text style={styles.smallText}>
                Dark theme and reduced live updates
              </Text>
            </View>
            <Switch
              accessibilityLabel="Manual power saving mode"
              accessibilityHint="Keep power saving enabled even when the phone's Low Power Mode is off"
              value={manualPowerSaving}
              onValueChange={(value) => changePreference("powerSaving", value)}
              trackColor={{ false: palette.border, true: palette.primary }}
              thumbColor="#FFFFFF"
              ios_backgroundColor={palette.border}
            />
          </View>
          <View style={styles.powerInfo}>
            <View style={styles.statusRow}>
              <Ionicons
                name={
                  effectivePowerSaving ? "leaf-outline" : "battery-half-outline"
                }
                size={18}
                color={palette.dark}
              />
              <Text style={styles.powerStatus}>{powerStatus}</Text>
            </View>
            <Text style={styles.smallText}>
              Phone Low Power Mode: {systemLowPower ? "On" : "Not detected"}.
              Follows the phone automatically.
            </Text>
          </View>
        </View>

        {/* units and time */}
        <SectionLabel>Preferences</SectionLabel>
        <View style={styles.card}>
          <OptionRow
            label="Temperature"
            icon="thermometer-outline"
            options={[
              { label: "°C", value: "C" },
              { label: "°F", value: "F" },
            ]}
            selected={preferences.tempUnit}
            onSelect={(value) => changePreference("tempUnit", value)}
          />
          <View style={styles.divider} />
          <OptionRow
            label="Wind speed"
            icon="speedometer-outline"
            options={[
              { label: "km/h", value: "km/h" },
              { label: "mph", value: "mph" },
            ]}
            selected={preferences.windUnit}
            onSelect={(value) => changePreference("windUnit", value)}
          />
          <View style={styles.divider} />
          <OptionRow
            label="Time format"
            icon="time-outline"
            options={[
              { label: "12h", value: "12h" },
              { label: "24h", value: "24h" },
            ]}
            selected={preferences.timeFormat}
            onSelect={(value) => changePreference("timeFormat", value)}
          />
        </View>

        {/* weather location */}
        <SectionLabel>Weather location</SectionLabel>
        <View style={styles.card}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: cityExpanded }}
            accessibilityLabel={"Weather location: " + cityLabel}
            onPress={() => setCityExpanded((value) => !value)}
            style={({ pressed }) => [
              styles.actionRow,
              pressed && styles.pressed,
            ]}
          >
            <Ionicons
              name="location-outline"
              size={23}
              color={palette.accent}
            />
            <View style={styles.flex}>
              <Text style={styles.name}>{cityLabel}</Text>
              <Text style={styles.smallText}>
                {preferences.city === "Auto"
                  ? "Automatic detection"
                  : "Manually selected city"}
              </Text>
            </View>
            <Ionicons
              name={cityExpanded ? "chevron-up" : "chevron-down"}
              size={18}
              color={palette.muted}
            />
          </Pressable>
          {cityExpanded && (
            <>
              <View style={styles.divider} />
              {cityOptions.map((city) => {
                const selected = preferences.city === city.name;
                return (
                  <Pressable
                    key={city.name}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => chooseCity(city.name)}
                    style={({ pressed }) => [
                      styles.cityRow,
                      selected && styles.optionSelected,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.label,
                        styles.flex,
                        selected && styles.selectedText,
                      ]}
                    >
                      {city.label}
                    </Text>
                    {selected && (
                      <Ionicons
                        name="checkmark"
                        size={20}
                        color={palette.accent}
                      />
                    )}
                  </Pressable>
                );
              })}
            </>
          )}
        </View>

        {/* about and log out */}
        <View style={styles.card}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: aboutExpanded }}
            onPress={() => setAboutExpanded((value) => !value)}
            style={({ pressed }) => [
              styles.actionRow,
              pressed && styles.pressed,
            ]}
          >
            <Ionicons
              name="information-circle-outline"
              size={23}
              color={palette.accent}
            />
            <Text style={[styles.label, styles.flex]}>About this app</Text>
            <Ionicons
              name={aboutExpanded ? "chevron-up" : "chevron-down"}
              size={18}
              color={palette.muted}
            />
          </Pressable>
          {aboutExpanded && (
            <View style={styles.aboutContent}>
              <Text style={styles.name}>CommuteCast</Text>
              <Text style={styles.smallText}>
                Your weather-aware transit planner
              </Text>
              <Text style={styles.aboutHeading}>Transit data</Text>
              <Text style={styles.aboutText}>
                Route and arrival data used in this product or service is
                provided by permission of TransLink. TransLink assumes no
                responsibility for the accuracy or currency of the Data used in
                this product or service.
              </Text>
              <Text
                accessibilityRole="link"
                onPress={() =>
                  openSource("https://developer.translink.ca/TermsOfUse/WebApi")
                }
                style={styles.sourceLink}
              >
                TransLink data terms
              </Text>
              <Text style={styles.aboutHeading}>Weather data</Text>
              <Text
                accessibilityRole="link"
                onPress={() => openSource("https://open-meteo.com/")}
                style={styles.sourceLink}
              >
                Weather data by Open-Meteo
              </Text>
              <Text style={styles.aboutHeading}>Location search</Text>
              <Text style={styles.aboutText}>
                Photon and OpenStreetMap contributors
              </Text>
              <Text
                accessibilityRole="link"
                onPress={() =>
                  openSource("https://www.openstreetmap.org/copyright")
                }
                style={styles.sourceLink}
              >
                OpenStreetMap copyright and licence
              </Text>
            </View>
          )}
          <View style={styles.divider} />
          <Pressable
            accessibilityRole="button"
            onPress={() => firebase_auth.signOut()}
            style={({ pressed }) => [
              styles.actionRow,
              pressed && styles.pressed,
            ]}
          >
            <Ionicons name="log-out-outline" size={23} color={palette.danger} />
            <Text style={styles.logout}>Log out</Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}
