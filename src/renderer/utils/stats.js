// Daily hydration stats.
//
// drinksToday / remindersToday  counts for `lastDate` (reset when the day changes)
// streakDays                    consecutive days with at least one drink, ending on `lastDrinkDate`
// lastDrinkDate                 the last day a drink was logged (null if never)
//
// Dates are local-time strings from Date#toDateString(), e.g. "Fri Dec 04 2026".

export function dayKey(date = new Date()) {
  return date.toDateString();
}

function previousDayKey(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1).toDateString();
}

export function emptyStats(now = new Date()) {
  return { drinksToday: 0, remindersToday: 0, streakDays: 0, lastDate: dayKey(now), lastDrinkDate: null };
}

// Brings saved stats up to date: starts a new day's counts and drops a streak that was broken.
// Also upgrades stats saved by older versions, which had no lastDrinkDate.
export function rollStats(stats, now = new Date()) {
  if (!stats || typeof stats !== 'object') return emptyStats(now);
  const today = dayKey(now);
  const yesterday = previousDayKey(now);

  let { lastDrinkDate, streakDays } = stats;
  if (lastDrinkDate === undefined) {
    // Older versions: if drinks were counted on lastDate, treat that as the last drink day
    lastDrinkDate = stats.drinksToday > 0 ? stats.lastDate : null;
    streakDays = lastDrinkDate ? Math.max(1, streakDays || 1) : 0;
  }
  const streakAlive = lastDrinkDate === today || lastDrinkDate === yesterday;
  const rolled = {
    drinksToday: stats.lastDate === today ? stats.drinksToday || 0 : 0,
    remindersToday: stats.lastDate === today ? stats.remindersToday || 0 : 0,
    streakDays: streakAlive ? streakDays || 0 : 0,
    lastDate: today,
    lastDrinkDate,
  };
  return rolled;
}

// Applies a logged drink and/or a shown reminder.
export function recordStats(stats, drinkDelta = 0, reminderDelta = 0, now = new Date()) {
  const current = rollStats(stats, now);
  const today = dayKey(now);
  const next = {
    ...current,
    drinksToday: Math.max(0, current.drinksToday + drinkDelta),
    remindersToday: Math.max(0, current.remindersToday + reminderDelta),
  };
  if (drinkDelta > 0 && current.lastDrinkDate !== today) {
    // First drink today: extend a streak that reached yesterday, otherwise start a new one
    next.streakDays = current.lastDrinkDate === previousDayKey(now) ? current.streakDays + 1 : 1;
    next.lastDrinkDate = today;
  }
  return next;
}

// Milliseconds until the next local midnight (plus a small margin)
export function msUntilNextDay(now = new Date()) {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime() + 1000;
}
