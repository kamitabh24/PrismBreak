import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/**
 * GradePass — hyperrealistic action-camera & cinema finishing stage (v8 Final).
 *
 * The renderer renders the world into a linear HDR half-float MSAA buffer (RenderPass),
 * UnrealBloomPass adds optical bloom on that HDR buffer, and this single fullscreen pass
 * performs the complete sensor + optical + film-print colour pipeline:
 *
 *   1. lens barrel distortion with sensor crop + radial chromatic aberration (corners only)
 *      + subtle high-speed optical corner lens softness (pure optics, zero streaks)
 *   2. luminance micro-contrast (clarity) on HDR buffer + warm highlight halation
 *   3. white balance in LINEAR space (sensor channel gains)
 *   4. exposure -> ACES filmic tone map -> AgX-inspired highlight chroma roll-off -> sRGB
 *   5. display-space grade: vibrance, natural foliage pine-hue refinement, three-way
 *      split toning (shadow / mid / highlight), filmic shadow density, clip-free S-curve
 *      contrast anchored at 0 and 1, black lift, saturation
 *   6. optical vignette + tunnel sodium-lamp wash
 *   7. gaussian (two-hash) shadow-weighted sensor grain
 *   8. 1-LSB triangular dithering for band-free 8-bit sky, fog & tunnel gradients
 */

const GradeShader = {
  uniforms: {
    tDiffuse:        { value: null },
    uExposure:       { value: 1.0 },
    uContrast:       { value: 1.08 },
    uFilmic:         { value: 0.16 },
    uSaturation:     { value: 1.06 },
    uVibrance:       { value: 0.18 },
    uTemp:           { value: 0.0 },
    uTint:           { value: 0.0 },
    uLift:           { value: 0.008 },
    uShadowTint:     { value: new THREE.Color(0, 0, 0) },
    uMidTint:        { value: new THREE.Color(0, 0, 0) },
    uHighTint:       { value: new THREE.Color(0, 0, 0) },
    uHighlightDesat: { value: 0.24 },      // AgX-style highlight chroma roll-off
    uShadowDensity:  { value: 0.14 },      // film-print shadow richness without crushing blacks
    uForestShift:    { value: 0.0 },       // shifts muddy yellow-green toward deep Pacific NW pine
    uEdgeSoftness:   { value: 0.0 },       // subtle wide-angle corner lens softness at high speed
    uAnamorphic:     { value: 0.16 },      // subtle horizontal cinema glass flare on HDR > 1.65
    uLensMist:       { value: 0.0 },       // subtle moisture haze near waterfall / misty creek
    uRainGlass:      { value: 0.0 },       // sliding raindrops on GoPro lens
    uGradeQuality:   { value: 1.0 },       // 0 = fast low/mobile tier, 1 = full cinema pipeline
    uHdrPop:         { value: 0.28 },      // true HDR local contrast & luminous highlight brilliance
    uVignette:       { value: 0.30 },
    uGrain:          { value: 0.028 },
    uSharpen:        { value: 0.32 },
    uHalation:       { value: 0.40 },
    uDistort:        { value: 0.020 },
    uAberration:     { value: 0.0018 },
    uWarmWash:       { value: 0.0 },
    uTime:           { value: 0.0 },
    uAspect:         { value: 16 / 9 },
    uResolution:     { value: new THREE.Vector2(1280, 720) },
  },

  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,

  fragmentShader: /* glsl */`
    precision highp float;

    uniform sampler2D tDiffuse;
    uniform float uExposure;
    uniform float uContrast;
    uniform float uFilmic;
    uniform float uSaturation;
    uniform float uVibrance;
    uniform float uTemp;
    uniform float uTint;
    uniform float uLift;
    uniform vec3  uShadowTint;
    uniform vec3  uMidTint;
    uniform vec3  uHighTint;
    uniform float uHighlightDesat;
    uniform float uShadowDensity;
    uniform float uForestShift;
    uniform float uEdgeSoftness;
    uniform float uAnamorphic;
    uniform float uLensMist;
    uniform float uRainGlass;
    uniform float uGradeQuality;
    uniform float uHdrPop;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uSharpen;
    uniform float uHalation;
    uniform float uDistort;
    uniform float uAberration;
    uniform float uWarmWash;
    uniform float uTime;
    uniform float uAspect;
    uniform vec2  uResolution;

    varying vec2 vUv;

    // ---- ACES filmic (identical maths to THREE.ACESFilmicToneMapping) ----------
    const mat3 apexACESIn = mat3(
      vec3(0.59719, 0.07600, 0.02840),
      vec3(0.35458, 0.90834, 0.13383),
      vec3(0.04823, 0.01566, 0.83777)
    );
    const mat3 apexACESOut = mat3(
      vec3( 1.60475, -0.10208, -0.00327),
      vec3(-0.53108,  1.10813, -0.07276),
      vec3(-0.07367, -0.00605,  1.07602)
    );
    vec3 apexRRTODT(vec3 v) {
      vec3 a = v * (v + 0.0245786) - 0.000090537;
      vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
      return a / b;
    }
    vec3 apexACES(vec3 color) {
      color *= uExposure / 0.6;
      color = apexACESIn * color;
      color = apexRRTODT(color);
      color = apexACESOut * color;
      return clamp(color, 0.0, 1.0);
    }
    vec3 linearToSRGB(vec3 c) {
      return mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(0.4166667)) - 0.055, step(0.0031308, c));
    }
    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      vec2 e = c * 2.0;

      // frame-space radius, corrected so lens optics stay round on 16:9
      vec2 es = e * vec2(uAspect * 0.5625, 1.0);
      float r2 = dot(es, es);

      // 1. lens: gentle barrel distortion with sensor crop + subtle corner chromatic aberration
      float rn = sqrt(r2 * 0.5);
      vec2 duv = 0.5 + c * (1.0 - uDistort * (1.0 - rn * rn));
      float dropSpec = 0.0;
      if (uRainGlass > 0.02 && r2 > 0.12) {
        vec2 rGrid = vec2(duv.x * uAspect * 6.2, duv.y * 5.4);
        float colId = floor(rGrid.x);
        float dropRate = 0.24 + hash12(vec2(colId, 7.3)) * 0.26;
        vec2 flow = vec2(rGrid.x, rGrid.y + uTime * dropRate + hash12(vec2(colId, 3.1)) * 9.0);
        vec2 cell = floor(flow);
        vec2 gv = fract(flow) - 0.5;
        float rnd = hash12(cell + vec2(17.1, 41.7));
        if (rnd > 0.42) {
          vec2 off = vec2((hash12(cell + 1.3) - 0.5) * 0.48, (hash12(cell + 5.7) - 0.5) * 0.36);
          vec2 dp = (gv - off) * vec2(1.0, 1.35);
          float d = length(dp);
          float rad = 0.12 + (rnd - 0.42) * 0.14;
          float rimMask = smoothstep(0.12, 0.48, r2) * uRainGlass;
          float drop = smoothstep(rad, rad * 0.30, d) * rimMask;
          duv = clamp(duv - dp * drop * 0.055, 0.002, 0.998);
          dropSpec = smoothstep(rad * 0.75, rad * 0.18, length(dp - vec2(-rad * 0.22, rad * 0.26))) * drop * 0.16;
        }
      }
      vec2 ca = (duv - 0.5) * (r2 * uAberration);
      vec3 hdr;
      hdr.r = texture2D(tDiffuse, duv + ca).r;
      hdr.g = texture2D(tDiffuse, duv).g;
      hdr.b = texture2D(tDiffuse, duv - ca).b;

      // subtle optical wide-angle corner softness at high speed (outer frame only)
      if (uEdgeSoftness > 0.001 && r2 > 0.42) {
        float edgeW = smoothstep(0.42, 1.35, r2) * uEdgeSoftness;
        vec2 radStep = normalize(c + vec2(1e-5)) * (2.6 / uResolution);
        vec3 soft = 0.5 * (
          texture2D(tDiffuse, clamp(duv + radStep, 0.002, 0.998)).rgb +
          texture2D(tDiffuse, clamp(duv - radStep, 0.002, 0.998)).rgb
        );
        hdr = mix(hdr, soft, edgeW * 0.45);
      }

      // 2. micro-contrast: luma high-pass on the HDR buffer (clarity)
      if (uSharpen > 0.001) {
        vec2 px = 1.6 / uResolution;
        vec3 blur = 0.25 * (
          texture2D(tDiffuse, duv + vec2(px.x, 0.0)).rgb +
          texture2D(tDiffuse, duv - vec2(px.x, 0.0)).rgb +
          texture2D(tDiffuse, duv + vec2(0.0, px.y)).rgb +
          texture2D(tDiffuse, duv - vec2(0.0, px.y)).rgb
        );
        float hp = dot(hdr - blur, LUMA);
        hdr += hp * uSharpen;
        if (uHdrPop > 0.001 && uGradeQuality > 0.5) {
          vec2 bPx = 6.5 / uResolution;
          vec3 wideBlur = 0.25 * (
            texture2D(tDiffuse, clamp(duv + vec2(bPx.x, bPx.y), 0.002, 0.998)).rgb +
            texture2D(tDiffuse, clamp(duv + vec2(-bPx.x, bPx.y), 0.002, 0.998)).rgb +
            texture2D(tDiffuse, clamp(duv + vec2(bPx.x, -bPx.y), 0.002, 0.998)).rgb +
            texture2D(tDiffuse, clamp(duv + vec2(-bPx.x, -bPx.y), 0.002, 0.998)).rgb
          );
          float localDiff = dot(hdr - wideBlur, LUMA);
          hdr += hdr * clamp(localDiff * uHdrPop * 1.15, -0.22, 0.32);
        }
        hdr = max(hdr, vec3(0.0));
      }

      // 2b. halation: warm red-orange highlight bleed (film stock / optical glass scatter)
      if (uHalation > 0.001 && uGradeQuality > 0.5) {
        vec3 halo = vec3(0.0);
        for (int i = 0; i < 5; i++) {
          float a = float(i) * 1.2566371 + 0.4;
          vec2 dir = vec2(cos(a), sin(a));
          vec3 s1 = texture2D(tDiffuse, duv + dir * (6.0 / uResolution)).rgb;
          vec3 s2 = texture2D(tDiffuse, duv + dir * (18.0 / uResolution)).rgb;
          halo += clamp(s1 - 0.55, 0.0, 2.0) * 0.6 + clamp(s2 - 0.55, 0.0, 2.0) * 0.4;
        }
        halo *= 0.03;
        hdr += halo * vec3(1.0, 0.34, 0.11) * uHalation;
      }

      // 2c. subtle horizontal anamorphic glass flare on brightest HDR sources (sodium lamps / exit portal)
      if (uAnamorphic > 0.001 && uGradeQuality > 0.5) {
        vec3 streak = vec3(0.0);
        float pxX = 1.0 / uResolution.x;
        streak += max(texture2D(tDiffuse, clamp(duv + vec2(10.0 * pxX, 0.0), 0.002, 0.998)).rgb - 1.55, 0.0) * 0.35;
        streak += max(texture2D(tDiffuse, clamp(duv - vec2(10.0 * pxX, 0.0), 0.002, 0.998)).rgb - 1.55, 0.0) * 0.35;
        streak += max(texture2D(tDiffuse, clamp(duv + vec2(26.0 * pxX, 0.0), 0.002, 0.998)).rgb - 1.55, 0.0) * 0.18;
        streak += max(texture2D(tDiffuse, clamp(duv - vec2(26.0 * pxX, 0.0), 0.002, 0.998)).rgb - 1.55, 0.0) * 0.18;
        hdr += min(streak, vec3(1.2)) * vec3(1.0, 0.84, 0.68) * (uAnamorphic * 0.24);
      }

      // 2d. natural mist / waterfall moisture bloom on outer lens rim (evaporates at speed)
      if (uLensMist > 0.002) {
        float rimW = smoothstep(0.30, 1.25, r2) * uLensMist;
        vec2 mPx = 5.5 / uResolution;
        vec3 mistBlur = 0.25 * (
          texture2D(tDiffuse, clamp(duv + vec2(mPx.x, mPx.y), 0.002, 0.998)).rgb +
          texture2D(tDiffuse, clamp(duv + vec2(-mPx.x, mPx.y), 0.002, 0.998)).rgb +
          texture2D(tDiffuse, clamp(duv + vec2(mPx.x, -mPx.y), 0.002, 0.998)).rgb +
          texture2D(tDiffuse, clamp(duv + vec2(-mPx.x, -mPx.y), 0.002, 0.998)).rgb
        );
        hdr = mix(hdr, mistBlur * 1.06 + vec3(0.015, 0.020, 0.024), rimW * 0.55);
      }

      // 3. white balance in LINEAR space (sensor channel gains)
      hdr.r *= 1.0 + 0.105 * uTemp - 0.022 * uTint;
      hdr.g *= 1.0 + 0.030 * uTint;
      hdr.b *= 1.0 - 0.145 * uTemp - 0.022 * uTint;

      // 4. exposure, ACES filmic curve, sRGB transfer + AgX-style highlight chroma roll-off
      vec3 col = linearToSRGB(apexACES(max(hdr, vec3(0.0))));
      if (uHighlightDesat > 0.001) {
        float hiLum = dot(col, LUMA);
        float hiRoll = smoothstep(0.68, 1.0, hiLum) * uHighlightDesat;
        col = mix(col, vec3(hiLum), hiRoll);
      }

      // 5. colour grade in display space --------------------------------
      // vibrance: muted tones gain colour, already-saturated tones are protected
      float luma0 = dot(col, LUMA);
      float mx0 = max(col.r, max(col.g, col.b));
      float mn0 = min(col.r, min(col.g, col.b));
      float sat0 = (mx0 - mn0) / max(mx0, 1e-4);
      float vib = 1.0 + uVibrance * (1.0 - smoothstep(0.0, 0.85, sat0));
      col = mix(vec3(luma0), col, vib);

      // natural Pacific NW conifer hue sculpting: deepens muddy yellow-greens into rich pine
      if (uForestShift > 0.001) {
        float greenDom = clamp((col.g - max(col.r * 0.92, col.b)) * 4.5, 0.0, 1.0);
        col.r *= 1.0 - 0.08 * uForestShift * greenDom;
        col.g *= 1.0 + 0.02 * uForestShift * greenDom;
        col.b += 0.022 * uForestShift * greenDom * (1.0 - luma0);
      }

      // three-way split toning: shadows, mids, highlights
      float luma = dot(col, LUMA);
      float shadowW = 1.0 - smoothstep(0.03, 0.46, luma);
      float highW   = smoothstep(0.52, 0.99, luma);
      float midW    = clamp(1.0 - shadowW - highW, 0.0, 1.0);
      col += uShadowTint * shadowW + uMidTint * midW + uHighTint * highW;

      // film-print shadow density (richer dark conifers/granite without crushing near-black detail)
      if (uShadowDensity > 0.001) {
        float sdW = smoothstep(0.02, 0.22, luma) * (1.0 - smoothstep(0.22, 0.52, luma));
        col *= 1.0 - sdW * uShadowDensity * 0.42;
      }

      // clip-free filmic S-curve anchored at 0 and 1
      col = clamp(col, 0.0, 1.0);
      float sAmt = clamp((uContrast - 1.0) * 2.6 + uFilmic, 0.0, 0.80);
      vec3 sCol = col * col * (3.0 - 2.0 * col);
      col = mix(col, sCol, sAmt);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.10);

      // film base (black lift) + saturation
      col = col * (1.0 - uLift) + uLift;
      float luma2 = dot(col, LUMA);
      col = mix(vec3(luma2), col, uSaturation);

      // 6. optical vignette + tunnel sodium-lamp wash
      float vig = 1.0 - smoothstep(0.50, 1.44, length(e));
      col *= mix(1.0 - uVignette, 1.0, vig);

      if (uWarmWash > 0.001) {
        float wash = (1.0 - smoothstep(0.0, 0.85, length(vec2(c.x * 0.9, c.y + 0.45)))) * uWarmWash;
        col += vec3(1.0, 0.56, 0.22) * wash * 0.12;
      }

      // 7. gaussian (two-hash) sensor grain, shadow-weighted
      float g1 = hash12(uv * uResolution + vec2(uTime * 61.7, uTime * 37.3));
      float g2 = hash12(uv * uResolution + vec2(13.7 - uTime * 23.1, 7.3 + uTime * 17.9));
      col += (g1 + g2 - 1.0) * uGrain * (1.0 - luma2 * 0.75);

      col += vec3(0.85, 0.93, 1.0) * dropSpec;

      // 8. 8-bit triangular dithering (1 LSB)
      float d1 = hash12(uv * uResolution + vec2(11.7, 3.9));
      float d2 = hash12(uv * uResolution + vec2(53.1, 71.3));
      col += (d1 - d2) / 255.0;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export class GradePass extends Pass {
  constructor() {
    super();
    this.material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(GradeShader.uniforms),
      vertexShader: GradeShader.vertexShader,
      fragmentShader: GradeShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.uniforms = this.material.uniforms;
    this.fsQuad = new FullScreenQuad(this.material);
    this.needsSwap = false;
    this.enabled = true;
  }

  render(renderer, writeBuffer, readBuffer /*, deltaTime, maskActive */) {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    if (this.clear) renderer.clear();
    this.fsQuad.render(renderer);
  }

  setSize(width, height) {
    this.uniforms.uResolution.value.set(width, height);
    this.uniforms.uAspect.value = width / Math.max(1, height);
  }

  dispose() {
    this.material.dispose();
    this.fsQuad.dispose();
  }
}
