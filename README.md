# APEX DESCENT v2

First-person GoPro-POV 4-biome downhill mountain biking game. Three.js r168 ES modules, vanilla JS, no build step. One unbroken 4.24 km line (554 m drop) through four biomes with no loading screens.

This is the clean v2 base (unified stitched terrain, PBR normal/roughness maps, fixed tunnel lighting, `map_blueprint.json`, target reference at `assets/ref/target_four_biomes.jpg`) plus the visual polish pass described under "What the polish pass changed".

---

## Play it locally

ES modules and the import map need HTTP (not `file://`). Node 18+ is all you need; the game has **no runtime dependencies** (Three.js r168 and the post-processing addons are vendored in `vendor/`).

```bash
npm run dev        # zero-dependency static server -> http://localhost:5173
npm test           # project self-check (needs `npm install` once, dev-only three)
```

Any static server works too, e.g. `npx serve .`.

### Controls

| Input | Action |
| --- | --- |
| `W` / `↑` | Aero tuck & pedal (less drag, more speed) |
| `S` / `↓` | Hydraulic brake (tightens carving, nose-dive) |
| `A` `D` / `←` `→` | Lean and carve |
| `Space` | Bunny hop / preload off crests and ramps |
| `Shift` | Sprint burst (drains the regenerating stamina bar) |
| `1` `2` `3` `4` | Quick-jump to Glacier / Canyon / Tunnel / Forest |
| `R` | Respawn at last checkpoint |
| `Esc` | Pause |

Best time is stored in `localStorage` under `apex_descent_best_time_v2`.

---

## The line

| Zone | Share | What you ride |
| --- | --- | --- |
| 01 GLACIER PEAK | 0 to 25 % | Narrow snow trail along a steep snow-dusted cliff (left) with a snowy drop and snow-laden spruce (right), 3 snow kickers, wind-blown snow dust |
| 02 CANYON HIGHWAY | 25 to 50 % | Two-lane asphalt with double-yellow centre line, W-beam guardrail and yellow chevron boards on the right, granite canyon wall on the left, 3 kickers, concrete tunnel portal ahead |
| 03 MOUNTAIN TUNNEL | 50 to 68 % | Arched ribbed concrete tunnel: sodium lamp fixtures every 28 m, 5 pooled warm `PointLight`s that track the nearest lamps, damp asphalt, crisp daylight exit portal |
| 04 ROOT SINGLETRACK | 68 to 100 % | Tight rooty forest singletrack, mossy banks, towering spruce, layered ferns/bushes, fallen logs, mist, 3 wooden kickers, valley finish arch |

Biome weights are cross-faded in `DownhillTrack.getBiomeWeights()` (25 %: 0.235 to 0.265, tunnel entry 0.492 to 0.504, tunnel exit 0.676 to 0.688). Those weights drive road half-width, banking, the unified terrain cross-section and the atmosphere presets together.

---

## Files

```
index.html              markup, import map (local vendor), HUD, overlays, quick-jump bar
styles.css              HUD, overlays, cockpit layer
map_blueprint.json      biome + camera + architecture blueprint (kept in sync with the code)
src/
  track.js              spline, baked samples, biome weights, unified cross-section getProfileHeightOffset(),
                        getWorldPoint(), kicker bumps, road half width
  world.js              the whole visible world: unified road/terrain strips with blended biome seams,
                        tunnel shell + portals + lamps + ribs + pooled lights, guardrail + chevrons,
                        kickers + finish arch, boulders + logs, cliff outcrops, instanced foliage,
                        sky dome + mountain ring + valley disc, per-frame horizon tint + lamp pools
  main.js               renderer, lights + rider-following shadow rig, atmosphere blending,
                        input, run state, post stack (RenderPass + UnrealBloomPass), debug hooks
  physics.js            BikePhysics: slope gravity, tuck/boost/brake, carving + curve force,
                        kicker launches, hop, landing dip, checkpoints (pure JS, Node-testable)
  cockpit.js            GoPro FOV 82 -> ~100, chatter, landing dip, banked roll, handlebar overlay animation
  particles.js          snow spray, speed particles
  audio.js              procedural Web Audio (wind, tyre, tunnel echo, landing thud)
  hud.js                zone badge, timer, progress, speed, stamina, toasts, overlays
vendor/                 three.module.js (r168), addons/postprocessing + addons/shaders, licenses
assets/                 art pack supplied with the project + assets/ref/target_four_biomes.jpg
scripts/serve.mjs       zero-dependency dev server
scripts/check.mjs       project self-check
.github/workflows/deploy.yml   GitHub Actions: run checks on push and pull requests
vercel.json             static hosting config + cache/security headers
```

---

## Protected architecture (do not break)

These are the v2 fixes the brief asks to preserve. `scripts/check.mjs` asserts each one statically, so a regression fails `npm test`.

- **Unified stitched terrain.** `DownhillTrack.getProfileHeightOffset(sample, u)` is the single cross-section for road, shoulder, cliff and bank; `_buildUnifiedRoadAndTerrain()` builds the road ribbon and both terrain sides from `getWorldPoint(sample, u)` with the same lateral offsets (`sideOffsets`), so road edges and cliffs share exact seam vertices. The test measures the height jump across the road edge: under 1 mm (0.74 mm, from floating point only). No floating hillsides, no sky gaps.
- **Tunnel lighting.** `ATMOSPHERE[2]` keeps `fogHex: 0x131110`, `sunInt: 0.06`, `hemiInt: 0.11`, exposure 0.98. Lamp fixtures are discrete meshes every 28 m; 5 pooled `PointLight(0xff9b38)` follow the nearest lamps. No yellow fog washout; bloom stays at threshold 1.08, strength 0.22.
- **No speed lines.** No radial streak overlay in markup, styles or shaders (the only post passes are `RenderPass` and `UnrealBloomPass`).
- **Foliage materials.** All five foliage instanced meshes use `alphaTest: 0.45`, `transparent: false`, `depthWrite: true`, `FrontSide` with both windings in the geometry, and crossed-quad geometry with exact aspect ratios: `createCrossedQuadGeometry(0.75, 1.0)` for 3:4 trees, `createCrossedQuadGeometry(1.0, 1.0)` for 1:1 ferns/bushes.

---

## What the polish pass changed

1. **Real-time shadows.** `renderer.shadowMap.enabled = true`, `PCFSoftShadowMap`. The sun is a `DirectionalLight` with a 2048 x 2048 shadow map over a +/-44 m orthographic box (about 4.3 cm per texel) that follows the rider 17 m ahead and snaps to the texel grid to stop shadow shimmer. The sun stands at about 64 degrees elevation, so shadows sit short and grounded under trees, boulders, outcrops, guardrail, chevrons, kickers, logs and the finish arch instead of blacking out whole canyon stretches. Terrain sides cast cliff shadows onto the road. Alpha-tested foliage casts tree-shaped and frond-shaped shadows (Three copies the map and `alphaTest` into the depth material), which gives the dappled canopy light on the forest trail. `__apex.setShadows(false)` toggles the pass for QA.
2. **Seamless biome transitions.** New `createBlendMaterial(matA, matB)`: a `MeshStandardMaterial` whose albedo, roughness map and normal map are blended per vertex by an `aBlend` attribute (1 = earlier biome, 0 = next biome). The 25 % seam (snow to canyon) is a +/-66 m strip and the 68 % seam (tunnel exit to forest) is a +/-60 m strip, each built as road + left terrain + right terrain with the same `getWorldPoint` vertices. The weight is perturbed by two fbm octaves plus a lateral wobble, so the snow line / mud line is a ragged organic edge rather than a straight stripe, and the UV tile scale morphs across the strip so texture spacing matches both neighbours.
3. **Environment depth.**
   - *Mountain ring + valley floor.* `mountain_backdrop.png` is cropped to its snow-peak band (rows 205 to 440) and wrapped on a 1500 m ring spanning -40 m to +260 m around the rider's altitude (peaks about 10 degrees above the horizon). The ring and the 2700 m valley disc use `fog: false` because FogExp2 at 1500 m is 99 % opaque; `update()` hand-tints them every frame (ring 40 % toward the biome fog colour, valley 82 %), so the peaks read as misty snow-capped ridges in Glacier and Canyon and go dark inside the tunnel. The disc rim projects above the ring's lower rim, so there is no horizon gap and no hard bottom cut-off when looking off a cliff.
   - *Cliff detail.* `_buildCliffOutcrops()` scatters crossed `cliff_rock.png` cards (5 to 11 m, alpha-tested, sunk into the slope) along the snow cliff and the canyon wall; a second, larger ledge-boulder row was added on both cliffs; boulders, logs and outcrops all cast shadows now.
   - *Tunnel.* Pooled lights raised to intensity 48, distance 40, decay 1.7; damp asphalt roughness 0.44 / metalness 0.14; tunnel wall roughness 0.84 with stronger concrete normal map; rib and portal concrete slightly lighter; lamp lens emissive 2.3 (just past the bloom threshold for a soft sodium halo); the exit portal glow is brighter and `toneMapped: false` so it stays crisp white daylight instead of grey.
   - *Forest.* Fog density 0.0031 to 0.0066 (visible mist at 60 to 120 m between trunks) with sun 1.55 / hemi 0.88 for contrast; two fern/bush layers per side (about 2.2x the instances); a far backdrop layer of 26 to 42 m spruce at 24 to 54 m out; denser mossy logs plus short deadfalls tucked beside the trail edge.
4. **Cockpit & feel.** The cockpit overlay, FOV ramp, chatter and banking were verified against the live build (see "Verification"). Physics numbers from the test: 0 to 106 km/h top speed on the highway, 143.9 s for the full line, kickers launch 0.9 to 1.2 s air, a flat-ground bunny hop at 15 m/s is 0.65 s, braking from 79 km/h reaches 14 km/h in 1.2 s.

---

## Verification

- `npm test` runs `scripts/check.mjs`: syntax of every module, every referenced asset exists, every DOM id exists, the import map and vendored addons resolve, the seven protected-architecture guards above, and a deterministic autopilot down the full line on the real `DownhillTrack` + `BikePhysics` (finish time, biome split, top speed, landings, no wall bounces, hop and brake curves, seam continuity).
- Browser check (headless Chromium, SwiftShader WebGL2, 1280 x 720): no console errors or failed asset loads were reported in the capture run. All four biomes and both seams were captured using debug hooks; the `2` quick-jump key was tested separately.
- **FPS was not measured on a real GPU** (the QA machine only has software rendering). Budget notes: one 2048 shadow pass of the casters, five foliage instanced draws, 5 pooled point lights only inside the tunnel, bloom at half/quarter res. Please confirm 60 FPS on your target hardware.

### Debug hooks (`window.__apex`)

- `__apex.debugJump(t, speed)` teleports to a fraction of the line (0 to 1) with a given speed.
- `__apex.debugFreeze = true` holds the simulation while the scene keeps rendering (screenshots).
- `__apex.setShadows(false)` toggles the shadow pass.
- `__apex.track`, `__apex.physics`, `__apex.world`, `__apex.renderer`, `__apex.scene`, `__apex.camera`.

---

## Deploy

**Vercel:** push the folder to GitHub, import the repo in Vercel (framework preset *Other*, no build command, output = repo root). `vercel.json` sets `installCommand: npm install --omit=dev`, clean URLs and cache headers. Or `npx vercel --prod` from the folder.

**GitHub Actions:** `.github/workflows/deploy.yml` runs `npm test` on pushes and pull requests. It does not deploy automatically. Configure Vercel deployment separately and follow your production approval process.

**GitHub Pages:** Settings -> Pages -> deploy from `main` / root (`.nojekyll` included; every path is relative).

## Credits and licenses

- Game code: MIT (see `LICENSE`).
- Three.js r168 and its post-processing addons: MIT, three.js authors (see `vendor/THREE-LICENSE.txt`).
- Art under `assets/` was supplied with the project brief and is not covered by the MIT license.
