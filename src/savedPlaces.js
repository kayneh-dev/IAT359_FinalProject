import { useCallback, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import {addDoc, collection, deleteDoc, doc, onSnapshot, updateDoc,} from "firebase/firestore";
import { db } from "./firebaseConfig";

// sfu campuses, built into the app and not saved to firestore
// addresses from:
// https://www.sfu.ca/students/enrolment-services/exams/study-spaces/building-and-locations.html
// approximate coordinates from openstreetmap contributors
// (https://www.openstreetmap.org/copyright):
// burnaby: https://mapcarta.com/35901122
// surrey: https://mapcarta.com/N384252960
// vancouver: https://mapcarta.com/W143682595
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

// categories the user can pick for a place
export const PLACE_CATEGORIES = [
  { id: "home", label: "Home", icon: "home-outline" },
  { id: "work", label: "Work", icon: "briefcase-outline" },
  { id: "school", label: "School", icon: "school-outline" },
  { id: "gym", label: "Gym", icon: "barbell-outline" },
  { id: "other", label: "Other", icon: "location-outline" },
];

// get the icon for a category
export function placeIcon(category) {
  for (let i = 0; i < PLACE_CATEGORIES.length; i++) {
    if (PLACE_CATEGORIES[i].id === category) {
      return PLACE_CATEGORIES[i].icon;
    }
  }
  return "location-outline";
}

// the saved places for this user in firestore
function savedPlacesCollection(uid) {
  if (!uid) {
    throw new Error("Please sign in first.");
  }
  return collection(db, "users", uid, "savedPlaces");
}

// check that a place is valid and clean it up
export function normalizePlace(place) {
  let name = "";
  let address = "";
  let latitude;
  let longitude;
  let category = "other";

  if (place) {
    if (typeof place.name === "string") {
      name = place.name.trim();
    }
    if (typeof place.address === "string") {
      address = place.address.trim();
    }
    latitude = place.latitude;
    longitude = place.longitude;

    for (let i = 0; i < PLACE_CATEGORIES.length; i++) {
      if (PLACE_CATEGORIES[i].id === place.category) {
        category = place.category;
      }
    }
  }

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

  return {
    name: name,
    category: category,
    address: address,
    latitude: latitude,
    longitude: longitude,
  };
}

// add a new place, or update it if there is an id
export async function savePlace(uid, place, editingId = null) {
  const data = normalizePlace(place);
  const ref = savedPlacesCollection(uid);
  if (editingId === null) {
    await addDoc(ref, data);
  } else {
    await updateDoc(doc(ref, editingId), data);
  }
}

// delete a place, commutes keep their own copy so they don't change
export async function removePlace(uid, id) {
  await deleteDoc(doc(savedPlacesCollection(uid), id));
}

// keeps the list of saved places up to date
export function useSavedPlaces(uid) {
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
        savedPlacesCollection(uid),
        (snapshot) => {
          if (!active) {
            return;
          }
          const items = [];
          snapshot.docs.forEach((item) => {
            try {
              const place = normalizePlace(item.data());
              place.id = item.id;
              items.push(place);
            } catch (error) {
              // skip places with bad data
              console.log("Invalid saved place record skipped.");
            }
          });
          items.sort((a, b) => a.name.localeCompare(b.name));
          setResult({ uid: uid, items: items, status: "ready" });
        },
        (error) => {
          if (!active) {
            return;
          }
          console.log("Saved places failed:", error.code || error.message);
          setResult({ uid: uid, items: [], status: "error" });
        },
      );

      return () => {
        active = false;
        unsubscribe();
      };
    }, [uid, retryNumber]),
  );

  // don't show places from a different account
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
    errorMessage = "Please sign in to see saved places.";
  } else if (current && current.status === "error") {
    errorMessage = "Could not load your saved places.";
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
