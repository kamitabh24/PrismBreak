/**
 * APEX DESCENT — device capability detection and live quality tiers.
 *
 *   low     0.85x DPR, no MSAA, shadows OFF, bloom OFF, fast grade
 *   medium  1.00x DPR, no MSAA, 1024 shadows, bloom ON, crisp grade
 *   high    1.35x DPR, 2x MSAA, 1024 shadows, bloom ON, full cinema grade
 *   ultra   1.75x DPR, 4x MSAA, 2048 shadows, bloom ON, full cinema + dense rain
 *   mobile  1.25x DPR, 2x MSAA, 1024 shadows, bloom ON
 */

export const QUALITY_STORAGE_KEY = 'apex_descent_quality_v12';

export const PRESETS = {
  low:    { dprCap: 0.85, maxPixels: 1.2e6, msaa: 0, shadows: false, shadowSize: 512,  shadowHalf: 24, anisotropy: 4,  bloom: false, bloomScale: 0.5,  gradeQuality: 0.0 },
  mobile: { dprCap: 1.25, maxPixels: 2.2e6, msaa: 2, shadows: true,  shadowSize: 1024, shadowHalf: 30, anisotropy: 8,  bloom: true,  bloomScale: 0.6,  gradeQuality: 0.0 },
  medium: { dprCap: 1.00, maxPixels: 2.2e6, msaa: 0, shadows: true,  shadowSize: 1024, shadowHalf: 36, anisotropy: 8,  bloom: true,  bloomScale: 0.65, gradeQuality: 1.0 },
  high:   { dprCap: 1.35, maxPixels: 3.0e6, msaa: 2, shadows: true,  shadowSize: 1024, shadowHalf: 40, anisotropy: 12, bloom: true,  bloomScale: 0.75, gradeQuality: 1.0 },
  ultra:  { dprCap: 1.75, maxPixels: 4.6e6, msaa: 4, shadows: true,  shadowSize: 2048, shadowHalf: 44, anisotropy: 16, bloom: true,  bloomScale: 1.0,  gradeQuality: 1.0 },
};

export function getPreset(tier, baseFlags = {}) {
  const key = PRESETS[tier] ? tier : 'high';
  return Object.assign({ tier: key }, baseFlags, PRESETS[key]);
}

export function detectQuality() {
  const nav = (typeof navigator !== 'undefined') ? navigator : {};
  const ua = nav.userAgent || '';
  let coarse = false;
  try {
    coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  } catch (_) {}
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle|Opera Mini/i.test(ua);
  const isAppleTouch = /iPhone|iPad|iPod/i.test(ua);
  const isTouch = coarse || uaMobile;
  const isMobile = isTouch;

  const mem = Number(nav.deviceMemory) || (isMobile ? 4 : 8);
  const cores = Number(nav.hardwareConcurrency) || (isMobile ? 4 : 8);

  const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
  const forced = (params.get('q') || '').toLowerCase();

  let saved = '';
  try {
    if (typeof localStorage !== 'undefined') saved = (localStorage.getItem(QUALITY_STORAGE_KEY) || '').toLowerCase();
  } catch (_) {}

  let tier;
  if (PRESETS[forced]) {
    tier = forced;
  } else if (PRESETS[saved]) {
    tier = saved;
  } else if (!isMobile) {
    tier = (cores <= 4 && mem <= 4) ? 'medium' : 'high';
  } else if (mem <= 2 || cores <= 3 || (/Android/.test(ua) && mem <= 3 && !isAppleTouch)) {
    tier = 'low';
  } else {
    tier = 'mobile';
  }

  const q = Object.assign({ tier, isMobile, isTouch }, PRESETS[tier]);

  const msaaOverride = params.get('msaa');
  if (msaaOverride !== null && msaaOverride !== '') {
    q.msaa = Math.max(0, Math.min(4, parseInt(msaaOverride, 10) || 0));
  }
  q.fixedResolution = params.get('fixed') === '1';
  if (params.get('touch') === '1') q.isTouch = true;
  return q;
}

export function pixelRatioFor(quality, cssW, cssH) {
  const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  const budgetPr = Math.sqrt(quality.maxPixels / Math.max(1, cssW * cssH));
  return Math.max(0.70, Math.min(dpr, quality.dprCap, budgetPr));
}
