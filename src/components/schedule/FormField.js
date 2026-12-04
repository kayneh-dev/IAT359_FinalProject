import { View, Text, TextInput } from "react-native";
import { useAppTheme } from "../../theme";
import createStyles from "../../styles/scheduleStyles";

export default function FormField({
  label,
  placeholder,
  value,
  onChangeText,
  editable,
  maxLength,
  autoCapitalize,
}) {
  const palette = useAppTheme();
  const styles = createStyles(palette);
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>

      <TextInput
        style={styles.input}
        accessibilityLabel={label}
        placeholderTextColor={palette.placeholder}
        keyboardAppearance={palette.powerSaving ? "dark" : "light"}
        placeholder={placeholder}
        value={value}
        onChangeText={onChangeText}
        editable={editable}
        maxLength={maxLength}
        autoCapitalize={autoCapitalize}
      />
    </View>
  );
}
