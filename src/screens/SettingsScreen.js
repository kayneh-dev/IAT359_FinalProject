import { useIsFocused, useNavigation } from "@react-navigation/native";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { firebase_auth } from "../firebaseConfig";
import { themes } from "../theme";
import { cities } from "../cities";

// one preference row, selected option uses theme color
function OptionRow({ label, options, selected, color, onSelect }) {
  return (
    <View style={styles.optionRow}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.buttons}>
        {options.map((option) => {
          const isSelected = option.value === selected;
          return (
            <Pressable
              key={option.value}
              onPress={() => onSelect(option.value)}
              style={[
                styles.optionButton,
                isSelected && { backgroundColor: color, borderColor: color },
              ]}
            >
              <Text style={[styles.optionText, isSelected && styles.optionTextSelected]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function SettingsScreen({
  themeKey,
  color,
  setThemeKey,
  preferences,
  changePreference,
}) {
  const navigation = useNavigation();
  // re-render when coming back so a new name shows
  useIsFocused();
  const user = firebase_auth.currentUser;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <Text style={[styles.title, { color }]}>Settings</Text>

      <Text style={styles.section}>Account</Text>
      <View style={styles.card}>
        <View style={styles.profileRow}>
          <View style={styles.avatar} />
          <View>
            <Text style={styles.name}>{user?.displayName || "No name"}</Text>
            <Text style={styles.email}>{user?.email}</Text>
          </View>
        </View>
        <Pressable
          style={[styles.editButton, { borderColor: color }]}
          onPress={() => navigation.navigate("EditName")}
        >
          <Text style={[styles.logout, { color }]}>Change name</Text>
        </Pressable>
        <Pressable onPress={() => firebase_auth.signOut()}>
          <Text style={[styles.logout, { color }]}>Log out</Text>
        </Pressable>
      </View>

      <Text style={styles.section}>Preferences</Text>
      <View style={styles.card}>
        <View style={styles.themeRow}>
          <Text style={styles.label}>Theme</Text>
          <View style={styles.buttons}>
            {Object.entries(themes).map(([key, c]) => (
              <Pressable
                key={key}
                onPress={() => setThemeKey(key)}
                style={[
                  styles.themeButton,
                  { backgroundColor: c },
                  themeKey === key && styles.themeButtonSelected,
                ]}
              >
                <Text style={styles.themeButtonText}>{key}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <OptionRow
          label="Temperature"
          options={[{ label: "°C", value: "C" }, { label: "°F", value: "F" }]}
          selected={preferences.tempUnit}
          color={color}
          onSelect={(value) => changePreference("tempUnit", value)}
        />
        <OptionRow
          label="Wind speed"
          options={[{ label: "km/h", value: "km/h" }, { label: "mph", value: "mph" }]}
          selected={preferences.windUnit}
          color={color}
          onSelect={(value) => changePreference("windUnit", value)}
        />
        <OptionRow
          label="Time format"
          options={[{ label: "12h", value: "12h" }, { label: "24h", value: "24h" }]}
          selected={preferences.timeFormat}
          color={color}
          onSelect={(value) => changePreference("timeFormat", value)}
        />
      </View>

      <Text style={styles.section}>Weather city</Text>
      <View style={[styles.card, styles.cityList]}>
        <Pressable
          onPress={() => changePreference("city", "Auto")}
          style={[
            styles.optionButton,
            preferences.city === "Auto" && { backgroundColor: color, borderColor: color },
          ]}
        >
          <Text style={[styles.optionText, preferences.city === "Auto" && styles.optionTextSelected]}>
            Use my location
          </Text>
        </Pressable>
        {cities.map((city) => {
          const isSelected = city.name === preferences.city;
          return (
            <Pressable
              key={city.name}
              onPress={() => changePreference("city", city.name)}
              style={[
                styles.optionButton,
                isSelected && { backgroundColor: color, borderColor: color },
              ]}
            >
              <Text style={[styles.optionText, isSelected && styles.optionTextSelected]}>
                {city.name}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "white",
  },
  container: {
    paddingTop: 70,
    paddingHorizontal: 20,
  },
  title: {
    fontSize: 28,
    fontWeight: "bold",
    marginBottom: 20,
  },
  section: {
    fontSize: 16,
    fontWeight: "bold",
    marginBottom: 8,
  },
  card: {
    backgroundColor: "white",
    borderWidth: 1,
    borderColor: "lightgrey",
    borderRadius: 12,
    padding: 16,
    marginBottom: 24,
  },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 16,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "lightgrey",
    marginRight: 14,
  },
  name: {
    fontSize: 16,
    fontWeight: "bold",
  },
  email: {
    color: "grey",
    marginTop: 2,
  },
  editButton: {
    borderWidth: 1.5,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
    marginBottom: 14,
  },
  logout: {
    fontWeight: "600",
  },
  themeRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  label: {
    fontSize: 16,
  },
  cityList: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  optionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: "lightgrey",
    marginTop: 14,
    paddingTop: 14,
  },
  optionButton: {
    minWidth: 64,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "lightgrey",
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  optionText: {
    color: "grey",
    fontWeight: "bold",
  },
  optionTextSelected: {
    color: "white",
  },
  buttons: {
    flexDirection: "row",
    gap: 8,
  },
  themeButton: {
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderWidth: 3,
    borderColor: "transparent",
  },
  themeButtonSelected: {
    borderColor: "darkgrey",
  },
  themeButtonText: {
    color: "white",
    fontWeight: "bold",
    textTransform: "capitalize",
  },
});