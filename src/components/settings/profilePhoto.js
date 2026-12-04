import { Directory, Paths, File } from "expo-file-system";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

// save profile photos on the phone
// only the file name goes in storage, one per user
export function profilePhotoKey(uid) {
  return "profilePhoto:" + uid;
}

export function profilePhotoDirectory(uid) {
  return new Directory(
    Paths.document,
    "profile-photos",
    encodeURIComponent(uid),
  );
}

export function savedPhotoFile(uid, filename) {
  // only accept file names that we made
  if (
    typeof filename !== "string" ||
    !/^avatar-[0-9]+-[a-z0-9]+\.(jpg|jpeg|png|heic|heif|webp|avif|bmp|gif)$/.test(
      filename,
    )
  ) {
    return null;
  }
  return new File(profilePhotoDirectory(uid), filename);
}

export async function loadProfilePhoto(uid) {
  if (!uid || Platform.OS === "web") {
    return null;
  }
  const filename = await AsyncStorage.getItem(profilePhotoKey(uid));
  const file = savedPhotoFile(uid, filename);
  if (file && file.exists) {
    return file.uri;
  }
  return null;
}

export function deletePhotoFile(file) {
  try {
    if (file && file.exists) {
      file.delete();
    }
  } catch (error) {
    // it's ok if deleting the old file fails
  }
}

export async function saveProfilePhoto(uid, uri) {
  const key = profilePhotoKey(uid);
  const previous = await AsyncStorage.getItem(key);
  const directory = profilePhotoDirectory(uid);
  directory.create({ idempotent: true, intermediates: true });

  const source = new File(uri);
  const extension = source.extension.toLowerCase();
  // keep the same image type
  if (!/^\.(jpg|jpeg|png|heic|heif|webp|avif|bmp|gif)$/.test(extension)) {
    throw new Error("Unsupported profile photo format.");
  }
  // random part so each file name is different
  const randomPart = Math.random().toString(36).slice(2, 10) || "0";
  const filename = "avatar-" + Date.now() + "-" + randomPart + extension;
  const destination = new File(directory, filename);

  // copy the photo first, keep the old one if this fails
  try {
    await source.copy(destination);
    if (!destination.exists || destination.size <= 0) {
      throw new Error("The profile photo could not be saved.");
    }
    await AsyncStorage.setItem(key, filename);
  } catch (error) {
    deletePhotoFile(destination);
    throw error;
  }

  if (previous !== filename) {
    deletePhotoFile(savedPhotoFile(uid, previous));
  }
  return destination.uri;
}

export async function removeProfilePhoto(uid) {
  const key = profilePhotoKey(uid);
  const filename = await AsyncStorage.getItem(key);
  await AsyncStorage.removeItem(key);
  deletePhotoFile(savedPhotoFile(uid, filename));
}
