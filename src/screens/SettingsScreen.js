import { useIsFocused, useNavigation } from "@react-navigation/native";
import { useEffect, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ImagePicker from "expo-image-picker";
import { Directory, File, Paths } from "expo-file-system";
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { firebase_auth } from "../firebaseConfig";
import { themes, useThemedStyles } from "../theme";
import { cities } from "../cities";
import { defaultPreferences } from "../units";

// ==========================================
// REUSABLE PREFERENCE ROW
// ==========================================

function OptionRow({ label, icon, options, selected, onSelect }) {
  const { palette, styles } = useThemedStyles(createStyles);
  return (
    <View style={styles.optionRow}>
      <View style={styles.rowLabel}>
        <Ionicons name={icon} size={19} color={palette.accent} />
        <Text style={styles.label}>{label}</Text>
      </View>
      <View style={styles.options}>
        {options.map((option) => {
          const isSelected = option.value === selected;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${option.label}`}
              accessibilityState={{ selected: isSelected }}
              onPress={() => onSelect(option.value)}
              style={({ pressed }) => [
                styles.optionButton,
                isSelected && styles.optionSelected,
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[styles.optionText, isSelected && styles.selectedText]}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

function SectionLabel({ children }) {
  const { styles } = useThemedStyles(createStyles);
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

// ==========================================
// LOCAL PROFILE PHOTO STORAGE
// ==========================================

// Store a small filename in AsyncStorage, not the full image.
// Each signed-in account has its own photo on this device.
function profilePhotoKey(uid) {
  return `profilePhoto:${uid}`;
}

function profilePhotoDirectory(uid) {
  return new Directory(
    Paths.document,
    "profile-photos",
    encodeURIComponent(uid),
  );
}

function savedPhotoFile(uid, filename) {
  // Only accept filenames created by this feature.
  if (
    typeof filename !== "string" ||
    !/^avatar-[0-9]+-[a-z0-9]+\.(jpg|jpeg|png|heic|heif|webp|avif|bmp|gif)$/.test(
      filename,
    )
  ) {
    return null;
  }
  return new File(profilePhotoDirectory(uid), filename);
}

async function loadProfilePhoto(uid) {
  if (!uid || Platform.OS === "web") return null;
  const filename = await AsyncStorage.getItem(profilePhotoKey(uid));
  const file = savedPhotoFile(uid, filename);
  return file?.exists ? file.uri : null;
}

function deletePhotoFile(file) {
  try {
    if (file?.exists) file.delete();
  } catch {
    // A cleanup failure must not undo a successfully saved new photo.
  }
}

async function saveProfilePhoto(uid, uri) {
  const key = profilePhotoKey(uid);
  const previous = await AsyncStorage.getItem(key);
  const directory = profilePhotoDirectory(uid);
  directory.create({ idempotent: true, intermediates: true });

  const source = new File(uri);
  const extension = source.extension.toLowerCase();
  // Preserve the actual format returned by the camera or gallery.
  if (!/^\.(jpg|jpeg|png|heic|heif|webp|avif|bmp|gif)$/.test(extension)) {
    throw new Error("Unsupported profile photo format.");
  }
  const suffix = extension;
  const filename = `avatar-${Date.now()}-${Math.random().toString(36).slice(2, 10) || "0"}${suffix}`;
  const destination = new File(directory, filename);

  // Copy the temporary selected image before saving its reference.
  // If saving fails, keep the previous profile photo.
  try {
    await source.copy(destination);
    if (!destination.exists || destination.size <= 0) {
      throw new Error("The profile photo could not be saved.");
    }
    await AsyncStorage.setItem(key, filename);
  } catch (error) {
    deletePhotoFile(destination);
    throw error;
  }

  if (previous !== filename) deletePhotoFile(savedPhotoFile(uid, previous));
  return destination.uri;
}

async function removeProfilePhoto(uid) {
  const key = profilePhotoKey(uid);
  const filename = await AsyncStorage.getItem(key);
  await AsyncStorage.removeItem(key);
  deletePhotoFile(savedPhotoFile(uid, filename));
}

// ==========================================
// PROFILE CARD / CAMERA AND GALLERY
// ==========================================

function ProfileCard({ user, onChangeName }) {
  const { palette, styles } = useThemedStyles(createStyles);
  const uid = user?.uid;
  const [photoUri, setPhotoUri] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(false);

  // Restore the photo when Settings first opens. The parent keys this
  // component by UID, preventing one account's photo appearing on another.
  useEffect(() => {
    mounted.current = true;
    let active = true;
    setPhotoUri(null);
    setLoading(true);
    loadProfilePhoto(uid)
      .then((uri) => {
        if (active) setPhotoUri(uri);
      })
      .catch(() => {
        // An unreadable or missing photo falls back to the person icon.
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      mounted.current = false;
    };
  }, [uid]);

  const photoUnavailable = !uid || Platform.OS === "web";
  const disabled = photoUnavailable || loading || busy;

  // Use the native selection dialog so the profile card stays compact.
  function choosePhoto() {
    if (disabled || lock.current) return;
    Alert.alert(
      "Change profile photo",
      "Choose where to get your photo.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Take photo", onPress: () => pickPhoto("camera") },
        { text: "Choose from gallery", onPress: () => pickPhoto("gallery") },
      ],
      { cancelable: true },
    );
  }

  // Both photo sources use the same editing and persistent storage logic.
  async function pickPhoto(source) {
    if (
      disabled ||
      lock.current ||
      !mounted.current ||
      firebase_auth.currentUser?.uid !== uid
    )
      return;
    lock.current = true;
    setBusy(true);
    try {
      const useCamera = source === "camera";

      // Only request camera permission when the camera is chosen.
      // The native photo picker lets the user select a photo without
      // requesting broad access to their entire media library.
      if (useCamera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          if (mounted.current) {
            Alert.alert(
              "Camera permission needed",
              "Allow camera access in your phone settings to take a profile photo.",
            );
          }
          return;
        }
      }

      if (!mounted.current || firebase_auth.currentUser?.uid !== uid) return;

      const options = {
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.5,
        exif: false,
        allowsMultipleSelection: false,
      };

      const result = useCamera
        ? await ImagePicker.launchCameraAsync({
            ...options,
            cameraType: ImagePicker.CameraType.front,
          })
        : await ImagePicker.launchImageLibraryAsync(options);

      // Canceling leaves the existing photo unchanged.
      if (result.canceled) return;
      const uri = result.assets?.[0]?.uri;
      if (!uri) throw new Error("No photo was returned.");
      if (!mounted.current || firebase_auth.currentUser?.uid !== uid) return;

      const savedUri = await saveProfilePhoto(uid, uri);
      if (mounted.current && firebase_auth.currentUser?.uid === uid) {
        setPhotoUri(savedUri);
      }
    } catch (error) {
      if (mounted.current) {
        Alert.alert(
          "Photo unavailable",
          source === "camera"
            ? "Could not take or save your profile photo. Please try again on a device with a working camera."
            : "Could not open or save your selected photo. Try another photo from your gallery.",
        );
      }
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function removePhoto() {
    if (disabled || lock.current || !photoUri) return;
    lock.current = true;
    setBusy(true);
    try {
      await removeProfilePhoto(uid);
      if (mounted.current) setPhotoUri(null);
    } catch {
      if (mounted.current)
        Alert.alert(
          "Remove failed",
          "Could not remove your profile photo. Please try again.",
        );
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          photoUri ? "Change profile photo" : "Add profile photo"
        }
        accessibilityHint="Choose a photo from your camera or gallery"
        accessibilityState={{ disabled, busy: loading || busy }}
        disabled={disabled}
        onPress={choosePhoto}
        style={({ pressed }) => [styles.profileRow, pressed && styles.pressed]}
      >
        <View style={styles.avatarFrame}>
          <View style={styles.avatar}>
            {loading || busy ? (
              <ActivityIndicator color={palette.accent} />
            ) : photoUri ? (
              <Image
                source={{ uri: photoUri }}
                style={styles.avatarImage}
                resizeMode="cover"
                onError={() => setPhotoUri(null)}
              />
            ) : (
              <Ionicons
                name="person-outline"
                size={30}
                color={palette.accent}
              />
            )}
          </View>
          {!photoUnavailable && (
            <View style={styles.cameraBadge}>
              <Ionicons name="camera" size={14} color={palette.onPrimary} />
            </View>
          )}
        </View>
        <View style={styles.flex}>
          <Text style={styles.name}>{user?.displayName || "No name"}</Text>
          <Text style={styles.smallText}>{user?.email || ""}</Text>
          {!photoUnavailable && (
            <Text style={styles.photoLink}>
              {loading
                ? "Loading photo…"
                : busy
                  ? "Please wait…"
                  : photoUri
                    ? "Change photo"
                    : "Add profile photo"}
            </Text>
          )}
        </View>
      </Pressable>
      <View style={styles.divider} />
      <Pressable
        accessibilityRole="button"
        onPress={onChangeName}
        style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}
      >
        <Ionicons name="create-outline" size={20} color={palette.accent} />
        <Text style={[styles.label, styles.flex]}>Change name</Text>
        <Ionicons name="chevron-forward" size={16} color={palette.muted} />
      </Pressable>
      {!!photoUri && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled }}
          onPress={removePhoto}
          disabled={disabled}
          style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}
        >
          <Ionicons name="trash-outline" size={19} color={palette.danger} />
          <Text style={styles.logout}>Remove photo</Text>
        </Pressable>
      )}
    </View>
  );
}

// ==========================================
// SETTINGS SCREEN
// ==========================================

export default function SettingsScreen({
  themeKey,
  setThemeKey,
  preferences = defaultPreferences,
  changePreference,
}) {
  const { palette, styles } = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  // Refresh the profile name after returning from EditName.
  useIsFocused();
  const user = firebase_auth.currentUser;
  const [cityExpanded, setCityExpanded] = useState(false);
  const [aboutExpanded, setAboutExpanded] = useState(false);

  const manualPowerSaving = preferences.powerSaving === true;
  const systemLowPower = palette.systemLowPower === true;
  const effectivePowerSaving = palette.powerSaving;
  const cityLabel =
    preferences.city === "Auto" ? "Use my location" : preferences.city;

  // The switch controls only the manual preference. The phone's own power
  // saver is always respected, even if this switch is off.
  const powerStatus = effectivePowerSaving
    ? manualPowerSaving && systemLowPower
      ? "Active · manual + phone"
      : systemLowPower
        ? "Active · phone Low Power Mode"
        : "Active · manual"
    : "Off · normal live updates";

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
        {/* ACCOUNT */}
        <ProfileCard
          key={user?.uid || "signed-out"}
          user={user}
          onChangeName={() => navigation.navigate("EditName")}
        />

        {/* APPEARANCE AND BATTERY */}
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
            {Object.entries(themes).map(([key, swatch]) => {
              const selected = themeKey === key;
              return (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityLabel={`${key} accent colour`}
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

        {/* UNITS AND TIME */}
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

        {/* WEATHER LOCATION */}
        <SectionLabel>Weather location</SectionLabel>
        <View style={styles.card}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: cityExpanded }}
            accessibilityLabel={`Weather location: ${cityLabel}`}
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
              {[
                { name: "Auto", label: "Use my location" },
                ...cities.map((city) => ({
                  name: city.name,
                  label: city.name,
                })),
              ].map((city) => {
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

        {/* ABOUT THIS APP AND LOG OUT */}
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

// ==========================================
// SHARED LIGHT AND DARK STYLES
// ==========================================

function createStyles(palette) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: palette.background },
    scrollContent: { paddingBottom: 28 },
    header: {
      backgroundColor: palette.surface,
      paddingHorizontal: 16,
      paddingBottom: 12,
    },
    title: { fontSize: 25, fontWeight: "bold", color: palette.accent },
    dashboard: { paddingHorizontal: 16, paddingTop: 12, gap: 12 },
    section: {
      color: palette.muted,
      fontSize: 12,
      fontWeight: "700",
      textTransform: "uppercase",
      letterSpacing: 0.5,
      marginTop: 4,
    },
    card: {
      backgroundColor: palette.surface,
      borderRadius: 18,
      padding: 14,
      gap: 10,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.border,
    },
    flex: { flex: 1, minWidth: 0 },
    pressed: { opacity: 0.68 },
    profileRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    avatarFrame: { width: 64, height: 64, position: "relative" },
    avatar: {
      width: 64,
      height: 64,
      borderRadius: 32,
      overflow: "hidden",
      backgroundColor: palette.tint,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarImage: { width: "100%", height: "100%" },
    cameraBadge: {
      position: "absolute",
      bottom: -1,
      right: -2,
      width: 25,
      height: 25,
      borderRadius: 13,
      borderWidth: 2,
      borderColor: palette.surface,
      backgroundColor: palette.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    photoLink: {
      color: palette.accent,
      fontSize: 12,
      fontWeight: "700",
      marginTop: 5,
    },
    name: { color: palette.text, fontSize: 16, fontWeight: "700" },
    smallText: {
      color: palette.muted,
      fontSize: 12,
      lineHeight: 17,
      marginTop: 2,
    },
    label: {
      color: palette.text,
      fontSize: 14,
      fontWeight: "600",
      flexShrink: 1,
    },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: palette.border,
    },
    actionRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      minHeight: 44,
    },
    rowLabel: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      flexShrink: 1,
    },
    themeOptions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    themeButton: {
      flex: 1,
      minWidth: 70,
      alignItems: "center",
      gap: 5,
      padding: 9,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: palette.border,
    },
    swatch: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: "center",
      justifyContent: "center",
    },
    themeText: {
      textTransform: "capitalize",
      fontSize: 12,
      fontWeight: "600",
      color: palette.text,
    },
    powerRow: { flexDirection: "row", alignItems: "center", gap: 9 },
    powerInfo: {
      backgroundColor: palette.tint,
      borderRadius: 10,
      padding: 10,
      gap: 2,
    },
    statusRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    powerStatus: {
      flex: 1,
      color: palette.dark,
      fontSize: 13,
      fontWeight: "700",
    },
    optionRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },
    options: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    optionButton: {
      minWidth: 48,
      minHeight: 44,
      justifyContent: "center",
      alignItems: "center",
      paddingHorizontal: 10,
      borderRadius: 9,
      borderWidth: 1,
      borderColor: palette.border,
    },
    optionSelected: {
      backgroundColor: palette.tint,
      borderColor: palette.accent,
    },
    optionText: { color: palette.muted, fontSize: 13, fontWeight: "600" },
    selectedText: { color: palette.dark, fontWeight: "700" },
    cityRow: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: 44,
      paddingHorizontal: 10,
      borderRadius: 9,
      borderWidth: 1,
      borderColor: "transparent",
    },
    aboutContent: { gap: 5, paddingBottom: 8 },
    aboutHeading: {
      color: palette.text,
      fontSize: 14,
      fontWeight: "700",
      marginTop: 10,
    },
    aboutText: { color: palette.muted, fontSize: 13, lineHeight: 19 },
    sourceLink: {
      color: palette.dark,
      fontSize: 13,
      lineHeight: 19,
      textDecorationLine: "underline",
      paddingVertical: 4,
    },
    logout: { fontWeight: "700", fontSize: 14, color: palette.danger },
  });
}
