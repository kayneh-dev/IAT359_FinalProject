import { DarkTheme, DefaultTheme, NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { onAuthStateChanged } from "firebase/auth";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, View } from "react-native";
import { firebase_auth } from "./src/firebaseConfig";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppThemeContext, getAppPalette, themes } from "./src/theme";
import * as Battery from "expo-battery";
import { StatusBar } from "expo-status-bar";
import { defaultPreferences, normalizePreferences } from "./src/units";
import MainTabs from "./src/MainTabs";
import EditNameScreen from "./src/screens/EditNameScreen";
import SignInScreen from "./src/screens/SignInScreen";

const Stack = createNativeStackNavigator();

export default function App() {
  const [user, setUser] = useState(null);
  const [themeKey, setThemeKey] = useState("red");

  // user preferences, saved on the phone
  const [preferences, setPreferences] = useState(defaultPreferences);
  const preferencesRef = useRef(defaultPreferences);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [systemLowPower, setSystemLowPower] = useState(false);
  const [powerReady, setPowerReady] = useState(false);

  // power saving is on if the switch or the phone's low power mode is on
  const powerSaving = preferences.powerSaving || systemLowPower;
  const palette = getAppPalette(themeKey, powerSaving);
  palette.systemLowPower = systemLowPower;

  // colours for react navigation
  let baseTheme = DefaultTheme;
  if (powerSaving) {
    baseTheme = DarkTheme;
  }
  const navigationTheme = {
    ...baseTheme,
    colors: {
      ...baseTheme.colors,
      primary: palette.accent,
      background: palette.background,
      card: palette.surface,
      text: palette.text,
      border: palette.border,
      notification: palette.danger,
    },
  };

  // watch the phone's low power mode
  useEffect(() => {
    let active = true;
    let revision = 0;
    let subscription;
    // don't stay on the loading screen if this never answers
    const startupTimeout = setTimeout(() => {
      if (active) {
        setPowerReady(true);
      }
    }, 2500);

    function applySystemMode(enabled) {
      if (!active) {
        return;
      }
      clearTimeout(startupTimeout);
      setSystemLowPower(enabled === true);
      setPowerReady(true);
    }

    async function refreshSystemMode() {
      const request = ++revision;
      try {
        const enabled = await Battery.isLowPowerModeEnabledAsync();
        if (active && request === revision) {
          applySystemMode(enabled);
        }
      } catch (error) {
        // the manual switch still works on unsupported phones
        if (active && request === revision) {
          clearTimeout(startupTimeout);
          setPowerReady(true);
        }
        console.log("Could not read device power mode", error.message);
      }
    }

    try {
      subscription = Battery.addLowPowerModeListener((event) => {
        // ignore any older check that is still running
        revision += 1;
        applySystemMode(event.lowPowerMode);
      });
    } catch (error) {
      console.log("Device power mode listener unavailable", error.message);
    }
    const appSubscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        refreshSystemMode();
      }
    });
    refreshSystemMode();

    return () => {
      active = false;
      clearTimeout(startupTimeout);
      if (subscription) {
        subscription.remove();
      }
      appSubscription.remove();
    };
  }, []);

  // load the saved theme and preferences
  useEffect(() => {
    let active = true;

    async function loadSaved() {
      try {
        const savedTheme = await AsyncStorage.getItem("themeKey");
        if (active && savedTheme && Object.hasOwn(themes, savedTheme)) {
          setThemeKey(savedTheme);
        }
      } catch (error) {
        console.log("Failed to load theme", error);
      }

      try {
        const saved = await AsyncStorage.getItem("preferences");
        if (active && saved) {
          const restored = normalizePreferences(JSON.parse(saved));
          preferencesRef.current = restored;
          setPreferences(restored);
        }
      } catch (error) {
        console.log("Failed to load preferences", error);
      }

      if (active) {
        setPreferencesReady(true);
      }
    }

    loadSaved();

    return () => {
      active = false;
    };
  }, []);

  function changeTheme(key) {
    if (!Object.hasOwn(themes, key)) {
      return;
    }
    setThemeKey(key);
    AsyncStorage.setItem("themeKey", key).catch((error) =>
      console.log("Failed to save theme", error),
    );
  }

  function changePreference(name, value) {
    if (!Object.hasOwn(defaultPreferences, name)) {
      return;
    }
    // use the ref so quick changes don't overwrite each other
    const changed = { ...preferencesRef.current };
    changed[name] = value;
    const updated = normalizePreferences(changed);
    preferencesRef.current = updated;
    setPreferences(updated);
    AsyncStorage.setItem("preferences", JSON.stringify(updated)).catch((error) =>
      console.log("Failed to save preferences", error),
    );
  }

  useEffect(() => {
    // check if someone is logged in, null means logged out
    return onAuthStateChanged(firebase_auth, setUser);
  }, []);

  if (!preferencesReady || !powerReady) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: palette.background,
        }}
      >
        <StatusBar style={powerSaving ? "light" : "dark"} />
        <ActivityIndicator
          color={palette.accent}
          accessibilityLabel="Loading preferences"
        />
      </View>
    );
  }

  // logged in -> tabs, else sign in
  return (
    <AppThemeContext.Provider value={palette}>
      <StatusBar style={powerSaving ? "light" : "dark"} />
      <NavigationContainer theme={navigationTheme}>
        <Stack.Navigator
          screenOptions={{
            contentStyle: { backgroundColor: palette.background },
            animation: powerSaving ? "none" : "default",
          }}
        >
          {user ? (
            <>
              <Stack.Screen name="Main" options={{ headerShown: false }}>
                {() => (
                  <MainTabs
                    themeKey={themeKey}
                    setThemeKey={changeTheme}
                    preferences={preferences}
                    changePreference={changePreference}
                  />
                )}
              </Stack.Screen>
              <Stack.Screen name="EditName" options={{ headerShown: false }}>
                {(props) => <EditNameScreen {...props} />}
              </Stack.Screen>
            </>
          ) : (
            <Stack.Screen name="SignIn" options={{ headerShown: false }}>
              {() => <SignInScreen />}
            </Stack.Screen>
          )}
        </Stack.Navigator>
      </NavigationContainer>
    </AppThemeContext.Provider>
  );
}
