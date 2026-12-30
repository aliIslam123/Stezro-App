/** Local wall-clock times ("2026-12-31", "14:30") and the real moment they stand for. */
export const CAIRO = "Africa/Cairo";
export const MINUTE = 60_000;
export const DAY_MS = 24 * 60 * MINUTE;

/** "YYYY-MM-DDTHH:mm" as a clock on the wall in that zone shows it. */
export function localStamp(at: Date, zone = CAIRO): string {
  return at.toLocaleString("sv-SE", { timeZone: zone, hour12: false }).slice(0, 16).replace(" ", "T");
}

/**
 * The moment a wall clock shows this date and time. When the clocks go forward a skipped time
 * moves to the next real one; when they go back the first of the two is used.
 */
export function toUtc(date: string, time: string, zone = CAIRO): Date {
  const wanted = `${date}T${time}`;
  const asUtc = Date.parse(`${wanted}:00Z`);
  const offsetAt = (t: number) => Date.parse(`${localStamp(new Date(t), zone)}:00Z`) - t;
  const candidates = [asUtc - offsetAt(asUtc - 86_400_000), asUtc - offsetAt(asUtc + 86_400_000)].sort((a, b) => a - b);
  const exact = candidates.find((t) => localStamp(new Date(t), zone) === wanted);
  return new Date(exact ?? candidates[1]);
}

/** The n-th occurrence of a repeating local date. The 31st becomes the last day of a shorter month. */
export function occurrenceDate(date: string, recurrence: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (recurrence === "DAILY") d.setUTCDate(d.getUTCDate() + n);
  else if (recurrence === "WEEKLY") d.setUTCDate(d.getUTCDate() + 7 * n);
  else if (recurrence === "MONTHLY") {
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + n);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
  }
  return d.toISOString().slice(0, 10);
}

export function isZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Ordinary phone alerts wait for the morning; urgent ones and times the owner chose do not. */
export function isQuiet(from: string, to: string, now = new Date()): boolean {
  const time = localStamp(now, CAIRO).slice(11);
  if (from === to) return false;
  return from < to ? time >= from && time < to : time >= from || time < to;
}
