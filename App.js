import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { onAuthStateChanged } from "firebase/auth";
import { useEffect, useState } from "react";
import { firebase_auth } from "./src/firebaseConfig";

import AsyncStorage from "@react-native-async-storage/async-storage";
import { themes } from "./src/theme";
import { defaultPreferences } from "./src/units";
import MainTabs from "./src/MainTabs";
import EditNameScreen from "./src/screens/EditNameScreen";
import SignInScreen from "./src/screens/SignInScreen";

const Stack = createNativeStackNavigator();

export default function App() {
  const [user, setUser] = useState(null);
  const [themeKey, setThemeKey] = useState("red");
  const color = themes[themeKey];

  useEffect(() => {
    AsyncStorage.getItem("themeKey").then((saved) => {if (saved && themes[saved]) setThemeKey(saved);})
      .catch((e) => console.log("Failed to load theme", e));
  }, []);

  function changeTheme(key) {
    setThemeKey(key);
    AsyncStorage.setItem("themeKey", key).catch((e) => console.log("Failed to save theme", e)
    );
  }

  // units + time format
  const [preferences, setPreferences] = useState(defaultPreferences);

  useEffect(() => {
    AsyncStorage.getItem("preferences")
      .then((saved) => {if (saved) setPreferences({ ...defaultPreferences, ...JSON.parse(saved) });})
      .catch((e) => console.log("Failed to load preferences", e));
  }, []);

  function changePreference(name, value) {
    const updated = { ...preferences, [name]: value };
    setPreferences(updated);
    AsyncStorage.setItem("preferences", JSON.stringify(updated))
      .catch((e) => console.log("Failed to save preferences", e));
  }

  useEffect(() => {
    // login check (null = logged out)
    onAuthStateChanged(firebase_auth, (user) => {console.log("user", user);
    setUser(user);
    });
  }, []);

  // logged in -> tabs, else sign in
  return (
    <NavigationContainer>
      <Stack.Navigator initialRouteName="SignIn">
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
