/**
 * APEX DESCENT — device capability detection and quality tiers.
 *
 * The same build runs on a desktop, a tablet and a phone. This module picks one
 * of three tiers from the device hints available in the browser and returns the
 * numbers main.js needs (pixel-ratio cap, internal pixel budget, MSAA samples,
 * shadow map size, anisotropic filtering, bloom scale).
 *
 *   high    desktop, no touch screen      1.75x DPR, 4x MSAA, 2048 shadow map, 16x aniso
 *   mobile  phones and tablets            1.5x DPR, 2x MSAA, 1024 shadow map,  8x aniso
 *   low     small / old phones            1.0x DPR, no MSAA,  512 shadow map,  4x aniso
 *
 * URL override for QA and slow devices:  ?q=low | ?q=mobile | ?q=high
 *                                        ?fixed=1   (disable adaptive resolution)
 *                                        ?msaa=0..4 (override MSAA samples)
 */

export function detectQuality() {
  const nav = (typeof navigator !== 'undefined') ? navigator : {};
  const ua = nav.userAgent || '';
  let coarse = false;
  try {
    coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  } catch (_) { /* no matchMedia */ }
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle|Opera Mini/i.test(ua);
  const isAppleTouch = /iPhone|iPad|iPod/i.test(ua);
  const isTouch = coarse || uaMobile;
  const isMobile = isTouch;

  const mem = Number(nav.deviceMemory) || (isMobile ? 4 : 8);      // GB where exposed
  const cores = Number(nav.hardwareConcurrency) || (isMobile ? 4 : 8);

  const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
  const forced = (params.get('q') || '').toLowerCase();

  let tier;
  if (forced === 'high' || forced === 'mobile' || forced === 'low') {
    tier = forced;
  } else if (!isMobile) {
    tier = 'high';
  } else if (mem <= 2 || cores <= 3 || /Android/.test(ua) && mem <= 3 && !isAppleTouch) {
    tier = 'low';
  } else {
    tier = 'mobile';
  }

  const PRESETS = {
    high:   { dprCap: 1.75, maxPixels: 4.6e6, msaa: 4, shadowSize: 2048, shadowHalf: 44, anisotropy: 16, bloomScale: 1.0 },
    mobile: { dprCap: 1.50, maxPixels: 2.6e6, msaa: 2, shadowSize: 1024, shadowHalf: 30, anisotropy: 8,  bloomScale: 0.6 },
    low:    { dprCap: 1.00, maxPixels: 1.4e6, msaa: 0, shadowSize: 512,  shadowHalf: 24, anisotropy: 4,  bloomScale: 0.5 },
  };
  const q = Object.assign({ tier, isMobile, isTouch }, PRESETS[tier]);

  const msaaOverride = params.get('msaa');
  if (msaaOverride !== null && msaaOverride !== '') {
    q.msaa = Math.max(0, Math.min(4, parseInt(msaaOverride, 10) || 0));
  }
  q.fixedResolution = params.get('fixed') === '1';
  if (params.get('touch') === '1') q.isTouch = true;   // QA: force the touch UI on a desktop browser
  return q;
}

/**
 * Pixel ratio for the given CSS viewport: never above the device DPR or the tier
 * cap, and never above the tier's internal pixel budget (so a 1440p monitor or a
 * big tablet does not multiply the fragment load beyond what the GPU can hold).
 */
export function pixelRatioFor(quality, cssW, cssH) {
  const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  const budgetPr = Math.sqrt(quality.maxPixels / Math.max(1, cssW * cssH));
  return Math.max(0.75, Math.min(dpr, quality.dprCap, budgetPr));
}
