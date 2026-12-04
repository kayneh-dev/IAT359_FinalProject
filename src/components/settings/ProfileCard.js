import { useState, useRef, useEffect } from "react";
import {
  Platform,
  Alert,
  ActivityIndicator,
  Image,
  View,
  Pressable,
  Text,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useAppTheme } from "../../theme";
import createStyles from "../../styles/settingsStyles";
import {
  loadProfilePhoto,
  saveProfilePhoto,
  removeProfilePhoto,
} from "./profilePhoto";
import { firebase_auth } from "../../firebaseConfig";

// profile card with photo, name and email
export default function ProfileCard({ user, onChangeName }) {
  const palette = useAppTheme();
  const styles = createStyles(palette);
  const uid = user ? user.uid : null;
  const [photoUri, setPhotoUri] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(false);

  // load the saved photo when settings opens
  useEffect(() => {
    mounted.current = true;
    let active = true;
    setPhotoUri(null);
    setLoading(true);

    async function showSavedPhoto() {
      try {
        const uri = await loadProfilePhoto(uid);
        if (active) {
          setPhotoUri(uri);
        }
      } catch (error) {
        // show the person icon if the photo can't be read
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    showSavedPhoto();
    return () => {
      active = false;
      mounted.current = false;
    };
  }, [uid]);

  const photoUnavailable = !uid || Platform.OS === "web";
  const disabled = photoUnavailable || loading || busy;

  // make sure the same user is still signed in
  function isSameUser() {
    const currentUser = firebase_auth.currentUser;
    return currentUser !== null && currentUser.uid === uid;
  }

  // ask camera or gallery
  function choosePhoto() {
    if (disabled || lock.current) {
      return;
    }
    Alert.alert(
      "Change profile photo",
      "Choose where to get your photo.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Take photo", onPress: () => pickPhoto("camera") },
        { text: "Choose from gallery", onPress: () => pickPhoto("gallery") },
      ],
      { cancelable: true },
    );
  }

  // take or choose a photo, then save it
  async function pickPhoto(source) {
    if (disabled || lock.current || !mounted.current || !isSameUser()) {
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      const useCamera = source === "camera";

      // only the camera needs permission
      if (useCamera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          if (mounted.current) {
            Alert.alert(
              "Camera permission needed",
              "Allow camera access in your phone settings to take a profile photo.",
            );
          }
          return;
        }
      }

      if (!mounted.current || !isSameUser()) {
        return;
      }

      const options = {
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.5,
        exif: false,
        allowsMultipleSelection: false,
      };

      let result;
      if (useCamera) {
        options.cameraType = ImagePicker.CameraType.front;
        result = await ImagePicker.launchCameraAsync(options);
      } else {
        result = await ImagePicker.launchImageLibraryAsync(options);
      }

      // do nothing if they cancel
      if (result.canceled) {
        return;
      }
      let uri = null;
      if (result.assets && result.assets.length > 0) {
        uri = result.assets[0].uri;
      }
      if (!uri) {
        throw new Error("No photo was returned.");
      }
      if (!mounted.current || !isSameUser()) {
        return;
      }

      const savedUri = await saveProfilePhoto(uid, uri);
      if (mounted.current && isSameUser()) {
        setPhotoUri(savedUri);
      }
    } catch (error) {
      if (mounted.current) {
        Alert.alert(
          "Photo unavailable",
          source === "camera"
            ? "Could not take or save your profile photo. Please try again on a device with a working camera."
            : "Could not open or save your selected photo. Try another photo from your gallery.",
        );
      }
    } finally {
      lock.current = false;
      if (mounted.current) {
        setBusy(false);
      }
    }
  }

  async function removePhoto() {
    if (disabled || lock.current || !photoUri) {
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      await removeProfilePhoto(uid);
      if (mounted.current) {
        setPhotoUri(null);
      }
    } catch (error) {
      if (mounted.current) {
        Alert.alert(
          "Remove failed",
          "Could not remove your profile photo. Please try again.",
        );
      }
    } finally {
      lock.current = false;
      if (mounted.current) {
        setBusy(false);
      }
    }
  }

  // spinner, photo, or person icon
  let avatarContent;
  if (loading || busy) {
    avatarContent = <ActivityIndicator color={palette.accent} />;
  } else if (photoUri) {
    avatarContent = (
      <Image
        source={{ uri: photoUri }}
        style={styles.avatarImage}
        resizeMode="cover"
        onError={() => setPhotoUri(null)}
      />
    );
  } else {
    avatarContent = (
      <Ionicons name="person-outline" size={30} color={palette.accent} />
    );
  }

  let photoText = "Add profile photo";
  if (loading) {
    photoText = "Loading photo…";
  } else if (busy) {
    photoText = "Please wait…";
  } else if (photoUri) {
    photoText = "Change photo";
  }

  const hasPhoto = Boolean(photoUri);

  let userName = "No name";
  let userEmail = "";
  if (user) {
    userName = user.displayName || "No name";
    userEmail = user.email || "";
  }

  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          photoUri ? "Change profile photo" : "Add profile photo"
        }
        accessibilityHint="Choose a photo from your camera or gallery"
        accessibilityState={{ disabled, busy: loading || busy }}
        disabled={disabled}
        onPress={choosePhoto}
        style={({ pressed }) => [styles.profileRow, pressed && styles.pressed]}
      >
        <View style={styles.avatarFrame}>
          <View style={styles.avatar}>
            {avatarContent}
          </View>
          {!photoUnavailable && (
            <View style={styles.cameraBadge}>
              <Ionicons name="camera" size={14} color={palette.onPrimary} />
            </View>
          )}
        </View>
        <View style={styles.flex}>
          <Text style={styles.name}>{userName}</Text>
          <Text style={styles.smallText}>{userEmail}</Text>
          {!photoUnavailable && (
            <Text style={styles.photoLink}>{photoText}</Text>
          )}
        </View>
      </Pressable>
      <View style={styles.divider} />
      <Pressable
        accessibilityRole="button"
        onPress={onChangeName}
        style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}
      >
        <Ionicons name="create-outline" size={20} color={palette.accent} />
        <Text style={[styles.label, styles.flex]}>Change name</Text>
        <Ionicons name="chevron-forward" size={16} color={palette.muted} />
      </Pressable>
      {hasPhoto && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled }}
          onPress={removePhoto}
          disabled={disabled}
          style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}
        >
          <Ionicons name="trash-outline" size={19} color={palette.danger} />
          <Text style={styles.logout}>Remove photo</Text>
        </Pressable>
      )}
    </View>
  );
}
