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

// the saved stops for this user in firestore
function favouritesCollection(uid) {
  if (!uid) {
    throw new Error("Please sign in first.");
  }
  return collection(db, "users", uid, "favourites");
}

// add the latest stop info to the user's saved name and description
export function readSavedStop(snapshot) {
  const saved = snapshot.data();
  const ref = String(saved.ref || "").trim();
  const official = getTranslinkStop(ref);

  let customName = "";
  if (typeof saved.customName === "string") {
    customName = saved.customName;
  }

  let description = "";
  if (typeof saved.description === "string") {
    description = saved.description;
  }

  return {
    ...saved,
    ...official,
    ref: ref,
    id: snapshot.id,
    customName: customName,
    description: description,
    available: official !== null,
  };
}

// save a new stop, or update one if there is an id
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
    // only change the name and description
    await updateDoc(doc(favouritesCollection(uid), editingId), data);
    return;
  }

  // the stop number is the document id, so there are no duplicates
  if (!official) {
    throw new Error("This stop is no longer in the TransLink lookup.");
  }
  await setDoc(doc(favouritesCollection(uid), official.ref), {
    ...official,
    ...data,
  });
}

// delete a saved stop
export async function removeFavourite(uid, id) {
  await deleteDoc(doc(favouritesCollection(uid), id));
}

// keeps the list of saved stops up to date, used by map and schedule
export function useSavedStops(uid) {
  const [result, setResult] = useState({
    uid: null,
    items: [],
    status: "loading",
  });
  const [retryNumber, setRetryNumber] = useState(0);

  useFocusEffect(
    useCallback(() => {
      if (!uid) {
        return;
      }
      let active = true;
      setResult({ uid: uid, items: [], status: "loading" });

      // listen for changes while the screen is open
      const unsubscribe = onSnapshot(
        favouritesCollection(uid),
        (snapshot) => {
          if (!active) {
            return;
          }
          const items = snapshot.docs.map(readSavedStop);
          // sort by the name that gets shown
          items.sort((a, b) => {
            const first = a.customName || a.name || "";
            const second = b.customName || b.name || "";
            return first.localeCompare(second);
          });
          setResult({ uid: uid, items: items, status: "ready" });
        },
        (error) => {
          if (!active) {
            return;
          }
          console.log("Saved stops failed:", error.code || error.message);
          setResult({ uid: uid, items: [], status: "error" });
        },
      );

      return () => {
        active = false;
        unsubscribe();
      };
    }, [uid, retryNumber]),
  );

  // don't show stops from a different account
  let current = null;
  if (uid && result.uid === uid) {
    current = result;
  }

  let items = [];
  if (current) {
    items = current.items;
  }

  let loading = false;
  if (uid) {
    loading = !current || current.status === "loading";
  }

  let errorMessage = "";
  if (!uid) {
    errorMessage = "Please sign in to see saved stops.";
  } else if (current && current.status === "error") {
    errorMessage = "Could not load saved stops.";
  }

  // changing this number makes the effect run again
  function retry() {
    setRetryNumber((value) => value + 1);
  }

  return {
    items: items,
    loading: loading,
    error: errorMessage,
    retry: retry,
  };
}
