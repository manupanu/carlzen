import { CALIBRATION_VERSION, TEMPLATE_SIZE, type Calibration, type RGB } from './recognizer';

const KEY = 'coachmag.calibrations';
const LEGACY_KEY = 'coachmag.calibration';
const MAX_KEPT = 6;
/** Summed |difference| of the light and dark colour below which two calibrations are the same board style. */
const SAME_STYLE = 60;
const TEMPLATE_KEYS = ['P', 'N', 'B', 'R', 'Q', 'K', '.'];

const dist = (a: RGB, b: RGB) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
const styleDistance = (cal: Calibration, light: RGB, dark: RGB) =>
  dist(cal.light, light) + dist(cal.dark, dark);

const isRgb = (v: unknown): v is RGB =>
  Array.isArray(v) &&
  v.length === 3 &&
  v.every((c) => typeof c === 'number' && Number.isFinite(c) && c >= 0 && c <= 255);

const isValidCalibration = (value: unknown): value is Calibration => {
  if (typeof value !== 'object' || value === null) return false;
  const cal = value as Record<string, unknown>;
  if (cal.version !== CALIBRATION_VERSION) return false;
  if (typeof cal.flipped !== 'boolean') return false;
  if (!isRgb(cal.light) || !isRgb(cal.dark)) return false;
  if (typeof cal.unknownThreshold !== 'number' || !Number.isFinite(cal.unknownThreshold) || cal.unknownThreshold <= 0) {
    return false;
  }
  if (typeof cal.colourPenalty !== 'number' || !Number.isFinite(cal.colourPenalty) || cal.colourPenalty <= 0) {
    return false;
  }
  if (typeof cal.templates !== 'object' || cal.templates === null || Array.isArray(cal.templates)) return false;
  const templates = cal.templates as Record<string, unknown>;
  for (const key of TEMPLATE_KEYS) {
    const t = templates[key];
    if (!Array.isArray(t) || t.length !== TEMPLATE_SIZE || !t.every((v) => typeof v === 'number' && Number.isFinite(v))) {
      return false;
    }
  }
  return true;
};

export function loadCalibrations(): Calibration[] {
  const out: Calibration[] = [];
  for (const key of [KEY, LEGACY_KEY]) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) ?? 'null');
      for (const cal of Array.isArray(parsed) ? parsed : [parsed]) {
        if (!isValidCalibration(cal)) continue;
        if (out.some((existing) => styleDistance(existing, cal.light, cal.dark) < SAME_STYLE)) continue;
        out.push(cal);
      }
    } catch {
      /* storage unavailable or corrupt */
    }
  }
  return out.slice(0, MAX_KEPT);
}

/** Adds a calibration, replacing one for the same board colours. Most recent first. */
export function remember(list: Calibration[], cal: Calibration): Calibration[] {
  const kept = list.filter((c) => styleDistance(c, cal.light, cal.dark) >= SAME_STYLE);
  const next = [cal, ...kept].slice(0, MAX_KEPT);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
  return next;
}

/** The calibration made for board colours like these, if there is one. */
export function closestCalibration(list: Calibration[], light: RGB, dark: RGB): Calibration | null {
  let best: Calibration | null = null;
  let bestD = SAME_STYLE;
  for (const cal of list) {
    const d = styleDistance(cal, light, dark);
    if (d < bestD) {
      bestD = d;
      best = cal;
    }
  }
  return best;
}
