/** Reads a place from the GPS URL field, and measures straight-line distance (docs/07 section C: no geocoding). */

export interface Coordinates {
  lat: number;
  lng: number;
}

const decimal = '(-?\\d{1,3}\\.\\d+)';

const patterns: readonly RegExp[] = [
  new RegExp(`!3d${decimal}!4d${decimal}`), // a place link: ...!3d12.98!4d80.21
  new RegExp(`@${decimal},${decimal}`), // a map view: .../@12.98,80.21,17z
  new RegExp(`[?&](?:q|ll|query|destination)=${decimal}(?:,|%2C)\\s*${decimal}`), // ?q=12.98,80.21
  new RegExp(`^\\s*${decimal}\\s*,\\s*${decimal}\\s*$`), // typed as "12.9815, 80.2180"
];

/** The latitude and longitude in a Google Maps link or in typed numbers. Null when there are none or they are not on Earth. */
export function parseCoordinates(text: string | undefined): Coordinates | null {
  if (!text) return null;
  for (const pattern of patterns) {
    const m = pattern.exec(text);
    if (!m) continue;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
  }
  return null;
}

const earthRadiusKm = 6371;
const radians = (degrees: number): number => (degrees * Math.PI) / 180;

/** Straight-line distance in kilometres (haversine). */
export function distanceKm(a: Coordinates, b: Coordinates): number {
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadiusKm * Math.asin(Math.min(1, Math.sqrt(h)));
}
