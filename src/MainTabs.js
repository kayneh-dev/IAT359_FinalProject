import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useAppTheme } from "./theme";

import HomeScreen from "./screens/HomeScreen";
import MapScreen from "./screens/MapScreen";
import ScheduleScreen from "./screens/ScheduleScreen";
import SettingsScreen from "./screens/SettingsScreen";

const Tab = createBottomTabNavigator();

// icon for each tab, the names match the Tab.Screen names
const tabIcons = {
  Home: "home",
  Map: "map",
  Schedule: "calendar",
  Settings: "settings",
};

export default function MainTabs({
  themeKey,
  setThemeKey,
  preferences,
  changePreference,
}) {
  const palette = useAppTheme();
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        // colors for the selected and unselected tabs
        tabBarActiveTintColor: palette.accent,
        tabBarInactiveTintColor: palette.muted,
        tabBarStyle: {
          backgroundColor: palette.surface,
          borderTopColor: palette.border,
        },
        sceneStyle: { backgroundColor: palette.background },
        tabBarIcon: ({ focused, color: iconColor, size }) => {
          // filled icon for the selected tab, outline for the others
          const icon = tabIcons[route.name];
          return (
            <Ionicons
              name={focused ? icon : icon + "-outline"}
              color={iconColor}
              size={size}
            />
          );
        },
      })}
    >
      <Tab.Screen name="Home">
        {(props) => <HomeScreen {...props} preferences={preferences} />}
      </Tab.Screen>
      <Tab.Screen name="Map">
        {() => <MapScreen preferences={preferences} />}
      </Tab.Screen>
      <Tab.Screen name="Schedule">
        {() => <ScheduleScreen preferences={preferences} />}
      </Tab.Screen>
      <Tab.Screen name="Settings">
        {() => (
          <SettingsScreen
            themeKey={themeKey}
            setThemeKey={setThemeKey}
            preferences={preferences}
            changePreference={changePreference}
          />
        )}
      </Tab.Screen>
    </Tab.Navigator>
  );
}
