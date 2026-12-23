/** EEA (with the EU's outermost regions), UK and Switzerland: Google's free tier may not serve users there. */
const BLOCKED = new Set((
  "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE " +
  "IS LI NO AX GF GP MQ YT RE MF GB CH"
).split(" "));

export function regionBlocked(country: string | null): boolean {
  return country !== null && BLOCKED.has(country.toUpperCase());
}

/** Sliding window per key, in memory: each server instance counts for itself. */
export function rateLimiter(max = 40, windowMs = 10 * 60_000) {
  const seen = new Map<string, number[]>();
  return (key: string, now: number): boolean => {
    if (seen.size > 5_000) for (const [k, times] of seen) if ((times.at(-1) ?? 0) <= now - windowMs) seen.delete(k);
    const recent = (seen.get(key) ?? []).filter((t) => t > now - windowMs);
    const allowed = recent.length < max;
    if (allowed) recent.push(now);
    seen.set(key, recent);
    return allowed;
  };
}
