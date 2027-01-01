const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;

/** Metres between two { lat, lon } points, in a straight line. */
export function distance(a, b) {
  const s =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Degrees clockwise from north, 0 to 360. */
export function bearing(a, b) {
  const dLon = rad(b.lon - a.lon);
  const y = Math.sin(dLon) * Math.cos(rad(b.lat));
  const x =
    Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
    Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Estimate at 80 m a minute, with 30% added because streets aren't straight lines. */
export const walkMinutes = (m) => Math.max(1, Math.round((m * 1.3) / 80));

export function formatDistance(m, imperial) {
  if (imperial) {
    const ft = m * 3.28084;
    if (ft < 995) return `${ft < 100 ? Math.round(ft) : Math.round(ft / 10) * 10} ft`;
    return `${(m / 1609.344).toFixed(1)} mi`;
  }
  if (m < 995) return `${m < 30 ? Math.round(m) : Math.round(m / 10) * 10} m`;
  return `${(m / 1000).toFixed(1)} km`;
}

/** Signed shortest rotation from one angle to another, -180 to 180. */
export const turn = (from, to) => ((((to - from + 180) % 360) + 360) % 360) - 180;

const WORDS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const compassWord = (deg) => WORDS[Math.round(deg / 45) % 8];
