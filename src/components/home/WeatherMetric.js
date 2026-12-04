import { View, Text } from "react-native";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useAppTheme } from "../../theme";
import createStyles from "../../styles/homeStyles";

// one small weather measurement
export default function WeatherMetric({ label, value, icon, accent }) {
  const palette = useAppTheme();
  const styles = createStyles(palette);
  return (
    <View style={styles.metric}>
      <Ionicons name={icon} size={16} color={accent} />
      <Text style={styles.metricText}>
        {label} <Text style={styles.metricValue}>{value}</Text>
      </Text>
    </View>
  );
}
