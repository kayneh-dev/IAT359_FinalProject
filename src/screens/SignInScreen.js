import { useAppTheme } from "../theme";
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, updateProfile } from "firebase/auth";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { firebase_auth } from "../firebaseConfig";

export default function SignInScreen() {
  // get the theme colors and make the styles
  const palette = useAppTheme();
  const styles = createStyles(palette);

  const [isSignUp, setIsSignUp] = useState(true);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");

  // make a new firebase account and save the name
  async function handleSignUp() {
    if (password.length < 8) {
      alert("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      alert("Passwords do not match.");
      return;
    }
    try {
      const response = await createUserWithEmailAndPassword(
        firebase_auth,
        email,
        password,
      );
      if (name) {
        await updateProfile(response.user, { displayName: name });
      }
    } catch (error) {
      console.log(error.message);
      alert(error.message);
    }
  }

  // log in with firebase
  async function handleSignIn() {
    try {
      await signInWithEmailAndPassword(firebase_auth, email, password);
    } catch (error) {
      console.log(error.message);
      alert(error.message);
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ flexGrow: 1 }}>
      <View style={styles.header}>
        <Text style={styles.logo}>CommuteCast</Text>
        <Text style={styles.tagline}>Your weather-aware transit planner</Text>
      </View>

      <View style={styles.form}>
        <Text style={styles.title}>{isSignUp ? "New account" : "Log in"}</Text>
        <Text style={styles.subtitle}>
          {isSignUp
            ? "Save your places. Plan your everyday journeys."
            : "Welcome back."}
        </Text>

        {/* name is only for new accounts */}
        {isSignUp && (
          <>
            <Text style={styles.label}>Name</Text>
            <TextInput
              placeholderTextColor={palette.placeholder}
              keyboardAppearance={palette.powerSaving ? "dark" : "light"}
              style={styles.input}
              placeholder="Your full name"
              value={name}
              onChangeText={setName}
            />
          </>
        )}

        <Text style={styles.label}>Email</Text>
        <TextInput
          placeholderTextColor={palette.placeholder}
          keyboardAppearance={palette.powerSaving ? "dark" : "light"}
          style={styles.input}
          placeholder="example@email.com"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
        />

        <Text style={styles.label}>Password</Text>
        <TextInput
          placeholderTextColor={palette.placeholder}
          keyboardAppearance={palette.powerSaving ? "dark" : "light"}
          style={styles.input}
          placeholder={isSignUp ? "At least 8 characters" : "Your password"}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
        />

        {isSignUp && (
          <>
            <Text style={styles.label}>Confirm password</Text>
            <TextInput
              placeholderTextColor={palette.placeholder}
              keyboardAppearance={palette.powerSaving ? "dark" : "light"}
              style={styles.input}
              placeholder="Re-enter your password"
              value={confirm}
              onChangeText={setConfirm}
              secureTextEntry
            />
          </>
        )}

        <Pressable
          style={styles.button}
          onPress={isSignUp ? handleSignUp : handleSignIn}
        >
          <Text style={styles.buttonText}>
            {isSignUp ? "Create Account" : "Log In"}
          </Text>
        </Pressable>

        {/* switch between sign up and log in */}
        <View style={styles.switchRow}>
          <Text style={styles.switchText}>
            {isSignUp ? "Already have an account? " : "New here? "}
          </Text>
          <Pressable onPress={() => setIsSignUp(!isSignUp)}>
            <Text style={styles.link}>{isSignUp ? "Log In" : "Sign Up"}</Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

// styles use the theme colors
function createStyles(palette) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: palette.background,
    },
    header: {
      backgroundColor: palette.primary,
      paddingTop: 80,
      paddingBottom: 30,
      alignItems: "center",
    },
    logo: {
      color: palette.onPrimary,
      fontSize: 28,
      fontWeight: "bold",
    },
    tagline: {
      color: palette.onPrimary,
      marginTop: 8,
    },
    form: {
      padding: 20,
    },
    title: {
      color: palette.text,
      fontSize: 26,
      fontWeight: "bold",
    },
    subtitle: {
      color: palette.muted,
      marginTop: 4,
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
      marginTop: 4,
    },
    buttonText: {
      color: palette.onPrimary,
      fontWeight: "bold",
      fontSize: 16,
    },
    switchRow: {
      flexDirection: "row",
      justifyContent: "center",
      marginTop: 16,
    },
    switchText: {
      color: palette.muted,
    },
    link: {
      color: palette.dark,
      fontWeight: "bold",
    },
  });
}
