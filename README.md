# APEX DESCENT v16 (PC + MOBILE CROSS-PLATFORM EDITION)

First-person GoPro-POV 4-biome downhill mountain biking game. Three.js r168 ES modules, vanilla JS, no build step. One unbroken 4.24 km line (555 m net drop) through four biomes with no loading screens, sculpted with real uphill pinches, rollers, crest launches and 19 kicker ramps, finished by an ultra-real camera colour grade.

This is the clean v2 base (unified stitched terrain, PBR normal/roughness maps, fixed tunnel lighting, `map_blueprint.json`, target reference at `assets/ref/target_four_biomes.jpg`) plus the shadow/seam/environment polish pass and the v3 cockpit, jump, lighting and colour-grade pass (sections below).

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
| `Space` | Bunny hop / preload off crests and ramps (the bar drops away, the fork pops) |
| `W` / `S` while airborne | Pitch the bike nose-down / nose-up to line up the landing |
| `Shift` | Sprint burst (drains the regenerating stamina bar) |
| `1` `2` `3` `4` | Quick-jump to Glacier / Canyon / Tunnel / Forest |
| `R` | Respawn at last checkpoint |
| `Esc` | Pause |

### On a phone or tablet (touch controls appear automatically)

| Touch | Action |
|---|---|
| Hold `◀` / `▶` (bottom left) | Steer and carve |
| Drag a thumb left / right anywhere on the 3D view | Analog swipe steering (16 % dead zone, full lock at about 16 % of the short screen edge) |
| Flick a thumb upwards on the 3D view | Bunny hop |
| `HOP` | Bunny hop / kicker pop |
| `BRAKE` (hold) | Hydraulic brake |
| `TUCK` (hold) | Aero tuck and pedal |
| `BOOST` (hold) | Sprint burst |
| `❚❚` (top right) | Pause / resume |
| Biome tabs (top right) | Jump to any biome |

All buttons use Pointer Events with pointer capture, so multi-touch works (left thumb steering while the right thumb brakes), a thumb sliding off a button releases it cleanly, and a Bluetooth keyboard still works alongside the screen controls. Moving the app to the background pauses the run and releases every input. In portrait a small "turn your phone sideways" hint fades in for a few seconds; the game stays playable in both orientations.

Best time is stored in `localStorage` under `apex_descent_best_time_v2`.

---

## The line

| Zone | Share | What you ride |
| --- | --- | --- |
| 01 GLACIER PEAK | 0 to 25 % | Narrow snow trail along a steep snow-dusted cliff (left) with a snowy drop and snow-laden spruce (right), 5 snow kickers, two roller crests that pop the bike, two uphill pinches (68 m and 60 m), wind-blown snow dust |
| 02 CANYON HIGHWAY | 25 to 50 % | Two-lane asphalt with double-yellow centre line, W-beam guardrail and yellow chevron boards on the right, granite canyon wall on the left, 4 timber kickers (the 2.10 m mega ramp is the big one), `THE WALL` 90 m climb followed by a steep launch, concrete tunnel portal ahead |
| 03 MOUNTAIN TUNNEL | 50 to 68 % | Arched ribbed concrete tunnel: sodium lamp fixtures every 28 m, 5 pooled warm `PointLight`s that track the nearest lamps, damp asphalt, gentle rollers, 2 timber kickers, crisp daylight exit portal |
| 04 ROOT SINGLETRACK | 68 to 100 % | Tight rooty forest singletrack, mossy banks, towering spruce, layered ferns/bushes, fallen logs, mist, 8 timber kickers, three punchy climbs (48 m, 52 m, 80 m), sprint finish, valley finish arch |

Biome weights are cross-faded in `DownhillTrack.getBiomeWeights()` (25 %: 0.235 to 0.265, tunnel entry 0.492 to 0.504, tunnel exit 0.676 to 0.688). Those weights drive road half-width, banking, the unified terrain cross-section and the atmosphere presets together.

---

## Files

```
index.html              markup, import map (local vendor), HUD, start + finish overlays, quick-jump bar
styles.css              HUD, start + finish overlays (vignette / tunnel wash / cockpit are rendered in WebGL)
map_blueprint.json      biome + camera + architecture blueprint (kept in sync with the code)
src/
  track.js              spline, baked samples, biome weights, unified cross-section getProfileHeightOffset(),
                        getWorldPoint(), kicker bumps, road half width
  world.js              the whole visible world: unified road/terrain strips with blended biome seams,
                        tunnel shell + portals + lamps + ribs + pooled lights, guardrail + chevrons,
                        kickers + finish arch, boulders + logs, cliff outcrops, instanced foliage,
                        sky dome + mountain ring + valley disc, per-frame horizon tint + lamp pools
  main.js               renderer, lights + rider-following shadow rig, atmosphere + colour-grade
                        presets, PMREM sky environment, input, run state,
                        post stack (RenderPass -> UnrealBloomPass -> GradePass), debug hooks
  grade.js              GradePass: exposure -> ACES filmic -> sRGB -> per-biome colour grade
                        (temperature, contrast, saturation, split toning) -> lens vignette, grain,
                        subtle chromatic aberration, tunnel sodium-lamp wash
  physics.js            BikePhysics: slope gravity, tuck/boost/brake, carving + curve force,
                        kicker launches, hop, air pitch control, landing dip, checkpoints (pure JS)
  cockpit.js            GoPro 3D cockpit viewmodel parented to the camera: swept 780 mm bar, stem,
                        grips, brake levers, gloved hands, IK arms, fork, spoked knobby front wheel;
                        steering around the 66 degree head-tube axis, lever squeeze, fork travel,
                        hop drop + air pitch, chatter, wheel spin
  particles.js          snow spray, speed particles, landing dust burst
  audio.js              procedural Web Audio (wind, tyre, tunnel echo, landing thud)
  hud.js                zone badge, timer, progress, speed, stamina, toasts, overlays
  quality.js            device capability tiers (high / mobile / low): DPR cap, pixel budget,
                        MSAA samples, shadow map size, anisotropy, bloom scale; ?q= / ?fixed= / ?msaa= QA overrides
  touch.js              TouchControls: steer + action buttons, analog swipe steering, flick-to-hop,
                        multi-touch pointer tracking, pause button, portrait rotate hint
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
- **Tunnel lighting.** `ATMOSPHERE[2]` keeps `fogHex: 0x131110`, `sunInt: 0.06`, `hemiInt: 0.14`, exposure 1.10, environment 0.06. Lamp fixtures are discrete meshes every 28 m; 5 pooled `PointLight(0xff9b38)` (intensity 90, distance 40, decay 1.7) follow the nearest lamps. No yellow fog washout; bloom stays gentle (strength 0.25, radius 0.50, threshold 0.98) and is now tone-mapped with the scene instead of added on top of the display image.
- **No speed lines.** No radial streak overlay in markup, styles or shaders (the post chain is `RenderPass` -> `UnrealBloomPass` -> one custom `GradePass`; no `ShaderPass`, `FilmPass` or `AfterimagePass`).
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

## What the v3 pass changed (cockpit, jumps, lighting, colour grade)

1. **The flat cockpit PNG is gone.** `src/cockpit.js` is now a real 3D bike front end parented to the camera: a swept 780 mm riser handlebar (variable-radius tube along a Catmull-Rom centreline), stem, head tube, top/down tubes, ribbed rubber grips with orange lock-on collars, brake levers on pivots, shifter pods, gloved hands built from capsule fingers/thumb wrapped around each grip, two-bone IK forearms with orange sleeves, fork crown, chrome stanchions, fork lowers and a 29-inch spoked knobby front wheel. It is lit by the same sun, hemisphere light, PMREM sky and tunnel lamps as the world, so it sits inside the scene lighting rather than on top of it.
   - Steering: `steerGroup.rotation.y` turns the bar, grips, levers, hands, fork and wheel around the 66 degree head-tube axis. Max bar angle falls from 32 degrees at low speed to 10 degrees at 106 km/h and adds a little high-speed counter-steer; the arm IK re-solves so one wrist pushes forward and the other pulls back.
   - Braking: the lever blades squeeze 0.22 rad toward the grips in about 0.1 s and the fork dives.
   - Jumps: on a hop or kicker lip the front end drops away from the eye, the nose springs up (pitch spring) and the fork extends; on landing the fork compresses up to 5 cm, the bar dips and the nose settles. In the air `W`/`S` pitch the bike down/up (up to 24 degrees) and the camera follows, so you can level the bike before touchdown. Landings throw a dust/snow burst (`particles.burst`).
   - Speed: the wheel spins at the true rolling rate (`distance / 0.368 m`); trail chatter vibrates the bar but the eye absorbs more than the bike, as on a real fork.
   - The rig is scaled about the bar plane so the bar spans about 70 % of the frame width and keeps that presence while the world FOV widens from 82 to about 97 degrees.
2. **Proper HDR finishing.** The scene now renders into a linear half-float buffer; bloom is added in HDR and a single `GradePass` does exposure -> ACES filmic tone map -> sRGB transfer, then the grade in display space: per-biome temperature/tint, contrast with a gentle S-curve, saturation, black lift, split toning (cool shadows, warm highlights), lens vignette, fine sensor grain, slight corner chromatic aberration that grows a little with speed, and a warm sodium-lamp wash inside the tunnel. Every value is blended from the four `ATMOSPHERE` presets, so biome seams cross-fade the grade too. The old CSS vignette and tunnel-glow divs were removed.
3. **Sky environment lighting.** The 360 alpine sky is pre-filtered once with `PMREMGenerator` into `scene.environment`; per-biome `environmentIntensity` (0.42 glacier, 0.50 canyon, 0.06 tunnel, 0.42 forest) gives every PBR material sky reflections and image-based fill: wet tunnel asphalt, guardrail, chrome fork stanchions, painted frame, snow and the cockpit all pick up specular response they did not have before.
4. **Rebalanced lights to the reference targets.** Measured mean frame luminance (0-255) of the final 1280 x 720 captures against `assets/ref/target_four_biomes.jpg`: glacier 119 (target 124), canyon 74 (target 83), forest 38 (target 53 and the brightest panel of the four), tunnel 21 mid-tunnel (the reference tunnel panel shows the daylight exit, not the deep interior). The v2 base measured 119 / 65 / 26 / 23. The tunnel lamps went from 48 to 90 intensity so pools read on the walls between the 28 m fixtures without any fog washout; the forest got sun 2.55, hemisphere 1.50, environment 0.52 and a lighter fog colour so the mist carries light instead of crushing to black.

---

## What the v4 pass changed (mobile support, credits, realism)

1. **Mobile / touch support.** A new touch layer renders only when the primary pointer is a finger (`body.has-touch`): round ◀ ▶ steering buttons bottom-left, a 2 x 2 action cluster (TUCK / BOOST / BRAKE / HOP) bottom-right, a pause button top-right, and the speed/stamina panel repositions under the biome tabs so the thumbs own the bottom corners. Swipe anywhere on the 3D view for analog steering and flick up to hop. Pointers are tracked per `pointerId` (multi-touch safe). All IDs stay inside the existing static-check and DOM-id guards.
2. **Quality tiers and resizing.** `src/quality.js` picks high (desktop: 1.75x DPR cap, 4x MSAA, 2048 shadow map, 16x anisotropy), mobile (phone/tablet: 1.5x DPR cap, 2x MSAA, 1024 shadow map, 8x anisotropy, 0.6x bloom) or low (small/old phones: 1.0x DPR, no MSAA, 512 shadow map, 4x anisotropy, 0.5x bloom). A pixel budget keeps the internal buffer under ~4.6 / 2.6 / 1.4 megapixels. If a phone still cannot hold a playable frame rate, adaptive resolution steps the internal pixel ratio down by 16 % per 2.5 s window (never below 0.6x; disabled by `?fixed=1`). Resizing handles `resize`, `orientationchange` and `visualViewport` (mobile URL bar). QA overrides: `?q=high|mobile|low`, `?msaa=0..4`, `?fixed=1`, `?touch=1`.
3. **MSAA where the pixels are made.** With post-processing the default canvas antialias flag does nothing, so the composer's HDR half-float render targets now carry MSAA samples (4x / 2x / off). Geometry edges in the HDR buffer are resolved before bloom and grading. The default framebuffer is `antialias: false`.
4. **Eye adaptation.** Exposure follows the biome target with a lag (slower into the dark tunnel, faster out into daylight), so leaving the tunnel gives a short natural over-bright settle. Teleports and restarts snap instead of animating.
5. **Bounce fill + anisotropy + dithering.** A shadowless upward directional light adds the light bounced off snow, rock and asphalt onto the bike and cliffs (per biome: 0.44 / 0.20 / 0.00 / 0.12). Every material texture is raised to the tier's max anisotropic filtering (16x on desktop). The grade pass adds triangular 1-LSB dithering before the 8-bit output to kill banding in sky, fog and tunnel gradients.
6. **Portrait FOV.** On narrow aspects the camera widens the vertical FOV (up to 120 degrees) to protect the horizontal framing, and the cockpit FOV compensation keeps the bar a steady size.
7. **Credits.** "Developed by Amitabh Kumar" links to https://www.linkedin.com/in/kamitabh/ on the start, finish and pause cards; `meta name="author"`, `manifest.webmanifest` and theme/apple meta tags added.

---

## What the v5 pass changed (uphill, rollers, crest launches, more jumps)

1. **The line climbs now.** The elevation is authored as a grade profile (`GRADE_KEYS` in `src/track.js`, 420 control points every 10 m, 4.2 km horizontally and 4255 m of 3D line). It keeps the same S-bends and the same 555 m net drop, but adds uphill pinches (glacier 68 m and 60 m, canyon `THE WALL` 90 m at up to 8.8 %, forest 48 / 52 / 80 m), rollers, and a steep drop right after every crest. A linear tilt normalises the net drop to 555 m so the authored shapes are untouched. 492 m of the line is above 5 % grade and the steepest climb is 9.5 %.
2. **Physics reads the real slope.** `slopeDown = -sample.tangent.y` (the old 0.02 floor is gone), so a climb genuinely bleeds speed (the test measures 98 to 66 km/h up the canyon wall without pedalling) and holding `W` (pedal) keeps you driving. Under jogging pace on a climb the rider runs the bike up (`minClimbSpeed` 2.6 m/s), so a pinch can never stall you and you never roll backwards. The HUD shows a live grade pill: amber `▲ CLIMB n%`, orange `▼ STEEP n%`, plain `▼ n%`.
3. **Crests launch you by themselves.** On a convex crest the trail bends away faster than gravity can pull the bike down, so the bike flies: `dropAway = slopeAhead - slopeNow` over a look-ahead of `1.6 + 0.16 v` metres, launching when it exceeds 0.165 at speeds over 10 m/s. Five crests fire on the autopilot run. No scripted ramp needed: the mountain's own profile does it.
4. **19 jump ramps, mesh equals physics.** Glacier 5 snow kickers, canyon 4 timber ramps (the 2.10 m / 18 m mega ramp has `pop: 1.2`), tunnel 2 (lit by the sodium lamps), forest 8. Every ramp is placed on descending ground so its landing zone is the backside of a roller, never an uphill (asserted in `check.mjs`). One `kickerProfile()` in `track.js` now drives both `getKickerBump()` and the world mesh, and the ramp mesh is built with the same lateral mask as the physics (outer edges fall to trail level, no floating slabs) plus an orange lip stripe that reads from 40 m back.
5. **Landing is a mechanic.** Landings are graded by the slope you touch: a downslope stomp is clean and halves the fork dive, casing a flat or an uphill scrubs up to 16 % of your speed. Every air over 0.35 s refills sprint stamina (more for a clean, long air), and the toast reads `PERFECT LANDING · 1.2s AIR · SPRINT +`. Autopilot: 24 landings, 24 clean, 5 automatic crest pops, max air 1.52 s, 144.3 s for the line.

---

## What the v6 pass changed (ultra-real colour grading)

The whole look still runs through the ONE custom `GradePass` after HDR bloom (no extra FX passes). It was rebuilt as a proper camera pipeline, in the order a real sensor and colourist work:

1. **Lens barrel distortion with a sensor crop.** The centre is magnified by 2 % and the corners sit exactly on the frame edge, so no tap ever leaves the buffer (no smeared edges at the sides). Radial chromatic aberration stays on top of it, corners only.
2. **Micro-contrast (clarity).** A 4-tap luminance high-pass on the HDR buffer, applied to luminance only so rock, snow and bark crisp up (+10 to +27 % measured gradient energy) without colour fringing or halos. Per biome: 0.26 tunnel, 0.32 canyon, 0.32 glacier, 0.34 forest.
3. **Halation.** Highlights bleed a soft red-orange glow into their surroundings (two rings of 5 taps, clamped at 2.0 so HDR lamps stay controlled). The threshold is 0.55 (calibrated against the real HDR histogram of the composer buffer, where only 0.08 to 0.47 % of pixels pass 0.90), with `halation` 0.60 glacier, 0.50 canyon, 0.55 forest and 0.10 in the tunnel.
4. **White balance in LINEAR space** (channel gains before the tone map: red `1 + 0.105 temp`, blue `1 - 0.145 temp`, green/red/blue tint terms), instead of the old display-space multipliers.
5. **Vibrance instead of plain saturation** at the front of the display grade: muted tones gain colour, already-saturated tones are protected.
6. **Three-way split toning** (shadow, mid, highlight tints per biome): glacier gets cold blue shadows against sun-warm snow whites, canyon runs teal shadows against warm granite highlights, the tunnel cools its blacks so the amber sodium lamps pop, forest gets green-cyan shadows with warm light shafts.
7. **Clip-free filmic contrast.** The old linear contrast stretch pushed near-white sky over 1.0 (canyon clipping went from 0.016 % to 0.23 % in the first test run). It is now a smoothstep S-curve anchored at 0 and 1: toe crushed, shoulder lifted, highlight detail kept (canyon clip back to 0.013 %, overall 0.008 to 0.048 %).
8. **Gaussian sensor grain** (triangular PDF from two hashes instead of one hash), still shadow-weighted, never in pure white; per-biome 0.022 to 0.042.
9. **Optical vignette** 0.28 / 0.32 / 0.48 / 0.36 (glacier, canyon, tunnel, forest) and the tunnel sodium wash unchanged.
10. **QA hook `__apex.debugGrade`**: pass `{ uHalation: 0 }` etc. to force any grade uniform after the biome blend and A/B a single stage.

Measured against the v5 captures at the same frames (1280 x 720, high tier): mean luma held (glacier 123.0 to 123.3, canyon 85.0 to 85.6, tunnel 12.0 to 13.4, forest 41.8 to 42.3), mean saturation up 14 % glacier, 22 % canyon and 4 % forest (tunnel unchanged), gradient energy up 5 % forest, 7 % glacier, 8 % canyon and 26 % tunnel, shadow-to-highlight colour split widened (glacier shadow B-R +14.9 to +20.1 and highlight R-B -12.2 to -6.7; canyon shadow B-R +8.2 to +11.0; tunnel sodium highlights R-B +52.1 to +60.3), forest shadows less crushed (p5 5.1 to 8.0), highlight clipping held or lower (canyon 0.016 % to 0.013 %, tunnel 0.049 % to 0.056 %). `npm test` is 111 checks, all green (8 new grade guards).

---

## Verification

- `npm test` runs `scripts/check.mjs`: syntax of every module, every referenced asset exists, every DOM id exists, the import map and vendored addons resolve, the seven protected-architecture guards above, and a deterministic autopilot down the full line on the real `DownhillTrack` + `BikePhysics` (finish time, biome split, top speed, landings, no wall bounces, hop and brake curves, seam continuity).
- v4 final capture run (desktop tier, MSAA 4x HDR composer, 1280 x 720, SwiftShader WebGL2): 8 shots (four biomes, tunnel exit, steering, braking, hop), zero console errors, zero page errors, zero 404s or failed requests. Frame brightness matched the v3 captures within 1 level (glacier 119.5, canyon 73.6, tunnel 22.9, forest 37.9).
- v4 mobile checks (Chromium emulation, iPhone user agent, touch enabled, 844 x 390 landscape and 390 x 844 portrait, zero console errors): touch tier selected automatically; holding the right steer button gave bar 0.192 rad at low speed and 0.216 rad at 72 km/h; holding LEFT + BRAKE + BOOST + TUCK at once set all four inputs; HOP tap launched the bike (vY 5.4 m/s); a swipe set an analog axis of 0.6; pause hid the touch layer and resume restored play; portrait FOV capped at 120 degrees. Desktop keyboard regression re-checked after the input refactor (steer 0.94, tuck + boost active, blur releases keys, Esc toggles pause, 3 jumps to the tunnel). A geometry probe confirmed the steering rotation direction (right grip moves forward and away, left grip back and closer), brake lever travel (-0.22 rad), fork compression (3.7 cm at full dip) and the hop pose (chassis 6.3 cm down, nose 18 degrees up). A live-play smoke test (start button, forced landing, Space hop) confirmed the landing dust burst fires through the real event path (14 active puffs) and the hop arc lands cleanly, with a clean console.
- v5 checks: `npm test` now runs 103 checks, all green. New ones cover the real slope gravity, crest launch, clean/cased landing, the climb speed floor, the shared `kickerProfile`, the ramp lateral mask and lip stripe, the HUD grade readout, 19 kickers with a descending landing zone each, 555 m net drop, 492 m of climbing (peak 9.5 %), 69 convex crest samples, 24 landings (24 clean) with 5 automatic crest pops and 1.52 s max air, 98 to 66 km/h up the canyon wall without pedalling, and a crawling rider (5 m/s start) who keeps 2.60 m/s up the pinch and never stalls. Browser QA in headless Chromium (SwiftShader), 1280 x 720 and 844 x 390 / 390 x 844: 11 desktop shots plus 6 mobile shots, zero console errors, zero page errors, zero 404s; the live HUD grade pill verified as `▲ CLIMB 5%` at s=1371 and `▼ STEEP 25%` on the canyon drop; scripted 10 s physics runs from the canyon wall and the forest returned 3 landings (all clean), 1 crest pop and max air 1.36 s with the grade pill updating through the real HUD path.
- v6 checks: `npm test` runs 111 checks, all green (8 new grade guards). Browser QA with the new grade in headless Chromium (SwiftShader), 1280 x 720 desktop tier: 11 shots (four biomes, tunnel exit, steering, braking, hop, uphill climb, mega ramp, crest launch) plus start screen and 6 mobile shots (844 x 390 and 390 x 844), zero console errors, zero page errors, zero 404s. HDR readback of the composer buffer (glacier / canyon / tunnel / forest: p50 0.20 / 0.09 / 0.005 / 0.03, p99 0.81 / 0.82 / 0.19 / 0.46, max 8.0 / 5.2 / 36.0 / 7.2) was used to calibrate the halation threshold. Brightness, saturation, acutance, clip and split-tone numbers against the v5 captures are in the v6 section above.
- **FPS was not measured on a real GPU** (the QA machine only has software rendering). Budget notes: one 2048 shadow pass of the casters, five foliage instanced draws, 5 pooled point lights only inside the tunnel, bloom at half/quarter res, and the grade pass is 17 texture taps per pixel (3 chromatic aberration + 4 micro-contrast + 10 halation) in one fullscreen draw. Please confirm 60 FPS on your target hardware; the adaptive resolution drops in 16 % steps down to a 0.6x floor if it cannot hold.

### Debug hooks (`window.__apex`)

- `__apex.debugJump(t, speed)` teleports to a fraction of the line (0 to 1) with a given speed.
- `__apex.debugFreeze = true` holds the simulation while the scene keeps rendering (screenshots).
- `__apex.setShadows(false)` toggles the shadow pass.
- `__apex.debugGrade = { uHalation: 0 }` (or any grade uniform key) forces grade values after the biome blend, for A/B testing one stage.
- `__apex.track`, `__apex.physics`, `__apex.world`, `__apex.renderer`, `__apex.scene`, `__apex.camera`.

---

## Deploy

**Vercel:** push the folder to GitHub, import the repo in Vercel (framework preset *Other*, no build command, output = repo root). `vercel.json` sets `installCommand: npm install --omit=dev`, clean URLs and cache headers. Or `npx vercel --prod` from the folder.

**GitHub Actions:** `.github/workflows/deploy.yml` runs `npm test` on pushes and pull requests. It does not deploy automatically. Configure Vercel deployment separately and follow your production approval process.

**GitHub Pages:** Settings -> Pages -> deploy from `main` / root (`.nojekyll` included; every path is relative).

## Credits and licenses

- Developed by **Amitabh Kumar** — https://www.linkedin.com/in/kamitabh/
- Game code: MIT (see `LICENSE`).
- Three.js r168 and its post-processing addons: MIT, three.js authors (see `vendor/THREE-LICENSE.txt`).
- Art under `assets/` was supplied with the project brief and is not covered by the MIT license.

---

## What the v7 pass changed (photorealistic assets, PBR & micro-architecture)

1. **Watermark removal & seamless tiling:** Removed embedded diamond watermarks from `alpine_sky.jpg`, `highway_road.jpg`, `canyon_rock.jpg`, `tunnel_wall.jpg`, `forest_roots_trail.jpg`, `forest_floor.jpg`, `alpine_moss.jpg`, `snow_trail.jpg`, and `snow_rock.jpg` via structure-matched patch cloning; reduced tiling seams across rock, floor, moss, sky, mountain backdrop, and tunnel concrete panels (`tunnel_wall.jpg` TB seam 2.71× -> 0.76×).
2. **Hero asset rebuilds:**
   - `snowy_spruce_tree.png` rebuilt from `spruce_tree.png` with realistic wind-drifted snow resting on top of upward-facing branch clusters and dark pine needles underneath (replacing the foggy gradient).
   - `mossy_wood.jpg` rebuilt as 1024×1024 seamless weathered timber planks with wood grain, knots, checking cracks, iron bolts, and velvety moss in seams (+ `_n.jpg` and `_r.jpg`).
   - `chevron_sign.png` rebuilt at 512×640 RGBA with micro-prismatic honeycomb yellow sheeting, bevelled border, bolts, and road grime (+ `_n.jpg` and `_r.jpg`).
   - `snow_dust.png` rebuilt at 256×256 RGBA as an organic billowing powder puff.
   - Cutout sprites (`spruce_tree`, `snowy_spruce_tree`, `pine_sprite`, `forest_ferns`, `bush_sprite`, `cliff_rock`, `mountain_backdrop`) edge-decontaminated from solid core pixels to eliminate pale mipmap halos.
   - Removed unused watermarked `assets/hud/mtb_pov_cockpit.png` (-1.34 MB).
3. **Full 1024×1024 PBR map suite:** Rebuilt all existing `_n.jpg` / `_r.jpg` maps at 1024×1024 multi-scale tangent normals and added missing roughness maps (`snow_rock_r`, `canyon_rock_r`, `tunnel_wall_r` with gleaming wet seepage streaks, `forest_floor_r`, `alpine_moss_r`, `alpine_moss_n`, `mossy_wood_n/r`, `chevron_sign_n/r`).
4. **World micro-architecture (`src/world.js`):** Wired `alpine_moss` PBR maps onto forest boulders; added brushed galvanized texture + amber reflector tabs on the canyon guardrail, 3D aluminum backing plates on chevron signs, reflective shoulder delineator bollards inside the tunnel, subtle diagonal additive volumetric sun shafts in the forest, timber side-skirt stringers under wooden kickers, concrete footing blocks and corner braces on the finish arch, and organic per-instance width/tilt/hue variation on foliage.
5. **Cockpit close-up detail (`src/cockpit.js`):** Added procedural 3K carbon twill weave (handlebar), diamond knurl pattern (rubber grips), ripstop fabric weave (sleeves & gloves), radial brushed disc-brake rotor with cooling holes, and 6-bolt ISO rotor fasteners.

---

## What the v8 FINAL pass changed (hyperrealism, film-print colour grading & physical sheen)

1. **Hyperrealistic cinema colour grading (`src/grade.js` + `src/main.js`):** Inside the single `GradePass` after HDR bloom, added AgX-inspired highlight chroma roll-off (`uHighlightDesat`) so bright snow crests, wet glints and sodium cores roll cleanly toward luminous white without clipping; Pacific Northwest conifer hue sculpting (`uForestShift`) deepening muddy yellow-greens into rich pine; film-print shadow density (`uShadowDensity`); subtle high-speed optical corner lens softness (`uEdgeSoftness`, zero speed lines); and recalibrated all four `ATMOSPHERE` presets against `assets/ref/target_four_biomes.jpg`.
2. **Physical wet/icy clearcoat & crevice Ambient Occlusion (`src/world.js` + `assets/tex/*_ao.jpg`):** Generated 9 calibrated 512×512 crevice AO maps (`channel = 0`) for snow, rock, highway, tunnel concrete, forest roots, forest floor, moss, and timber (also blended seamlessly across the 25% and 68% biome transition strips); upgraded all four trail surfaces to `MeshPhysicalMaterial` with roughness-mapped Fresnel `clearcoat` so damp tunnel asphalt reflects sodium lamps, wet forest mud gleams under the canopy, and packed snow tracks catch cold sky sheen.
3. **Photorealistic cedar timber rebuild (`mossy_wood.jpg`):** Rebuilt using real sampled moss (`alpine_moss.jpg`) and trail soil (`forest_floor.jpg`) blended organically into splintered weathered cedar planks with tire-wear streaks, checking cracks, iron lag bolts, and crevice AO.
4. **Living world & civil details (`src/world.js`):** Added GPU vertex wind sway (`uWindTime`) across all 5 foliage `InstancedMesh` layers (rooted cleanly at `uv.y = 0`), raised concrete tunnel side kerbs, volumetric additive sodium haze halos beneath every tunnel ceiling lamp, and alpine orange-tipped snow-trail marker poles along Glacier Peak.
5. **Fox-style dual-crown DH cockpit (`src/cockpit.js`):** Upgraded to Kashima-gold anodized full-length fork stanchions, dual-crown upper bridge with blue compression / black air top-cap adjusters, matte rubber dust wipers, 3D curved hydraulic brake hoses & shifter cable arcs, 4-piston disc brake caliper, and subtle trail-dust weathering on the teal frame and orange ripstop sleeves.

---

## What the v9 ADVENTURE FINAL pass changed (bug fixes, wild trail landmarks & adrenaline feel)

1. **v8 bug fixes:**
   - Fixed alpine marker pole orange tip alignment using exact tilted local `+Y` rotation transform.
   - Shifted tunnel concrete side kerbs outward (`du = +0.04..+0.80`) so they never intrude inside the 9.4 m highway lane.
   - Upgraded `createBlendMaterial()` to use `MeshPhysicalMaterial` with matched `clearcoat` when blending physical road materials, eliminating specular sheen steps at the 25% and 68% biome seams.
   - Added clean audio muting/fading on Pause and Finish screens (`audio.setMuted()`).
2. **Adventure trail landmarks (`src/world.js`):**
   - **Glacier Peak:** Exposed glacial-blue ice shelf outcrops (`clearcoat: 0.88`), slatted timber avalanche snow-fences along the left ridge, and GPU wind-fluttering alpine freeride course flags flanking every outdoor kicker lip.
   - **Canyon Highway:** 2 towering natural granite rock arches spanning over the highway (7.8 m clearance) and a Dolomites-style timber rockfall gallery shed leading into the tunnel portal.
   - **Mountain Tunnel:** Illuminated green emergency exit countdown signs (`EXIT 500M`, `EXIT 250M`, `EXIT 100M`) and suspended overhead jet-ventilation fan pods.
   - **Root Singletrack:** 2 giant mossy fallen cedar log archways spanning over the trail (~3.8 m clearance), a North-Shore weathered timber creek bridge crossing a reflective mountain stream, and rustic wooden expedition totems (`GLACIER PEAK`, `THE WALL`, `NORTH SHORE`).
3. **Adrenaline bike mechanics & cockpit (`src/physics.js`, `src/cockpit.js`, `src/main.js`):**
   - **Mid-Air Whip (`A`/`D` while airborne):** Twists the handlebar & bike sideways into a GoPro downhill whip; stomping a clean whip refills extra sprint stamina (`SICK WHIP · SPRINT +`).
   - **Close-Call Flow:** Fast high-angle carving right along trail edges without hitting the wall awards a stamina surge (`CLOSE CALL · FLOW +`) and air whoosh.
   - **Cockpit upgrades:** Carbon DH front mudguard tucked under the fork arch, stem-mounted MTB GPS computer with live dynamic telemetry LED (emerald flow / orange-red boost / red brake / electric cyan air), and active index-finger brake curl synced with lever pull.
4. **Tactile audio & tire roost (`src/audio.js`, `src/particles.js`):**
   - Added hydraulic disc brake rotor hiss/bite, pneumatic fork launch pop, edge bounce thump, tunnel low-mid cavern resonance + Doppler overhead lamp whoom, and continuous carve/brake tire roost plumes.

---

## What the v10 AAA REALISM pass changed

1. **World-space anti-tiling macro & slope-splat shaders (`src/world.js`):** Injected `applyWorldMacroDetail()` across all 8 road and terrain materials — 2-octave world-coordinate breakup eliminates repeating texture squares on towering cliffs & highways, horizontal geological mineral strata appear on steep granite walls, snow accumulates organically on flatter ledges, and irregular damp reflective sheen pockets modulate roughness across asphalt, tunnel tarmac, and root trails.
2. **Hero asset micro-contrast & tonal overhaul (`assets/tex/`):** Sculpted crisp glacial blue-shadow snow drifts & ruts in `snow_trail.jpg` (range `205..236 -> 165..250`), deepened `highway_road.jpg` to rich dark charcoal tarmac with vivid yellow/white lines, infused warm ochre-mineral granite weathering into `canyon_rock.jpg`, boosted timber splinter sharpness on `mossy_wood.jpg` (`4.2 -> 11.4`), lifted forest needle/root clarity, sharpened `mountain_backdrop.png`, and rebuilt all matching 1024px normal, roughness, and 512px crevice AO maps.
3. **Bar-mounted CNC dual-LED MTB headlight (`src/cockpit.js` + `src/main.js`):** Real steering `SpotLight` + glowing dual optics + subtle additive volumetric beam cone parented to `steerGroup` so the light sweeps with the handlebars through the dark tunnel and misty pine forest (auto-activates in dark biomes, manual toggle with `L`). Added brushed metallic hydraulic brake master cylinders, folded technical jacket forearm sleeves, white glove knuckle piping, and deeper airborne jump bar-drop.
4. **AAA biome set-pieces & multi-layer parallax (`src/world.js`):** Dual-layer alpine parallax mountain range (`940 m` inner + `1500 m` outer ridge rings); tunnel entrance yellow-black diagonal hazard strips & glowing green lane-open overhead gantry; tunnel workzone chicane on the left lane with pulsing animated LED amber arrow board (`KEEP RIGHT`); forest trail-edge warm amber solar lantern stakes with 2 pooled warm `PointLight`s; and illuminated race-timing pylons & floodlights on the Valley Finish Arch.
5. **AAA telemetry HUD (`index.html`, `styles.css`, `src/hud.js`):** Live heading-up circular mini-map radar showing upcoming bends, kicker pips, and North compass, paired with live altitude (`ALT`) and elevation profile sparkline (auto-hidden on touch screens), plus angled sports callout banners.

---

## What the v10.1 smoothness & UI optimization pass changed

1. **Fragment shader light-pool consolidation (`src/world.js`):** Consolidated forest lantern lights and the finish arch floodlight into the existing 5-light `tunnelPointLights` pool outside Zone 3, reducing total scene `PointLight` count from 9 back down to 6 with zero visual loss and zero mid-run shader recompilation.
2. **Zero-reflow 60 FPS UI (`src/hud.js`, `styles.css`):** Added dirty-checking on every HUD DOM element; switched progress and stamina bars to GPU-composited `transform: scaleX(...)` (`will-change: transform`); removed expensive CPU `ctx.shadowBlur` from the circular minimap radar (replaced with a 2-pass neon glow stroke); throttled minimap redraws to 30 Hz and cached the static elevation profile onto an offscreen canvas; removed live-gameplay `backdrop-filter: blur(...)` framebuffer stalls over the WebGL canvas (retained on paused/start/finish modals); tightened responsive breakpoints (`max-width: 860px` / `max-height: 520px`) so the radar and controls hint never collide.
3. **Zero-allocation hot render loop (`src/main.js`, `src/cockpit.js`):** Pre-allocated atmosphere scratch `THREE.Color` instances and module-level landmark callouts; eliminated per-frame `Vector3.clone()` calls inside arm IK; added `e.preventDefault()` on Space/Arrow keys during play and `.blur()` on overlay buttons so bunny-hopping never accidentally re-triggers UI buttons.

---

## What the v11 ULTRA-REALISM pass changed

1. **Physical Height-Stratified Valley Fog + Directional Mie Sun-Inscatter (`src/world.js`, `src/main.js`):** Upgraded terrain, biome-blend strips, and all 5 foliage shaders with shared atmospheric uniforms (`uAtmoSunDir`, `uAtmoSunCol`, `uAtmoRiderY`, `uAtmoHeightFog`). Mist pools thicker down inside gorges while high ridges stay clear, and looking toward the sun produces a physical silver-gold forward-scattered halo (auto-disabled inside the dark Zone 3 tunnel so charcoal fog & sodium pools stay untouched).
2. **Flat Mirror Rainwater Puddles, 4K Close-Up Micro-Relief & Snow Crystal Glints (`src/world.js`):**
   - Low-lying world-space puddle pockets on Canyon asphalt, damp Tunnel tarmac, and Root Singletrack flatten the surface normal toward `nonPerturbedNormal`, darken wet porous ground, and drop roughness to `0.055` for crisp mirror reflections of sky, canopy, and sodium lamps.
   - Distance-faded procedural micro-detail normal relief keeps ground surfaces crisp within 18 m of the front wheel.
   - View-dependent glacial ice crystal micro-glints sparkle across sunlit snow facets on Glacier Peak.
3. **Foliage Backlit Subsurface Translucency & Root Contact AO (`src/world.js`):** Every spruce, pine, fern, and bush now receives root-base contact AO (`uv.y` gradient) to ground it into the soil/snow plus backlit emerald-gold subsurface translucency when sunlit from behind.
4. **Living Alpine World (`src/world.js`):** Added an animated GLSL Canyon Cliff Waterfall with rising mist spray (`t = 0.388`), upgraded the North-Shore Creek Bridge water to an animated flowing ripple & foam shader, scattered slowly drifting low-altitude mountain cloud wisps & forest mist ribbons, added 5 soaring alpine golden eagles circling over the gorges, and added a grounded dynamic bike contact shadow that pulls away beneath the tires during big jumps.
5. **Live Stem GPS OLED Display, Fox Sag O-Ring & Cinema Optics (`src/cockpit.js`, `src/grade.js`):** Added a real-time 128×160 OLED telemetry screen rendered directly onto the bike's stem computer (live KM/H, biome code, grade %, stamina bar, AIR/BOOST state), a sliding orange Fox Kashima fork travel O-ring, anodized headset spacers, subtle horizontal anamorphic glass flare on HDR > 1.55 light sources, and natural optical lens mist near the waterfall and creek bridge.

---

## What the v12 MASTER pass fixed & upgraded

1. **Screenshot visual bug fixes:**
   - Fixed floating cliff cards: tightly cropped `cliff_rock.png` (removed 84 px bottom gap), eroded sharp rectangular side walls, muted bright grass to alpine slate-moss, and buried outcrops deep into the lower scree.
   - Eliminated the stark flat white valley slab: replaced solid white `valleyDisc` with a textured atmospheric alpine valley mist floor, softened the lower band of `mountain_backdrop.png`, and cleared stray bottom watermark alpha pixels.
   - Softened `snow_trail.jpg` into velvety overcast alpine snow.
   - Redesigned the 3D cockpit (`src/cockpit.js`): slim anatomical matte-fabric racing gloves, rounded CNC direct-mount stem & sculpted dual-crown fork bridge, sleek low-profile brake perches, compact cylindrical CNC LED barrel headlamp, and cleanly routed brake cables with zero floating ends.
2. **WASD controls, steering & animation fixes (`src/main.js`, `src/physics.js`, `src/cockpit.js`):**
   - Fixed inverted handlebar steering and inverted camera banking roll (`D` turns front wheel right and leans camera clockwise right; `A` turns left and leans left).
   - Bulletproof WASD + Arrow key handling (`e.code` + `e.key` fallback), snappy low-speed pedal launch from standstill, no standstill crab-walking, and lifelike pedaling cadence rock when holding `W`.
3. **Cinematic Rainfall & Wet-Road Weather System (`AUTO` / `RAIN` / `CLEAR` — `T` key):**
   - 3D slanted falling rain streaks (`src/particles.js`), refractive GoPro lens raindrops (`uRainGlass` in `src/grade.js`), dynamic wet glossy asphalt reflections & expanding puddles (`uRainWetness` in `src/world.js`), and procedural rain + wet-tire-spray audio muffled inside the tunnel (`src/audio.js`).
4. **Live Graphics Quality Selector (`LOW` / `MED` / `HIGH` / `ULTRA` — `Q` key):**
   - Switchable live from Start Screen, Pause Screen, or top-right HUD (persisted in `localStorage`) — updates DPR, MSAA, shadows, bloom, grade quality, and rain density without reloading. Roads switched to fast `MeshStandardMaterial` + custom wet Fresnel sheen for smooth FPS.
5. **Fast Load & AAA Loading Screen (`index.html`, `styles.css`, `src/main.js`):**
   - Optimized asset footprint from 21.7 MB down to ~10.2 MB (~2.1× faster download while keeping hero albedos at 1024×1024) and added a real `THREE.LoadingManager` fullscreen progress screen.

---

## What the v13 INTERNATIONAL AAA UI pass changed

1. **Full-bleed asymmetric AAA Start Screen:** Replaced the centered modal popup with a Forza/Steep-style left-aligned motorsport hero layout over the live breathing 3D mountain view, interactive 4-biome route preview cards (`01 GLACIER` / `02 CANYON` / `03 TUNNEL` / `04 FOREST`) that live-switch the 3D background preview, integrated Graphics & Weather selectors, and a sleek right-side keycap controls legend.
2. **International Broadcast Telemetry HUD (`index.html`, `styles.css`, `src/hud.js`):**
   - Dynamic biome-coded accent theme (`--accent`) shifting automatically across Glacier Ice, Canyon Orange, Tunnel Amber, and Forest Emerald.
   - Crisp **SVG Radial Speedometer Arc** (`0–108 KM/H`) with gradient redline progress, segmented Sprint Stamina bar, slope telemetry pill, and live `LED` headlight indicator.
   - UCI / Red Bull-style top-left broadcast timing block with live remaining distance countdown (`4.2 KM LEFT` -> `0.0 KM LEFT`), decluttered top-right controls with persistent Audio Mute (`M`) and desktop Pause button, and dual-line skewed broadcast callouts.
3. **AAA Loading Screen, Pause Menu & Finish Podium:** Added topographic mountain contour background on the loading screen, frosted chamfered motorsport Pause Menu with Checkpoint Respawn + Audio/Weather/Graphics controls, and automatic `GOLD / SILVER / BRONZE` finish medals with a `NEW PERSONAL BEST` ribbon.

---

## What the v14 ULTIMATE pass upgraded

1. **Instant cache-busted Vercel deployments (`vercel.json`, `index.html`, `src/world.js`):** Fixed stale browser/CDN caching by adding `max-age=0, must-revalidate` for HTML/CSS/JS and `?v=14` version tags on CSS, entry JS, and texture loaders so every Vercel deploy updates immediately on refresh.
2. **Dedicated Virgin Alpine Snowfield (`assets/tex/alpine_snow.jpg` + `_n` + `_r`):** Replaced the tire-track road texture on Glacier Peak's 118 m right mountainside with seamless wind-sculpted sastrugi alpine snowdrifts and denser cascading snow-laden spruce clusters.
3. **Pro Stitched Cockpit & Fluid Camera Physics (`src/cockpit.js`):** Upgraded rider sleeves to detailed Gore-Tex Enduro jersey textures (ballistic forearm panel, taped seams, mud flecks) and gloves to hex-mesh armored racing textures with molded Velcro wrist straps & orange pull-tabs. Added **Apex Look-Ahead** into turns, **Boost Surge** feel, and live **`C` key Camera Toggle** (**CHEST CAM** vs **HELMET CAM**).
4. **World Realism & Gameplay Polish (`src/world.js`, `src/physics.js`, `src/hud.js`, `src/main.js`):** Added glowing reflective cat's-eye road studs down Canyon Highway, overhead galvanized cable trays + subtle sodium lamp flicker in the Mountain Tunnel, instant rolling `31 km/h` Glacier Drop-In, scenic panoramic Start Screen biome preview viewpoints, and a live **Freeride Flow Score & Combo Multiplier (`x1–x5`)** displayed in the HUD and Finish Podium.

---

## What the v15 MOBILE + DESKTOP AAA pass fixed & polished

1. **Zero-overlap Portrait & Landscape Mobile Layout (`styles.css`):** Fixed touch-button width crowding on narrow 360–390 px portrait phones (compact `66px` / `60px` steer pads + `68px` / `62px` action grid with comfortable center clearance), decluttered the top-right bar on touch devices so desktop HUD chips never collide with the timer, and fixed landscape phone (`<= 460px` height) start-screen top clipping.
2. **Smooth Mobile Menu Scrolling & First-Touch Auto-Attach (`styles.css`, `src/main.js`):** Added `touch-action: pan-y` on `.start-layout` and `.overlay-card` so iOS Safari and Android Chrome scroll menus effortlessly while keeping the 3D canvas pinch/scroll locked; added automatic first-touch detection (`touchstart` / `pointerType === 'touch'`) so hybrid tablets/iPads with keyboards always activate touch controls on first finger tap; used `visualViewport` width/height for accurate mobile URL-bar resizing.
3. **Complete Mobile Control Parity (`index.html`, `src/touch.js`, `src/main.js`):** Added **CAMERA (`CHEST` / `HELMET`)** and **JUMP BIOME (`01–04`)** directly inside the Pause Menu for phone players, unlocked Web Audio on any touch button press, added subtle guarded Android haptic vibration (`navigator.vibrate`), polite fullscreen entry on `DROP IN`, and hid `#touch-layer` cleanly on the Finish screen (`state-finish`).

---

## What the v16 PC + MOBILE CROSS-PLATFORM pass finalized

1. **True Single-Build PC + Mobile Support (`src/main.js`, `src/touch.js`, `index.html`):** One deployment serves both Desktop PC and Mobile/Tablet seamlessly. Added a live **CONTROLS (`AUTO` / `PC` / `MOBILE`)** selector in both the Start Screen and Pause Menu (`localStorage` persisted), plus bidirectional auto-switching on hybrid touchscreen laptops (tapping the screen activates touch controls; pressing `W/A/S/D` or Arrow keys smoothly restores the full PC HUD with zero stuck touch overlay).
2. **Cross-Platform Gamepad Support (`src/main.js`):** Added zero-GC W3C `navigator.getGamepads()` polling supporting Xbox, PlayStation, and Bluetooth controllers on both PC and Mobile (Left Stick/D-Pad steer & whip, RT/A pedal, LT/B brake, X/LB/RB boost, Y/A hop, Start pause).
3. **Desktop PC HUD Spacing Polish (`index.html`):** Streamlined the bottom-left desktop keycap hint bar to the 8 core keys so it stays crisp and clear even on compact `1024px–1280px` laptop screens without approaching the radial speedometer.

---

## What the v17 (HDR & TRICKS) pass fixed & upgraded

1. **Flashlight Aim 100% Fixed (`src/cockpit.js`):** Cancelled the `+24°` backward head-tube rake on `lampGrp` (`rotation.x = -(Math.PI/2 - headRad) - 0.148`) so the CNC headlamp, feathered volumetric mist cone, and 2000-lumen `SpotLight` aim cleanly downward onto the trail 10–25 m ahead. Added `HEADLIGHT: AUTO | ON | OFF` in the Pause menu.
2. **Fox 40 Dual-Crown Suspension Rebuild (`src/cockpit.js`):** Aligned upper/lower clamps, Kashima stanchions, wiper seals, O-ring, and lower sliders coaxially at `z = -0.012`; moved wiper seals onto `forkTravel` with a sculpted tubular Fork Arch Brace and low-profile non-clipping carbon mudguard; replaced instant-snap fork travel with a true 2nd-order spring-damper solver (`k = 135, c = 18`).
3. **5-Trick MTB System + Multi-Trick Combos (`src/physics.js`, `src/cockpit.js`, `src/main.js`, `src/touch.js`):** 360° Barspin, Tabletop, 180° X-Up, Moto Whip, and Ground Wheelie/Manual across PC, Mobile, and Controller.
4. **True HDR Ultrarealistic Landscape (`assets/`, `src/world.js`, `src/grade.js`, `src/main.js`):** True 3D sculpted distant alpine mountain terrain bowl (`createDistantAlpineTerrain`), 2048×1024 HDR Sky Shader with luminous sun corona, full 1493×640 HDR mountain backdrop, restored 1024px hero normal maps, forest volumetric God-Ray sunbeams, and dual-scale HDR local contrast (`uHdrPop`).
