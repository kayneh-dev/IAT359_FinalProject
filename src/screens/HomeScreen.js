import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useState, useCallback } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { getDocs, collection } from "firebase/firestore";
import {
  ActivityIndicator,
  View,
  Text,
  Pressable,
  ScrollView,
} from "react-native";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { defaultPreferences, formatTime } from "../units";
import { useAppTheme } from "../theme";
import createStyles from "../styles/homeStyles";
import { firebase_auth, db } from "../firebaseConfig";
import {
  getNextDeparture,
  dateLabel,
} from "../components/home/commuteDates";
import LiveDeparturesCard from "../components/home/LiveDeparturesCard";
import CurrentWeatherCard from "../components/home/CurrentWeatherCard";

// home screen
export default function HomeScreen({
  navigation,
  preferences = defaultPreferences,
}) {
  const palette = useAppTheme();
  const styles = createStyles(palette);
  const insets = useSafeAreaInsets();
  const user = firebase_auth.currentUser;

  let uid = null;
  let firstName = "there";
  if (user) {
    uid = user.uid;
    if (user.displayName) {
      firstName = user.displayName.trim().split(" ")[0] || "there";
    }
  }

  // saved commutes from firestore
  const [commutes, setCommutes] = useState([]);

  const [loading, setLoading] = useState(true);

  const [error, setError] = useState("");

  // current date and time
  const [now, setNow] = useState(new Date());

  // changes when the user presses refresh
  const [refreshNumber, setRefreshNumber] = useState(0);

  // reload commutes when the screen opens or on refresh
  useFocusEffect(
    useCallback(() => {
      let active = true;

      setNow(new Date());

      async function loadCommutes() {
        setLoading(true);
        setError("");

        // make sure the user is signed in
        if (!uid) {
          if (active) {
            setError("Please sign in to view your commutes.");

            setCommutes([]);
            setLoading(false);
          }

          return;
        }

        try {
          // get the user's saved commutes
          const snapshot = await getDocs(
            collection(db, "users", uid, "commutes"),
          );

          // turn the documents into an array
          const list = snapshot.docs.map((item) => ({
            id: item.id,
            ...item.data(),
          }));

          if (active) {
            setCommutes(list);
          }
        } catch (err) {
          console.log("Home commutes failed:", err);

          if (active) {
            setError("Could not load commutes: " + err.message);
          }
        } finally {
          if (active) {
            setLoading(false);
          }
        }
      }

      // weather loads separately
      loadCommutes();

      // update the time every minute
      const timer = setInterval(() => setNow(new Date()), 60000);

      // clean up when leaving the screen
      return () => {
        active = false;
        clearInterval(timer);
      };
    }, [uid, refreshNumber]),
  );

  // add the next departure time to each commute
  const upcoming = [];
  for (let i = 0; i < commutes.length; i++) {
    const nextDeparture = getNextDeparture(commutes[i], now);

    // skip commutes without a valid departure
    if (nextDeparture !== null) {
      upcoming.push({ ...commutes[i], nextDeparture: nextDeparture });
    }
  }

  // sort from earliest to latest
  upcoming.sort((a, b) => a.nextDeparture - b.nextDeparture);

  // the first one is the next commute
  const next = upcoming[0];

  // greeting based on the time of day
  const hour = now.getHours();

  let greeting = "Good evening";
  if (hour < 12) {
    greeting = "Good morning";
  } else if (hour < 17) {
    greeting = "Good afternoon";
  }

  const accent = palette.accent;
  const dark = palette.dark;
  const tint = palette.tint;

  // skip the first one since it has its own card
  const moreCommutes = upcoming.slice(1, 4);

  // reload commutes, weather and buses
  function refresh() {
    setRefreshNumber((value) => value + 1);
  }

  // pick what to show in the next commute card
  let heroContent;
  if (loading) {
    heroContent = (
      <ActivityIndicator
        color={palette.heroText}
        style={styles.heroLoading}
      />
    );
  } else if (error) {
    heroContent = (
      <View style={styles.heroBody}>
        <Text style={styles.heroMessage}>
          Couldn't load your commutes.
        </Text>

        <Pressable
          accessibilityRole="button"
          onPress={refresh}
          style={styles.heroLink}
        >
          <Text style={styles.heroLinkText}>Try again</Text>

          <Ionicons
            name="refresh-outline"
            size={17}
            color={palette.heroText}
          />
        </Pressable>
      </View>
    );
  } else if (next) {
    heroContent = (
      <View style={styles.heroSummary}>
        <Text style={styles.heroTime}>
          {formatTime(next.time, preferences.timeFormat)}
        </Text>
        <View style={styles.heroDetails}>
          <Text style={styles.heroName}>{next.name}</Text>
          <Text style={styles.heroRouteText}>
            {next.origin} → {next.destination}
          </Text>
        </View>
      </View>
    );
  } else {
    heroContent = (
      <View style={styles.heroBody}>
        <Text style={styles.heroMessage}>Ready for your next trip?</Text>

        <Text style={styles.heroRouteText}>
          Add a regular commute to start planning your day.
        </Text>

        <Pressable
          accessibilityRole="button"
          onPress={() => navigation.navigate("Schedule")}
          style={styles.heroLink}
        >
          <Text style={styles.heroLinkText}>Add a commute</Text>

          <Ionicons
            name="arrow-forward-outline"
            size={19}
            color={palette.heroText}
          />
        </Pressable>
      </View>
    );
  }

  // pick what to show in the upcoming list
  let emptyMessage = "Your regular commutes will appear here.";
  if (next) {
    emptyMessage = "No other upcoming commutes.";
  }

  let listContent;
  if (loading) {
    listContent = (
      <ActivityIndicator color={accent} style={styles.listLoading} />
    );
  } else if (error) {
    listContent = (
      <Text style={styles.emptyText}>
        Saved commutes are unavailable.
      </Text>
    );
  } else if (moreCommutes.length === 0) {
    listContent = (
      <Text style={styles.emptyText}>{emptyMessage}</Text>
    );
  } else {
    listContent = moreCommutes.map((commute, index) => (
      <View
        key={commute.id}
        style={[styles.commuteRow, index > 0 && styles.commuteDivider]}
      >
        <View style={[styles.commuteIcon, { backgroundColor: tint }]}>
          <Ionicons name="calendar-outline" size={21} color={accent} />
        </View>

        <View style={styles.commuteDetails}>
          <Text style={styles.commuteName}>{commute.name}</Text>

          <Text style={styles.routeText}>
            {commute.origin} → {commute.destination}
          </Text>

          <Text style={styles.smallText}>
            {dateLabel(commute.nextDeparture, now)}
          </Text>
        </View>

        <Text style={[styles.commuteTime, { color: dark }]}>
          {formatTime(commute.time, preferences.timeFormat)}
        </Text>
      </View>
    ));
  }

  return (
    <ScrollView style={styles.screen}>
      {/* header, padded below the status bar */}
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View style={styles.greeting}>
          <Text style={[styles.title, { color: accent }]}>
            {greeting}, {firstName}!
          </Text>
          {palette.powerSaving && (
            <Text style={[styles.smallText, { color: palette.dark }]}>
              Power saving mode
            </Text>
          )}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh weather, commutes and transit"
          onPress={refresh}
          style={({ pressed }) => [
            styles.refreshButton,

            {
              backgroundColor: accent + "14",
              opacity: pressed ? 0.65 : 1,
            },
          ]}
        >
          <Ionicons name="refresh-outline" size={24} color={accent} />
        </Pressable>
      </View>

      {/* main content */}
      <View style={styles.dashboard}>
        {/* next planned commute */}
        <View style={[styles.heroCard, { backgroundColor: palette.hero }]}>
          <View style={styles.heroHeader}>
            <View style={styles.heroLabelRow}>
              <Ionicons
                name="calendar-outline"
                size={19}
                color={palette.heroLabel}
              />

              <Text accessibilityRole="header" style={styles.heroLabel}>
                Next planned commute
              </Text>
            </View>

            {!loading && !error && next && (
              <View
                style={[styles.dayChip, { backgroundColor: palette.heroChip }]}
              >
                <Text style={styles.dayChipText}>
                  {dateLabel(next.nextDeparture, now)}
                </Text>
              </View>
            )}
          </View>

          {heroContent}
        </View>

        {/* live buses for the next commute */}
        {!loading && !error && next && (
          <LiveDeparturesCard
            key={uid + ":" + next.id}
            commute={next}
            now={now}
            refreshNumber={refreshNumber}
            navigation={navigation}
            accent={accent}
            dark={dark}
            tint={tint}
            timeFormat={preferences.timeFormat}
          />
        )}

        {/* current weather */}
        <CurrentWeatherCard
          preferences={preferences}
          refreshNumber={refreshNumber}
          refresh={refresh}
          accent={accent}
          dark={dark}
          tint={tint}
        />

        {/* upcoming commutes header */}
        <View style={styles.sectionHeader}>
          <View style={styles.sectionHeading}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              More upcoming commutes
            </Text>

            {!loading && !error && (
              <Text style={styles.smallText}>
                {commutes.length} saved in total
              </Text>
            )}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View all saved commutes"
            onPress={() => navigation.navigate("Schedule")}
            style={styles.viewAll}
          >
            <Text style={[styles.linkText, { color: dark }]}>View all</Text>

            <Ionicons name="chevron-forward" size={15} color={dark} />
          </Pressable>
        </View>

        {/* upcoming commutes list */}
        <View style={styles.listCard}>{listContent}</View>
      </View>
    </ScrollView>
  );
}
