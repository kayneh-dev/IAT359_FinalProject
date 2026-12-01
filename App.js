import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { onAuthStateChanged } from "firebase/auth";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { firebase_auth } from "./src/firebaseConfig";

import AsyncStorage from "@react-native-async-storage/async-storage";
import { themes } from "./src/theme";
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
    return () => { active = false; };
  }, []);

  function changeTheme(key) {
    if (!Object.hasOwn(themes, key)) return;
    setThemeKey(key);
    AsyncStorage.setItem("themeKey", key)
      .catch((e) => console.log("Failed to save theme", e));
  }

  function changePreference(name, value) {
    // The ref prevents rapid changes from overwriting another preference.
    if (!Object.hasOwn(defaultPreferences, name)) return;
    const updated = normalizePreferences({ ...preferencesRef.current, [name]: value });
    preferencesRef.current = updated;
    setPreferences(updated);
    AsyncStorage.setItem("preferences", JSON.stringify(updated))
      .catch((e) => console.log("Failed to save preferences", e));
  }

  useEffect(() => {
    // login check (null = logged out); remove the listener on unmount.
    return onAuthStateChanged(firebase_auth, setUser);
  }, []);

  if (!preferencesReady) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "white" }}>
        <ActivityIndicator color={color} accessibilityLabel="Loading preferences" />
      </View>
    );
  }

  // logged in -> tabs, else sign in
  return (
    <NavigationContainer>
      <Stack.Navigator>
        {user ? (
          <>
          <Stack.Screen
            name="Main"
            options={{ headerShown: false }}
          >
            {() => (<MainTabs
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
          <Stack.Screen
            name="SignIn"
            options={{ headerShown: false }}
          >
            {() => <SignInScreen color={color} />}
          </Stack.Screen>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
