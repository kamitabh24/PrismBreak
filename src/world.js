import * as THREE from 'three';
import { hash2, fbm2D, smoothstep } from './track.js';

function loadTex(loader, path, { srgb = true, repeatX = 1, repeatY = 1, anisotropy = 8 } = {}) {
  const tex = loader.load(path);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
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
function createBlendMaterial(matA, matB) {
  const mat = new THREE.MeshStandardMaterial({
    map: matA.map,
    normalMap: matA.normalMap || null,
    normalScale: (matA.normalScale || new THREE.Vector2(1, 1)).clone(),
    roughnessMap: matA.roughnessMap || null,
    roughness: 1.0,
    metalness: (matA.metalness + matB.metalness) * 0.5,
    color: 0xffffff, // colours are applied per texture inside the shader
  });
  const uniforms = {
    apexMapB: { value: matB.map },
    apexNormalB: { value: matB.normalMap || matB.map },
    apexRoughB: { value: matB.roughnessMap || matB.map },
    apexColorA: { value: (matA.color || new THREE.Color(0xffffff)).clone() },
    apexColorB: { value: (matB.color || new THREE.Color(0xffffff)).clone() },
    apexRoughA: { value: matA.roughness },
    apexRoughBScale: { value: matB.roughness },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aBlend;\nvarying float vApexBlend;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvApexBlend = aBlend;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', [
        '#include <common>',
        'uniform sampler2D apexMapB;',
        'uniform sampler2D apexNormalB;',
        'uniform sampler2D apexRoughB;',
        'uniform vec3 apexColorA;',
        'uniform vec3 apexColorB;',
        'uniform float apexRoughA;',
        'uniform float apexRoughBScale;',
        'varying float vApexBlend;',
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
      .replace('#include <normal_fragment_maps>', [
        '#ifdef USE_NORMALMAP_TANGENTSPACE',
        '\tvec3 apexN = mix( texture2D( apexNormalB, vNormalMapUv ).xyz * 2.0 - 1.0, texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0, smoothstep( 0.08, 0.92, vApexBlend ) );',
        '\tapexN.xy *= normalScale;',
        '\tnormal = normalize( tbn * apexN );',
        '#endif',
      ].join('\n\t'));
  };
  mat.customProgramCacheKey = () => 'apex-biome-blend-v1';
  return mat;
}

export class ApexWorld {
  constructor(scene, track) {
    this.scene = scene;
    this.track = track;
    this.loader = new THREE.TextureLoader();
    this.tunnelLamps = [];
    this.tunnelPointLights = [];
    this.horizonGroup = null;
    this.exitGlowMesh = null;

    this._initTexturesAndMaterials();
    this._buildSkyAndHorizon();
    this._buildUnifiedRoadAndTerrain();
    this._buildTunnelStructure();
    this._buildGuardrailAndChevrons();
    this._buildKickersAndFinishArch();
    this._buildBouldersAndLogs();
    this._buildCliffOutcrops();
    this._buildFoliage();
  }

  _initTexturesAndMaterials() {
    const L = this.loader;

    // Zone 1: Snow trail & snow-dusted granite cliffs
    const snowTrailMap = loadTex(L, 'assets/tex/snow_trail.jpg', { srgb: true });
    const snowTrailN   = loadTex(L, 'assets/tex/snow_trail_n.jpg', { srgb: false });
    const snowTrailR   = loadTex(L, 'assets/tex/snow_trail_r.jpg', { srgb: false });
    const snowRockMap  = loadTex(L, 'assets/tex/snow_rock.jpg', { srgb: true });
    const snowRockN    = loadTex(L, 'assets/tex/snow_rock_n.jpg', { srgb: false });

    // Zone 2: Mountain canyon asphalt & dark granite cliff
    const roadMap      = loadTex(L, 'assets/tex/highway_road.jpg', { srgb: true });
    const roadN        = loadTex(L, 'assets/tex/highway_road_n.jpg', { srgb: false });
    const roadR        = loadTex(L, 'assets/tex/highway_road_r.jpg', { srgb: false });
    const canyonRock   = loadTex(L, 'assets/tex/canyon_rock.jpg', { srgb: true });
    const canyonRockN  = loadTex(L, 'assets/tex/canyon_rock_n.jpg', { srgb: false });

    // Zone 3: Concrete tunnel wall
    const tunnelMap    = loadTex(L, 'assets/tex/tunnel_wall.jpg', { srgb: true });
    const tunnelN      = loadTex(L, 'assets/tex/tunnel_wall_n.jpg', { srgb: false });

    // Zone 4: Rooty forest singletrack & dark damp mossy forest floor
    const rootsMap     = loadTex(L, 'assets/tex/forest_roots_trail.jpg', { srgb: true });
    const rootsN       = loadTex(L, 'assets/tex/forest_roots_trail_n.jpg', { srgb: false });
    const rootsR       = loadTex(L, 'assets/tex/forest_roots_trail_r.jpg', { srgb: false });
    const forestFlr    = loadTex(L, 'assets/tex/forest_floor.jpg', { srgb: true });
    const forestFlrN   = loadTex(L, 'assets/tex/forest_floor_n.jpg', { srgb: false });
    const mossyWood    = loadTex(L, 'assets/tex/mossy_wood.jpg', { srgb: true });

    this.mats = {
      roadSnow: new THREE.MeshStandardMaterial({
        map: snowTrailMap, normalMap: snowTrailN, normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: snowTrailR, roughness: 0.88, metalness: 0.02,
      }),
      roadHighway: new THREE.MeshStandardMaterial({
        map: roadMap, normalMap: roadN, normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: roadR, roughness: 0.78, metalness: 0.04,
      }),
      roadTunnel: new THREE.MeshStandardMaterial({
        map: roadMap, normalMap: roadN, normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: roadR, color: 0xb2b0ab, roughness: 0.44, metalness: 0.14,
      }),
      roadForest: new THREE.MeshStandardMaterial({
        map: rootsMap, normalMap: rootsN, normalScale: new THREE.Vector2(1.15, 1.15),
        roughnessMap: rootsR, roughness: 0.72, metalness: 0.04,
      }),

      terrainSnowCliff: new THREE.MeshStandardMaterial({
        map: snowRockMap, normalMap: snowRockN, normalScale: new THREE.Vector2(1.25, 1.25),
        roughness: 0.90, metalness: 0.02,
      }),
      terrainSnowValley: new THREE.MeshStandardMaterial({
        map: snowTrailMap, normalMap: snowTrailN, normalScale: new THREE.Vector2(0.65, 0.65),
        color: 0xeaf0f6, roughness: 0.88, metalness: 0.02,
      }),
      terrainCanyon: new THREE.MeshStandardMaterial({
        map: canyonRock, normalMap: canyonRockN, normalScale: new THREE.Vector2(1.3, 1.3),
        color: 0xc2c4c6, roughness: 0.92, metalness: 0.03,
      }),
      terrainForest: new THREE.MeshStandardMaterial({
        map: forestFlr, normalMap: forestFlrN, normalScale: new THREE.Vector2(1.1, 1.1),
        color: 0xb4b8ae, roughness: 0.95, metalness: 0.0,
      }),

      tunnelWall: new THREE.MeshStandardMaterial({
        map: tunnelMap, normalMap: tunnelN, normalScale: new THREE.Vector2(1.4, 1.4),
        color: 0x99938b, roughness: 0.84, metalness: 0.04,
      }),
      tunnelPortal: new THREE.MeshStandardMaterial({
        map: tunnelMap, normalMap: tunnelN, normalScale: new THREE.Vector2(1.25, 1.25),
        color: 0x837f79, roughness: 0.86, metalness: 0.05,
      }),
      wood: new THREE.MeshStandardMaterial({
        map: mossyWood, roughness: 0.92, metalness: 0.02,
      }),
      guardrail: new THREE.MeshStandardMaterial({
        color: 0x82888d, roughness: 0.62, metalness: 0.45,
      }),
      guardrailPost: new THREE.MeshStandardMaterial({
        color: 0x52575c, roughness: 0.78, metalness: 0.35,
      }),
      chevron: new THREE.MeshStandardMaterial({
        map: loadTex(L, 'assets/tex/chevron_sign.png', { srgb: true, repeatX: 1, repeatY: 1 }),
        transparent: false, alphaTest: 0.4, roughness: 0.75, metalness: 0.08, side: THREE.DoubleSide,
      }),
    };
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
    const skyTex = this.loader.load('assets/sky/alpine_sky.jpg');
    skyTex.colorSpace = THREE.SRGBColorSpace;
    skyTex.wrapS = THREE.RepeatWrapping;
    skyTex.wrapT = THREE.ClampToEdgeWrapping;
    skyTex.generateMipmaps = false;
    skyTex.minFilter = THREE.LinearFilter;

    this.horizonGroup = new THREE.Group();
    this.horizonGroup.position.set(0, 0, 0);

    const skyGeo = new THREE.SphereGeometry(2600, 48, 24);
    const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false });
    const skyMesh = new THREE.Mesh(skyGeo, skyMat);
    skyMesh.renderOrder = -10;
    this.horizonGroup.add(skyMesh);

    // Distant snow-capped alpine mountain range ring (mountain_backdrop.png)
    const mtnTex = this.loader.load('assets/tex/mountain_backdrop.png');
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
    const RING_BOTTOM = -40;                    // ring lower rim, just under eye level
    const RING_H = 300;                         // peaks reach +260 m -> ~9.8 deg above the horizon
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
    ringMesh.position.y = RING_BOTTOM + RING_H / 2; // +110
    ringMesh.renderOrder = -5;
    ringMesh.frustumCulled = false;
    this.horizonGroup.add(ringMesh);

    // Misty valley floor disc. Its rim (2700 m out, 60 m below eye level -> 1.27 deg
    // down) projects ABOVE the ring's bottom rim (40 m at 1500 m -> 1.53 deg down),
    // so the disc hides the ring's lower edge completely: no horizon gap and no
    // hard bottom cut-off when looking down off a cliff.
    const valleyGeo = new THREE.CircleGeometry(2700, 64);
    valleyGeo.rotateX(-Math.PI / 2);
    this.valleyMat = new THREE.MeshBasicMaterial({ color: 0x8d9aa6, fog: false, depthWrite: true, depthTest: true });
    const valleyDisc = new THREE.Mesh(valleyGeo, this.valleyMat);
    valleyDisc.position.y = -60;
    valleyDisc.renderOrder = -6;
    valleyDisc.frustumCulled = false;
    this.horizonGroup.add(valleyDisc);

    // Base colours (linear) the per-frame tint blends from
    this.ringBase = new THREE.Color(0xffffff);
    this.valleyBase = [
      new THREE.Color(0xdde6ee), // Glacier: snowfield haze
      new THREE.Color(0x6f7f79), // Canyon: pine valley in mist
      new THREE.Color(0x131110), // Tunnel (unseen)
      new THREE.Color(0x4d5d52), // Forest: dark mossy valley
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
      snowToHighwayRoad: createBlendMaterial(this.mats.roadSnow, this.mats.roadHighway),
      snowToCanyonCliff: createBlendMaterial(this.mats.terrainSnowCliff, this.mats.terrainCanyon),
      snowToCanyonValley: createBlendMaterial(this.mats.terrainSnowValley, this.mats.terrainCanyon),
      tunnelToForestRoad: createBlendMaterial(this.mats.roadTunnel, this.mats.roadForest),
      canyonToForestTerrain: createBlendMaterial(this.mats.terrainCanyon, this.mats.terrainForest),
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

    // Yellow-black Corner Chevron Signs on canyon bends!
    const signBoardGeo = new THREE.PlaneGeometry(0.95, 1.18);
    const signPostGeo  = new THREE.CylinderGeometry(0.04, 0.04, 2.2, 6);
    const chevrons = [];
    for (let i = i0 + 8; i <= i1 - 8; i += 9) {
      const s = this.track.samples[i];
      if (Math.abs(s.curvature) > 0.0022) {
        chevrons.push(s);
      }
    }
    const boardInst = new THREE.InstancedMesh(signBoardGeo, this.mats.chevron, chevrons.length);
    const sPostInst = new THREE.InstancedMesh(signPostGeo, this.mats.guardrailPost, chevrons.length);

    chevrons.forEach((s, idx) => {
      const p = this.track.getWorldPoint(s, s.halfW + 1.05);
      dummy.position.set(p.x, p.y + 1.85, p.z);
      // Face oncoming rider (opposite to tangent)
      dummy.lookAt(dummy.position.clone().sub(s.tangent));
      dummy.scale.set(s.curvature > 0 ? -1 : 1, 1, 1);
      dummy.updateMatrix();
      boardInst.setMatrixAt(idx, dummy.matrix);

      dummy.scale.set(1, 1, 1);
      dummy.position.set(p.x, p.y + 0.85, p.z);
      dummy.updateMatrix();
      sPostInst.setMatrixAt(idx, dummy.matrix);
    });
    boardInst.instanceMatrix.needsUpdate = true;
    sPostInst.instanceMatrix.needsUpdate = true;
    boardInst.castShadow = true;
    sPostInst.castShadow = true;
    this.scene.add(boardInst, sPostInst);
  }

  /**
   * Snow Kickers (Zone 1), Wooden Timber Kicker Ramps (Zone 4) & Valley Finish Arch (100%)
   */
  _buildKickersAndFinishArch() {
    for (const k of this.track.kickers) {
      const ks = k.t * this.track.totalLength;
      const segs = 10;
      const halfW = 1.45;
      const pos = [];
      const uvs = [];
      const idx = [];

      for (let r = 0; r <= segs; r++) {
        const frac = r / segs;
        const s = ks + frac * k.len;
        const sample = this.track.sampleAtS(s);
        const h = frac < 0.88 ? Math.pow(frac / 0.88, 1.55) * k.height : k.height * (1.0 - (frac - 0.88) / 0.12);
        const pL = this.track.getWorldPoint(sample, -halfW);
        const pR = this.track.getWorldPoint(sample,  halfW);
        pL.y += h + 0.04;
        pR.y += h + 0.04;
        pos.push(pL.x, pL.y, pL.z, pR.x, pR.y, pR.z);
        uvs.push(0, frac * 3, 1, frac * 3);
      }
      for (let r = 0; r < segs; r++) {
        const a = r * 2, b = a + 1, c = a + 2, d = a + 3;
        idx.push(a, b, c, b, d, c);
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
    pL.castShadow = pR.castShadow = beam.castShadow = true;
    archGrp.add(pL, pR, beam);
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
          forestMats.push(dummy.matrix.clone());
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
    const snowMat = makeMat(0xe6edf5);
    const canyonMat = makeMat(0xb0aeaa);

    // cliff_rock.png is 1344 x 756 -> 1.6 : 1.0 keeps the silhouette undistorted
    const geo = createCrossedQuadGeometry(1.6, 1.0);
    const snowList = [];
    const canyonList = [];
    const dummy = new THREE.Object3D();
    const N = this.track.sampleCount;

    for (let i = 8; i < N - 8; i++) {
      const s = this.track.samples[i];
      const t = s.t;
      if (t >= 0.238 && t <= 0.252) continue;              // keep the 25% blend strip clean
      if (t >= 0.49 || i % 2 !== 0) continue;              // only zones 1 & 2, every other sample
      const r1 = hash2(i * 2.37, 51.7);
      const r2 = hash2(i * 5.91, 13.3);
      const r3 = hash2(i * 7.73, 29.9);
      if (r1 < 0.22) continue;

      const d = 1.15 + r2 * 4.6;                            // metres up the cliff from the road edge
      const p = this.track.getWorldPoint(s, -(s.halfW + d));
      const h = (t < 0.25 ? 5.2 : 6.4) + r3 * 5.2;          // 5 - 11 m tall outcrops
      dummy.position.set(p.x, p.y - h * 0.3, p.z);          // sunk into the slope so the base is buried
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
    const makeFoliageMat = (path) => new THREE.MeshStandardMaterial({
      map: loadTex(L, path, { srgb: true, repeatX: 1, repeatY: 1 }),
      alphaTest: 0.45,
      transparent: false,
      depthWrite: true,
      side: THREE.FrontSide, // cards carry both windings (see createCrossedQuadGeometry)
      roughness: 0.88,
      metalness: 0.0,
    });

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

    const pushItem = (list, x, y, z, scale, rotY, shade) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      list.push({ mat: dummy.matrix.clone(), shade });
    };

    const N = this.track.sampleCount;

    for (let i = 3; i < N - 3; i++) {
      const s = this.track.samples[i];
      const t = s.t;
      if (t >= 0.495 && t <= 0.684) continue; // never place trees inside tunnel!

      const h1 = hash2(i * 1.37, 11.1);
      const h2 = hash2(i * 2.71, 23.7);
      const h3 = hash2(i * 4.19, 37.3);

      // --- ZONE 1: GLACIER PEAK (Snow-dusted alpine pines along valley drop & upper ridge) ---
      if (t < 0.25) {
        if (i % 2 === 0 && h1 > 0.22) {
          const u = s.halfW + 3.2 + h2 * 38.0;
          const p = this.track.getWorldPoint(s, u);
          pushItem(snowyList, p.x, p.y - 1.1, p.z, 11 + h3 * 10, h1 * 6.28, 0.92 + h2 * 0.12);
        }
        if (i % 4 === 0 && h2 > 0.50) {
          const u = -(s.halfW + 14.0 + h1 * 32.0);
          const p = this.track.getWorldPoint(s, u);
          pushItem(snowyList, p.x, p.y - 1.4, p.z, 10 + h3 * 9, h2 * 6.28, 0.88 + h1 * 0.12);
        }
      }
      // --- ZONE 2: CANYON HIGHWAY (Pines on right gorge drop + high on canyon rim) ---
      else if (t < 0.495) {
        if (h1 > 0.20) {
          const u = s.halfW + 3.0 + h2 * 44.0;
          const p = this.track.getWorldPoint(s, u);
          const list = h3 > 0.45 ? spruceList : pineList;
          pushItem(list, p.x, p.y - 1.3, p.z, 14 + h3 * 13, h1 * 6.28, 0.78 + h2 * 0.22);
        }
        if (i % 3 === 0 && h2 > 0.45) {
          const u = -(s.halfW + 22.0 + h1 * 38.0);
          const p = this.track.getWorldPoint(s, u);
          pushItem(spruceList, p.x, p.y - 1.6, p.z, 13 + h3 * 11, h2 * 6.28, 0.74 + h1 * 0.22);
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
          pushItem(list, p.x, p.y - 1.5, p.z, scale, rk2 * 6.28, 0.66 + rk1 * 0.24);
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
          pushItem(list, p.x, p.y - 2.2, p.z, 26 + rb2 * 16, rb1 * 6.28, 0.52 + rb2 * 0.16);
        }

        // Dense roadside ferns & bushes: two layers per side (edge fronds + back bank clumps)
        for (const side of [-1, 1]) {
          const rf1 = hash2(i * 7.1 + side * 4.3, 29.1);
          const rf2 = hash2(i * 2.3 + side * 8.9, 41.3);
          if (rf1 > 0.12) {
            const u = side * (s.halfW + 0.5 + rf2 * 4.6);
            const p = this.track.getWorldPoint(s, u);
            const list = rf1 > 0.50 ? fernList : bushList;
            pushItem(list, p.x, p.y - 0.28, p.z, 1.5 + rf2 * 1.5, rf1 * 6.28, 0.72 + rf2 * 0.24);
          }
          const rf3 = hash2(i * 3.7 + side * 6.1, 53.7);
          if (rf3 > 0.40) {
            const u = side * (s.halfW + 3.4 + rf3 * 5.6);
            const p = this.track.getWorldPoint(s, u);
            const list = rf3 > 0.70 ? bushList : fernList;
            pushItem(list, p.x, p.y - 0.34, p.z, 1.9 + rf1 * 1.6, rf3 * 6.28, 0.62 + rf2 * 0.26);
          }
        }
      }
    }

    const buildInst = (geo, mat, list) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((item, idx) => {
        im.setMatrixAt(idx, item.mat);
        color.setRGB(item.shade, item.shade, item.shade);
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
  }

  /**
   * Update dynamic world elements per frame:
   * - Keep sky & distant mountain horizon centered on rider XZ
   * - Snap 5 pooled warm sodium PointLights to nearest tunnel lamps
   * - Return tunnel lamp proximity factor [0..1] for subtle warm glow on bike handlebars
   */
  update(riderPos, riderS, tunnelWeight, biomeWeights = null) {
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
        // Valley: 82% fog colour = far hazy floor; ring: 45% fog = misty peaks (still readable)
        c.copy(v).lerp(fog, 0.82).multiplyScalar(tunnelDim);
        this.valleyMat.color.copy(c);
        c.copy(this.ringBase).lerp(fog, 0.40).multiplyScalar(tunnelDim);
        this.ringMat.color.copy(c);
      }
    }

    let lampProximity = 0;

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
          pl.position.set(lp.pos.x, lp.pos.y - 0.55, lp.pos.z);
          pl.intensity = 48.0 * tunnelWeight;
        } else {
          pl.intensity = 0;
        }
      }
    } else {
      for (const pl of this.tunnelPointLights) pl.intensity = 0;
    }

    return lampProximity;
  }
}
