import { useAppTheme } from "../theme";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { updateProfile } from "firebase/auth";
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { firebase_auth } from "../firebaseConfig";

export default function EditNameScreen({ navigation }) {
  // get the theme colors and make the styles
  const palette = useAppTheme();
  const styles = createStyles(palette);

  // start the input with the current name if there is one
  const user = firebase_auth.currentUser;
  let currentName = "";
  if (user && user.displayName) {
    currentName = user.displayName;
  }

  const [name, setName] = useState(currentName);
  const [saving, setSaving] = useState(false);

  // save the new name to firebase
  async function saveName() {
    // don't allow an empty name
    if (!name.trim()) {
      alert("Please enter a name.");
      return;
    }
    setSaving(true);
    try {
      await updateProfile(firebase_auth.currentUser, {
        displayName: name.trim(),
      });
      navigation.goBack();
    } catch (error) {
      console.log(error.message);
      alert(error.message);
      setSaving(false);
    }
  }

  return (
    <View style={styles.container}>
      <Pressable style={styles.backButton} onPress={() => navigation.goBack()}>
        <Ionicons name="chevron-back" size={20} color={palette.accent} />
        <Text style={styles.backText}>Settings</Text>
      </Pressable>

      <Text style={styles.title}>Change name</Text>

      <Text style={styles.label}>Name</Text>
      <TextInput
        placeholderTextColor={palette.placeholder}
        keyboardAppearance={palette.powerSaving ? "dark" : "light"}
        style={styles.input}
        placeholder="Your full name"
        value={name}
        onChangeText={setName}
      />

      <Pressable
        style={styles.button}
        onPress={saveName}
        disabled={saving}
      >
        <Text style={styles.buttonText}>{saving ? "Saving..." : "Save"}</Text>
      </Pressable>
    </View>
  );
}

// styles use the theme colors
function createStyles(palette) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: palette.background,
      paddingTop: 70,
      paddingHorizontal: 20,
    },
    backButton: {
      flexDirection: "row",
      alignItems: "center",
      alignSelf: "flex-start",
      marginBottom: 16,
    },
    backText: {
      color: palette.dark,
      fontSize: 16,
      fontWeight: "600",
    },
    title: {
      color: palette.dark,
      fontSize: 28,
      fontWeight: "bold",
      marginBottom: 20,
    },
    label: {
      color: palette.text,
      fontWeight: "600",
      marginBottom: 6,
    },
    input: {
      backgroundColor: palette.surface,
      color: palette.text,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
      marginBottom: 16,
    },
    button: {
      backgroundColor: palette.primary,
      borderRadius: 12,
      paddingVertical: 14,
      alignItems: "center",
    },
    buttonText: {
      color: palette.onPrimary,
      fontWeight: "bold",
      fontSize: 16,
    },
  });
}
