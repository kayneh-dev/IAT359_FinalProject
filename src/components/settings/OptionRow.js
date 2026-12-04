import { View, Text, Pressable } from "react-native";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useAppTheme } from "../../theme";
import createStyles from "../../styles/settingsStyles";

// a row of option buttons
export default function OptionRow({ label, icon, options, selected, onSelect }) {
  const palette = useAppTheme();
  const styles = createStyles(palette);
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
              accessibilityLabel={label + ": " + option.label}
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
    </View>
  );
}
