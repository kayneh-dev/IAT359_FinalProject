import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useAppTheme } from "./theme";

import HomeScreen from "./screens/HomeScreen";
import MapScreen from "./screens/MapScreen";
import ScheduleScreen from "./screens/ScheduleScreen";
import SettingsScreen from "./screens/SettingsScreen";

const Tab = createBottomTabNavigator();

// Each key matches the name prop of a Tab.Screen below.
const tabIcons = {
  Home: "home",
  Map: "map",
  Schedule: "calendar",
  Settings: "settings",
};

export default function MainTabs({
  themeKey,
  color,
  setThemeKey,
  preferences,
  changePreference,
}) {
  const palette = useAppTheme();
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        // React Navigation passes the active or inactive tint to tabBarIcon.
        tabBarActiveTintColor: palette.accent,
        tabBarInactiveTintColor: palette.muted,
        tabBarStyle: {
          backgroundColor: palette.surface,
          borderTopColor: palette.border,
        },
        sceneStyle: { backgroundColor: palette.background },
        tabBarIcon: ({ focused, color: iconColor, size }) => {
          // route.name looks up the base icon for this tab.
          // The selected tab uses the filled icon, and the others use outlines.
          const icon = tabIcons[route.name];
          return (
            <Ionicons
              name={focused ? icon : `${icon}-outline`}
              color={iconColor}
              size={size}
            />
          );
        },
      })}
    >
      <Tab.Screen name="Home">
        {(props) => (
          <HomeScreen {...props} color={color} preferences={preferences} />
        )}
      </Tab.Screen>
      <Tab.Screen name="Map">
        {() => <MapScreen color={color} preferences={preferences} />}
      </Tab.Screen>
      <Tab.Screen name="Schedule">
        {() => <ScheduleScreen color={color} preferences={preferences} />}
      </Tab.Screen>
      <Tab.Screen name="Settings">
        {() => (
          <SettingsScreen
            themeKey={themeKey}
            color={color}
            setThemeKey={setThemeKey}
            preferences={preferences}
            changePreference={changePreference}
          />
        )}
      </Tab.Screen>
    </Tab.Navigator>
  );
}
