import { useCallback, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  updateDoc,
} from "firebase/firestore";
import { db } from "./firebaseConfig";

// ==========================================
// DEFAULT SFU LOCATIONS
// ==========================================

// The campus addresses come from SFU's official campus information:
// https://www.sfu.ca/students/enrolment-services/exams/study-spaces/building-and-locations.html
// Coordinates are approximate campus/building reference points, not entrances.
// OpenStreetMap contributors (https://www.openstreetmap.org/copyright):
// Burnaby: https://mapcarta.com/35901122
// Surrey: https://mapcarta.com/N384252960
// Vancouver: https://mapcarta.com/W143682595
// These shortcuts are bundled locally and never written to Firestore.
export const DEFAULT_PLACES = [
  {
    id: "campus-burnaby",
    name: "SFU Burnaby",
    category: "school",
    address: "8888 University Drive, Burnaby, BC, Canada",
    latitude: 49.27673,
    longitude: -122.91824,
  },
  {
    id: "campus-surrey",
    name: "SFU Surrey",
    category: "school",
    address: "Central City, 250-13450 102 Avenue, Surrey, BC, Canada",
    latitude: 49.18751,
    longitude: -122.84951,
  },
  {
    id: "campus-vancouver",
    name: "SFU Vancouver",
    category: "school",
    address: "Harbour Centre, 515 West Hastings Street, Vancouver, BC, Canada",
    latitude: 49.28454,
    longitude: -123.11168,
  },
];

export const PLACE_CATEGORIES = [
  { id: "home", label: "Home", icon: "home-outline" },
  { id: "work", label: "Work", icon: "briefcase-outline" },
  { id: "school", label: "School", icon: "school-outline" },
  { id: "gym", label: "Gym", icon: "barbell-outline" },
  { id: "other", label: "Other", icon: "location-outline" },
];

export function placeIcon(category) {
  return (
    PLACE_CATEGORIES.find((item) => item.id === category)?.icon ||
    "location-outline"
  );
}

// ==========================================
// PERSONAL SAVED PLACE DATA
// ==========================================

function savedPlacesCollection(uid) {
  if (!uid) throw new Error("Please sign in first.");
  return collection(db, "users", uid, "savedPlaces");
}

// Validate both newly created places and records read from Firestore.
export function normalizePlace(place) {
  const name = typeof place?.name === "string" ? place.name.trim() : "";
  const address =
    typeof place?.address === "string" ? place.address.trim() : "";
  const { latitude, longitude } = place || {};

  if (
    !name ||
    name.length > 60 ||
    !address ||
    address.length > 500 ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error("Enter a name and select a valid location first.");
  }

  const category = PLACE_CATEGORIES.some((item) => item.id === place.category)
    ? place.category
    : "other";

  return { name, category, address, latitude, longitude };
}

// CREATE / UPDATE: Save only the fields that belong to the place.
export async function savePlace(uid, place, editingId = null) {
  const data = normalizePlace(place);
  const ref = savedPlacesCollection(uid);
  if (editingId === null) {
    await addDoc(ref, data);
  } else {
    await updateDoc(doc(ref, editingId), data);
  }
}

// DELETE: Commutes contain copies of the locations, so deleting a place
// does not delete or change any previously saved commute.
export async function removePlace(uid, id) {
  await deleteDoc(doc(savedPlacesCollection(uid), id));
}

// ==========================================
// FIRESTORE LISTENER / CUSTOM HOOK
// ==========================================

export function useSavedPlaces(uid) {
  const [result, setResult] = useState({
    uid: null,
    items: [],
    status: "loading",
  });
  const [retryNumber, setRetryNumber] = useState(0);

  useFocusEffect(
    useCallback(() => {
      if (!uid) return;
      let active = true;
      setResult({ uid, items: [], status: "loading" });

      // READ: Subscribe while Schedule is focused.
      const unsubscribe = onSnapshot(
        savedPlacesCollection(uid),
        (snapshot) => {
          if (!active) return;
          const items = [];
          snapshot.docs.forEach((item) => {
            try {
              items.push({ ...normalizePlace(item.data()), id: item.id });
            } catch {
              // Do not offer malformed records as selectable locations.
              console.log("Invalid saved place record skipped.");
            }
          });
          items.sort((a, b) => a.name.localeCompare(b.name));
          setResult({ uid, items, status: "ready" });
        },
        (error) => {
          if (!active) return;
          console.log("Saved places failed:", error.code || error.message);
          setResult({ uid, items: [], status: "error" });
        },
      );

      return () => {
        active = false;
        unsubscribe();
      };
    }, [uid, retryNumber]),
  );

  // Prevent the previous account's private places from being displayed.
  const current = uid && result.uid === uid ? result : null;
  return {
    items: current?.items ?? [],
    loading: !!uid && (!current || current.status === "loading"),
    error: !uid
      ? "Please sign in to see saved places."
      : current?.status === "error"
        ? "Could not load your saved places."
        : "",
    retry: () => setRetryNumber((value) => value + 1),
  };
}
