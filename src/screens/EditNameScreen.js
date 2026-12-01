import { Ionicons } from "@react-native-vector-icons/ionicons";
import { updateProfile } from "firebase/auth";
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { firebase_auth } from "../firebaseConfig";

export default function EditNameScreen({ navigation, color }) {
  const [name, setName] = useState(firebase_auth.currentUser?.displayName || "");
  const [saving, setSaving] = useState(false);

  async function saveName() {
    if (!name.trim()) {
      alert("Please enter a name.");
      return;
    }
    setSaving(true);
    try {
      await updateProfile(firebase_auth.currentUser, { displayName: name.trim() });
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
        <Ionicons name="chevron-back" size={20} color={color} />
        <Text style={[styles.backText, { color }]}>Settings</Text>
      </Pressable>

      <Text style={[styles.title, { color }]}>Change name</Text>

      <Text style={styles.label}>Name</Text>
      <TextInput
        style={styles.input}
        placeholder="Your full name"
        value={name}
        onChangeText={setName}
      />

      <Pressable
        style={[styles.button, { backgroundColor: color }]}
        onPress={saveName}
        disabled={saving}
      >
        <Text style={styles.buttonText}>{saving ? "Saving..." : "Save"}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "white",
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
    fontSize: 16,
    fontWeight: "600",
  },
  title: {
    fontSize: 28,
    fontWeight: "bold",
    marginBottom: 20,
  },
  label: {
    fontWeight: "600",
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: "lightgrey",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 16,
  },
  button: {
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
  },
  buttonText: {
    color: "white",
    fontWeight: "bold",
    fontSize: 16,
  },
});
