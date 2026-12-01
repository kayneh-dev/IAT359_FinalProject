import { useCallback, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import {
  collection,
  doc,
  onSnapshot,
  setDoc,
  updateDoc,
  deleteDoc,
} from "firebase/firestore";
import { db } from "./firebaseConfig";
import { getTranslinkStop } from "./translinkStops";

// ==========================================
// SHARED SAVED STOP DATA
// ==========================================

// Map and Schedule must use the same authenticated user's collection.
function favouritesCollection(uid) {
  if (!uid) throw new Error("Please sign in first.");
  return collection(db, "users", uid, "favourites");
}

// Refresh the official stop data from the bundled GTFS lookup.
// Keep the custom name and description entered by the user.
export function readSavedStop(snapshot) {
  const saved = snapshot.data();
  const ref = String(saved.ref ?? "").trim();
  const official = getTranslinkStop(ref);

  return {
    ...saved,
    ...official,
    ref,
    id: snapshot.id,
    customName: typeof saved.customName === "string" ? saved.customName : "",
    description: typeof saved.description === "string" ? saved.description : "",
    available: !!official,
  };
}

// ==========================================
// FIRESTORE CRUD
// ==========================================

export async function saveFavourite(
  uid,
  stop,
  customName,
  description,
  editingId = null,
) {
  const official = getTranslinkStop(stop.ref);
  const data = {
    customName: customName.trim(),
    description: description.trim(),
  };

  if (editingId !== null) {
    // UPDATE: Only change the user's custom information.
    await updateDoc(doc(favouritesCollection(uid), editingId), data);
    return;
  }

  // CREATE: Use the public stop number as a stable document ID.
  // Saving the same stop again will not create duplicate documents.
  if (!official)
    throw new Error("This stop is no longer in the TransLink lookup.");
  await setDoc(doc(favouritesCollection(uid), official.ref), {
    ...official,
    ...data,
  });
}

export async function removeFavourite(uid, id) {
  await deleteDoc(doc(favouritesCollection(uid), id));
}

// ==========================================
// SHARED FIRESTORE LISTENER
// ==========================================

// Both screens use this hook. Firestore updates the list after saves,
// edits and deletes, including when the user switches between tabs.
export function useSavedStops(uid) {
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

      // READ: Listen only while the screen is focused.
      const unsubscribe = onSnapshot(
        favouritesCollection(uid),
        (snapshot) => {
          if (!active) return;
          const items = snapshot.docs.map(readSavedStop);
          items.sort((a, b) =>
            (a.customName || a.name || "").localeCompare(
              b.customName || b.name || "",
            ),
          );
          setResult({ uid, items, status: "ready" });
        },
        (error) => {
          if (!active) return;
          console.log("Saved stops failed:", error.code || error.message);
          setResult({ uid, items: [], status: "error" });
        },
      );

      return () => {
        active = false;
        unsubscribe();
      };
    }, [uid, retryNumber]),
  );

  // Never expose the previous account's saved stops after an account change.
  const current = uid && result.uid === uid ? result : null;
  return {
    items: current?.items ?? [],
    loading: !!uid && (!current || current.status === "loading"),
    error: !uid
      ? "Please sign in to see saved stops."
      : current?.status === "error"
        ? "Could not load saved stops."
        : "",
    retry: () => setRetryNumber((value) => value + 1),
  };
}
