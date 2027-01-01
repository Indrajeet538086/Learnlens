// small helpers for the admin dashboard

const DAY = 86_400_000;

// "2026-12-06" for a date (utc)
export function dayKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

// midnight (utc) of the first of the last `days` days, today included
export function startOfRange(days: number, now?: Date) {
  if (now === undefined) now = new Date();
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  return new Date(today - (days - 1) * DAY);
}

// one entry per day, oldest first, days with nothing have count 0
export function countByDay(dates: Date[], days: number, now?: Date) {
  const start = startOfRange(days, now).getTime();
  const result = [];
  for (let i = 0; i < days; i++) {
    const day = dayKey(new Date(start + i * DAY));
    result.push({ day, count: 0 });
  }
  for (const date of dates) {
    const key = dayKey(date);
    for (const item of result) {
      if (item.day === key) item.count = item.count + 1;
    }
  }
  return result;
}

// most common values: [{ name: "Physics", count: 12 }, ...]
export function topValues(values: string[], limit: number) {
  const list: { name: string; count: number }[] = [];
  for (const value of values) {
    let found = null;
    for (const item of list) {
      if (item.name === value) found = item;
    }
    if (found) {
      found.count = found.count + 1;
    } else {
      list.push({ name: value, count: 1 });
    }
  }
  list.sort(function (a, b) {
    if (a.count !== b.count) return b.count - a.count;
    return a.name.localeCompare(b.name);
  });
  return list.slice(0, limit);
}

// whole percent, or null when there is nothing to divide
export function percent(part: number, whole: number) {
  if (whole > 0) return Math.round((part / whole) * 100);
  return null;
}
