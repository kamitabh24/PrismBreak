import * as THREE from 'three';
import { hash2, fbm2D, smoothstep, kickerProfile, KICKER_HALF_W, KICKER_EDGE_W } from './track.js';

function loadTex(loader, path, { srgb = true, repeatX = 1, repeatY = 1, anisotropy = 8 } = {}) {
  const tex = loader.load(`${path}?v=17`);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.channel = 0;
  return tex;
}

/**
 * Build a 3-plane crossed-quad geometry (0°, 60°, 120°) anchored at y = 0 at the bottom.
 * Guarantees crisp 3D volume from every camera angle with exact aspect ratio.
 */
function createCrossedQuadGeometry(width, height) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  const angles = [0, Math.PI / 3, (2 * Math.PI) / 3];
  const hw = width * 0.5;

  angles.forEach((ang, idx) => {
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const base = idx * 4;
    // Bottom-left, bottom-right, top-left, top-right
    positions.push(
      -hw * c, 0,      -hw * s,
       hw * c, 0,       hw * s,
      -hw * c, height, -hw * s,
       hw * c, height,  hw * s
    );
    // Slightly upward-tilted normals for soft natural alpine canopy shading
    normals.push(
      -s * 0.4, 0.91, c * 0.4,
      -s * 0.4, 0.91, c * 0.4,
      -s * 0.4, 0.91, c * 0.4,
      -s * 0.4, 0.91, c * 0.4
    );
    uvs.push(0, 0, 1, 0, 0, 1, 1, 1);
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    // Reversed winding: the quad is visible from behind using the SAME normal.
    // (With DoubleSide, three flips the normal on back faces, which points these
    // up-facing card normals downwards and renders half of every crossed card black.)
    indices.push(base + 2, base + 1, base, base + 2, base + 3, base + 1);
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Create an angular 3D rocky boulder geometry with deterministic noise displacement
 */
function createBoulderGeometry(radius = 1.0, detail = 1) {
  const geo = new THREE.DodecahedronGeometry(radius, detail);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = fbm2D(v.x * 1.4 + 3.1, v.z * 1.4 - 2.7) * 0.32 + Math.sin(v.y * 2.5) * 0.14;
    v.multiplyScalar(1.0 + n);
    v.y *= 0.72; // Slightly flatter grounded boulder silhouette
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}


/**
 * Two-texture biome transition material.
 * Standard PBR material whose albedo, roughness map and normal map are blended
 * per vertex by the `aBlend` attribute (1 = material A, 0 = material B). The
 * shader remaps the weight with smoothstep so the mix happens across the middle
 * of the strip while the strip edges stay pure A / pure B and meet the regular
 * zone strips without a seam. Seam strips perturb aBlend with fbm noise, so the
 * snow line / mud line reads as an organic ragged edge.
 */

/**
 * World-space macro detail shader injection (anti-tiling + slope snow/strata + damp patches).
 * Breaks up repeating texture tiles across huge 100 m cliffs & long highways using 2-octave
 * world-coordinate procedural variation, adds natural horizontal granite strata on steep faces,
 * snow/dust accumulation on flatter ledges, and irregular wet/icy roughness sheen pockets.
 */
function applyWorldMacroDetail(mat, {
  macroAmp = 0.16,
  macroScale = 0.042,
  snowSlope = 0.0,
  snowTint = [0.90, 0.94, 0.98],
  strataAmp = 0.0,
  wetPatch = 0.0,
  puddleAmp = 0.0,
  detailAmp = 0.0,
  snowGlint = 0.0,
  atmoUniforms = null,
  key = 'std',
} = {}) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uMacroAmp   = { value: macroAmp };
    shader.uniforms.uMacroScale = { value: macroScale };
    shader.uniforms.uSnowSlope  = { value: snowSlope };
    shader.uniforms.uSnowTint   = { value: new THREE.Vector3(snowTint[0], snowTint[1], snowTint[2]) };
    shader.uniforms.uStrataAmp  = { value: strataAmp };
    shader.uniforms.uWetPatch   = { value: wetPatch };
    shader.uniforms.uPuddleAmp  = { value: puddleAmp };
    shader.uniforms.uDetailAmp  = { value: detailAmp };
    shader.uniforms.uSnowGlint  = { value: snowGlint };
    if (atmoUniforms) {
      shader.uniforms.uAtmoSunDir    = atmoUniforms.uAtmoSunDir;
      shader.uniforms.uAtmoSunCol    = atmoUniforms.uAtmoSunCol;
      shader.uniforms.uAtmoRiderY    = atmoUniforms.uAtmoRiderY;
      shader.uniforms.uAtmoHeightFog = atmoUniforms.uAtmoHeightFog;
      shader.uniforms.uRainWetness   = atmoUniforms.uRainWetness;
    }

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vApexWPos;\nvarying vec3 vApexWNorm;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 apexWPos4 = vec4( transformed, 1.0 );
        vec3 apexWN = objectNormal;
        #ifdef USE_INSTANCING
          apexWPos4 = instanceMatrix * apexWPos4;
          apexWN = mat3( instanceMatrix ) * apexWN;
        #endif
        vApexWPos = ( modelMatrix * apexWPos4 ).xyz;
        vApexWNorm = normalize( mat3( modelMatrix ) * apexWN );`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vApexWPos;
        varying vec3 vApexWNorm;
        uniform float uMacroAmp;
        uniform float uMacroScale;
        uniform float uSnowSlope;
        uniform vec3  uSnowTint;
        uniform float uStrataAmp;
        uniform float uWetPatch;
        uniform float uPuddleAmp;
        uniform float uDetailAmp;
        uniform float uSnowGlint;
        uniform vec3  uAtmoSunDir;
        uniform vec3  uAtmoSunCol;
        uniform float uAtmoRiderY;
        uniform float uAtmoHeightFog;
        uniform float uRainWetness;

        float apexHash2( vec2 p ) {
          return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
        }
        float apexNoise2( vec2 p ) {
          vec2 i = floor( p );
          vec2 f = fract( p );
          vec2 u = f * f * ( 3.0 - 2.0 * f );
          return mix(
            mix( apexHash2( i ), apexHash2( i + vec2( 1.0, 0.0 ) ), u.x ),
            mix( apexHash2( i + vec2( 0.0, 1.0 ) ), apexHash2( i + vec2( 1.0, 1.0 ) ), u.x ),
            u.y
          );
        }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float apexN1 = apexNoise2( vApexWPos.xz * uMacroScale );
        float apexN2 = apexNoise2( vApexWPos.xz * ( uMacroScale * 2.9 ) + vec2( 13.7, -9.2 ) );
        float apexMacro = ( apexN1 * 0.65 + apexN2 * 0.35 ) * 2.0 - 1.0;
        diffuseColor.rgb *= ( 1.0 + apexMacro * uMacroAmp );
        float apexPuddle = 0.0;
        float rainWet = uRainWetness * smoothstep( 0.55, 0.92, vApexWNorm.y );
        if ( uPuddleAmp > 0.001 || rainWet > 0.01 ) {
          float p1 = apexNoise2( vApexWPos.xz * 0.14 + vec2( 4.2, -6.1 ) );
          float p2 = apexNoise2( vApexWPos.xz * 0.42 + vec2( -2.8, 9.4 ) );
          float pFlat = smoothstep( 0.78, 0.95, vApexWNorm.y );
          float pThresh = mix( 0.56, 0.36, rainWet );
          float pAmp = max( uPuddleAmp, rainWet * 0.88 );
          apexPuddle = smoothstep( pThresh, pThresh + 0.18, p1 * 0.68 + p2 * 0.32 ) * pFlat * pAmp;
          diffuseColor.rgb *= ( 1.0 - apexPuddle * 0.28 - rainWet * 0.20 );
        }
        if ( uStrataAmp > 0.001 ) {
          float strata = sin( vApexWPos.y * 0.52 + apexN1 * 4.2 ) * 0.5 + 0.5;
          float steep = 1.0 - smoothstep( 0.35, 0.78, abs( vApexWNorm.y ) );
          vec3 mineralTint = mix( vec3( 0.86, 0.82, 0.78 ), vec3( 1.12, 1.04, 0.94 ), strata );
          diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * mineralTint, steep * uStrataAmp );
        }
        if ( uSnowSlope > 0.001 ) {
          float flatLedge = smoothstep( 0.56, 0.84, vApexWNorm.y + apexMacro * 0.14 );
          diffuseColor.rgb = mix( diffuseColor.rgb, uSnowTint, flatLedge * uSnowSlope );
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        if ( uWetPatch > 0.001 ) {
          float apexW1 = apexNoise2( vApexWPos.xz * ( uMacroScale * 1.45 ) + vec2( 3.1, 7.7 ) );
          float apexW2 = apexNoise2( vApexWPos.xz * ( uMacroScale * 4.1 ) - vec2( 5.4, 2.3 ) );
          float wetMask = smoothstep( 0.44, 0.76, apexW1 * 0.7 + apexW2 * 0.3 );
          roughnessFactor = clamp( roughnessFactor * ( 1.0 - wetMask * uWetPatch ), 0.14, 0.98 );
        }
        if ( rainWet > 0.01 ) {
          roughnessFactor = mix( roughnessFactor, 0.17, rainWet * 0.70 );
        }
        if ( apexPuddle > 0.001 ) {
          roughnessFactor = mix( roughnessFactor, 0.045, apexPuddle );
        }`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        if ( uDetailAmp > 0.001 ) {
          float camD = length( vApexWPos - cameraPosition );
          float dFade = ( 1.0 - smoothstep( 4.0, 20.0, camD ) ) * ( 1.0 - apexPuddle );
          if ( dFade > 0.01 ) {
            float m1 = apexNoise2( vApexWPos.xz * 7.5 );
            float m2 = apexNoise2( vApexWPos.xz * 7.5 + vec2( 0.12, 0.0 ) );
            float m3 = apexNoise2( vApexWPos.xz * 7.5 + vec2( 0.0, 0.12 ) );
            normal = normalize( normal + vec3( m1 - m2, m1 - m3, 0.0 ) * ( uDetailAmp * dFade ) );
          }
        }
        if ( apexPuddle > 0.001 ) {
          // Flat liquid mirror surface inside low-lying rainwater puddles!
          normal = normalize( mix( normal, nonPerturbedNormal, apexPuddle * 0.90 ) );
        }`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        if ( uSnowGlint > 0.001 ) {
          float sDist = length( vApexWPos - cameraPosition );
          float sFade = 1.0 - smoothstep( 3.0, 26.0, sDist );
          if ( sFade > 0.01 ) {
            vec3 sView = normalize( cameraPosition - vApexWPos );
            vec2 sCell = floor( vApexWPos.xz * 26.0 + sView.xz * 7.0 );
            float sp = apexHash2( sCell );
            float glint = smoothstep( 0.985, 0.999, sp ) * sFade * uSnowGlint;
            reflectedLight.directSpecular += vec3( 1.25, 1.38, 1.55 ) * glint;
          }
        }
        if ( rainWet > 0.02 || apexPuddle > 0.05 ) {
          float fres = pow( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ), 4.0 );
          float sheen = max( rainWet * 0.58, apexPuddle * 0.98 ) * fres;
          reflectedLight.indirectSpecular += uAtmoSunCol * ( sheen * 0.58 );
        }`
      )
      .replace(
        '#include <fog_fragment>',
        `#ifdef USE_FOG
          #ifdef FOG_EXP2
            float hDelta = max( 0.0, uAtmoRiderY - vApexWPos.y );
            float vBoost = 1.0 + clamp( hDelta * 0.018, 0.0, 1.35 ) * uAtmoHeightFog;
            float rClear = 1.0 - clamp( ( vApexWPos.y - uAtmoRiderY - 6.0 ) * 0.008, 0.0, 0.30 ) * uAtmoHeightFog;
            float effD = fogDensity * vBoost * rClear;
            float fogFactor = 1.0 - exp( - effD * effD * vFogDepth * vFogDepth );
          #else
            float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
          #endif
          vec3 fogViewW = normalize( vApexWPos - cameraPosition );
          float sunMie = pow( max( dot( fogViewW, uAtmoSunDir ), 0.0 ), 5.0 );
          vec3 scatteredFog = mix( fogColor, uAtmoSunCol, sunMie * 0.42 * uAtmoHeightFog );
          gl_FragColor.rgb = mix( gl_FragColor.rgb, scatteredFog, fogFactor );
        #endif`
      );
  };
  mat.customProgramCacheKey = () => `apex-world-macro-${key}-v11`;
  return mat;
}

function createBlendMaterial(matA, matB, atmoUniforms = null) {
  const hasCoat = (matA.clearcoat || 0) > 0 || (matB.clearcoat || 0) > 0;
  const MatCtor = hasCoat ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  const matOpts = {
    map: matA.map,
    normalMap: matA.normalMap || null,
    normalScale: (matA.normalScale || new THREE.Vector2(1, 1)).clone(),
    roughnessMap: matA.roughnessMap || null,
    aoMap: matA.aoMap || null,
    aoMapIntensity: ((matA.aoMapIntensity || 0) + (matB.aoMapIntensity || 0)) * 0.5,
    roughness: 1.0,
    metalness: (matA.metalness + matB.metalness) * 0.5,
    color: 0xffffff, // colours are applied per texture inside the shader
  };
  if (hasCoat) {
    matOpts.clearcoat = ((matA.clearcoat || 0) + (matB.clearcoat || 0)) * 0.5;
    matOpts.clearcoatRoughness = ((matA.clearcoatRoughness || 0.4) + (matB.clearcoatRoughness || 0.4)) * 0.5;
  }
  const mat = new MatCtor(matOpts);
  const uniforms = {
    apexMapB: { value: matB.map },
    apexNormalB: { value: matB.normalMap || matB.map },
    apexRoughB: { value: matB.roughnessMap || matB.map },
    apexAoB: { value: matB.aoMap || matA.aoMap || matB.map },
    apexColorA: { value: (matA.color || new THREE.Color(0xffffff)).clone() },
    apexColorB: { value: (matB.color || new THREE.Color(0xffffff)).clone() },
    apexRoughA: { value: matA.roughness },
    apexRoughBScale: { value: matB.roughness },
    uAtmoSunDir: atmoUniforms ? atmoUniforms.uAtmoSunDir : { value: new THREE.Vector3(0.3, 0.9, -0.32).normalize() },
    uAtmoSunCol: atmoUniforms ? atmoUniforms.uAtmoSunCol : { value: new THREE.Color(0xf4f8ff) },
    uAtmoRiderY: atmoUniforms ? atmoUniforms.uAtmoRiderY : { value: 580.0 },
    uAtmoHeightFog: atmoUniforms ? atmoUniforms.uAtmoHeightFog : { value: 1.0 },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aBlend;\nvarying float vApexBlend;\nvarying vec3 vApexBlendWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvApexBlend = aBlend;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n\tvApexBlendWPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', [
        '#include <common>',
        'uniform sampler2D apexMapB;',
        'uniform sampler2D apexNormalB;',
        'uniform sampler2D apexRoughB;',
        'uniform sampler2D apexAoB;',
        'uniform vec3 apexColorA;',
        'uniform vec3 apexColorB;',
        'uniform float apexRoughA;',
        'uniform float apexRoughBScale;',
        'varying float vApexBlend;',
        'varying vec3 vApexBlendWPos;',
        'uniform vec3 uAtmoSunDir;',
        'uniform vec3 uAtmoSunCol;',
        'uniform float uAtmoRiderY;',
        'uniform float uAtmoHeightFog;',
      ].join('\n'))
      .replace('#include <map_fragment>', [
        'vec4 apexTexA = texture2D( map, vMapUv );',
        'vec4 apexTexB = texture2D( apexMapB, vMapUv );',
        'float apexW = smoothstep( 0.08, 0.92, vApexBlend );',
        'diffuseColor.rgb *= mix( apexTexB.rgb * apexColorB, apexTexA.rgb * apexColorA, apexW );',
      ].join('\n\t'))
      .replace('#include <roughnessmap_fragment>', [
        'float apexWr = smoothstep( 0.08, 0.92, vApexBlend );',
        'float roughnessFactor = mix( apexRoughBScale, apexRoughA, apexWr );',
        '#ifdef USE_ROUGHNESSMAP',
        '\tfloat apexRoughTexA = texture2D( roughnessMap, vRoughnessMapUv ).g;',
        '\tfloat apexRoughTexB = texture2D( apexRoughB, vRoughnessMapUv ).g;',
        '\troughnessFactor *= mix( apexRoughTexB, apexRoughTexA, apexWr );',
        '#endif',
      ].join('\n\t'))
      .replace('#include <aomap_fragment>', [
        '#ifdef USE_AOMAP',
        '\tfloat apexAoMix = mix( texture2D( apexAoB, vAoMapUv ).r, texture2D( aoMap, vAoMapUv ).r, smoothstep( 0.08, 0.92, vApexBlend ) );',
        '\tfloat ambientOcclusion = ( apexAoMix - 1.0 ) * aoMapIntensity + 1.0;',
        '\treflectedLight.indirectDiffuse *= ambientOcclusion;',
        '\t#if defined( USE_ENVMAP ) && defined( STANDARD )',
        '\t\tfloat dotNV = saturate( dot( geometryNormal, geometryViewDir ) );',
        '\t\treflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );',
        '\t#endif',
        '#endif',
      ].join('\n\t'))
      .replace('#include <normal_fragment_maps>', [
        '#ifdef USE_NORMALMAP_TANGENTSPACE',
        '\tvec3 apexN = mix( texture2D( apexNormalB, vNormalMapUv ).xyz * 2.0 - 1.0, texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0, smoothstep( 0.08, 0.92, vApexBlend ) );',
        '\tapexN.xy *= normalScale;',
        '\tnormal = normalize( tbn * apexN );',
        '#endif',
      ].join('\n\t'))
      .replace('#include <fog_fragment>', [
        '#ifdef USE_FOG',
        '	#ifdef FOG_EXP2',
        '		float hDelta = max( 0.0, uAtmoRiderY - vApexBlendWPos.y );',
        '		float vBoost = 1.0 + clamp( hDelta * 0.018, 0.0, 1.35 ) * uAtmoHeightFog;',
        '		float rClear = 1.0 - clamp( ( vApexBlendWPos.y - uAtmoRiderY - 6.0 ) * 0.008, 0.0, 0.30 ) * uAtmoHeightFog;',
        '		float effD = fogDensity * vBoost * rClear;',
        '		float fogFactor = 1.0 - exp( - effD * effD * vFogDepth * vFogDepth );',
        '	#else',
        '		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );',
        '	#endif',
        '	vec3 fogViewW = normalize( vApexBlendWPos - cameraPosition );',
        '	float sunMie = pow( max( dot( fogViewW, uAtmoSunDir ), 0.0 ), 5.0 );',
        '	vec3 scatteredFog = mix( fogColor, uAtmoSunCol, sunMie * 0.42 * uAtmoHeightFog );',
        '	gl_FragColor.rgb = mix( gl_FragColor.rgb, scatteredFog, fogFactor );',
        '#endif',
      ].join('\n\t'));
  };
  mat.customProgramCacheKey = () => (hasCoat ? 'apex-biome-blend-phys-v11' : 'apex-biome-blend-std-v11');
  return mat;
}


/**
 * Procedural galvanized W-beam guardrail texture (horizontal roll-formed streaks,
 * subtle weathered oxidation & bolt rivets) so metal reflects realistic variation.
 */
function makeGuardrailTexture(size = 512) {
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#8b9298';
  g.fillRect(0, 0, size, size);
  let s = 1337;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  // Zinc spangle mottling
  for (let i = 0; i < 650; i++) {
    const x = rnd() * size, y = rnd() * size, r = 6 + rnd() * 24;
    const v = Math.floor(118 + rnd() * 44);
    g.fillStyle = `rgba(${v},${v + 3},${v + 6},0.16)`;
    g.fillRect(x, y, r, r * (0.4 + rnd() * 0.8));
  }
  // Horizontal brushed roll-forming streaks
  for (let i = 0; i < 140; i++) {
    const y = rnd() * size, h = 1 + rnd() * 2.5;
    const dark = rnd() > 0.45;
    g.fillStyle = dark ? 'rgba(42,46,52,0.12)' : 'rgba(210,218,225,0.14)';
    g.fillRect(0, y, size, h);
  }
  // Subtle road-spray grime & rust flecks near lower edge
  const grad = g.createLinearGradient(0, size * 0.55, 0, size);
  grad.addColorStop(0, 'rgba(65,52,38,0)');
  grad.addColorStop(1, 'rgba(65,52,38,0.28)');
  g.fillStyle = grad;
  g.fillRect(0, size * 0.55, size, size * 0.45);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(16, 1);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Soft diagonal volumetric sun-shaft sprite texture for misty forest atmosphere.
 */
function makeSunShaftTexture(w = 128, h = 256) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const gradY = g.createLinearGradient(0, 0, 0, h);
  gradY.addColorStop(0.0, 'rgba(232,246,228,0.0)');
  gradY.addColorStop(0.20, 'rgba(232,246,228,0.55)');
  gradY.addColorStop(0.75, 'rgba(220,236,214,0.22)');
  gradY.addColorStop(1.0, 'rgba(220,236,214,0.0)');
  g.fillStyle = gradY;
  g.fillRect(0, 0, w, h);
  // Mask horizontally with smooth bell curve
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  for (let x = 0; x < w; x++) {
    const nx = (x / (w - 1)) * 2 - 1;
    const fall = Math.pow(Math.max(0, 1 - nx * nx), 1.9);
    for (let y = 0; y < h; y++) {
      d[(y * w + x) * 4 + 3] = Math.round(d[(y * w + x) * 4 + 3] * fall);
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}


/**
 * Soft warm radial sodium-vapor haze glow sprite placed directly beneath tunnel ceiling lamps.
 */
function makeLampHaloTexture(size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const cx = size / 2;
  const grad = g.createRadialGradient(cx, cx * 0.45, 2, cx, cx * 0.55, cx * 0.92);
  grad.addColorStop(0.0, 'rgba(255,210,130,0.92)');
  grad.addColorStop(0.28, 'rgba(255,152,54,0.44)');
  grad.addColorStop(0.68, 'rgba(255,112,24,0.10)');
  grad.addColorStop(1.0, 'rgba(255,90,10,0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}


/**
 * Soft layered mountain cloud wisp / valley mist ribbon texture.
 */

/**
 * Atmospheric Alpine Valley Floor Texture (soft rolling snow/pine haze mottling +
 * radial distance fog fade) so the distant valley never reads as a flat white slab.
 */

/**
 * Builds a TRUE 3D sculpted distant alpine valley & surrounding mountain range bowl
 * (polar grid r = 240 m .. 2650 m) with vertex-lit snow crests, rocky ridges, forested
 * lower slopes, and smooth horizon mist fade — completely replacing any flat 2D valley disc!
 */
function createDistantAlpineTerrain(rInner = 240, rOuter = 2650, segA = 80, segR = 26) {
  const pos = [];
  const col = [];
  const idx = [];
  const sunDir = new THREE.Vector3(0.30, 0.72, -0.42).normalize();
  const hAt = (x, z, fracR) => {
    const a = Math.atan2(z, x);
    const ridge1 = Math.abs(Math.sin(a * 5.0 + 0.7)) * 0.55 + Math.abs(Math.cos(a * 8.0 - 1.2)) * 0.45;
    const ridge2 = fbm2D(x * 0.0014, z * 0.0014);
    const ridge3 = fbm2D(x * 0.0036 + 7.1, z * 0.0036 - 4.3);
    const detail = Math.sin(x * 0.009) * Math.cos(z * 0.009) * 0.5 + 0.5;
    const bowlEnv = Math.sin(Math.min(1, fracR * 1.15) * Math.PI * 0.86);
    const baseDrop = -195.0 + fracR * 115.0;
    const peakLift = (ridge1 * 0.52 + ridge2 * 0.34 + ridge3 * 0.14) * 235.0 * bowlEnv + detail * 18.0 * bowlEnv;
    return baseDrop + peakLift;
  };

  const cols = segA + 1;
  const rows = segR + 1;
  const heights = new Float32Array(rows * cols);

  for (let r = 0; r < rows; r++) {
    const fracR = r / segR;
    const rad = rInner + Math.pow(fracR, 1.35) * (rOuter - rInner);
    for (let a = 0; a < cols; a++) {
      const ang = (a / segA) * Math.PI * 2;
      const x = Math.cos(ang) * rad;
      const z = Math.sin(ang) * rad;
      const y = hAt(x, z, fracR);
      heights[r * cols + a] = y;
      pos.push(x, y, z);
    }
  }

  for (let r = 0; r < segR; r++) {
    for (let a = 0; a < segA; a++) {
      const i0 = r * cols + a;
      const i1 = i0 + 1;
      const i2 = i0 + cols;
      const i3 = i2 + 1;
      idx.push(i0, i2, i1, i1, i2, i3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const nAttr = geo.attributes.normal;

  const cSnow  = new THREE.Color(0xf2f7fc);
  const cRock  = new THREE.Color(0x4b5563);
  const cPine  = new THREE.Color(0x283e36);
  const cHaze  = new THREE.Color(0xb4c6d8);
  const tmp    = new THREE.Color();
  const nVec   = new THREE.Vector3();

  for (let r = 0; r < rows; r++) {
    const fracR = r / segR;
    for (let a = 0; a < cols; a++) {
      const k = r * cols + a;
      const y = heights[k];
      nVec.set(nAttr.getX(k), nAttr.getY(k), nAttr.getZ(k));
      const slope = Math.max(0, nVec.y);
      const ndl = Math.max(0, nVec.dot(sunDir));

      const snowLine = THREE.MathUtils.smoothstep(y + (slope - 0.5) * 90.0, -72.0, 26.0);
      const rockMask = 1.0 - THREE.MathUtils.smoothstep(slope, 0.52, 0.82);

      tmp.copy(cPine).lerp(cRock, Math.min(1, rockMask * 0.85 + THREE.MathUtils.smoothstep(y, -110, -35) * 0.55));
      tmp.lerp(cSnow, snowLine * (0.90 - rockMask * 0.35));

      const light = 0.42 + ndl * 0.90 + slope * 0.14;
      tmp.multiplyScalar(light);
      if (ndl < 0.25) {
        tmp.r *= 0.86;
        tmp.g *= 0.93;
        tmp.b *= 1.10;
      }

      const hazeAmt = Math.pow(fracR, 1.45) * 0.62 + THREE.MathUtils.smoothstep(-y, 95, 210) * 0.30;
      tmp.lerp(cHaze, Math.min(0.84, hazeAmt));

      col.push(tmp.r, tmp.g, tmp.b);
    }
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

/**
 * Soft diagonal volumetric sunbeam / god-ray shaft texture for forest canopy & canyon passes.
 */
function makeSunbeamTexture(w = 128, h = 256) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const hGrad = g.createLinearGradient(0, 0, w, 0);
  hGrad.addColorStop(0.0, 'rgba(255,244,218,0.0)');
  hGrad.addColorStop(0.28, 'rgba(255,244,218,0.22)');
  hGrad.addColorStop(0.50, 'rgba(255,248,228,0.42)');
  hGrad.addColorStop(0.72, 'rgba(255,244,218,0.22)');
  hGrad.addColorStop(1.0, 'rgba(255,244,218,0.0)');
  g.fillStyle = hGrad;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'destination-in';
  const vGrad = g.createLinearGradient(0, 0, 0, h);
  vGrad.addColorStop(0.0, 'rgba(255,255,255,0.0)');
  vGrad.addColorStop(0.18, 'rgba(255,255,255,0.90)');
  vGrad.addColorStop(0.72, 'rgba(255,255,255,0.45)');
  vGrad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  g.fillStyle = vGrad;
  g.fillRect(0, 0, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeValleyMistTexture(size = 512) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const cx = size / 2;
  const base = g.createRadialGradient(cx, cx, size * 0.04, cx, cx, size * 0.50);
  base.addColorStop(0.0, '#6e7f8c');
  base.addColorStop(0.35, '#8698a6');
  base.addColorStop(0.70, '#a2b4c2');
  base.addColorStop(1.0, '#b8c7d4');
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  let s = 8821;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 240; i++) {
    const x = rnd() * size, y = rnd() * size;
    const rx = 14 + rnd() * 58;
    const dark = rnd() > 0.42;
    const grd = g.createRadialGradient(x, y, 2, x, y, rx);
    grd.addColorStop(0, dark ? 'rgba(62,78,90,0.22)' : 'rgba(220,232,244,0.20)');
    grd.addColorStop(1, 'rgba(130,145,158,0)');
    g.fillStyle = grd;
    g.beginPath(); g.arc(x, y, rx, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeCloudWispTexture(w = 256, h = 128) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  let s = 4099;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 26; i++) {
    const x = w * (0.20 + rnd() * 0.60);
    const y = h * (0.26 + rnd() * 0.48);
    const r = h * (0.22 + rnd() * 0.30);
    const grd = g.createRadialGradient(x, y, 2, x, y, r);
    grd.addColorStop(0.0, 'rgba(244,249,255,0.22)');
    grd.addColorStop(0.55, 'rgba(226,236,246,0.09)');
    grd.addColorStop(1.0, 'rgba(220,232,244,0.0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Grounded dark elliptical contact shadow texture for the rider & bike underneath the wheels.
 */
function makeBikeShadowTexture(size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const cx = size / 2;
  const grd = g.createRadialGradient(cx, cx, size * 0.06, cx, cx, size * 0.48);
  grd.addColorStop(0.0, 'rgba(0,0,0,0.68)');
  grd.addColorStop(0.52, 'rgba(0,0,0,0.34)');
  grd.addColorStop(1.0, 'rgba(0,0,0,0.0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class ApexWorld {
  constructor(scene, track, loadingManager = null) {
    this.scene = scene;
    this.track = track;
    this.loader = new THREE.TextureLoader(loadingManager || undefined);
    this.tunnelLamps = [];
    this.tunnelPointLights = [];
    this.forestLanterns = [];
    this.finishLightPos = null;
    this.arrowBoardMat = null;
    this.horizonGroup = null;
    this.exitGlowMesh = null;
    this.windUniform = { value: 0.0 };
    this.atmoUniforms = {
      uAtmoSunDir:    { value: new THREE.Vector3(0.30, 0.90, -0.32).normalize() },
      uAtmoSunCol:    { value: new THREE.Color(0xf4f8ff) },
      uAtmoRiderY:    { value: 580.0 },
      uAtmoHeightFog: { value: 1.0 },
      uRainWetness:   { value: 0.0 },
    };
    this.eagles = [];
    this.cloudWisps = [];
    this.bikeShadow = null;

    this._initTexturesAndMaterials();
    this._buildSkyAndHorizon();
    this._buildUnifiedRoadAndTerrain();
    this._buildTunnelStructure();
    this._buildGuardrailAndChevrons();
    this._buildKickersAndFinishArch();
    this._buildBouldersAndLogs();
    this._buildCliffOutcrops();
    this._buildFoliage();
    this._buildAdventureLandmarks();
  }

  _initTexturesAndMaterials() {
    const L = this.loader;

    // Zone 1: Snow trail & snow-dusted granite cliffs (full 1024px PBR + crevice AO)
    const snowTrailMap = loadTex(L, 'assets/tex/snow_trail.jpg', { srgb: true });
    const snowTrailN   = loadTex(L, 'assets/tex/snow_trail_n.jpg', { srgb: false });
    const snowTrailR   = loadTex(L, 'assets/tex/snow_trail_r.jpg', { srgb: false });
    const snowTrailAO  = loadTex(L, 'assets/tex/snow_trail_ao.jpg', { srgb: false });
    const snowRockMap  = loadTex(L, 'assets/tex/snow_rock.jpg', { srgb: true });
    const snowRockN    = loadTex(L, 'assets/tex/snow_rock_n.jpg', { srgb: false });
    const snowRockR    = loadTex(L, 'assets/tex/snow_rock_r.jpg', { srgb: false });
    const snowRockAO   = loadTex(L, 'assets/tex/snow_rock_ao.jpg', { srgb: false });
    const alpineSnow   = loadTex(L, 'assets/tex/alpine_snow.jpg', { srgb: true });
    const alpineSnowN  = loadTex(L, 'assets/tex/alpine_snow_n.jpg', { srgb: false });
    const alpineSnowR  = loadTex(L, 'assets/tex/alpine_snow_r.jpg', { srgb: false });

    // Zone 2: Mountain canyon asphalt & dark granite cliff (full 1024px PBR + crevice AO)
    const roadMap      = loadTex(L, 'assets/tex/highway_road.jpg', { srgb: true });
    const roadN        = loadTex(L, 'assets/tex/highway_road_n.jpg', { srgb: false });
    const roadR        = loadTex(L, 'assets/tex/highway_road_r.jpg', { srgb: false });
    const roadAO       = loadTex(L, 'assets/tex/highway_road_ao.jpg', { srgb: false });
    const canyonRock   = loadTex(L, 'assets/tex/canyon_rock.jpg', { srgb: true });
    const canyonRockN  = loadTex(L, 'assets/tex/canyon_rock_n.jpg', { srgb: false });
    const canyonRockR  = loadTex(L, 'assets/tex/canyon_rock_r.jpg', { srgb: false });
    const canyonRockAO = loadTex(L, 'assets/tex/canyon_rock_ao.jpg', { srgb: false });

    // Zone 3: Concrete tunnel wall (1024px PBR with wet seepage roughness + crevice AO)
    const tunnelMap    = loadTex(L, 'assets/tex/tunnel_wall.jpg', { srgb: true });
    const tunnelN      = loadTex(L, 'assets/tex/tunnel_wall_n.jpg', { srgb: false });
    const tunnelR      = loadTex(L, 'assets/tex/tunnel_wall_r.jpg', { srgb: false });
    const tunnelAO     = loadTex(L, 'assets/tex/tunnel_wall_ao.jpg', { srgb: false });

    // Zone 4: Rooty forest singletrack, damp mossy forest floor, alpine moss & weathered cedar (full PBR + AO)
    const rootsMap     = loadTex(L, 'assets/tex/forest_roots_trail.jpg', { srgb: true });
    const rootsN       = loadTex(L, 'assets/tex/forest_roots_trail_n.jpg', { srgb: false });
    const rootsR       = loadTex(L, 'assets/tex/forest_roots_trail_r.jpg', { srgb: false });
    const rootsAO      = loadTex(L, 'assets/tex/forest_roots_trail_ao.jpg', { srgb: false });
    const forestFlr    = loadTex(L, 'assets/tex/forest_floor.jpg', { srgb: true });
    const forestFlrN   = loadTex(L, 'assets/tex/forest_floor_n.jpg', { srgb: false });
    const forestFlrR   = loadTex(L, 'assets/tex/forest_floor_r.jpg', { srgb: false });
    const forestFlrAO  = loadTex(L, 'assets/tex/forest_floor_ao.jpg', { srgb: false });
    const alpineMoss   = loadTex(L, 'assets/tex/alpine_moss.jpg', { srgb: true });
    const alpineMossN  = loadTex(L, 'assets/tex/alpine_moss_n.jpg', { srgb: false });
    const alpineMossR  = loadTex(L, 'assets/tex/alpine_moss_r.jpg', { srgb: false });
    const alpineMossAO = loadTex(L, 'assets/tex/alpine_moss_ao.jpg', { srgb: false });
    const mossyWood    = loadTex(L, 'assets/tex/mossy_wood.jpg', { srgb: true });
    const mossyWoodN   = loadTex(L, 'assets/tex/mossy_wood_n.jpg', { srgb: false });
    const mossyWoodR   = loadTex(L, 'assets/tex/mossy_wood_r.jpg', { srgb: false });
    const mossyWoodAO  = loadTex(L, 'assets/tex/mossy_wood_ao.jpg', { srgb: false });

    const chevronMap   = loadTex(L, 'assets/tex/chevron_sign.png', { srgb: true, repeatX: 1, repeatY: 1 });
    const chevronN     = loadTex(L, 'assets/tex/chevron_sign_n.jpg', { srgb: false, repeatX: 1, repeatY: 1 });
    const chevronR     = loadTex(L, 'assets/tex/chevron_sign_r.jpg', { srgb: false, repeatX: 1, repeatY: 1 });
    const guardrailTex = makeGuardrailTexture(512);

    this.mats = {
      roadSnow: new THREE.MeshStandardMaterial({
        map: snowTrailMap, normalMap: snowTrailN, normalScale: new THREE.Vector2(0.90, 0.90),
        roughnessMap: snowTrailR, roughness: 0.96, metalness: 0.02,
        aoMap: snowTrailAO, aoMapIntensity: 0.58,
      }),
      roadHighway: new THREE.MeshStandardMaterial({
        map: roadMap, normalMap: roadN, normalScale: new THREE.Vector2(0.90, 0.90),
        roughnessMap: roadR, roughness: 0.92, metalness: 0.08,
        aoMap: roadAO, aoMapIntensity: 0.68,
      }),
      roadTunnel: new THREE.MeshStandardMaterial({
        map: roadMap, normalMap: roadN, normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: roadR, color: 0xb2b0ab, roughness: 0.46, metalness: 0.16,
        aoMap: roadAO, aoMapIntensity: 0.60,
      }),
      roadForest: new THREE.MeshStandardMaterial({
        map: rootsMap, normalMap: rootsN, normalScale: new THREE.Vector2(1.28, 1.28),
        roughnessMap: rootsR, roughness: 0.84, metalness: 0.06,
        aoMap: rootsAO, aoMapIntensity: 0.82,
      }),

      terrainSnowCliff: new THREE.MeshStandardMaterial({
        map: snowRockMap, normalMap: snowRockN, normalScale: new THREE.Vector2(1.52, 1.52),
        roughnessMap: snowRockR, roughness: 1.0, metalness: 0.03,
        aoMap: snowRockAO, aoMapIntensity: 0.78,
      }),
      terrainSnowValley: new THREE.MeshStandardMaterial({
        map: alpineSnow, normalMap: alpineSnowN, normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: alpineSnowR, color: 0xeaf1f8, roughness: 1.0, metalness: 0.02,
      }),
      terrainCanyon: new THREE.MeshStandardMaterial({
        map: canyonRock, normalMap: canyonRockN, normalScale: new THREE.Vector2(1.62, 1.62),
        roughnessMap: canyonRockR, color: 0xc2c4c6, roughness: 1.0, metalness: 0.04,
        aoMap: canyonRockAO, aoMapIntensity: 0.82,
      }),
      terrainForest: new THREE.MeshStandardMaterial({
        map: forestFlr, normalMap: forestFlrN, normalScale: new THREE.Vector2(1.22, 1.22),
        roughnessMap: forestFlrR, color: 0xb4b8ae, roughness: 1.0, metalness: 0.01,
        aoMap: forestFlrAO, aoMapIntensity: 0.76,
      }),
      mossyBoulder: new THREE.MeshStandardMaterial({
        map: alpineMoss, normalMap: alpineMossN, normalScale: new THREE.Vector2(1.28, 1.28),
        roughnessMap: alpineMossR, color: 0xaab09e, roughness: 1.0, metalness: 0.0,
        aoMap: alpineMossAO, aoMapIntensity: 0.72,
      }),

      tunnelWall: new THREE.MeshStandardMaterial({
        map: tunnelMap, normalMap: tunnelN, normalScale: new THREE.Vector2(1.55, 1.55),
        roughnessMap: tunnelR, color: 0x9b958d, roughness: 1.0, metalness: 0.08,
        aoMap: tunnelAO, aoMapIntensity: 0.84,
      }),
      tunnelPortal: new THREE.MeshStandardMaterial({
        map: tunnelMap, normalMap: tunnelN, normalScale: new THREE.Vector2(1.32, 1.32),
        roughnessMap: tunnelR, color: 0x86827c, roughness: 1.0, metalness: 0.06,
        aoMap: tunnelAO, aoMapIntensity: 0.75,
      }),
      wood: new THREE.MeshStandardMaterial({
        map: mossyWood, normalMap: mossyWoodN, normalScale: new THREE.Vector2(1.32, 1.32),
        roughnessMap: mossyWoodR, roughness: 1.0, metalness: 0.03,
        aoMap: mossyWoodAO, aoMapIntensity: 0.82,
      }),
      guardrail: new THREE.MeshStandardMaterial({
        map: guardrailTex, color: 0xaeb4b9, roughness: 0.48, metalness: 0.62,
      }),
      guardrailPost: new THREE.MeshStandardMaterial({
        color: 0x52575c, roughness: 0.72, metalness: 0.45,
      }),
      chevron: new THREE.MeshStandardMaterial({
        map: chevronMap, normalMap: chevronN, normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: chevronR, roughness: 1.0, metalness: 0.18,
        transparent: false, alphaTest: 0.4, side: THREE.FrontSide,
      }),
      chevronBack: new THREE.MeshStandardMaterial({
        color: 0x3b4046, roughness: 0.70, metalness: 0.55,
      }),
    };

    // Inject world-space macro anti-tiling, slope snow/strata & damp puddle sheen across all biomes!
    const AU = this.atmoUniforms;
    applyWorldMacroDetail(this.mats.roadSnow,          { macroAmp: 0.10, macroScale: 0.048, wetPatch: 0.24, detailAmp: 0.32, snowGlint: 0.85, atmoUniforms: AU, key: 'rSnow' });
    applyWorldMacroDetail(this.mats.roadHighway,       { macroAmp: 0.14, macroScale: 0.036, wetPatch: 0.34, puddleAmp: 0.58, detailAmp: 0.42, atmoUniforms: AU, key: 'rHwy' });
    applyWorldMacroDetail(this.mats.roadTunnel,        { macroAmp: 0.12, macroScale: 0.052, wetPatch: 0.48, puddleAmp: 0.72, detailAmp: 0.35, atmoUniforms: AU, key: 'rTun' });
    applyWorldMacroDetail(this.mats.roadForest,        { macroAmp: 0.16, macroScale: 0.055, wetPatch: 0.42, puddleAmp: 0.65, detailAmp: 0.48, atmoUniforms: AU, key: 'rFor' });
    applyWorldMacroDetail(this.mats.terrainSnowCliff,  { macroAmp: 0.20, macroScale: 0.028, snowSlope: 0.62, snowTint: [0.92, 0.96, 1.0], strataAmp: 0.32, snowGlint: 0.35, atmoUniforms: AU, key: 'tSCliff' });
    applyWorldMacroDetail(this.mats.terrainSnowValley, { macroAmp: 0.14, macroScale: 0.024, snowSlope: 0.35, snowTint: [0.92, 0.96, 1.0], snowGlint: 0.55, atmoUniforms: AU, key: 'tSVal' });
    applyWorldMacroDetail(this.mats.terrainCanyon,     { macroAmp: 0.22, macroScale: 0.026, strataAmp: 0.52, wetPatch: 0.18, detailAmp: 0.34, atmoUniforms: AU, key: 'tCan' });
    applyWorldMacroDetail(this.mats.terrainForest,     { macroAmp: 0.22, macroScale: 0.038, wetPatch: 0.28, detailAmp: 0.36, atmoUniforms: AU, key: 'tFor' });
  }

  /**
   * 360° Overcast Alpine Sky Dome + Distant Snow-Capped Mountain Ring + Misty Valley Floor.
   *
   * The horizon group is centred on the rider every frame (update()). The ring
   * and valley disc deliberately use fog:false: FogExp2 at the ring's 1500 m
   * stand-off would be 99% opaque and erase the peaks. Instead update() tints
   * both toward the biome fog colour by hand, so the peaks read as "misty
   * snow-capped ridges" in every zone and stay visible above the canopy.
   *
   * Geometry mapping (see the constants below): snow-peak crop rows 205..440 of
   * the 640 px sheet is wrapped on a 1500 m ring 300 m tall, spanning -40 m .. +260 m
   * around the rider's altitude; the valley disc (2700 m radius, -60 m) overlaps
   * the ring's lower rim so no sky is ever visible below the mountain horizon.
   */
  _buildSkyAndHorizon() {
    const skyTex = this.loader.load('assets/sky/alpine_sky.jpg?v=17');
    skyTex.colorSpace = THREE.SRGBColorSpace;
    skyTex.wrapS = THREE.RepeatWrapping;
    skyTex.wrapT = THREE.ClampToEdgeWrapping;
    skyTex.generateMipmaps = false;
    skyTex.minFilter = THREE.LinearFilter;

    this.horizonGroup = new THREE.Group();
    this.horizonGroup.position.set(0, 0, 0);

    const skyGeo = new THREE.SphereGeometry(2600, 48, 24);
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        tSky:     { value: skyTex },
        uSunDir:  this.atmoUniforms.uAtmoSunDir,
        uSunCol:  this.atmoUniforms.uAtmoSunCol,
        uDim:     { value: 1.0 },
        uRain:    { value: 0.0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */`
        varying vec2 vUv;
        varying vec3 vDir;
        void main() {
          vUv = uv;
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        uniform sampler2D tSky;
        uniform vec3 uSunDir;
        uniform vec3 uSunCol;
        uniform float uDim;
        uniform float uRain;
        varying vec2 vUv;
        varying vec3 vDir;
        void main() {
          vec3 s = texture2D(tSky, vUv).rgb;
          vec3 lin = pow(max(s, vec3(0.001)), vec3(2.2));
          float lum = dot(lin, vec3(0.2126, 0.7152, 0.0722));
          float hiBoost = smoothstep(0.30, 0.90, lum) * 0.78 * (1.0 - uRain * 0.45);
          lin *= (1.0 + hiBoost);
          lin = mix(lin, lin * vec3(0.70, 0.76, 0.84), uRain * 0.50);

          vec3 dir = normalize(vDir);
          float cosA = max(dot(dir, normalize(uSunDir)), 0.0);
          float sunHalo = pow(cosA, 14.0) * 0.52 + pow(cosA, 110.0) * 1.45 + pow(cosA, 820.0) * 3.4;
          float aboveHorizon = smoothstep(-0.04, 0.14, dir.y);
          lin += uSunCol * sunHalo * aboveHorizon * (1.0 - uRain * 0.65);

          gl_FragColor = vec4(lin * uDim, 1.0);
        }
      `,
    });
    const skyMesh = new THREE.Mesh(skyGeo, this.skyMat);
    skyMesh.renderOrder = -10;
    this.horizonGroup.add(skyMesh);

    // Distant snow-capped alpine mountain range ring (mountain_backdrop.png)
    const mtnTex = this.loader.load('assets/tex/mountain_backdrop.png?v=17');
    mtnTex.colorSpace = THREE.SRGBColorSpace;
    mtnTex.wrapS = THREE.RepeatWrapping;
    mtnTex.wrapT = THREE.ClampToEdgeWrapping;
    mtnTex.anisotropy = 4;
    mtnTex.repeat.set(4, 1);

    // Only rows ~205..440 of the 640 px sheet (snow-capped peaks down to the upper
    // forested slopes) are mapped onto the ring; the darkest tree-line rows at the
    // bottom of the PNG are cropped away so they never read as a dark band above
    // the valley haze.
    const CROP_TOP_PX = 205, CROP_BOT_PX = 440, IMG_H = 640;
    const vTop = 1 - CROP_TOP_PX / IMG_H;       // 0.680
    const vBot = 1 - CROP_BOT_PX / IMG_H;       // 0.3125
    // uv' = offset + repeat * uv : cylinder bottom (v=0) samples the crop bottom
    // (vBot, opaque slopes), cylinder top (v=1) samples the crop top (vTop, peak tips)
    mtnTex.repeat.set(4, vTop - vBot);
    mtnTex.offset.set(0, vBot);

    const RING_R = 1500;
    const RING_BOTTOM = -78;
    const RING_H = 335;
    const ringGeo = new THREE.CylinderGeometry(RING_R, RING_R, RING_H, 72, 1, true);
    this.ringMat = new THREE.MeshBasicMaterial({
      map: mtnTex,
      side: THREE.BackSide,
      transparent: true,
      alphaTest: 0.12,
      fog: false,
      depthWrite: false,
      color: 0xffffff,
    });
    const ringMesh = new THREE.Mesh(ringGeo, this.ringMat);
    ringMesh.position.y = RING_BOTTOM + RING_H / 2;
    ringMesh.renderOrder = -5;
    ringMesh.frustumCulled = false;
    this.horizonGroup.add(ringMesh);

    // Secondary closer inner parallax alpine ridge ring (940 m) for multi-layer valley depth
    const innerRingGeo = new THREE.CylinderGeometry(940, 940, 220, 64, 1, true);
    this.innerRingMat = new THREE.MeshBasicMaterial({
      map: mtnTex,
      side: THREE.BackSide,
      transparent: true,
      alphaTest: 0.15,
      fog: false,
      depthWrite: false,
      color: 0xd8e2ec,
    });
    const innerRingMesh = new THREE.Mesh(innerRingGeo, this.innerRingMat);
    innerRingMesh.position.y = 22;
    innerRingMesh.rotation.y = 1.85;
    innerRingMesh.renderOrder = -4;
    innerRingMesh.frustumCulled = false;
    this.horizonGroup.add(innerRingMesh);

    // TRUE 3D Sculpted Distant Alpine Valley & Mountain Range Bowl (replaces flat 2D disc!)
    const valleyGeo = createDistantAlpineTerrain(240, 2650, 80, 26);
    this.valleyMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      color: 0xffffff,
      fog: false,
      depthWrite: true,
      depthTest: true,
    });
    const valleyDisc = new THREE.Mesh(valleyGeo, this.valleyMat);
    valleyDisc.position.y = -22;
    valleyDisc.renderOrder = -6;
    valleyDisc.frustumCulled = false;
    this.horizonGroup.add(valleyDisc);

    // Base colours (linear) the per-frame tint blends from
    this.ringBase = new THREE.Color(0xffffff);
    this.valleyBase = [
      new THREE.Color(0xe0ebf6), // Glacier: sunlit 3D alpine ridges & glacial valleys
      new THREE.Color(0xa6b2a8), // Canyon: rich mountain gorge & pine slopes
      new THREE.Color(0x131110), // Tunnel (unseen)
      new THREE.Color(0x6e8072), // Forest: misty Pacific Northwest deep valley
    ];

    this.scene.add(this.horizonGroup);
  }

  /**
   * CRITICAL: UNIFIED STITCHED ROAD + LEFT/RIGHT TERRAIN GEOMETRY!
   * Every biome segment shares EXACT edge vertices between road and left/right cliffs/banks
   * so floating terrain or gaps are mathematically IMPOSSIBLE.
   * UVs use true 3D arc-length along both s and lateral slope so cliff rock never stretches!
   */
  _buildUnifiedRoadAndTerrain() {
    const N = this.track.sampleCount;
    const iS1 = Math.floor(N * 0.25);   // snow -> canyon highway seam
    const iS2 = Math.floor(N * 0.684);  // tunnel exit -> root singletrack seam
    const iT0 = Math.floor(N * 0.498);  // tunnel entrance portal (masked by concrete headwall)
    const h1 = 22;                      // half width of the 25% blend strip in samples (~66 m)
    const h2 = 20;                      // half width of the 68% blend strip in samples (~60 m)

    // Two-texture transition materials (cached so each pair compiles once)
    this.blendMats = {
      snowToHighwayRoad: createBlendMaterial(this.mats.roadSnow, this.mats.roadHighway, this.atmoUniforms),
      snowToCanyonCliff: createBlendMaterial(this.mats.terrainSnowCliff, this.mats.terrainCanyon, this.atmoUniforms),
      snowToCanyonValley: createBlendMaterial(this.mats.terrainSnowValley, this.mats.terrainCanyon, this.atmoUniforms),
      tunnelToForestRoad: createBlendMaterial(this.mats.roadTunnel, this.mats.roadForest, this.atmoUniforms),
      canyonToForestTerrain: createBlendMaterial(this.mats.terrainCanyon, this.mats.terrainForest, this.atmoUniforms),
    };

    // Organic edge weight: 1 on the A (earlier biome) side, 0 on the B side.
    const makeBlendFn = (iCenter, halfSamples) => {
      const SC = this.track.samples[iCenter].s;
      const HALF = (this.track.samples[iCenter + halfSamples].s - SC);
      return (sample) => {
        const wob = fbm2D(sample.s * 0.034, 3.7) * 0.42 + fbm2D(sample.s * 0.121, 9.1) * 0.16;
        const x = (sample.s - SC) / HALF; // -1 .. +1 across the strip
        return 1.0 - smoothstep(-0.62, 0.62, x + wob * 0.62);
      };
    };
    const blend1 = makeBlendFn(iS1, h1);
    const blend2 = makeBlendFn(iS2, h2);
    const tileMix = (a, b, fn) => (sample) => {
      const w = fn(sample);
      return b + (a - b) * THREE.MathUtils.smoothstep(w, 0.0, 1.0);
    };

    const ranges = [
      { i0: 0,            i1: iS1 - h1,     roadMat: this.mats.roadSnow,    leftMat: this.mats.terrainSnowCliff, rightMat: this.mats.terrainSnowValley, tileR: 6.5, tileL: 11.0, tileRt: 11.0 },
      { i0: iS1 - h1,     i1: iS1 + h1,     roadMat: this.blendMats.snowToHighwayRoad, leftMat: this.blendMats.snowToCanyonCliff, rightMat: this.blendMats.snowToCanyonValley,
        tileR: tileMix(6.5, 9.5, blend1), tileL: tileMix(11.0, 12.0, blend1), tileRt: tileMix(11.0, 12.0, blend1), blend: blend1 },
      { i0: iS1 + h1,     i1: iT0,          roadMat: this.mats.roadHighway, leftMat: this.mats.terrainCanyon,    rightMat: this.mats.terrainCanyon,     tileR: 9.5, tileL: 12.0, tileRt: 12.0 },
      { i0: iT0,          i1: iS2 - h2,     roadMat: this.mats.roadTunnel,  leftMat: this.mats.terrainCanyon,    rightMat: this.mats.terrainCanyon,     tileR: 9.5, tileL: 14.0, tileRt: 14.0 },
      { i0: iS2 - h2,     i1: iS2 + h2,     roadMat: this.blendMats.tunnelToForestRoad, leftMat: this.blendMats.canyonToForestTerrain, rightMat: this.blendMats.canyonToForestTerrain,
        tileR: tileMix(9.5, 4.5, blend2), tileL: tileMix(14.0, 8.5, blend2), tileRt: tileMix(14.0, 8.5, blend2), blend: blend2 },
      { i0: iS2 + h2,     i1: N,            roadMat: this.mats.roadForest,  leftMat: this.mats.terrainForest,    rightMat: this.mats.terrainForest,     tileR: 4.5, tileL: 8.5,  tileRt: 8.5  },
    ];

    // Dense near-seam lateral offsets (meters beyond road edge) for crisp cliffs, ditches, snowbanks & mossy banks
    const sideOffsets = [0, 0.7, 1.8, 3.4, 5.8, 9.2, 14.0, 21.0, 31.0, 45.0, 64.0, 88.0, 118.0];
    const roadSteps = 6; // 7 vertices across road width (supports carved Zone 4 trough!)

    for (const seg of ranges) {
      const tileR = seg.tileR, tileL = seg.tileL, tileRt = seg.tileRt;

      // 1) ROAD RIBBON
      this._buildStripMesh(
        seg.i0, seg.i1,
        (sample) => {
          const pts = [];
          for (let j = 0; j <= roadSteps; j++) {
            const frac = j / roadSteps; // 0 (left edge) -> 1 (right edge)
            const u = -sample.halfW + frac * (2 * sample.halfW);
            pts.push({ pos: this.track.getWorldPoint(sample, u), uFrac: frac });
          }
          return pts;
        },
        seg.roadMat,
        { mode: 'road', tileS: tileR, blend: seg.blend, castShadow: false }
      );

      // 2) LEFT TERRAIN (u from -halfW - 118m to -halfW -> ordered LEFT to RIGHT for upward winding!)
      this._buildStripMesh(
        seg.i0, seg.i1,
        (sample) => {
          const pts = [];
          for (let k = sideOffsets.length - 1; k >= 0; k--) {
            const u = -(sample.halfW + sideOffsets[k]);
            pts.push({ pos: this.track.getWorldPoint(sample, u) });
          }
          return pts;
        },
        seg.leftMat,
        { mode: 'terrain', tileS: tileL, tileLat: tileL, blend: seg.blend, castShadow: true }
      );

      // 3) RIGHT TERRAIN (u from +halfW to +halfW + 118m -> ordered LEFT to RIGHT for upward winding!)
      this._buildStripMesh(
        seg.i0, seg.i1,
        (sample) => {
          const pts = [];
          for (let k = 0; k < sideOffsets.length; k++) {
            const u = sample.halfW + sideOffsets[k];
            pts.push({ pos: this.track.getWorldPoint(sample, u) });
          }
          return pts;
        },
        seg.rightMat,
        { mode: 'terrain', tileS: tileRt, tileLat: tileRt, blend: seg.blend, castShadow: true }
      );
    }
  }

  _buildStripMesh(i0, i1, getRowFn, material, uvCfg) {
    const rows = i1 - i0 + 1;
    const firstRow = getRowFn(this.track.samples[i0]);
    const cols = firstRow.length;

    const positions = new Float32Array(rows * cols * 3);
    const uvs = new Float32Array(rows * cols * 2);
    const blend = uvCfg.blend ? new Float32Array(rows * cols) : null;
    const indices = [];

    for (let r = 0; r < rows; r++) {
      const sample = this.track.samples[i0 + r];
      const rowPts = r === 0 ? firstRow : getRowFn(sample);

      // True 3D lateral arc-length distance for zero UV stretching on steep granite cliffs!
      let cumLat = 0;
      for (let c = 0; c < cols; c++) {
        const p = rowPts[c].pos;
        if (c > 0) cumLat += p.distanceTo(rowPts[c - 1].pos);

        const vi = r * cols + c;
        positions[vi * 3]     = p.x;
        positions[vi * 3 + 1] = p.y;
        positions[vi * 3 + 2] = p.z;

        const tileS = typeof uvCfg.tileS === 'function' ? uvCfg.tileS(sample) : uvCfg.tileS;
        if (uvCfg.mode === 'road') {
          uvs[vi * 2]     = rowPts[c].uFrac;
          uvs[vi * 2 + 1] = sample.s / tileS;
        } else {
          const tileLat = typeof uvCfg.tileLat === 'function' ? uvCfg.tileLat(sample) : uvCfg.tileLat;
          uvs[vi * 2]     = cumLat / tileLat;
          uvs[vi * 2 + 1] = sample.s / tileS;
        }
        if (blend) {
          // Lateral wobble so the snow line / mud line is not a ruler-straight stripe
          const latWob = (rowPts[c].uFrac !== undefined ? (rowPts[c].uFrac - 0.5) * 2 : (c / (cols - 1) - 0.5) * 2);
          blend[vi] = THREE.MathUtils.clamp(uvCfg.blend(sample) + latWob * 0.07, 0, 1);
        }
      }
    }

    // Verified UPWARD-facing triangle winding: a=(r,c), b=(r,c+1) [+R], c=(r+1,c) [+T] => (b-a)x(c-a) = R x T = +Up
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = r * cols + c;
        const b = a + 1;
        const d = a + cols;
        const e = d + 1;
        indices.push(a, b, d, b, e, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    if (blend) geo.setAttribute('aBlend', new THREE.BufferAttribute(blend, 1));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = true;
    mesh.castShadow = !!uvCfg.castShadow;
    this.scene.add(mesh);
    return mesh;
  }

  /**
   * ZONE 3: Arched Concrete Mountain Tunnel (t = 0.50 -> 0.68)
   * Watertight inward-facing arch + concrete ribs + entrance/exit headwalls + pooled warm PointLights + glowing exit portal!
   */
  _buildTunnelStructure() {
    const N = this.track.sampleCount;
    const i0 = Math.floor(N * 0.498);
    const i1 = Math.floor(N * 0.682);
    const rows = i1 - i0 + 1;
    const archSegs = 16; // 17 vertices around semicircular arch
    const cols = archSegs + 1;
    const radiusX = 5.45; // wider than 4.7m road half-width so curbs nest cleanly inside
    const radiusY = 6.2;

    const positions = new Float32Array(rows * cols * 3);
    const uvs = new Float32Array(rows * cols * 2);
    const indices = [];

    for (let r = 0; r < rows; r++) {
      const sample = this.track.samples[i0 + r];
      let cumArc = 0;
      let prev = null;

      for (let c = 0; c < cols; c++) {
        // theta: 0 (right base) -> PI (left base) so (b-a)x(c-a) faces INWARD!
        const theta = (c / archSegs) * Math.PI;
        const localX = Math.cos(theta) * radiusX;
        const localY = Math.sin(theta) * radiusY - 0.35; // buried slightly below road edge for zero gaps
        const p = sample.pos.clone()
          .addScaledVector(sample.right, localX)
          .add(new THREE.Vector3(0, localY, 0));

        if (prev) cumArc += p.distanceTo(prev);
        prev = p;

        const vi = r * cols + c;
        positions[vi * 3]     = p.x;
        positions[vi * 3 + 1] = p.y;
        positions[vi * 3 + 2] = p.z;
        uvs[vi * 2]           = cumArc / 5.5;
        uvs[vi * 2 + 1]       = sample.s / 6.0;
      }
    }

    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = r * cols + c;
        const b = a + 1;
        const d = a + cols;
        const e = d + 1;
        indices.push(a, b, d, b, e, d);
      }
    }

    const archGeo = new THREE.BufferGeometry();
    archGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    archGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    archGeo.setIndex(indices);
    archGeo.computeVertexNormals();

    const archMesh = new THREE.Mesh(archGeo, this.mats.tunnelWall);
    this.scene.add(archMesh);

    // Concrete Entrance & Exit Portal Headwalls (embedded solidly into mountain walls!)
    const buildPortal = (idx, isExit) => {
      const s = this.track.samples[idx];
      const grp = new THREE.Group();
      grp.position.copy(s.pos);
      const lookTarget = s.pos.clone().add(s.tangent);
      grp.lookAt(lookTarget);

      // Massive concrete facade with semicircular cutout made via ShapeGeometry + extrude
      const shape = new THREE.Shape();
      shape.moveTo(-22, -4);
      shape.lineTo(22, -4);
      shape.lineTo(22, 16);
      shape.lineTo(-22, 16);
      shape.closePath();

      const hole = new THREE.Path();
      hole.absellipse(0, -0.2, 5.2, 5.9, 0, Math.PI, false, 0);
      hole.lineTo(-5.2, -4);
      hole.lineTo(5.2, -4);
      hole.closePath();
      shape.holes.push(hole);

      const portalGeo = new THREE.ExtrudeGeometry(shape, { depth: 3.4, bevelEnabled: false });
      portalGeo.translate(0, 0, -1.7);
      const portalMesh = new THREE.Mesh(portalGeo, this.mats.tunnelPortal);
      grp.add(portalMesh);

      // Rock cap hillside mound resting over the portal so tunnel enters a real mountain!
      const capGeo = new THREE.DodecahedronGeometry(18, 2);
      capGeo.scale(1.8, 0.72, 1.3);
      const capMat = isExit ? this.mats.terrainForest : this.mats.terrainCanyon;
      const capMesh = new THREE.Mesh(capGeo, capMat);
      capMesh.position.set(0, 17.5, isExit ? -5.0 : 5.0);
      grp.add(capMesh);

      // Tunnel Entrance: bold yellow-black diagonal hazard chevron strips + overhead green lane status gantry!
      if (!isExit) {
        const hzCv = document.createElement('canvas');
        hzCv.width = 64; hzCv.height = 256;
        const hg = hzCv.getContext('2d');
        hg.fillStyle = '#f2b808';
        hg.fillRect(0, 0, 64, 256);
        hg.fillStyle = '#141618';
        for (let y = -64; y < 320; y += 44) {
          hg.beginPath();
          hg.moveTo(0, y); hg.lineTo(64, y + 32); hg.lineTo(64, y + 54); hg.lineTo(0, y + 22);
          hg.closePath(); hg.fill();
        }
        const hzTex = new THREE.CanvasTexture(hzCv);
        hzTex.colorSpace = THREE.SRGBColorSpace;
        const hzMat = new THREE.MeshStandardMaterial({ map: hzTex, emissiveMap: hzTex, emissive: 0x443200, emissiveIntensity: 0.35, roughness: 0.45 });
        const hzGeo = new THREE.BoxGeometry(0.56, 3.6, 0.12);
        for (const sx of [-1, 1]) {
          const strip = new THREE.Mesh(hzGeo, hzMat);
          strip.position.set(sx * 5.65, 1.85, -1.78);
          grp.add(strip);
        }

        // Overhead glowing green lane-open indicator sign (||||||) above tunnel arch
        const lgCv = document.createElement('canvas');
        lgCv.width = 256; lgCv.height = 64;
        const lg = lgCv.getContext('2d');
        lg.fillStyle = '#14191f';
        lg.fillRect(0, 0, 256, 64);
        lg.strokeStyle = '#38444f';
        lg.lineWidth = 4;
        lg.strokeRect(3, 3, 250, 58);
        lg.fillStyle = '#36f598';
        for (let bx = 28; bx <= 212; bx += 34) {
          lg.fillRect(bx, 16, 16, 32);
        }
        const lgTex = new THREE.CanvasTexture(lgCv);
        lgTex.colorSpace = THREE.SRGBColorSpace;
        const lgMat = new THREE.MeshStandardMaterial({
          map: lgTex, emissiveMap: lgTex, emissive: new THREE.Color(0x2ef090), emissiveIntensity: 1.35, roughness: 0.25,
        });
        const laneBox = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.78, 0.28), lgMat);
        laneBox.position.set(0, 6.75, -1.82);
        grp.add(laneBox);
      }

      // Subtle glowing daylight exit plane right at the tunnel mouth (visible from deep inside tunnel!)
      if (isExit) {
        const exitShape = new THREE.Shape();
        exitShape.absellipse(0, -0.2, 5.05, 5.75, 0, Math.PI, false, 0);
        exitShape.closePath();
        const glowGeo = new THREE.ShapeGeometry(exitShape);
        const glowMat = new THREE.MeshBasicMaterial({
          color: 0xf4faff,
          transparent: true,
          opacity: 0.88,
          side: THREE.DoubleSide,
          fog: false,
          toneMapped: false,
          depthWrite: false,
        });
        this.exitGlowMesh = new THREE.Mesh(glowGeo, glowMat);
        this.exitGlowMesh.position.set(0, 0, 1.8);
        grp.add(this.exitGlowMesh);
      }

      this.scene.add(grp);
    };

    buildPortal(i0, false);
    buildPortal(i1, true);

    // Overhead Sodium Lamp Fixtures every ~28m along tunnel apex + 5 pooled PointLights!
    const lampHousingGeo = new THREE.BoxGeometry(0.55, 0.16, 1.5);
    const lampLensGeo    = new THREE.BoxGeometry(0.42, 0.08, 1.32);
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x222428, roughness: 0.7, metalness: 0.6 });
    const lensMat    = new THREE.MeshStandardMaterial({
      color: 0xffd7a0,
      emissive: new THREE.Color(0xff9e38),
      emissiveIntensity: 2.3, // just past the 1.08 bloom threshold: soft sodium halo, no blowout
      roughness: 0.25,
    });

    const stepS = 28;
    const sStart = this.track.samples[i0 + 4].s;
    const sEnd   = this.track.samples[i1 - 4].s;
    const lampPositions = [];

    for (let s = sStart; s <= sEnd; s += stepS) {
      const sample = this.track.sampleAtS(s);
      const pos = sample.pos.clone().add(new THREE.Vector3(0, radiusY - 0.65, 0));
      lampPositions.push({ s, pos, tangent: sample.tangent.clone() });
    }

    const housingInst = new THREE.InstancedMesh(lampHousingGeo, housingMat, lampPositions.length);
    const lensInst    = new THREE.InstancedMesh(lampLensGeo, lensMat, lampPositions.length);
    const dummy = new THREE.Object3D();

    lampPositions.forEach((lp, idx) => {
      dummy.position.copy(lp.pos);
      dummy.lookAt(lp.pos.clone().add(lp.tangent));
      dummy.updateMatrix();
      housingInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.y -= 0.08;
      dummy.updateMatrix();
      lensInst.setMatrixAt(idx, dummy.matrix);
    });
    housingInst.instanceMatrix.needsUpdate = true;
    lensInst.instanceMatrix.needsUpdate = true;
    this.scene.add(housingInst, lensInst);
    this.tunnelLamps = lampPositions;

    // 5 pooled PointLights that track the nearest 5 lamps to the rider (smooth 60 FPS & crisp pools!)
    for (let k = 0; k < 5; k++) {
      const pl = new THREE.PointLight(0xff9b38, 0, 40, 1.7);
      this.scene.add(pl);
      this.tunnelPointLights.push(pl);
    }

    // Tunnel Rib Arches (visual concrete structural rings every 18m)
    const ribMatrices = [];
    const ribGeo = new THREE.TorusGeometry(5.32, 0.22, 6, 18, Math.PI);
    for (let s = sStart; s <= sEnd; s += 18) {
      const sample = this.track.sampleAtS(s);
      dummy.position.copy(sample.pos).add(new THREE.Vector3(0, 0.2, 0));
      dummy.lookAt(dummy.position.clone().add(sample.tangent));
      dummy.updateMatrix();
      ribMatrices.push(dummy.matrix.clone());
    }
    const ribInst = new THREE.InstancedMesh(ribGeo, this.mats.tunnelPortal, ribMatrices.length);
    ribMatrices.forEach((m, i) => ribInst.setMatrixAt(i, m));
    ribInst.instanceMatrix.needsUpdate = true;
    this.scene.add(ribInst);

    // Reflective shoulder delineator bollards every 22 m (white left, amber right) for tunnel speed cues
    const delPostGeo = new THREE.BoxGeometry(0.11, 0.86, 0.09);
    const delTabGeo  = new THREE.BoxGeometry(0.08, 0.22, 0.03);
    const delPostMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.72, metalness: 0.35 });
    const delAmberMat = new THREE.MeshStandardMaterial({ color: 0xffaa33, emissive: 0xff8c1a, emissiveIntensity: 0.75, roughness: 0.25 });
    const delWhiteMat = new THREE.MeshStandardMaterial({ color: 0xeef3f8, emissive: 0xd0dce8, emissiveIntensity: 0.55, roughness: 0.25 });
    const pMats = [], aMats = [], wMats = [];
    for (let s = sStart; s <= sEnd; s += 22) {
      const sample = this.track.sampleAtS(s);
      for (const side of [-1, 1]) {
        const bp = this.track.getWorldPoint(sample, side * (sample.halfW + 0.26));
        dummy.position.set(bp.x, bp.y + 0.40, bp.z);
        dummy.lookAt(dummy.position.clone().sub(sample.tangent));
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        pMats.push(dummy.matrix.clone());
        dummy.position.set(bp.x, bp.y + 0.68, bp.z);
        dummy.position.addScaledVector(sample.tangent, -0.055);
        dummy.updateMatrix();
        (side > 0 ? aMats : wMats).push(dummy.matrix.clone());
      }
    }
    if (pMats.length) {
      const dpInst = new THREE.InstancedMesh(delPostGeo, delPostMat, pMats.length);
      pMats.forEach((m, i) => dpInst.setMatrixAt(i, m));
      dpInst.instanceMatrix.needsUpdate = true;
      const daInst = new THREE.InstancedMesh(delTabGeo, delAmberMat, aMats.length);
      aMats.forEach((m, i) => daInst.setMatrixAt(i, m));
      daInst.instanceMatrix.needsUpdate = true;
      const dwInst = new THREE.InstancedMesh(delTabGeo, delWhiteMat, wMats.length);
      wMats.forEach((m, i) => dwInst.setMatrixAt(i, m));
      dwInst.instanceMatrix.needsUpdate = true;
      this.scene.add(dpInst, daInst, dwInst);
    }

    // Raised concrete tunnel side kerbs/walkways framing the damp asphalt (civil-engineering detail)
    for (const side of [-1, 1]) {
      const kPos = [], kUvs = [], kIdx = [];
      const kProf = [
        { du:  0.04, dy: -0.06 },
        { du:  0.10, dy:  0.24 },
        { du:  0.72, dy:  0.26 },
        { du:  0.80, dy: -0.12 },
      ];
      const kCols = kProf.length;
      for (let r = 0; r < rows; r++) {
        const s = this.track.samples[i0 + r];
        const edgePt = this.track.getWorldPoint(s, side * s.halfW);
        for (let c = 0; c < kCols; c++) {
          const pt = edgePt.clone()
            .addScaledVector(s.right, side * kProf[c].du)
            .add(new THREE.Vector3(0, kProf[c].dy, 0));
          kPos.push(pt.x, pt.y, pt.z);
          kUvs.push(c / (kCols - 1), s.s / 5.0);
        }
      }
      for (let r = 0; r < rows - 1; r++) {
        for (let c = 0; c < kCols - 1; c++) {
          const a = r * kCols + c, b = a + 1, d = a + kCols, e = d + 1;
          if (side > 0) kIdx.push(a, b, d, b, e, d);
          else kIdx.push(a, d, b, b, d, e);
        }
      }
      const kerbGeo = new THREE.BufferGeometry();
      kerbGeo.setAttribute('position', new THREE.Float32BufferAttribute(kPos, 3));
      kerbGeo.setAttribute('uv', new THREE.Float32BufferAttribute(kUvs, 2));
      kerbGeo.setIndex(kIdx);
      kerbGeo.computeVertexNormals();
      const kerbMesh = new THREE.Mesh(kerbGeo, this.mats.tunnelPortal);
      kerbMesh.receiveShadow = true;
      this.scene.add(kerbMesh);
    }

    // Soft volumetric additive sodium haze halos directly beneath each overhead fixture
    const haloTex = makeLampHaloTexture(128);
    const haloGeo = new THREE.PlaneGeometry(5.6, 3.8);
    const haloMat = new THREE.MeshBasicMaterial({
      map: haloTex,
      color: 0xffa642,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const haloInst = new THREE.InstancedMesh(haloGeo, haloMat, lampPositions.length);
    lampPositions.forEach((lp, idx) => {
      dummy.position.set(lp.pos.x, lp.pos.y - 1.15, lp.pos.z);
      dummy.lookAt(dummy.position.clone().sub(lp.tangent));
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      haloInst.setMatrixAt(idx, dummy.matrix);
    });
    haloInst.instanceMatrix.needsUpdate = true;
    haloInst.renderOrder = 3;
    this.scene.add(haloInst);
  }

  /**
   * ZONE 2: Weathered Metal W-Beam Guardrail & Yellow-Black Corner Chevron Signs along Right Drop-Off
   */
  _buildGuardrailAndChevrons() {
    const N = this.track.sampleCount;
    const i0 = Math.floor(N * 0.255);
    const i1 = Math.floor(N * 0.494);

    // Continuous extruded metal rail beam along u = +halfW + 0.55m
    const railPos = [];
    const railUvs = [];
    const railIdx = [];
    const profile = [
      { du: 0.00, dy: 0.52 },
      { du: 0.10, dy: 0.58 },
      { du: 0.04, dy: 0.70 },
      { du: 0.10, dy: 0.82 },
      { du: 0.00, dy: 0.88 },
    ];
    const rows = i1 - i0 + 1;
    const cols = profile.length;

    for (let r = 0; r < rows; r++) {
      const s = this.track.samples[i0 + r];
      const basePt = this.track.getWorldPoint(s, s.halfW + 0.55);
      for (let c = 0; c < cols; c++) {
        const pt = basePt.clone()
          .addScaledVector(s.right, profile[c].du)
          .add(new THREE.Vector3(0, profile[c].dy, 0));
        railPos.push(pt.x, pt.y, pt.z);
        railUvs.push(s.s / 18.0, c / (cols - 1));
      }
    }
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = r * cols + c;
        const b = a + 1;
        const d = a + cols;
        const e = d + 1;
        railIdx.push(a, d, b, b, d, e);
      }
    }
    const railGeo = new THREE.BufferGeometry();
    railGeo.setAttribute('position', new THREE.Float32BufferAttribute(railPos, 3));
    railGeo.setAttribute('uv', new THREE.Float32BufferAttribute(railUvs, 2));
    railGeo.setIndex(railIdx);
    railGeo.computeVertexNormals();
    const railMesh = new THREE.Mesh(railGeo, this.mats.guardrail);
    this.mats.guardrail.side = THREE.DoubleSide;
    railMesh.castShadow = true;
    railMesh.receiveShadow = true;
    this.scene.add(railMesh);

    // Guardrail support posts every 6m
    const postGeo = new THREE.BoxGeometry(0.11, 1.05, 0.11);
    const postMats = [];
    const dummy = new THREE.Object3D();
    for (let i = i0; i <= i1; i += 2) {
      const s = this.track.samples[i];
      const p = this.track.getWorldPoint(s, s.halfW + 0.65);
      dummy.position.set(p.x, p.y + 0.35, p.z);
      dummy.lookAt(dummy.position.clone().add(s.tangent));
      dummy.updateMatrix();
      postMats.push(dummy.matrix.clone());
    }
    const postInst = new THREE.InstancedMesh(postGeo, this.mats.guardrailPost, postMats.length);
    postMats.forEach((m, idx) => postInst.setMatrixAt(idx, m));
    postInst.instanceMatrix.needsUpdate = true;
    postInst.castShadow = true;
    this.scene.add(postInst);

    // Amber guardrail reflector buttons every 18 m along the W-beam valley face
    const reflGeo = new THREE.BoxGeometry(0.08, 0.08, 0.04);
    const reflMat = new THREE.MeshStandardMaterial({ color: 0xffb336, emissive: 0xff941a, emissiveIntensity: 0.45, roughness: 0.25 });
    const reflMats = [];
    for (let i = i0; i <= i1; i += 6) {
      const s = this.track.samples[i];
      const rp = this.track.getWorldPoint(s, s.halfW + 0.56);
      dummy.position.set(rp.x, rp.y + 0.70, rp.z);
      dummy.lookAt(dummy.position.clone().sub(s.tangent));
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      reflMats.push(dummy.matrix.clone());
    }
    if (reflMats.length) {
      const reflInst = new THREE.InstancedMesh(reflGeo, reflMat, reflMats.length);
      reflMats.forEach((m, i) => reflInst.setMatrixAt(i, m));
      reflInst.instanceMatrix.needsUpdate = true;
      this.scene.add(reflInst);
    }

    // Yellow-black Corner Chevron Signs on canyon bends (with 3D aluminum backing plate!)
    const signBoardGeo = new THREE.PlaneGeometry(0.95, 1.18);
    const signBackGeo  = new THREE.BoxGeometry(0.94, 1.17, 0.04);
    const signPostGeo  = new THREE.CylinderGeometry(0.042, 0.046, 2.25, 8);
    const chevrons = [];
    for (let i = i0 + 8; i <= i1 - 8; i += 9) {
      const s = this.track.samples[i];
      if (Math.abs(s.curvature) > 0.0022) {
        chevrons.push(s);
      }
    }
    const boardInst = new THREE.InstancedMesh(signBoardGeo, this.mats.chevron, chevrons.length);
    const backInst  = new THREE.InstancedMesh(signBackGeo, this.mats.chevronBack, chevrons.length);
    const sPostInst = new THREE.InstancedMesh(signPostGeo, this.mats.guardrailPost, chevrons.length);

    chevrons.forEach((s, idx) => {
      const p = this.track.getWorldPoint(s, s.halfW + 1.05);
      dummy.position.set(p.x, p.y + 1.85, p.z);
      dummy.lookAt(dummy.position.clone().sub(s.tangent));
      dummy.scale.set(s.curvature > 0 ? -1 : 1, 1, 1);
      dummy.updateMatrix();
      boardInst.setMatrixAt(idx, dummy.matrix);

      dummy.scale.set(1, 1, 1);
      dummy.position.set(p.x, p.y + 1.85, p.z);
      dummy.position.addScaledVector(s.tangent, 0.022);
      dummy.updateMatrix();
      backInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, p.y + 0.85, p.z);
      dummy.position.addScaledVector(s.tangent, 0.055);
      dummy.updateMatrix();
      sPostInst.setMatrixAt(idx, dummy.matrix);
    });
    boardInst.instanceMatrix.needsUpdate = true;
    backInst.instanceMatrix.needsUpdate = true;
    sPostInst.instanceMatrix.needsUpdate = true;
    boardInst.castShadow = true;
    backInst.castShadow = true;
    sPostInst.castShadow = true;
    this.scene.add(boardInst, backInst, sPostInst);

    // Zone 1: Alpine snow-trail fiberglass marker poles (white shaft + orange top tip) every ~48 m
    const poleGeo = new THREE.CylinderGeometry(0.032, 0.038, 2.35, 6);
    const tipGeo  = new THREE.CylinderGeometry(0.035, 0.035, 0.48, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xe6ecf2, roughness: 0.55, metalness: 0.08 });
    const tipMat  = new THREE.MeshStandardMaterial({ color: 0xff5a18, emissive: 0xcc3800, emissiveIntensity: 0.18, roughness: 0.42 });
    const poleMats = [], tipMats = [];
    const tipLocal = new THREE.Vector3();
    for (let i = 10; i < Math.floor(N * 0.242); i += 16) {
      const s = this.track.samples[i];
      const p = this.track.getWorldPoint(s, s.halfW + 0.98);
      dummy.position.set(p.x, p.y + 1.05, p.z);
      dummy.rotation.set(0.04, 0, -0.05);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleMats.push(dummy.matrix.clone());
      // Exact local +Y tip transform so fluorescent orange cap sits 100% flush with tilted shaft
      tipLocal.set(0, 0.96, 0).applyEuler(dummy.rotation);
      dummy.position.set(p.x + tipLocal.x, p.y + 1.05 + tipLocal.y, p.z + tipLocal.z);
      dummy.updateMatrix();
      tipMats.push(dummy.matrix.clone());
    }
    if (poleMats.length) {
      const pmInst = new THREE.InstancedMesh(poleGeo, poleMat, poleMats.length);
      poleMats.forEach((m, i) => pmInst.setMatrixAt(i, m));
      pmInst.instanceMatrix.needsUpdate = true;
      pmInst.castShadow = true;
      const tmInst = new THREE.InstancedMesh(tipGeo, tipMat, tipMats.length);
      tipMats.forEach((m, i) => tmInst.setMatrixAt(i, m));
      tmInst.instanceMatrix.needsUpdate = true;
      tmInst.castShadow = true;
      this.scene.add(pmInst, tmInst);
    }
  }

  /**
   * Snow Kickers (Zone 1), Wooden Timber Kicker Ramps (Zone 4) & Valley Finish Arch (100%)
   */
  _buildKickersAndFinishArch() {
    // Orange lip stripe material: readable from 40 m back at 100 km/h, in any biome
    const lipMat = new THREE.MeshStandardMaterial({
      color: 0xff7b29, emissive: 0xff5a00, emissiveIntensity: 0.6,
      roughness: 0.55, metalness: 0.0, side: THREE.DoubleSide,
    });

    for (const k of this.track.kickers) {
      const ks = k.t * this.track.totalLength;
      const segs = 14;
      // Four columns across the ramp: the outer edges land exactly ON the trail
      // (lateral mask 0) and the inner two carry the full ramp, mirroring the
      // physics lateral mask in track.getKickerBump(). Mesh == physics.
      const cols = [-KICKER_EDGE_W, -KICKER_HALF_W, KICKER_HALF_W, KICKER_EDGE_W];
      const masks = cols.map((u) => 1.0 - smoothstep(KICKER_HALF_W, KICKER_EDGE_W, Math.abs(u)));
      const nCols = cols.length;
      const pos = [];
      const uvs = [];
      const idx = [];

      for (let r = 0; r <= segs; r++) {
        const frac = r / segs;
        const s = ks + frac * k.len;
        const sample = this.track.sampleAtS(s);
        const hBase = kickerProfile(k, frac);
        for (let c = 0; c < nCols; c++) {
          const mask = masks[c];
          const p = this.track.getWorldPoint(sample, cols[c]);
          p.y += hBase * mask + (mask > 0 ? 0.03 : 0.005);
          pos.push(p.x, p.y, p.z);
          uvs.push(c / (nCols - 1), frac * 3);
        }
      }
      for (let r = 0; r < segs; r++) {
        for (let c = 0; c < nCols - 1; c++) {
          const a = r * nCols + c, b = a + 1, d = a + nCols, e = d + 1;
          idx.push(a, b, d, b, e, d);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const mat = k.style === 'snow' ? this.mats.roadSnow : this.mats.wood;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);

      // Lip stripe across the take-off edge
      const lipStart = (k.lip ?? 0.88) - 0.10;
      const lipPos = [];
      const lipIdx = [];
      for (let r = 0; r <= 1; r++) {
        const frac = lipStart + (1.0 - lipStart) * r;
        const s = ks + frac * k.len;
        const sample = this.track.sampleAtS(s);
        const hBase = kickerProfile(k, frac);
        for (let c = 0; c < nCols; c++) {
          const mask = masks[c];
          const p = this.track.getWorldPoint(sample, cols[c]);
          p.y += hBase * mask + (mask > 0 ? 0.06 : 0.02);
          lipPos.push(p.x, p.y, p.z);
        }
      }
      for (let c = 0; c < nCols - 1; c++) {
        lipIdx.push(c, c + 1, c + nCols, c + 1, c + nCols + 1, c + nCols);
      }
      const lipGeo = new THREE.BufferGeometry();
      lipGeo.setAttribute('position', new THREE.Float32BufferAttribute(lipPos, 3));
      lipGeo.setIndex(lipIdx);
      lipGeo.computeVertexNormals();
      const lip = new THREE.Mesh(lipGeo, lipMat);
      lip.renderOrder = 1;
      this.scene.add(lip);

      // Timber side skirt stringers grounding wooden ramps solidly onto the trail
      if (k.style === 'wood') {
        for (const side of [-1, 1]) {
          const sp = [], suvs = [], si = [];
          const su = side * (KICKER_HALF_W - 0.02);
          for (let r = 0; r <= segs; r++) {
            const frac = r / segs;
            const sample = this.track.sampleAtS(ks + frac * k.len);
            const hTop = kickerProfile(k, frac) + 0.03;
            const pBot = this.track.getWorldPoint(sample, su);
            const pTop = pBot.clone();
            pTop.y += hTop;
            pBot.y -= 0.14;
            sp.push(pBot.x, pBot.y, pBot.z, pTop.x, pTop.y, pTop.z);
            suvs.push(frac * 3.0, 0.0, frac * 3.0, Math.max(0.25, hTop * 0.65));
            if (r < segs) {
              const a = r * 2, b = a + 1, c = a + 2, d = a + 3;
              if (side > 0) si.push(a, c, b, b, c, d);
              else si.push(a, b, c, b, d, c);
            }
          }
          const sGeo = new THREE.BufferGeometry();
          sGeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
          sGeo.setAttribute('uv', new THREE.Float32BufferAttribute(suvs, 2));
          sGeo.setIndex(si);
          sGeo.computeVertexNormals();
          const sMesh = new THREE.Mesh(sGeo, this.mats.wood);
          sMesh.castShadow = true;
          sMesh.receiveShadow = true;
          this.scene.add(sMesh);
        }
      }
    }

    // Valley Finish Arch at t = 0.992
    const finS = this.track.sampleAtS(this.track.totalLength * 0.992);
    const archGrp = new THREE.Group();
    archGrp.position.copy(finS.pos);
    archGrp.lookAt(finS.pos.clone().add(finS.tangent));

    const pillarGeo = new THREE.BoxGeometry(0.55, 6.2, 0.55);
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1d232b, roughness: 0.65, metalness: 0.35 });
    const pL = new THREE.Mesh(pillarGeo, pillarMat);
    pL.position.set(-3.4, 3.0, 0);
    const pR = new THREE.Mesh(pillarGeo, pillarMat);
    pR.position.set(3.4, 3.0, 0);

    // Crisp Finish Banner Canvas Texture
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 192;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#141920';
    ctx.fillRect(0, 0, 1024, 192);
    ctx.fillStyle = '#ff7b29';
    ctx.fillRect(0, 0, 1024, 16);
    ctx.fillRect(0, 176, 1024, 16);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 66px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('APEX DESCENT  ·  FINISH', 512, 98);
    const bTex = new THREE.CanvasTexture(c);
    bTex.colorSpace = THREE.SRGBColorSpace;

    const beamGeo = new THREE.BoxGeometry(7.6, 1.35, 0.6);
    const beamMat = new THREE.MeshStandardMaterial({ map: bTex, roughness: 0.5 });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(0, 5.8, 0);
    // Grounded concrete footing blocks & steel diagonal corner gussets
    const footGeo = new THREE.BoxGeometry(1.05, 0.75, 1.05);
    const fL = new THREE.Mesh(footGeo, this.mats.tunnelPortal);
    fL.position.set(-3.4, 0.25, 0);
    const fR = new THREE.Mesh(footGeo, this.mats.tunnelPortal);
    fR.position.set(3.4, 0.25, 0);
    const braceGeo = new THREE.BoxGeometry(0.18, 1.55, 0.18);
    const bL = new THREE.Mesh(braceGeo, pillarMat);
    bL.position.set(-2.78, 4.92, 0);
    bL.rotation.z = -Math.PI / 4;
    const bR = new THREE.Mesh(braceGeo, pillarMat);
    bR.position.set(2.78, 4.92, 0);
    bR.rotation.z = Math.PI / 4;
    pL.castShadow = pR.castShadow = beam.castShadow = fL.castShadow = fR.castShadow = bL.castShadow = bR.castShadow = true;
    fL.receiveShadow = fR.receiveShadow = true;
    // Illuminated vertical race-timing light strips & overhead floodlight pods (crisp finish landmark!)
    const neonStripMat = new THREE.MeshStandardMaterial({
      color: 0xff5a9c, emissive: new THREE.Color(0xff3c84), emissiveIntensity: 2.2, roughness: 0.2,
    });
    const floodMat = new THREE.MeshStandardMaterial({
      color: 0xfff0d4, emissive: new THREE.Color(0xffd28a), emissiveIntensity: 2.4, roughness: 0.2,
    });
    const nGeo = new THREE.BoxGeometry(0.14, 4.4, 0.14);
    const nL = new THREE.Mesh(nGeo, neonStripMat);
    nL.position.set(-3.06, 2.8, -0.26);
    const nR = new THREE.Mesh(nGeo, neonStripMat);
    nR.position.set(3.06, 2.8, -0.26);
    const flGeo = new THREE.BoxGeometry(0.75, 0.24, 0.36);
    const flL = new THREE.Mesh(flGeo, floodMat);
    flL.position.set(-2.3, 6.62, -0.18);
    const flR = new THREE.Mesh(flGeo, floodMat);
    flR.position.set(2.3, 6.62, -0.18);
    archGrp.add(pL, pR, beam, fL, fR, bL, bR, nL, nR, flL, flR);
    archGrp.updateMatrixWorld(true);
    this.finishLightPos = new THREE.Vector3(0, 5.4, -1.6).applyMatrix4(archGrp.matrixWorld);
    this.scene.add(archGrp);
  }

  /**
   * 3D Angular Boulders along Cliff Seams (eliminates artificial road-to-cliff straight edge!)
   * + Mossy Fallen Forest Logs in Zone 4
   */
  _buildBouldersAndLogs() {
    const boulderGeo = createBoulderGeometry(1.0, 1);
    const dummy = new THREE.Object3D();

    const snowMats = [];
    const canyonMats = [];
    const forestMats = [];
    const mossMats = [];

    for (let i = 4; i < this.track.sampleCount - 4; i += 2) {
      const s = this.track.samples[i];
      const t = s.t;
      if (t >= 0.495 && t <= 0.685) continue; // skip inside tunnel

      const r1 = hash2(i * 1.7, 3.1);
      const r2 = hash2(i * 2.9, 9.7);

      if (t < 0.25) {
        // Glacier Peak: snow-dusted cliff boulders along left seam & occasional snowbank rock on right
        if (r1 > 0.35) {
          const u = -(s.halfW + 0.6 + r2 * 4.5);
          const p = this.track.getWorldPoint(s, u);
          dummy.position.set(p.x, p.y - 0.15, p.z);
          dummy.rotation.set(r1 * 3, r2 * 6, r1 * 2);
          const sc = 0.75 + r2 * 1.85;
          dummy.scale.set(sc * 1.2, sc * 0.85, sc);
          dummy.updateMatrix();
          snowMats.push(dummy.matrix.clone());
        }
        if (r2 > 0.74) {
          const u = s.halfW + 1.0 + r1 * 4.0;
          const p = this.track.getWorldPoint(s, u);
          dummy.position.set(p.x, p.y - 0.2, p.z);
          dummy.rotation.set(r2 * 3, r1 * 6, 0);
          const sc = 0.6 + r1 * 1.3;
          dummy.scale.set(sc * 1.3, sc * 0.75, sc);
          dummy.updateMatrix();
          snowMats.push(dummy.matrix.clone());
        }
        // Second, larger ledge layer part-way up the cliff wall breaks up the rock plane
        if (i % 2 === 0 && r2 > 0.40) {
          const u = -(s.halfW + 2.4 + r1 * 6.8);
          const p = this.track.getWorldPoint(s, u);
          dummy.position.set(p.x, p.y - 0.55, p.z);
          dummy.rotation.set(r2 * 2.4, r1 * 5.1, r2 * 1.7);
          const sc = 1.35 + r1 * 1.95;
          dummy.scale.set(sc * 1.35, sc * 0.8, sc);
          dummy.updateMatrix();
          snowMats.push(dummy.matrix.clone());
        }
      } else if (t < 0.50) {
        // Canyon Highway: rugged granite scree boulders tucked into the base of the left canyon wall
        if (r1 > 0.30) {
          const u = -(s.halfW + 0.9 + r2 * 5.2);
          const p = this.track.getWorldPoint(s, u);
          dummy.position.set(p.x, p.y - 0.15, p.z);
          dummy.rotation.set(r1 * 3, r2 * 6, r2 * 2);
          const sc = 0.8 + r2 * 2.1;
          dummy.scale.set(sc * 1.25, sc * 0.85, sc);
          dummy.updateMatrix();
          canyonMats.push(dummy.matrix.clone());
        }
        // Second, larger stepped ledge-boulder layer on the canyon wall
        if (i % 2 === 0 && r2 > 0.38) {
          const u = -(s.halfW + 2.6 + r1 * 7.4);
          const p = this.track.getWorldPoint(s, u);
          dummy.position.set(p.x, p.y - 0.6, p.z);
          dummy.rotation.set(r2 * 2.6, r1 * 5.3, r1 * 1.9);
          const sc = 1.5 + r1 * 2.3;
          dummy.scale.set(sc * 1.35, sc * 0.82, sc);
          dummy.updateMatrix();
          canyonMats.push(dummy.matrix.clone());
        }
      } else {
        // Zone 4 Forest: mossy rocks embedded in both left & right banks
        if (r1 > 0.52) {
          const side = r2 > 0.5 ? 1 : -1;
          const u = side * (s.halfW + 0.9 + r1 * 4.8);
          const p = this.track.getWorldPoint(s, u);
          dummy.position.set(p.x, p.y - 0.15, p.z);
          dummy.rotation.set(r1 * 2, r2 * 6, r1);
          const sc = 0.55 + r2 * 1.1;
          dummy.scale.set(sc * 1.3, sc * 0.7, sc);
          dummy.updateMatrix();
          (r2 > 0.74 ? mossMats : forestMats).push(dummy.matrix.clone());
        }
      }
    }

    const addInst = (mats, material) => {
      if (!mats.length) return;
      const im = new THREE.InstancedMesh(boulderGeo, material, mats.length);
      mats.forEach((m, idx) => im.setMatrixAt(idx, m));
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = true;
      im.receiveShadow = true;
      this.scene.add(im);
    };

    addInst(snowMats, this.mats.terrainSnowCliff);
    addInst(canyonMats, this.mats.terrainCanyon);
    addInst(forestMats, this.mats.terrainForest);
    addInst(mossMats, this.mats.mossyBoulder);

    // Zone 4 Mossy Fallen Forest Logs resting along the banks
    const logGeo = new THREE.CylinderGeometry(0.32, 0.42, 6.2, 8);
    logGeo.rotateZ(Math.PI / 2);
    const logMats = [];
    for (let i = Math.floor(this.track.sampleCount * 0.695); i < this.track.sampleCount - 8; i += 5) {
      const s = this.track.samples[i];
      const r1 = hash2(i * 4.3, 1.9);
      const r2 = hash2(i * 6.1, 7.3);
      const side = r1 > 0.5 ? 1 : -1;
      const u = side * (s.halfW + 2.4 + r1 * 5.4);
      const p = this.track.getWorldPoint(s, u);
      dummy.position.set(p.x, p.y + 0.2, p.z);
      dummy.rotation.set(0.08 * side, r1 * Math.PI * 2, 0.12 * side);
      const sc = 0.85 + r1 * 0.8;
      dummy.scale.set(sc * (0.85 + r2 * 0.5), sc, sc);
      dummy.updateMatrix();
      logMats.push(dummy.matrix.clone());
      // Every third sample: a shorter mossy deadfall tucked right beside the trail edge
      if (i % 3 === 0) {
        const u2 = -side * (s.halfW + 1.25 + r2 * 1.6);
        const p2 = this.track.getWorldPoint(s, u2);
        dummy.position.set(p2.x, p2.y + 0.08, p2.z);
        dummy.rotation.set(0.05 * side, r2 * Math.PI * 2, 0.09 * side);
        dummy.scale.set(sc * 0.5, sc * 0.62, sc * 0.62);
        dummy.updateMatrix();
        logMats.push(dummy.matrix.clone());
      }
    }
    if (logMats.length) {
      const logInst = new THREE.InstancedMesh(logGeo, this.mats.wood, logMats.length);
      logMats.forEach((m, idx) => logInst.setMatrixAt(idx, m));
      logInst.instanceMatrix.needsUpdate = true;
      logInst.castShadow = true;
      logInst.receiveShadow = true;
      this.scene.add(logInst);
    }
  }

  /**
   * Layered cliff-face outcrops (cliff_rock.png) along the base of the snow cliff
   * (Zone 1) and the canyon wall (Zone 2): crossed alpha-tested rock cards sunk into
   * the slope to break up the long flat terrain planes with foreground rock detail.
   */
  _buildCliffOutcrops() {
    const rockTex = loadTex(this.loader, 'assets/tex/cliff_rock.png', { srgb: true, repeatX: 1, repeatY: 1 });
    const makeMat = (tint) => new THREE.MeshStandardMaterial({
      map: rockTex,
      color: tint,
      alphaTest: 0.45,
      transparent: false,
      depthWrite: true,
      side: THREE.FrontSide, // both windings are baked into the card geometry
      roughness: 0.95,
      metalness: 0.02,
    });
    const snowMat = makeMat(0xcfdbe6);
    const canyonMat = makeMat(0xa8a49e);

    // cliff_rock.png is 960 x 540 (tightly cropped, eroded rock sides) -> grounded scree outcrops
    const geo = createCrossedQuadGeometry(1.65, 1.0);
    const snowList = [];
    const canyonList = [];
    const dummy = new THREE.Object3D();
    const N = this.track.sampleCount;

    for (let i = 10; i < N - 8; i++) {
      const s = this.track.samples[i];
      const t = s.t;
      if (t >= 0.232 && t <= 0.258) continue;
      if (t >= 0.49 || i % 4 !== 0) continue;
      const r1 = hash2(i * 2.37, 51.7);
      const r2 = hash2(i * 5.91, 13.3);
      const r3 = hash2(i * 7.73, 29.9);
      if (r1 < 0.35) continue;

      const d = 2.6 + r2 * 4.5;                            // set back on the cliff scree, never overhanging
      const p = this.track.getWorldPoint(s, -(s.halfW + d));
      const h = (t < 0.25 ? 2.2 : 3.0) + r3 * 2.0;         // compact grounded rock shelves (no giant cards!)
      dummy.position.set(p.x, p.y - h * 0.54, p.z);        // buried deeply below slope so base never floats
      dummy.rotation.set(0, r1 * 6.28 + i * 0.37, 0);
      dummy.scale.set(h, h, h);
      dummy.updateMatrix();
      (t < 0.25 ? snowList : canyonList).push(dummy.matrix.clone());
    }

    const add = (list, mat) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((m, idx) => im.setMatrixAt(idx, m));
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = true;
      im.receiveShadow = true;
      this.scene.add(im);
      return im;
    };
    add(snowList, snowMat);
    add(canyonList, canyonMat);
  }

  /**
   * 3-Plane Crossed-Quad InstancedMesh Foliage (60 FPS, ZERO black alpha artifacts!)
   * - Snowy Spruce in Glacier Peak (exact 3:4 ratio)
   * - Alpine Spruce + Pine in Canyon Highway & dense Pacific Northwest Root Singletrack (exact 3:4 ratio)
   * - Lush Forest Ferns & Bushes tightly lining Zone 4 banks (exact 1:1 ratio)
   */
  _buildFoliage() {
    const L = this.loader;
    const makeFoliageMat = (path) => {
      const mat = new THREE.MeshStandardMaterial({
        map: loadTex(L, path, { srgb: true, repeatX: 1, repeatY: 1 }),
        alphaTest: 0.45,
        transparent: false,
        depthWrite: true,
        side: THREE.FrontSide, // cards carry both windings (see createCrossedQuadGeometry)
        roughness: 0.86,
        metalness: 0.0,
      });
      // GPU vertex wind sway + root-base contact AO + backlit foliage translucency + height/Mie fog!
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uWindTime      = this.windUniform;
        shader.uniforms.uAtmoSunDir    = this.atmoUniforms.uAtmoSunDir;
        shader.uniforms.uAtmoSunCol    = this.atmoUniforms.uAtmoSunCol;
        shader.uniforms.uAtmoRiderY    = this.atmoUniforms.uAtmoRiderY;
        shader.uniforms.uAtmoHeightFog = this.atmoUniforms.uAtmoHeightFog;

        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uWindTime;\nvarying vec3 vApexFolWPos;\nvarying float vApexFolY;')
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            vApexFolY = uv.y;
            #ifdef USE_INSTANCING
              float windH = uv.y * uv.y;
              float windPhase = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.11;
              float gust = sin(uWindTime * 1.35 + windPhase) * 0.042 + sin(uWindTime * 2.85 + windPhase * 2.1) * 0.014;
              transformed.x += gust * windH;
              transformed.z += cos(uWindTime * 1.15 + windPhase * 1.7) * 0.024 * windH;
            #endif`
          )
          .replace(
            '#include <project_vertex>',
            `#include <project_vertex>
            vec4 fW4 = vec4( transformed, 1.0 );
            #ifdef USE_INSTANCING
              fW4 = instanceMatrix * fW4;
            #endif
            vApexFolWPos = ( modelMatrix * fW4 ).xyz;`
          );

        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            varying vec3 vApexFolWPos;
            varying float vApexFolY;
            uniform vec3  uAtmoSunDir;
            uniform vec3  uAtmoSunCol;
            uniform float uAtmoRiderY;
            uniform float uAtmoHeightFog;`
          )
          .replace(
            '#include <map_fragment>',
            `#include <map_fragment>
            // Grounded root-base contact AO so trees & ferns anchor solidly into the soil/snow
            diffuseColor.rgb *= mix( 0.62, 1.0, smoothstep( 0.0, 0.18, vApexFolY ) );`
          )
          .replace(
            '#include <lights_fragment_end>',
            `#include <lights_fragment_end>
            // Subtle backlit subsurface scattering when sun filters through pine needles & ferns
            vec3 fViewW = normalize( vApexFolWPos - cameraPosition );
            float backLit = pow( max( dot( fViewW, uAtmoSunDir ), 0.0 ), 3.2 );
            float crownMask = smoothstep( 0.12, 0.85, vApexFolY );
            reflectedLight.indirectDiffuse += diffuseColor.rgb * uAtmoSunCol * ( backLit * 0.52 + 0.07 ) * crownMask * uAtmoHeightFog;`
          )
          .replace(
            '#include <fog_fragment>',
            `#ifdef USE_FOG
              #ifdef FOG_EXP2
                float hDelta = max( 0.0, uAtmoRiderY - vApexFolWPos.y );
                float vBoost = 1.0 + clamp( hDelta * 0.018, 0.0, 1.35 ) * uAtmoHeightFog;
                float rClear = 1.0 - clamp( ( vApexFolWPos.y - uAtmoRiderY - 6.0 ) * 0.008, 0.0, 0.30 ) * uAtmoHeightFog;
                float effD = fogDensity * vBoost * rClear;
                float fogFactor = 1.0 - exp( - effD * effD * vFogDepth * vFogDepth );
              #else
                float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
              #endif
              vec3 fogViewW = normalize( vApexFolWPos - cameraPosition );
              float sunMie = pow( max( dot( fogViewW, uAtmoSunDir ), 0.0 ), 5.0 );
              vec3 scatteredFog = mix( fogColor, uAtmoSunCol, sunMie * 0.42 * uAtmoHeightFog );
              gl_FragColor.rgb = mix( gl_FragColor.rgb, scatteredFog, fogFactor );
            #endif`
          );
      };
      mat.customProgramCacheKey = () => 'apex-foliage-ultra-v11';
      return mat;
    };

    const snowySpruceMat = makeFoliageMat('assets/tex/snowy_spruce_tree.png');
    const spruceMat      = makeFoliageMat('assets/tex/spruce_tree.png');
    const pineMat        = makeFoliageMat('assets/tex/pine_sprite.png');
    const fernMat        = makeFoliageMat('assets/tex/forest_ferns.png');
    const bushMat        = makeFoliageMat('assets/tex/bush_sprite.png');

    // Exact PNG aspect ratios: trees 3:4 (width = height * 0.75), ferns/bushes 1:1
    const treeGeo = createCrossedQuadGeometry(0.75, 1.0);
    const fernGeo = createCrossedQuadGeometry(1.0, 1.0);

    const snowyList = [];
    const spruceList = [];
    const pineList = [];
    const fernList = [];
    const bushList = [];

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    const pushItem = (list, x, y, z, scale, rotY, shade, seed = 0) => {
      const rW = 0.88 + hash2(seed * 3.17, x * 0.13) * 0.30;
      const tiltX = (hash2(seed * 1.91, z * 0.17) - 0.5) * 0.055;
      const tiltZ = (hash2(seed * 5.23, x * 0.11) - 0.5) * 0.055;
      const hueShift = (hash2(seed * 7.41, y * 0.19) - 0.5) * 0.09;
      dummy.position.set(x, y, z);
      dummy.rotation.set(tiltX, rotY, tiltZ);
      dummy.scale.set(scale * rW, scale, scale * rW);
      dummy.updateMatrix();
      list.push({ mat: dummy.matrix.clone(), shade, hueShift });
    };

    const N = this.track.sampleCount;

    for (let i = 3; i < N - 3; i++) {
      const s = this.track.samples[i];
      const t = s.t;
      if (t >= 0.495 && t <= 0.684) continue; // never place trees inside tunnel!

      const h1 = hash2(i * 1.37, 11.1);
      const h2 = hash2(i * 2.71, 23.7);
      const h3 = hash2(i * 4.19, 37.3);

      // --- ZONE 1: GLACIER PEAK (Lush multi-tier snow-laden alpine spruce down the valley!) ---
      if (t < 0.25) {
        // Near & mid slope snowy spruce framing the alpine drop-off
        if (h1 > 0.26) {
          const u = s.halfW + 3.4 + h2 * 22.0;
          const p = this.track.getWorldPoint(s, u);
          pushItem(snowyList, p.x, p.y - 1.2, p.z, 11 + h3 * 10, h1 * 6.28, 0.90 + h2 * 0.12, i * 1.1 + 1);
        }
        // Deeper valley timberline trees so the snow slope cascades naturally into the gorge
        if (i % 2 === 0 && h3 > 0.24) {
          const u = s.halfW + 24.0 + h1 * 38.0;
          const p = this.track.getWorldPoint(s, u);
          pushItem(snowyList, p.x, p.y - 1.8, p.z, 15 + h2 * 13, h3 * 6.28, 0.82 + h1 * 0.14, i * 2.3 + 7);
        }
        if (i % 3 === 0 && h2 > 0.44) {
          const u = -(s.halfW + 13.0 + h1 * 30.0);
          const p = this.track.getWorldPoint(s, u);
          pushItem(snowyList, p.x, p.y - 1.4, p.z, 10 + h3 * 9, h2 * 6.28, 0.88 + h1 * 0.12, i * 1.7 + 2);
        }
      }
      // --- ZONE 2: CANYON HIGHWAY (Pines on right gorge drop + high on canyon rim) ---
      else if (t < 0.495) {
        if (h1 > 0.20) {
          const u = s.halfW + 3.0 + h2 * 44.0;
          const p = this.track.getWorldPoint(s, u);
          const list = h3 > 0.45 ? spruceList : pineList;
          pushItem(list, p.x, p.y - 1.3, p.z, 14 + h3 * 13, h1 * 6.28, 0.78 + h2 * 0.22, i * 1.3 + 3);
        }
        if (i % 3 === 0 && h2 > 0.45) {
          const u = -(s.halfW + 22.0 + h1 * 38.0);
          const p = this.track.getWorldPoint(s, u);
          pushItem(spruceList, p.x, p.y - 1.6, p.z, 13 + h3 * 11, h2 * 6.28, 0.74 + h1 * 0.22, i * 2.1 + 4);
        }
      }
      // --- ZONE 4: ROOT SINGLETRACK (DENSE Pacific Northwest towering spruce & lush mossy ferns on BOTH sides!) ---
      else {
        // Near-trail towering trees on BOTH Left & Right (3 trees per sample for lush dense canopy!)
        for (let k = 0; k < 3; k++) {
          const rk1 = hash2(i * 3.1 + k * 19.3, 5.7);
          const rk2 = hash2(i * 5.3 + k * 11.7, 17.9);
          const side = (k % 2 === 0 ? -1 : 1) * (rk1 > 0.85 ? -1 : 1);
          const dist = k === 0 ? (1.8 + rk2 * 5.5) : (5.5 + rk2 * 34.0);
          const u = side * (s.halfW + dist);
          const p = this.track.getWorldPoint(s, u);
          const list = rk1 > 0.45 ? spruceList : pineList;
          const scale = k === 0 ? (18 + rk2 * 14) : (20 + rk1 * 16);
          pushItem(list, p.x, p.y - 1.5, p.z, scale, rk2 * 6.28, 0.66 + rk1 * 0.24, i * 3.1 + k);
        }

        // Far backdrop layer: very tall spruce 24-54 m out, fading into the mist so the
        // forest reads as depth between towering trunks instead of a flat wall of trees.
        if (i % 2 === 0) {
          const rb1 = hash2(i * 9.31, 61.1);
          const rb2 = hash2(i * 4.77, 71.3);
          const side = rb1 > 0.5 ? 1 : -1;
          const u = side * (s.halfW + 24.0 + rb2 * 30.0);
          const p = this.track.getWorldPoint(s, u);
          const list = rb1 > 0.4 ? spruceList : pineList;
          pushItem(list, p.x, p.y - 2.2, p.z, 26 + rb2 * 16, rb1 * 6.28, 0.52 + rb2 * 0.16, i * 4.3 + 5);
        }

        // Dense roadside ferns & bushes: two layers per side (edge fronds + back bank clumps)
        for (const side of [-1, 1]) {
          const rf1 = hash2(i * 7.1 + side * 4.3, 29.1);
          const rf2 = hash2(i * 2.3 + side * 8.9, 41.3);
          if (rf1 > 0.12) {
            const u = side * (s.halfW + 0.5 + rf2 * 4.6);
            const p = this.track.getWorldPoint(s, u);
            const list = rf1 > 0.50 ? fernList : bushList;
            pushItem(list, p.x, p.y - 0.28, p.z, 1.5 + rf2 * 1.5, rf1 * 6.28, 0.72 + rf2 * 0.24, i * 5.1 + side);
          }
          const rf3 = hash2(i * 3.7 + side * 6.1, 53.7);
          if (rf3 > 0.40) {
            const u = side * (s.halfW + 3.4 + rf3 * 5.6);
            const p = this.track.getWorldPoint(s, u);
            const list = rf3 > 0.70 ? bushList : fernList;
            pushItem(list, p.x, p.y - 0.34, p.z, 1.9 + rf1 * 1.6, rf3 * 6.28, 0.62 + rf2 * 0.26, i * 6.7 + side);
          }
        }
      }
    }

    const buildInst = (geo, mat, list) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((item, idx) => {
        im.setMatrixAt(idx, item.mat);
        const hs = item.hueShift || 0;
        color.setRGB(
          THREE.MathUtils.clamp(item.shade * (1.0 - hs * 0.35), 0.3, 1.1),
          THREE.MathUtils.clamp(item.shade * (1.0 + hs * 0.30), 0.3, 1.1),
          THREE.MathUtils.clamp(item.shade * (1.0 - hs * 0.55), 0.3, 1.1)
        );
        im.setColorAt(idx, color);
      });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      // Alpha-tested crossed quads cast tree-shaped / frond-shaped shadows
      // (Three copies map + alphaTest into the depth material), giving the
      // dappled canopy light on snow, asphalt and forest roots.
      im.castShadow = true;
      im.receiveShadow = true;
      this.scene.add(im);
    };

    buildInst(treeGeo, snowySpruceMat, snowyList);
    buildInst(treeGeo, spruceMat, spruceList);
    buildInst(treeGeo, pineMat, pineList);
    buildInst(fernGeo, fernMat, fernList);
    buildInst(fernGeo, bushMat, bushList);

    // Subtle volumetric misty sun shafts filtering diagonally between forest canopy trunks (Zone 4)
    const shaftTex = makeSunShaftTexture(128, 256);
    const shaftGeo = new THREE.PlaneGeometry(7.5, 34);
    const shaftMat = new THREE.MeshBasicMaterial({
      map: shaftTex,
      color: 0xdcebd6,
      transparent: true,
      opacity: 0.048,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const shaftMats = [];
    for (let i = Math.floor(N * 0.70); i < N - 14; i += 14) {
      const s = this.track.samples[i];
      const sh1 = hash2(i * 2.13, 81.7);
      const u = (sh1 - 0.5) * 9.0;
      const p = this.track.getWorldPoint(s, u);
      dummy.position.set(p.x, p.y + 13.5, p.z);
      dummy.rotation.set(0.08, s.bank + sh1 * Math.PI, -0.30);
      dummy.scale.set(0.85 + sh1 * 0.65, 1.0, 1.0);
      dummy.updateMatrix();
      shaftMats.push(dummy.matrix.clone());
    }
    if (shaftMats.length) {
      const shaftInst = new THREE.InstancedMesh(shaftGeo, shaftMat, shaftMats.length);
      shaftMats.forEach((m, i) => shaftInst.setMatrixAt(i, m));
      shaftInst.instanceMatrix.needsUpdate = true;
      shaftInst.renderOrder = 2;
      this.scene.add(shaftInst);
    }
  }


  /**
   * ADVENTURE SET-PIECES & EXPEDITION LANDMARKS across all 4 biomes:
   *  - Zone 1 Glacier: Avalanche timber snow-fences, exposed glacial-blue ice outcrops,
   *    wind-fluttering alpine freeride course flags marking kicker lips.
   *  - Zone 2 Canyon: 2 towering natural granite rock arches spanning over the highway +
   *    Dolomites-style timber rockfall gallery right before the tunnel entrance.
   *  - Zone 3 Tunnel: Illuminated green emergency exit countdown signs (500M / 250M / 100M) +
   *    suspended ceiling ventilation jet-fan pods.
   *  - Zone 4 Forest: 2 giant mossy fallen cedar log archways over the trail +
   *    North-Shore timber creek bridge crossing a gleaming mountain stream + wooden trail totems.
   * All landmarks maintain generous riding clearance so high-speed lines stay clean.
   */
  _buildAdventureLandmarks() {
    const dummy = new THREE.Object3D();
    const N = this.track.sampleCount;

    // ------------------------------------------------------------------
    // 1. GLACIER PEAK: Glacial-blue ice outcrops + Alpine avalanche snow-fences + Course flags
    // ------------------------------------------------------------------
    const iceMat = new THREE.MeshPhysicalMaterial({
      color: 0x9fd2f0,
      roughness: 0.16,
      metalness: 0.05,
      clearcoat: 0.88,
      clearcoatRoughness: 0.10,
      emissive: 0x163852,
      emissiveIntensity: 0.18,
    });
    const iceGeo = createBoulderGeometry(1.0, 1);
    const iceMats = [];
    for (let i = 14; i < Math.floor(N * 0.24); i += 14) {
      const s = this.track.samples[i];
      const r1 = hash2(i * 3.1, 41.2);
      const u = -(s.halfW + 1.8 + r1 * 4.2);
      const p = this.track.getWorldPoint(s, u);
      dummy.position.set(p.x, p.y + 0.25, p.z);
      dummy.rotation.set(r1 * 1.2, r1 * 6.28, 0.35);
      const sc = 1.2 + r1 * 1.9;
      dummy.scale.set(sc * 1.4, sc * 1.15, sc * 0.85);
      dummy.updateMatrix();
      iceMats.push(dummy.matrix.clone());
    }
    if (iceMats.length) {
      const iceInst = new THREE.InstancedMesh(iceGeo, iceMat, iceMats.length);
      iceMats.forEach((m, idx) => iceInst.setMatrixAt(idx, m));
      iceInst.instanceMatrix.needsUpdate = true;
      iceInst.castShadow = true;
      iceInst.receiveShadow = true;
      this.scene.add(iceInst);
    }

    // Slatted timber avalanche snow-fences high on the left glacier ridge
    const fencePostGeo = new THREE.BoxGeometry(0.18, 3.0, 0.18);
    const fenceSlatGeo = new THREE.BoxGeometry(0.12, 0.26, 6.2);
    const fpMats = [], fsMats = [];
    for (let i = 28; i < Math.floor(N * 0.23); i += 24) {
      const s = this.track.samples[i];
      const u = -(s.halfW + 6.2 + hash2(i, 7.1) * 4.5);
      const p = this.track.getWorldPoint(s, u);
      for (const ds of [-2.4, 2.4]) {
        const sp = p.clone().addScaledVector(s.tangent, ds);
        dummy.position.set(sp.x, sp.y + 1.1, sp.z);
        dummy.lookAt(dummy.position.clone().add(s.tangent));
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        fpMats.push(dummy.matrix.clone());
      }
      for (const hOff of [0.85, 1.45, 2.05]) {
        dummy.position.set(p.x, p.y + hOff, p.z);
        dummy.lookAt(dummy.position.clone().add(s.tangent));
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        fsMats.push(dummy.matrix.clone());
      }
    }
    if (fpMats.length) {
      const fpInst = new THREE.InstancedMesh(fencePostGeo, this.mats.wood, fpMats.length);
      fpMats.forEach((m, i) => fpInst.setMatrixAt(i, m));
      fpInst.instanceMatrix.needsUpdate = true;
      fpInst.castShadow = true;
      const fsInst = new THREE.InstancedMesh(fenceSlatGeo, this.mats.wood, fsMats.length);
      fsMats.forEach((m, i) => fsInst.setMatrixAt(i, m));
      fsInst.instanceMatrix.needsUpdate = true;
      fsInst.castShadow = true;
      this.scene.add(fpInst, fsInst);
    }

    // Wind-fluttering Freeride Expedition Flags flanking every outdoor kicker take-off!
    const flagPoleGeo = new THREE.CylinderGeometry(0.028, 0.034, 2.85, 6);
    const flagClothGeo = new THREE.PlaneGeometry(0.88, 0.44, 6, 1);
    flagClothGeo.translate(0.44, 0, 0); // pivot at pole edge so outer tip flutters!
    const flagMat = new THREE.MeshStandardMaterial({
      color: 0xff5412,
      emissive: 0xaa2a00,
      emissiveIntensity: 0.22,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    flagMat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = this.windUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float fTip = uv.x * uv.x;
          float fPh = 0.0;
          #ifdef USE_INSTANCING
            fPh = instanceMatrix[3].x * 0.4 + instanceMatrix[3].z * 0.3;
          #endif
          transformed.z += sin(uWindTime * 7.8 + uv.x * 5.2 + fPh) * 0.14 * fTip;
          transformed.y += cos(uWindTime * 5.2 + uv.x * 4.0) * 0.04 * fTip;`
        );
    };
    flagMat.customProgramCacheKey = () => 'apex-flag-flutter-v1';

    const flagPoleMats = [], flagClothMats = [];
    for (const k of this.track.kickers) {
      if (k.t > 0.495 && k.t < 0.682) continue; // skip inside tunnel
      const lipS = k.t * this.track.totalLength + k.len * (k.lip ?? 0.88);
      const sample = this.track.sampleAtS(lipS);
      for (const side of [-1, 1]) {
        const fp = this.track.getWorldPoint(sample, side * (KICKER_EDGE_W + 0.42));
        dummy.position.set(fp.x, fp.y + 1.32, fp.z);
        dummy.rotation.set(0, 0, -side * 0.08);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        flagPoleMats.push(dummy.matrix.clone());

        const fTop = new THREE.Vector3(0, 1.18, 0).applyEuler(dummy.rotation);
        dummy.position.set(fp.x + fTop.x, fp.y + 1.32 + fTop.y, fp.z + fTop.z);
        dummy.lookAt(dummy.position.clone().addScaledVector(sample.right, side));
        dummy.updateMatrix();
        flagClothMats.push(dummy.matrix.clone());
      }
    }
    if (flagPoleMats.length) {
      const fpi = new THREE.InstancedMesh(flagPoleGeo, this.mats.guardrailPost, flagPoleMats.length);
      flagPoleMats.forEach((m, i) => fpi.setMatrixAt(i, m));
      fpi.instanceMatrix.needsUpdate = true;
      fpi.castShadow = true;
      const fci = new THREE.InstancedMesh(flagClothGeo, flagMat, flagClothMats.length);
      flagClothMats.forEach((m, i) => fci.setMatrixAt(i, m));
      fci.instanceMatrix.needsUpdate = true;
      fci.castShadow = true;
      this.scene.add(fpi, fci);
    }

    // ------------------------------------------------------------------
    // 2. CANYON HIGHWAY: 2 Natural Granite Rock Arches + Timber Rockfall Gallery
    // ------------------------------------------------------------------
    const archRockGeo = createBoulderGeometry(1.0, 2);
    for (const archT of [0.372, 0.442]) {
      const s = this.track.sampleAtS(archT * this.track.totalLength);
      const archGrp = new THREE.Group();
      archGrp.position.copy(s.pos);
      archGrp.lookAt(s.pos.clone().add(s.tangent));
      // Build an organic rugged stone arch from overlapping displaced granite chunks (7.8 m overhead clearance!)
      const spanSegs = 11;
      for (let k = 0; k <= spanSegs; k++) {
        const ang = (k / spanSegs) * Math.PI; // 0 (right) -> PI (left)
        const ax = Math.cos(ang) * 7.6;
        const ay = Math.sin(ang) * 8.4 + 0.6;
        const chunk = new THREE.Mesh(archRockGeo, this.mats.terrainCanyon);
        const h = hash2(k * 7.3, archT * 100);
        chunk.position.set(ax, ay, (h - 0.5) * 1.4);
        chunk.rotation.set(h * 3, k * 1.1, ang - Math.PI / 2);
        const sc = 2.4 + h * 1.35 + (k === 0 || k === spanSegs ? 1.5 : 0);
        chunk.scale.set(sc * 1.25, sc * 0.92, sc * 1.35);
        chunk.castShadow = true;
        chunk.receiveShadow = true;
        archGrp.add(chunk);
      }
      this.scene.add(archGrp);
    }

    // Dolomites-style Timber Rockfall Shed Gallery approaching tunnel entrance (t = 0.486..0.495)
    const gStart = Math.floor(N * 0.486);
    const gEnd   = Math.floor(N * 0.495);
    const gColGeo  = new THREE.BoxGeometry(0.42, 6.8, 0.42);
    const gBeamGeo = new THREE.BoxGeometry(11.4, 0.48, 0.62);
    const gColMats = [], gBeamMats = [];
    for (let i = gStart; i <= gEnd; i += 2) {
      const s = this.track.samples[i];
      // Right valley columns (left side rests into the canyon cliff)
      const rp = this.track.getWorldPoint(s, s.halfW + 0.72);
      dummy.position.set(rp.x, rp.y + 3.2, rp.z);
      dummy.lookAt(dummy.position.clone().add(s.tangent));
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      gColMats.push(dummy.matrix.clone());

      // Slanted overhead timber roof beam sloping outward toward the gorge
      const mp = this.track.getWorldPoint(s, -0.35);
      dummy.position.set(mp.x, mp.y + 6.9, mp.z);
      dummy.lookAt(dummy.position.clone().add(s.tangent));
      dummy.rotateZ(-0.14);
      dummy.updateMatrix();
      gBeamMats.push(dummy.matrix.clone());
    }
    if (gColMats.length) {
      const gci = new THREE.InstancedMesh(gColGeo, this.mats.tunnelPortal, gColMats.length);
      gColMats.forEach((m, i) => gci.setMatrixAt(i, m));
      gci.instanceMatrix.needsUpdate = true;
      gci.castShadow = true;
      gci.receiveShadow = true;
      const gbi = new THREE.InstancedMesh(gBeamGeo, this.mats.wood, gBeamMats.length);
      gBeamMats.forEach((m, i) => gbi.setMatrixAt(i, m));
      gbi.instanceMatrix.needsUpdate = true;
      gbi.castShadow = true;
      gbi.receiveShadow = true;
      this.scene.add(gci, gbi);
    }

    // ------------------------------------------------------------------
    // 3. MOUNTAIN TUNNEL: Illuminated Green Exit Countdown Signs + Ceiling Jet Fans
    // ------------------------------------------------------------------
    const makeExitSign = (label) => {
      const cv = document.createElement('canvas');
      cv.width = 256; cv.height = 112;
      const g = cv.getContext('2d');
      g.fillStyle = '#0d5e2f';
      g.fillRect(0, 0, 256, 112);
      g.strokeStyle = '#d6ffe6';
      g.lineWidth = 6;
      g.strokeRect(8, 8, 240, 96);
      g.fillStyle = '#ecfff3';
      g.font = '900 36px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(label, 128, 58);
      const tx = new THREE.CanvasTexture(cv);
      tx.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshStandardMaterial({
        map: tx,
        emissiveMap: tx,
        emissive: new THREE.Color(0x2ce878),
        emissiveIntensity: 0.75,
        roughness: 0.35,
      });
    };

    const sExit = this.track.sampleAtS(0.682 * this.track.totalLength).s;
    const signGeo = new THREE.BoxGeometry(1.35, 0.58, 0.08);
    for (const distM of [500, 250, 100]) {
      const sSign = sExit - distM;
      const sample = this.track.sampleAtS(sSign);
      const p = this.track.getWorldPoint(sample, -(sample.halfW + 0.18));
      const sign = new THREE.Mesh(signGeo, makeExitSign(`EXIT ${distM}M`));
      sign.position.set(p.x, p.y + 2.65, p.z);
      // Angled slightly toward oncoming rider for crisp readability at 90 km/h
      sign.lookAt(sign.position.clone().addScaledVector(sample.right, 1.0).addScaledVector(sample.tangent, -0.55));
      this.scene.add(sign);
    }

    // Suspended tunnel jet-fan ventilation pods every ~112 m
    const fanGeo = new THREE.CylinderGeometry(0.46, 0.46, 1.85, 14);
    fanGeo.rotateX(Math.PI / 2);
    const fanMat = new THREE.MeshStandardMaterial({ color: 0x35393e, roughness: 0.55, metalness: 0.65 });
    const fanMats = [];
    for (let k = 2; k < this.tunnelLamps.length - 1; k += 4) {
      const lp = this.tunnelLamps[k];
      for (const side of [-1.45, 1.45]) {
        const sample = this.track.sampleAtS(lp.s + 14);
        const fp = sample.pos.clone().addScaledVector(sample.right, side);
        dummy.position.set(fp.x, fp.y + 4.95, fp.z);
        dummy.lookAt(dummy.position.clone().add(sample.tangent));
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        fanMats.push(dummy.matrix.clone());
      }
    }
    if (fanMats.length) {
      const fanInst = new THREE.InstancedMesh(fanGeo, fanMat, fanMats.length);
      fanMats.forEach((m, i) => fanInst.setMatrixAt(i, m));
      fanInst.instanceMatrix.needsUpdate = true;
      this.scene.add(fanInst);
    }

    // ------------------------------------------------------------------
    // 4. ROOT SINGLETRACK: 2 Giant Fallen Cedar Log Archways + Timber Creek Bridge
    // ------------------------------------------------------------------
    const giantLogGeo = new THREE.CylinderGeometry(0.62, 0.88, 13.5, 12);
    giantLogGeo.rotateZ(Math.PI / 2);
    for (const logT of [0.764, 0.886]) {
      const s = this.track.sampleAtS(logT * this.track.totalLength);
      const trunk = new THREE.Mesh(giantLogGeo, this.mats.wood);
      trunk.position.set(s.pos.x, s.pos.y + 3.85, s.pos.z);
      trunk.lookAt(trunk.position.clone().add(s.tangent));
      trunk.rotateZ(logT > 0.82 ? -0.16 : 0.16);
      trunk.rotateY(0.14);
      trunk.castShadow = true;
      trunk.receiveShadow = true;
      this.scene.add(trunk);

      // Mossy root-ball stump anchoring the thicker end on the forest bank
      const stump = new THREE.Mesh(createBoulderGeometry(1.4, 1), this.mats.mossyBoulder);
      const side = logT > 0.82 ? 1 : -1;
      const sp = this.track.getWorldPoint(s, side * (s.halfW + 3.8));
      stump.position.set(sp.x, sp.y + 1.1, sp.z);
      stump.scale.set(1.5, 1.3, 1.4);
      stump.castShadow = true;
      stump.receiveShadow = true;
      this.scene.add(stump);
    }

    // North-Shore Weathered Timber Creek Bridge & Shimmering Mountain Brook (t = 0.822)
    {
      const bCenterS = 0.822 * this.track.totalLength;
      const bLen = 15.0;
      const bSegs = 12;
      const bHalfW = 2.05;
      const bPos = [], bUvs = [], bIdx = [];
      for (let r = 0; r <= bSegs; r++) {
        const frac = r / bSegs;
        const s = this.track.sampleAtS(bCenterS - bLen * 0.5 + frac * bLen);
        const archLift = Math.sin(frac * Math.PI) * 0.14;
        const pL = this.track.getWorldPoint(s, -bHalfW);
        const pR = this.track.getWorldPoint(s,  bHalfW);
        pL.y += 0.06 + archLift;
        pR.y += 0.06 + archLift;
        bPos.push(pL.x, pL.y, pL.z, pR.x, pR.y, pR.z);
        bUvs.push(0, frac * 5, 1, frac * 5);
        if (r < bSegs) {
          const a = r * 2, b = a + 1, c = a + 2, d = a + 3;
          bIdx.push(a, b, c, b, d, c);
        }
      }
      const bGeo = new THREE.BufferGeometry();
      bGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
      bGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bUvs, 2));
      bGeo.setIndex(bIdx);
      bGeo.computeVertexNormals();
      const deckMesh = new THREE.Mesh(bGeo, this.mats.wood);
      deckMesh.castShadow = true;
      deckMesh.receiveShadow = true;
      this.scene.add(deckMesh);

      // Side wheel-guard logs along both edges of the timber bridge
      const railLogGeo = new THREE.CylinderGeometry(0.14, 0.15, bLen * 1.02, 8);
      railLogGeo.rotateX(Math.PI / 2);
      const midS = this.track.sampleAtS(bCenterS);
      for (const side of [-1, 1]) {
        const rp = this.track.getWorldPoint(midS, side * (bHalfW - 0.08));
        const rLog = new THREE.Mesh(railLogGeo, this.mats.wood);
        rLog.position.set(rp.x, rp.y + 0.24, rp.z);
        rLog.lookAt(rLog.position.clone().add(midS.tangent));
        rLog.castShadow = true;
        rLog.receiveShadow = true;
        this.scene.add(rLog);
      }

      // Shimmering mountain creek stream crossing underneath the bridge (reflective clearcoat water!)
      const waterGeo = new THREE.PlaneGeometry(36, 4.4);
      waterGeo.rotateX(-Math.PI / 2);
      const waterMat = new THREE.MeshPhysicalMaterial({
        color: 0x204248,
        roughness: 0.07,
        metalness: 0.14,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        transparent: true,
        opacity: 0.90,
      });
      waterMat.onBeforeCompile = (shader) => {
        shader.uniforms.uWindTime = this.windUniform;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vWaterUv;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWaterUv = uv;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vWaterUv;\nuniform float uWindTime;')
          .replace(
            '#include <map_fragment>',
            `#include <map_fragment>
            float r1 = sin( vWaterUv.x * 42.0 - uWindTime * 4.8 + sin( vWaterUv.y * 14.0 ) * 2.0 );
            float r2 = cos( vWaterUv.x * 68.0 - uWindTime * 6.5 - vWaterUv.y * 22.0 );
            float foam = smoothstep( 0.58, 0.95, r1 * 0.55 + r2 * 0.45 );
            diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.78, 0.88, 0.90 ), foam * 0.52 );`
          )
          .replace(
            '#include <normal_fragment_maps>',
            `#include <normal_fragment_maps>
            float wdx = cos( vWaterUv.x * 55.0 - uWindTime * 5.2 + vWaterUv.y * 9.0 ) * 0.14;
            float wdy = sin( vWaterUv.y * 36.0 + uWindTime * 3.8 ) * 0.10;
            normal = normalize( normal + vec3( wdx, wdy, 0.0 ) );`
          );
      };
      waterMat.customProgramCacheKey = () => 'apex-creek-water-v11';
      const creek = new THREE.Mesh(waterGeo, waterMat);
      creek.position.set(midS.pos.x, midS.pos.y - 0.18, midS.pos.z);
      creek.lookAt(creek.position.clone().add(midS.tangent));
      creek.receiveShadow = true;
      this.scene.add(creek);
    }

    // Rustic wooden expedition trailhead totems along scenic points
    const makeWoodSign = (line1, line2) => {
      const cv = document.createElement('canvas');
      cv.width = 256; cv.height = 128;
      const g = cv.getContext('2d');
      g.fillStyle = '#3b2b1e';
      g.fillRect(0, 0, 256, 128);
      g.strokeStyle = '#ff8533';
      g.lineWidth = 6;
      g.strokeRect(6, 6, 244, 116);
      g.fillStyle = '#f8f2e8';
      g.font = '900 30px system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillText(line1, 128, 56);
      g.fillStyle = '#ffaa5c';
      g.font = '700 20px system-ui, sans-serif';
      g.fillText(line2, 128, 92);
      const tx = new THREE.CanvasTexture(cv);
      tx.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshStandardMaterial({ map: tx, roughness: 0.78 });
    };

    const totems = [
      { t: 0.008, side:  1, l1: 'GLACIER PEAK', l2: 'DROP IN · 555M' },
      { t: 0.318, side: -1, l1: 'THE WALL',     l2: '90M CLIMB · 8.8%' },
      { t: 0.692, side:  1, l1: 'NORTH SHORE',  l2: 'ROOT SINGLETRACK' },
    ];
    const tPostGeo = new THREE.CylinderGeometry(0.06, 0.07, 2.3, 8);
    const tPlankGeo = new THREE.BoxGeometry(1.55, 0.76, 0.09);
    for (const tm of totems) {
      const s = this.track.sampleAtS(tm.t * this.track.totalLength);
      const p = this.track.getWorldPoint(s, tm.side * (s.halfW + 1.35));
      const grp = new THREE.Group();
      grp.position.set(p.x, p.y, p.z);
      grp.lookAt(p.clone().sub(s.tangent));
      const post = new THREE.Mesh(tPostGeo, this.mats.wood);
      post.position.y = 1.05;
      post.castShadow = true;
      const board = new THREE.Mesh(tPlankGeo, makeWoodSign(tm.l1, tm.l2));
      board.position.set(0, 1.92, 0.04);
      board.castShadow = true;
      grp.add(post, board);
      this.scene.add(grp);
    }

    // ------------------------------------------------------------------
    // 5. TUNNEL CONSTRUCTION CHICANE WITH GLOWING LED ARROW BOARD (t = 0.618, left lane only!)
    //    Keeps centerline (|u| < 1.8 m) wide open so autopilot & fast right-line runs stay clean!
    // ------------------------------------------------------------------
    {
      const cS0 = 0.614 * this.track.totalLength;
      const barGeo = new THREE.BoxGeometry(1.45, 0.85, 0.42);
      const bCv = document.createElement('canvas');
      bCv.width = 128; bCv.height = 64;
      const bg = bCv.getContext('2d');
      bg.fillStyle = '#e8ecf0';
      bg.fillRect(0, 0, 128, 64);
      bg.fillStyle = '#d93220';
      for (let x = -32; x < 160; x += 36) {
        bg.beginPath();
        bg.moveTo(x, 0); bg.lineTo(x + 18, 0); bg.lineTo(x + 36, 64); bg.lineTo(x + 18, 64);
        bg.closePath(); bg.fill();
      }
      const bTex = new THREE.CanvasTexture(bCv);
      bTex.colorSpace = THREE.SRGBColorSpace;
      const barMat = new THREE.MeshStandardMaterial({ map: bTex, emissiveMap: bTex, emissive: 0x331108, emissiveIntensity: 0.35, roughness: 0.55 });
      const barMats = [];
      for (let k = 0; k < 7; k++) {
        const s = this.track.sampleAtS(cS0 + k * 6.5);
        const bp = this.track.getWorldPoint(s, -3.15);
        dummy.position.set(bp.x, bp.y + 0.44, bp.z);
        dummy.lookAt(dummy.position.clone().sub(s.tangent));
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        barMats.push(dummy.matrix.clone());
      }
      const bInst = new THREE.InstancedMesh(barGeo, barMat, barMats.length);
      barMats.forEach((m, i) => bInst.setMatrixAt(i, m));
      bInst.instanceMatrix.needsUpdate = true;
      this.scene.add(bInst);

      // Glowing amber LED directional arrow board (→) right above the front barrier!
      const ledCv = document.createElement('canvas');
      ledCv.width = 256; ledCv.height = 144;
      const lg = ledCv.getContext('2d');
      lg.fillStyle = '#0d0f12';
      lg.fillRect(0, 0, 256, 144);
      lg.strokeStyle = '#30363d';
      lg.lineWidth = 6;
      lg.strokeRect(4, 4, 248, 136);
      // Pixel-dot matrix LED arrow pointing RIGHT
      const drawDot = (cx, cy) => {
        const grd = lg.createRadialGradient(cx, cy, 1, cx, cy, 9);
        grd.addColorStop(0, '#fff7cc');
        grd.addColorStop(0.45, '#ffbb18');
        grd.addColorStop(1, 'rgba(255,140,0,0)');
        lg.fillStyle = grd;
        lg.beginPath(); lg.arc(cx, cy, 9, 0, Math.PI * 2); lg.fill();
      };
      for (let x = 42; x <= 198; x += 18) drawDot(x, 72);
      for (let k = 1; k <= 3; k++) {
        drawDot(198 - k * 18, 72 - k * 18);
        drawDot(198 - k * 18, 72 + k * 18);
      }
      const ledTex = new THREE.CanvasTexture(ledCv);
      ledTex.colorSpace = THREE.SRGBColorSpace;
      this.arrowBoardMat = new THREE.MeshStandardMaterial({
        map: ledTex,
        emissiveMap: ledTex,
        emissive: new THREE.Color(0xffaa18),
        emissiveIntensity: 2.2,
        roughness: 0.25,
      });
      const leadS = this.track.sampleAtS(cS0 - 1.2);
      const ap = this.track.getWorldPoint(leadS, -3.05);
      const ledBoard = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.32, 0.16), this.arrowBoardMat);
      ledBoard.position.set(ap.x, ap.y + 1.62, ap.z);
      ledBoard.lookAt(ledBoard.position.clone().sub(leadS.tangent));
      this.scene.add(ledBoard);
    }

    // ------------------------------------------------------------------
    // 6. ROOT SINGLETRACK: Warm Amber Solar Trail-Edge Lantern Stakes + 2 Pooled Warm Lights!
    // ------------------------------------------------------------------
    {
      const stakeGeo = new THREE.CylinderGeometry(0.05, 0.06, 0.85, 6);
      const bulbGeo  = new THREE.BoxGeometry(0.14, 0.16, 0.14);
      const stakeMat = new THREE.MeshStandardMaterial({ color: 0x222624, roughness: 0.82, metalness: 0.25 });
      const bulbMat  = new THREE.MeshStandardMaterial({
        color: 0xffd588,
        emissive: new THREE.Color(0xff9a2e),
        emissiveIntensity: 2.35,
        roughness: 0.2,
      });
      const stMats = [], buMats = [];
      const s0 = this.track.sampleAtS(0.70 * this.track.totalLength).s;
      const s1 = this.track.sampleAtS(0.982 * this.track.totalLength).s;
      let sideToggle = 1;
      for (let sCur = s0; sCur <= s1; sCur += 36) {
        const sample = this.track.sampleAtS(sCur);
        const lp = this.track.getWorldPoint(sample, sideToggle * (sample.halfW + 0.72));
        sideToggle *= -1;
        dummy.position.set(lp.x, lp.y + 0.38, lp.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        stMats.push(dummy.matrix.clone());

        dummy.position.set(lp.x, lp.y + 0.78, lp.z);
        dummy.updateMatrix();
        buMats.push(dummy.matrix.clone());
        this.forestLanterns.push({ s: sCur, pos: new THREE.Vector3(lp.x, lp.y + 0.92, lp.z) });
      }
      if (stMats.length) {
        const stInst = new THREE.InstancedMesh(stakeGeo, stakeMat, stMats.length);
        stMats.forEach((m, i) => stInst.setMatrixAt(i, m));
        stInst.instanceMatrix.needsUpdate = true;
        const buInst = new THREE.InstancedMesh(bulbGeo, bulbMat, buMats.length);
        buMats.forEach((m, i) => buInst.setMatrixAt(i, m));
        buInst.instanceMatrix.needsUpdate = true;
        this.scene.add(stInst, buInst);
      }
      // Forest lanterns dynamically share the pooled tunnelPointLights outside Zone 3!
    }

    // ------------------------------------------------------------------
    // 7. ANIMATED CANYON CLIFF WATERFALL & RISING MIST SPRAY (t = 0.388, left canyon wall)
    // ------------------------------------------------------------------
    {
      const wfS = this.track.sampleAtS(0.388 * this.track.totalLength);
      const wfBase = this.track.getWorldPoint(wfS, -(wfS.halfW + 3.2));
      const wfGeo = new THREE.PlaneGeometry(5.6, 28.0, 4, 16);
      const wfMat = new THREE.ShaderMaterial({
        uniforms: { uTime: this.windUniform },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */`
          varying vec2 vUv;
          varying float vCamDist;
          void main() {
            vUv = uv;
            vec3 p = position;
            p.z += sin(uv.y * 3.14159) * 1.4; // subtle natural waterfall arc off cliff ledge
            vec4 wp = modelMatrix * vec4(p, 1.0);
            vCamDist = length(wp.xyz - cameraPosition);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */`
          varying vec2 vUv;
          varying float vCamDist;
          uniform float uTime;
          float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float n2(vec2 p) {
            vec2 i = floor(p), f = fract(p), u = f*f*(3.0-2.0*f);
            return mix(mix(h2(i), h2(i+vec2(1,0)), u.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), u.x), u.y);
          }
          void main() {
            float edge = smoothstep(0.0, 0.24, vUv.x) * smoothstep(1.0, 0.76, vUv.x);
            float vFade = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
            float dFade = 1.0 - smoothstep(150.0, 440.0, vCamDist);
            float f1 = n2(vec2(vUv.x * 9.0, vUv.y * 14.0 + uTime * 3.4));
            float f2 = n2(vec2(vUv.x * 20.0 + 3.1, vUv.y * 28.0 + uTime * 5.8));
            float streak = smoothstep(0.32, 0.82, f1 * 0.6 + f2 * 0.4);
            vec3 col = mix(vec3(0.62, 0.78, 0.86), vec3(0.96, 0.99, 1.0), streak);
            float alpha = edge * vFade * dFade * (0.34 + 0.56 * streak);
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });
      const wfMesh = new THREE.Mesh(wfGeo, wfMat);
      wfMesh.position.set(wfBase.x, wfBase.y + 13.0, wfBase.z);
      wfMesh.lookAt(wfMesh.position.clone().add(wfS.right));
      wfMesh.renderOrder = 3;
      this.scene.add(wfMesh);

      // Billowing mist spray pool at waterfall base
      const sprayTex = makeCloudWispTexture(256, 128);
      const sprayMat = new THREE.MeshBasicMaterial({
        map: sprayTex, color: 0xe6f2fa, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide,
      });
      const sprayMesh = new THREE.Mesh(new THREE.PlaneGeometry(11.0, 6.5), sprayMat);
      sprayMesh.position.set(wfBase.x + wfS.right.x * 1.4, wfBase.y + 2.4, wfBase.z + wfS.right.z * 1.4);
      sprayMesh.lookAt(sprayMesh.position.clone().sub(wfS.tangent));
      sprayMesh.renderOrder = 4;
      this.scene.add(sprayMesh);
    }

    // ------------------------------------------------------------------
    // 8. DRIFTING LOW-ALTITUDE MOUNTAIN CLOUD WISPS & FOREST MIST RIBBONS
    // ------------------------------------------------------------------
    {
      const cloudTex = makeCloudWispTexture(256, 128);
      const cloudMat = new THREE.MeshBasicMaterial({
        map: cloudTex,
        color: 0xdce8f2,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const cloudGeo = new THREE.PlaneGeometry(1, 1);
      // Scatter floating mist clouds across Glacier gorge, Canyon valley, and Forest canopy
      for (let i = 16; i < N - 16; i += 28) {
        const s = this.track.samples[i];
        if (s.t >= 0.47 && s.t <= 0.69) continue; // skip tunnel
        const r1 = hash2(i * 3.7, 17.1);
        const r2 = hash2(i * 5.3, 29.7);
        const isForest = s.t > 0.69;
        const u = isForest ? (r1 - 0.5) * 18.0 : (s.halfW + 18.0 + r1 * 42.0);
        const p = this.track.getWorldPoint(s, u);
        const m = new THREE.Mesh(cloudGeo, cloudMat);
        const baseY = p.y + (isForest ? 6.5 + r2 * 6.0 : 4.0 + r2 * 14.0);
        m.position.set(p.x, baseY, p.z);
        m.rotation.y = r2 * Math.PI * 2;
        const wSc = isForest ? (18 + r1 * 14) : (36 + r1 * 34);
        const hSc = isForest ? (6 + r2 * 4) : (12 + r2 * 10);
        m.scale.set(wSc, hSc, 1);
        m.renderOrder = 1;
        this.scene.add(m);
        this.cloudWisps.push({ mesh: m, baseX: p.x, baseZ: p.z, phase: r1 * 6.28, amp: isForest ? 2.8 : 6.5 });
      }
    }

    // ------------------------------------------------------------------
    // 9. SOARING ALPINE GOLDEN EAGLES OVER GLACIER & CANYON GORGES
    // ------------------------------------------------------------------
    {
      const birdMat = new THREE.MeshStandardMaterial({ color: 0x221d1a, roughness: 0.85, side: THREE.DoubleSide });
      const bodyGeo = new THREE.ConeGeometry(0.18, 1.35, 6);
      bodyGeo.rotateX(Math.PI / 2);
      const wingGeo = new THREE.BoxGeometry(1.75, 0.04, 0.52);
      const eagleTs = [0.09, 0.19, 0.31, 0.40, 0.46];
      eagleTs.forEach((et, idx) => {
        const s = this.track.sampleAtS(et * this.track.totalLength);
        const center = this.track.getWorldPoint(s, s.halfW + 32 + idx * 5);
        center.y += 28 + (idx % 3) * 10;
        const grp = new THREE.Group();
        const body = new THREE.Mesh(bodyGeo, birdMat);
        const wL = new THREE.Mesh(wingGeo, birdMat);
        wL.position.set(-0.85, 0.06, 0);
        wL.rotation.z = 0.14;
        const wR = new THREE.Mesh(wingGeo, birdMat);
        wR.position.set(0.85, 0.06, 0);
        wR.rotation.z = -0.14;
        grp.add(body, wL, wR);
        grp.scale.setScalar(1.35);
        this.scene.add(grp);
        this.eagles.push({ grp, wL, wR, center, rad: 22 + idx * 6, speed: 0.22 + (idx % 3) * 0.05, phase: idx * 1.4 });
      });
    }

    // ------------------------------------------------------------------
    // 9b. CANYON HIGHWAY: Reflective Glowing Cat's-Eye Centerline Studs (every 12 m!)
    // ------------------------------------------------------------------
    {
      const studGeo = new THREE.BoxGeometry(0.14, 0.032, 0.16);
      const studMat = new THREE.MeshStandardMaterial({
        color: 0xffd046,
        emissive: new THREE.Color(0xffa618),
        emissiveIntensity: 1.45,
        roughness: 0.22,
        metalness: 0.3,
      });
      const studMats = [];
      const iC0 = Math.floor(N * 0.258);
      const iC1 = Math.floor(N * 0.495);
      for (let i = iC0; i <= iC1; i += 4) {
        const s = this.track.samples[i];
        const p = this.track.getWorldPoint(s, 0);
        dummy.position.set(p.x, p.y + 0.018, p.z);
        dummy.lookAt(dummy.position.clone().add(s.tangent));
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        studMats.push(dummy.matrix.clone());
      }
      if (studMats.length) {
        const stInst = new THREE.InstancedMesh(studGeo, studMat, studMats.length);
        studMats.forEach((m, i) => stInst.setMatrixAt(i, m));
        stInst.instanceMatrix.needsUpdate = true;
        this.scene.add(stInst);
      }
    }

    // ------------------------------------------------------------------
    // 9c. MOUNTAIN TUNNEL: Overhead Galvanized Steel Utility Cable Trays
    // ------------------------------------------------------------------
    {
      const trayGeo = new THREE.BoxGeometry(0.32, 0.08, 12.2);
      const trayMat = new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.52, metalness: 0.72 });
      const trayMats = [];
      const sT0 = this.track.sampleAtS(0.502 * this.track.totalLength).s;
      const sT1 = this.track.sampleAtS(0.678 * this.track.totalLength).s;
      for (let sCur = sT0; sCur <= sT1; sCur += 12) {
        const sample = this.track.sampleAtS(sCur);
        for (const side of [-2.4, 2.4]) {
          const tp = sample.pos.clone().addScaledVector(sample.right, side);
          dummy.position.set(tp.x, tp.y + 5.05, tp.z);
          dummy.lookAt(dummy.position.clone().add(sample.tangent));
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          trayMats.push(dummy.matrix.clone());
        }
      }
      if (trayMats.length) {
        const tInst = new THREE.InstancedMesh(trayGeo, trayMat, trayMats.length);
        trayMats.forEach((m, i) => tInst.setMatrixAt(i, m));
        tInst.instanceMatrix.needsUpdate = true;
        this.scene.add(tInst);
      }
    }

    // ------------------------------------------------------------------
    // 9d. VOLUMETRIC GOD-RAY SUNBEAM SHAFTS (Forest Canopy!)
    // ------------------------------------------------------------------
    {
      const beamTex = makeSunbeamTexture(128, 256);
      const beamGeo = new THREE.PlaneGeometry(1, 1);
      this.sunbeamMat = new THREE.MeshBasicMaterial({
        map: beamTex,
        color: 0xffeacc,
        transparent: true,
        opacity: 0.20,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const beamMats = [];
      for (let i = Math.floor(N * 0.70); i < N - 14; i += 14) {
        const s = this.track.samples[i];
        const r1 = hash2(i * 3.1, 11.7);
        const lat = (r1 - 0.5) * 9.0;
        const p = this.track.getWorldPoint(s, lat);
        dummy.position.set(p.x, p.y + 11.5, p.z);
        dummy.lookAt(dummy.position.clone().sub(s.tangent));
        dummy.rotateZ(0.28);
        dummy.scale.set(6.5 + r1 * 4.5, 24.0, 1);
        dummy.updateMatrix();
        beamMats.push(dummy.matrix.clone());
      }
      if (beamMats.length) {
        const sbInst = new THREE.InstancedMesh(beamGeo, this.sunbeamMat, beamMats.length);
        beamMats.forEach((m, i) => sbInst.setMatrixAt(i, m));
        sbInst.instanceMatrix.needsUpdate = true;
        sbInst.renderOrder = 3;
        this.scene.add(sbInst);
      }
    }

    // ------------------------------------------------------------------
    // 10. GROUNDED DYNAMIC BIKE CONTACT SHADOW (drops away beneath tires on big jumps!)
    // ------------------------------------------------------------------
    {
      const shTex = makeBikeShadowTexture(128);
      const shGeo = new THREE.PlaneGeometry(1.35, 2.35);
      shGeo.rotateX(-Math.PI / 2);
      const shMat = new THREE.MeshBasicMaterial({
        map: shTex,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      });
      this.bikeShadow = new THREE.Mesh(shGeo, shMat);
      this.bikeShadow.renderOrder = 2;
      this.scene.add(this.bikeShadow);
    }
  }

  /**
   * Update dynamic world elements per frame:
   * - Keep sky & distant mountain horizon centered on rider XZ
   * - Snap 5 pooled warm sodium PointLights to nearest tunnel lamps
   * - Return tunnel lamp proximity factor [0..1] for subtle warm glow on bike handlebars
   */
  update(riderPos, riderS, tunnelWeight, biomeWeights = null, timeSec = 0, bikeHeight = 0, sample = null, sunCol = null, rainWetness = 0) {
    this.windUniform.value = timeSec;
    this.atmoUniforms.uAtmoRiderY.value = riderPos.y;
    this.atmoUniforms.uAtmoHeightFog.value = Math.max(0, 1.0 - tunnelWeight * 1.15);
    this.atmoUniforms.uRainWetness.value = rainWetness * (1.0 - tunnelWeight * 0.72);
    if (sunCol) this.atmoUniforms.uAtmoSunCol.value.copy(sunCol);
    if (this.horizonGroup) {
      // Group origin = rider altitude: ring band spans -330 m .. +230 m, valley at -338 m
      this.horizonGroup.position.set(riderPos.x, riderPos.y, riderPos.z);

      // Hand-tinted aerial perspective (fog:false materials, see _buildSkyAndHorizon)
      const w = biomeWeights || [1, 0, 0, 0];
      const fog = this.scene.fog ? this.scene.fog.color : null;
      if (fog && this.ringMat && this.valleyMat) {
        const c = this._horizonTint || (this._horizonTint = new THREE.Color());
        const v = this._valleyTint || (this._valleyTint = new THREE.Color());
        // valley base colour mixed from the 4 biome presets
        v.setRGB(0, 0, 0);
        for (let i = 0; i < 4; i++) {
          v.r += this.valleyBase[i].r * w[i];
          v.g += this.valleyBase[i].g * w[i];
          v.b += this.valleyBase[i].b * w[i];
        }
        const tunnelDim = 1.0 - w[2] * 0.92;
        if (this.skyMat) {
          this.skyMat.uniforms.uDim.value = tunnelDim;
          this.skyMat.uniforms.uRain.value = rainWetness;
        }
        if (this.sunbeamMat) {
          this.sunbeamMat.opacity = 0.20 * (1.0 - rainWetness * 0.45) * (1.0 - tunnelWeight);
        }
        c.copy(v).lerp(fog, 0.30).multiplyScalar(tunnelDim);
        this.valleyMat.color.copy(c);
        c.copy(this.ringBase).lerp(fog, 0.34).multiplyScalar(tunnelDim);
        this.ringMat.color.copy(c);
        if (this.innerRingMat) {
          c.copy(this.ringBase).lerp(fog, 0.20).multiplyScalar(0.88 * tunnelDim);
          this.innerRingMat.color.copy(c);
        }
      }
    }

    let lampProximity = 0;

    const forestW = biomeWeights ? biomeWeights[3] : 0;
    if (tunnelWeight > 0.01 && this.tunnelLamps.length > 0) {
      // Find closest lamp index along s
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < this.tunnelLamps.length; i++) {
        const d = Math.abs(this.tunnelLamps[i].s - riderS);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }

      // Smooth amber pulse when riding directly beneath an overhead lamp
      lampProximity = Math.exp(-(bestDist * bestDist) / 48.0) * tunnelWeight;

      // Position 5 pooled PointLights: 1 behind, current, and 3 ahead!
      const offsets = [-1, 0, 1, 2, 3];
      for (let k = 0; k < this.tunnelPointLights.length; k++) {
        const li = bestIdx + offsets[k];
        const pl = this.tunnelPointLights[k];
        if (li >= 0 && li < this.tunnelLamps.length) {
          const lp = this.tunnelLamps[li];
          pl.color.setHex(0xff9b38);
          pl.distance = 40;
          pl.decay = 1.7;
          pl.position.set(lp.pos.x, lp.pos.y - 0.55, lp.pos.z);
          const flicker = (li % 7 === 4) ? (0.72 + 0.28 * (Math.sin(timeSec * 37.0) * Math.sin(timeSec * 13.7) > -0.35 ? 1.0 : 0.25)) : 1.0;
          pl.intensity = 92.0 * tunnelWeight * flicker;
        } else {
          pl.intensity = 0;
        }
      }
    } else if (forestW > 0.05 && this.forestLanterns.length > 0) {
      // Reuse the same 5-light pool in Zone 4 (0 extra shader lights!): 2 nearest lanterns + finish arch flood
      let bestF = 0, bestFd = Infinity;
      for (let i = 0; i < this.forestLanterns.length; i++) {
        const d = Math.abs(this.forestLanterns[i].s - riderS);
        if (d < bestFd) { bestFd = d; bestF = i; }
      }
      for (let k = 0; k < this.tunnelPointLights.length; k++) {
        const pl = this.tunnelPointLights[k];
        if (k < 2) {
          const li = bestF + k;
          if (li >= 0 && li < this.forestLanterns.length) {
            pl.color.setHex(0xffa442);
            pl.distance = 18;
            pl.decay = 1.8;
            pl.position.copy(this.forestLanterns[li].pos);
            pl.intensity = 16.0 * forestW;
          } else {
            pl.intensity = 0;
          }
        } else if (k === 2 && this.finishLightPos && riderS > this.track.totalLength * 0.96) {
          pl.color.setHex(0xffcb88);
          pl.distance = 26;
          pl.decay = 1.8;
          pl.position.copy(this.finishLightPos);
          pl.intensity = 32.0 * forestW;
        } else {
          pl.intensity = 0;
        }
      }
    } else {
      for (const pl of this.tunnelPointLights) pl.intensity = 0;
    }

    // Pulse the glowing tunnel LED arrow board cleanly
    if (this.arrowBoardMat) {
      const pulse = 0.65 + 0.35 * (Math.sin(timeSec * 8.5) > -0.15 ? 1.0 : 0.18);
      this.arrowBoardMat.emissiveIntensity = 2.4 * pulse;
    }

    // Gently drift low-altitude mountain cloud wisps
    for (let i = 0; i < this.cloudWisps.length; i++) {
      const cw = this.cloudWisps[i];
      cw.mesh.position.x = cw.baseX + Math.sin(timeSec * 0.14 + cw.phase) * cw.amp;
      cw.mesh.position.z = cw.baseZ + Math.cos(timeSec * 0.11 + cw.phase) * cw.amp * 0.7;
    }

    // Circle soaring alpine golden eagles lazily over the gorges
    for (let i = 0; i < this.eagles.length; i++) {
      const e = this.eagles[i];
      const ang = timeSec * e.speed + e.phase;
      const nx = e.center.x + Math.cos(ang) * e.rad;
      const nz = e.center.z + Math.sin(ang) * e.rad;
      const ny = e.center.y + Math.sin(ang * 2.0) * 2.4;
      e.grp.position.set(nx, ny, nz);
      e.grp.rotation.set(0, -ang, 0.24);
      const flap = Math.sin(timeSec * 3.2 + e.phase) * 0.12;
      e.wL.rotation.z = 0.12 + flap;
      e.wR.rotation.z = -0.12 - flap;
    }

    // Grounded dynamic bike contact shadow hugging the trail directly under the rider
    if (this.bikeShadow && sample) {
      const groundY = riderPos.y - bikeHeight;
      this.bikeShadow.position.set(riderPos.x, groundY + 0.045, riderPos.z);
      this.bikeShadow.rotation.set(0, Math.atan2(sample.tangent.x, sample.tangent.z), 0);
      const hFactor = Math.min(1.0, bikeHeight / 4.2);
      const sc = 1.0 + hFactor * 0.95;
      this.bikeShadow.scale.set(sc, 1, sc);
      this.bikeShadow.material.opacity = Math.max(0.05, (0.52 - hFactor * 0.40) * (1.0 - tunnelWeight * 0.45));
    }

    return lampProximity;
  }
}
