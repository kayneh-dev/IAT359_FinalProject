// find the next time a repeating commute happens
export function getNextDeparture(commute, now) {
  // make sure the saved commute is valid
  if (!Array.isArray(commute.days) || typeof commute.time !== "string") {
    return null;
  }

  // time has to be in 24 hour HH:MM format
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(commute.time);

  if (!match) {
    return null;
  }

  // check today and the next seven days
  for (let offset = 0; offset <= 7; offset++) {
    const departure = new Date(now);

    departure.setDate(now.getDate() + offset);

    departure.setHours(Number(match[1]), Number(match[2]), 0, 0);

    // right weekday and not already passed
    if (
      commute.days.includes(departure.getDay()) &&
      departure.getTime() > now.getTime()
    ) {
      return departure;
    }
  }

  return null;
}

// show a date as today, tomorrow or a short date
export function dateLabel(date, now) {
  if (date.toDateString() === now.toDateString()) {
    return "Today";
  }

  const tomorrow = new Date(now);

  tomorrow.setDate(now.getDate() + 1);

  if (date.toDateString() === tomorrow.toDateString()) {
    return "Tomorrow";
  }

  return date.toLocaleDateString("en-CA", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}
