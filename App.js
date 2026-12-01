import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
} from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { onAuthStateChanged } from "firebase/auth";
import { useEffect, useMemo, useRef, useState } from "react";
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
  const color = themes[themeKey];

  // Keep the teammate's device-wide preferences and existing storage keys.
  const [preferences, setPreferences] = useState(defaultPreferences);
  const preferencesRef = useRef(defaultPreferences);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [systemLowPower, setSystemLowPower] = useState(false);
  const [powerReady, setPowerReady] = useState(false);

  // The manual switch and system setting are independent. Never store the
  // detected device setting in AsyncStorage or change the phone's setting.
  const powerSaving = preferences.powerSaving || systemLowPower;
  const palette = useMemo(
    () => ({ ...getAppPalette(themeKey, powerSaving), systemLowPower }),
    [themeKey, powerSaving, systemLowPower],
  );
  const navigationTheme = useMemo(
    () => ({
      ...(powerSaving ? DarkTheme : DefaultTheme),
      colors: {
        ...(powerSaving ? DarkTheme : DefaultTheme).colors,
        primary: palette.accent,
        background: palette.background,
        card: palette.surface,
        text: palette.text,
        border: palette.border,
        notification: palette.danger,
      },
    }),
    [palette, powerSaving],
  );

  // Detect the phone's Low Power Mode at launch, when it changes, and when
  // returning from the phone's Settings / Control Center.
  useEffect(() => {
    let active = true;
    let revision = 0;
    let subscription;
    // A native API failure must not leave the entire app on its loading screen.
    const startupTimeout = setTimeout(() => {
      if (active) setPowerReady(true);
    }, 2500);

    function applySystemMode(enabled) {
      if (!active) return;
      clearTimeout(startupTimeout);
      setSystemLowPower(enabled === true);
      setPowerReady(true);
    }

    async function refreshSystemMode() {
      const request = ++revision;
      try {
        const enabled = await Battery.isLowPowerModeEnabledAsync();
        if (active && request === revision) applySystemMode(enabled);
      } catch (error) {
        // Unsupported devices can still use the manual switch.
        if (active && request === revision) {
          clearTimeout(startupTimeout);
          setPowerReady(true);
        }
        console.log("Could not read device power mode", error.message);
      }
    }

    try {
      subscription = Battery.addLowPowerModeListener((event) => {
        // A newer event must not be overwritten by an older async read.
        revision += 1;
        applySystemMode(event.lowPowerMode);
      });
    } catch (error) {
      console.log("Device power mode listener unavailable", error.message);
    }
    const appSubscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshSystemMode();
    });
    refreshSystemMode();

    return () => {
      active = false;
      clearTimeout(startupTimeout);
      subscription?.remove();
      appSubscription.remove();
    };
  }, []);

  useEffect(() => {
    let active = true;
    // Load both values before the screens can change them.
    const loadTheme = AsyncStorage.getItem("themeKey")
      .then((saved) => {
        if (active && saved && Object.hasOwn(themes, saved)) setThemeKey(saved);
      })
      .catch((e) => console.log("Failed to load theme", e));

    const loadPreferences = AsyncStorage.getItem("preferences")
      .then((saved) => {
        if (!active || !saved) return;
        const restored = normalizePreferences(JSON.parse(saved));
        preferencesRef.current = restored;
        setPreferences(restored);
      })
      .catch((e) => console.log("Failed to load preferences", e));

    Promise.all([loadTheme, loadPreferences]).then(() => {
      if (active) setPreferencesReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  function changeTheme(key) {
    if (!Object.hasOwn(themes, key)) return;
    setThemeKey(key);
    AsyncStorage.setItem("themeKey", key).catch((e) =>
      console.log("Failed to save theme", e),
    );
  }

  function changePreference(name, value) {
    // The ref prevents rapid changes from overwriting another preference.
    if (!Object.hasOwn(defaultPreferences, name)) return;
    const updated = normalizePreferences({
      ...preferencesRef.current,
      [name]: value,
    });
    preferencesRef.current = updated;
    setPreferences(updated);
    AsyncStorage.setItem("preferences", JSON.stringify(updated)).catch((e) =>
      console.log("Failed to save preferences", e),
    );
  }

  useEffect(() => {
    // login check (null = logged out); remove the listener on unmount.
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
                    color={color}
                    setThemeKey={changeTheme}
                    preferences={preferences}
                    changePreference={changePreference}
                  />
                )}
              </Stack.Screen>
              <Stack.Screen name="EditName" options={{ headerShown: false }}>
                {(props) => <EditNameScreen {...props} color={color} />}
              </Stack.Screen>
            </>
          ) : (
            <Stack.Screen name="SignIn" options={{ headerShown: false }}>
              {() => <SignInScreen color={color} />}
            </Stack.Screen>
          )}
        </Stack.Navigator>
      </NavigationContainer>
    </AppThemeContext.Provider>
  );
}
