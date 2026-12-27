// Air quality and heat for where the user is, from Open-Meteo (open data, no key), with one plain hint
// on whether to train outside. The hint comes from fixed bands in this file, never from the AI.
//
// Privacy: the place is rounded to one decimal of a degree (about 11 km) before it is used, and only
// those two rounded numbers are sent. Nothing about the user goes with them.

import { safeExternalFetch } from "./egress";
import { createSingleFlight } from "./singleFlight";

export type OutdoorLevel = "good" | "care" | "avoid";

export interface OutdoorNow {
  /** US air quality index, 0-500. */
  aqi: number;
  /** Fine particles, micrograms per cubic metre. */
  pm25: number | null;
  /** Feels-like temperature in degrees Celsius. */
  feelsLikeC: number;
  airLabel: string;
  level: OutdoorLevel;
  hint: string;
}

/** One decimal of a degree, or null when the number is not a real place on Earth. */
export function roundPlace(lat: unknown, lon: unknown): { lat: number; lon: number } | null {
  if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat: Math.round(lat * 10) / 10, lon: Math.round(lon * 10) / 10 };
}

/** The standard US AQI bands. */
export function airLabel(aqi: number): string {
  if (aqi <= 50) return "Good";
  if (aqi <= 100) return "Moderate";
  if (aqi <= 150) return "Poor for sensitive people";
  if (aqi <= 200) return "Unhealthy";
  if (aqi <= 300) return "Very unhealthy";
  return "Hazardous";
}

/** One sentence on training outside. Air quality decides first, then heat or cold. */
export function outdoorHint(aqi: number, feelsLikeC: number): { level: OutdoorLevel; hint: string } {
  if (aqi > 150) return { level: "avoid", hint: "The air is unhealthy right now. Train indoors today." };
  if (feelsLikeC >= 40) return { level: "avoid", hint: "It feels extremely hot. Train indoors, or wait for the evening." };
  if (aqi > 100) return { level: "care", hint: "The air is poor for hard effort. Keep outdoor work light, or train indoors." };
  if (feelsLikeC >= 33) return { level: "care", hint: "It feels hot. Train early or late, and drink water." };
  if (feelsLikeC <= 8) return { level: "care", hint: "It feels cold. Warm up for longer before you start." };
  return { level: "good", hint: "Good conditions to train outside." };
}

/** Builds the result from the two Open-Meteo answers. Null when either lacks a usable number. */
export function parseOutdoor(air: unknown, weather: unknown): OutdoorNow | null {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const a = (air as { current?: Record<string, unknown> } | null)?.current;
  const w = (weather as { current?: Record<string, unknown> } | null)?.current;
  const aqi = num(a?.us_aqi);
  const feels = num(w?.apparent_temperature);
  if (aqi === null || feels === null || aqi < 0 || aqi > 1000 || feels < -90 || feels > 70) return null;
  const pm25 = num(a?.pm2_5);
  return {
    aqi: Math.round(aqi),
    pm25: pm25 !== null && pm25 >= 0 ? Math.round(pm25) : null,
    feelsLikeC: Math.round(feels),
    airLabel: airLabel(aqi),
    ...outdoorHint(aqi, feels),
  };
}

const AIR_URL = "https://air-quality-api.open-meteo.com/v1/air-quality";
const WEATHER_URL = "https://api.open-meteo.com/v1/forecast";
const TIMEOUT_MS = 2500;
const FOUND_TTL_MS = 30 * 60 * 1000;
const FAILED_TTL_MS = 2 * 60 * 1000;
const MAX_CACHED = 500;

const cache = new Map<string, { value: OutdoorNow | null; expires: number }>();
const flight = createSingleFlight<OutdoorNow | null>();

async function getJson(url: string): Promise<unknown> {
  const res = await safeExternalFetch(url, { headers: { Accept: "application/json" } }, TIMEOUT_MS);
  if (!res.ok) throw new Error(`status ${res.status}`);
  return res.json();
}

/**
 * Conditions for a place already rounded by roundPlace, or null (no answer, or the service is slow).
 * Never throws. Answers are kept for half an hour per place, so many users in one area share one lookup.
 */
export async function outdoorNow(
  place: { lat: number; lon: number },
  urls: { air: string; weather: string } = { air: AIR_URL, weather: WEATHER_URL }
): Promise<OutdoorNow | null> {
  const key = `${place.lat.toFixed(1)},${place.lon.toFixed(1)}`;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  return flight.run(`${urls.air}|${key}`, () => fetchOutdoor(key, place, urls));
}

async function fetchOutdoor(
  key: string,
  place: { lat: number; lon: number },
  urls: { air: string; weather: string }
): Promise<OutdoorNow | null> {
  let value: OutdoorNow | null = null;
  try {
    const at = `latitude=${place.lat.toFixed(1)}&longitude=${place.lon.toFixed(1)}`;
    const [air, weather] = await Promise.all([
      getJson(`${urls.air}?${at}&current=us_aqi,pm2_5`),
      getJson(`${urls.weather}?${at}&current=apparent_temperature`),
    ]);
    value = parseOutdoor(air, weather);
  } catch {
    value = null;
  }
  if (cache.size >= MAX_CACHED) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { value, expires: Date.now() + (value ? FOUND_TTL_MS : FAILED_TTL_MS) });
  return value;
}
