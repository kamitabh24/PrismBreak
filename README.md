# Ridge Runner

A 3D lakeside mountain pass driving game for the browser. You drive a silver-and-navy GT racer up a closed alpine pass road just after the rain, as the sun drops towards the horizon: damp grey asphalt with sheets of rainwater lying on it, a pink and blue cloud deck, power poles and wire along the lake, lakeside straight, climb to the summit, three switchbacks, a hairpin and a quick S-bend descent. Two laps, time attack, best lap saved in the browser.

Built with [Three.js](https://threejs.org/) (r170, vendored locally). No framework, no bundler, no build step: open `index.html` and drive.

Developed by **Amitabh** - [linkedin.com/in/kamitabh](https://www.linkedin.com/in/kamitabh/)

![Ridge Runner - the start gantry on wet asphalt at dusk](screenshots/start-line.jpg)
![Driving the lakeside pass road](screenshots/lake-bend.jpg)

---

## Play

Open the deployed URL, or run it locally:

```bash
# any static server works
python3 -m http.server 3000
# or
npx --yes serve -l 3000 .
```

Then open <http://localhost:3000>. Opening `index.html` straight from disk works in most browsers too, because every script is a classic script.

## Controls

| Action | Keyboard |
| --- | --- |
| Accelerate | `W` or `Up` |
| Brake / reverse | `S` or `Down` |
| Steer | `A` `D` or `Left` `Right` |
| Handbrake (slide) | `Space` |
| Camera: chase, close, hood, cinematic | `C` |
| Reset car on the road | `R` |
| Pause / resume | `Esc` or `P` |
| Start from menu | `Enter` or `Space` |

On touch devices on-screen pads appear: steer arrows on the left, BRAKE and GAS on the right.

## Loading screen

The overlay that opens the page is a real loading screen, not a splash:

- A full-width progress bar with a warm gradient, a moving sheen and a **percentage counter** that eases toward the real figure every frame (frame-rate independent, rounded, tabular numerals), so the number counts up smoothly instead of jumping.
- The bar fill is animated with a compositor-only `transform: scaleX()` transition, which keeps gliding even while the main thread is busy building geometry.
- Real progress comes from actual work: 13 file loads (11 ground maps + the HDRI pair), then each stage of the world build (sky, lake, mountain, tarmac, road edges, forest, verge, start gate, mist) because `createWorld` is a generator (`AR.createWorldGen`) that yields `{ p, label }` after every stage, then the environment bake, the car, `renderer.compileAsync` shader warm-up and the first frame.
- Between stages the loader yields a frame (`nextPaint()` with a 120 ms fallback so a background tab never stalls), the stage label sits next to the percentage, and driving tips rotate every few seconds.
- There is a short minimum hold (0.9 s) so the bar does not flash past on a fast machine, then the panel swaps to the menu with a small rise-and-fade. A boot failure replaces the loader with the error message instead of hanging at a percentage.

## Graphics settings

**Graphics** can be switched live from the main menu and from the pause screen (Esc). The choice is saved in `rr:quality`:

| Setting | What it does |
| --- | --- |
| **Ultra** | Pixel ratio up to 2.0 (4.2 MP budget), 3072 shadow map, planar mirrors at 0.66 scale with the lake refreshed every frame, thicker mist, slightly stronger bloom / SSAO / motion blur, and the boot builds an extra-dense forest (about 15,400 trees, 700 bushes, 6,200 grass tufts). |
| **High** | Full post-processing chain (MSAA + depth target, SSAO, HDR bloom, camera motion blur, output tone map, filmic grade with god rays), both planar mirrors at half res (lake every other frame), all particle systems and volumetric headlight cones, pixel ratio up to 1.75 (2.6 MP budget), 2048 shadow map, full terrain grid (380x320, about 122k vertices), about 11,500 trees (1,700 of them full-detail 8-tier crowns near the road) plus shrubs, boulders and 4,200 grass tufts. |
| **Balanced** | Post-processing off (direct render with ACES tone mapping plus a cheap CSS saturation/contrast/brightness grade), mirrors off (reflection probes), 1536 shadow map, mist at 75%, pixel ratio capped at 1.15 and a 1.4 MP budget. |
| **Performance** | Pixel ratio capped at 0.85 with a 0.7 MP budget, no shadows, no particles, no mirrors, no post chain, and a light terrain grid with about 3,600 trees. |

On the first visit the tier is picked from the GPU: software renderers and Intel HD/UHD integrated graphics get Balanced, dedicated GPUs (RTX / RX / Arc / Apple M / Iris Xe) and 8-core machines get Ultra, everything else starts at High; touch devices start at Balanced. Shadows, mirrors, mist, post-processing, the CSS grade and the pixel cap all switch instantly; the forest, terrain grid and mirror targets are built at boot, so the note under the buttons says they follow on the next load.

### Staying smooth

- **Adaptive ladder** (any live phase, not just the race): if the frame rate sits below 38 fps for over a second, level 1 drops the pixel ratio to 0.78 and halves the mirror cadence (road every 2nd frame, lake every 4th); level 2 drops to 0.62, quarters the mirrors and turns the motion blur pass off. Bloom, SSAO, grade, shadows and the scene itself stay, so the look holds. Above 54 fps for four seconds it climbs back one level at a time. Changing the Graphics setting resets the ladder.
- **Shadow map**: refreshed once per race/countdown frame and shared by the road mirror, the lake mirror and the main view; every other frame in the menu where the car does not move, and not at all while paused.
- **Mirrors skip small detail**: the grass cards, light flares and dust motes are hidden from the two mirror renders (they read as nothing at mirror resolution but cost draw calls).
- **Paused** frames are not redrawn at all unless a resize or a quality change forces one; the canvas keeps the last frame.
- **Shader warm-up** during loading (`renderer.compileAsync` with a 9 s cap) so the first race frame does not hitch on a fresh program compile.
- **Vercel caching** in `vercel.json`: `/assets/*` a week with stale-while-revalidate, `/src` and `/vendor` a day, HTML revalidated.

## Realism stack

Everything below runs in **High** and **Ultra** (desktop) and lives in `src/fx.js`, `src/world.js` and `src/main.js`:

- **Procedural noise** - one shared GLSL value-noise / 4-octave fbm chunk (`AR.GLSL_NOISE`) drives the katabatic wind lanes on the lake, the drifting ripple distortion in the lying road water, the mist breakup and the volumetric cones, alongside the JS fbm used by the terrain and the foliage stands.
- **Normal maps** - photographic normals on terrain (grass, forest, rock), road aggregate and the wave-spectrum water map; the stone retaining wall gets a normal map derived from its own drawn masonry (box-softened luminance, Sobel relief). The road water keeps its smoothed meniscus map, and the planar mirror is perturbed by animated procedural ripples.
- **Roughness** - the wet-road roughness map (matte damp tarmac 0.78 to 0.96, smoother where water lies), plus a wall roughness map (mortar matte, damp stone smoother) and per-material terrain roughness in the splat shader: matte grass, damp rock 0.58, snow 0.62 to 0.84.
- **Ambient occlusion** - photographic AO maps from the Poly Haven ground set blended in the terrain splat, tree contact-shadow blobs, and a new depth-based **SSAO** pass: 12-tap rotated hemisphere kernel at half resolution reconstructed from the scene depth texture, then a depth-aware 3x3 bilateral upsample that tints occlusion towards the cool ambient colour.
- **HDRI sky** - the CC0 Poly Haven panorama and Radiance HDR remain the only sky: a photographed dome, PMREM environment lighting, sun direction from the brightest HDR texel.
- **Soft shadows** - tighter shadow window around the car (more texels per metre), PCF soft filtering, tuned bias / normal bias, and the shadow map is rendered exactly once per frame and shared by the planar mirror passes. A soft contact-shadow decal sits under the car.
- **Planar reflection** - two real mirror renders per frame (`AR.createPlanarReflector`): a mirrored camera with an oblique near clip plane exactly on the water plane renders the scene into a half-float target. One mirror for the **lake** (every second frame, sampled by the water shader with normal distortion, replacing the static probe), one for the **carriageway** at the car's ground height (sampled by the road shader inside the water mask with fresnel weight and time-animated procedural ripples, so the water lying on the tarmac reflects the actual mountains and sky). Balanced mode falls back to the reflection probes.
- **Subsurface scattering** - terrain shader backlight term: low sun shining through grass blades and snow crust adds warm translucency toward the sun, snow adds a cool blue inner glow; the lake adds a depth-based turquoise scatter in the shallows.
- **Particles** - 120 mist wisps over open water (seeded over real water only), 26 verge mist wisps re-seeded along the road ahead of the car, 700 drizzle streaks falling in a box around the camera, 190 additive sunlit dust motes, and a 150-particle tyre spray pool thrown from the rear wheels on the wet road above 8 m/s.
- **Volumetric light** - two additive mist-scattering cones attached to the headlights (fresnel through-view term, along-beam falloff, fbm mist breakup, distance fade) on top of the physical spot light, plus the god-ray march in the grade pass with distance weighting.
- **Motion blur** - a camera motion blur pass reprojects every pixel through the previous frame's view-projection matrix using the depth texture, with an 8-tap jittered blur along the velocity vector, a hard guard against camera cuts and a reset on car reset. The grade pass keeps a small speed-driven radial stretch.
- **Colour grade** - after OutputPass: unsharp clarity, chromatic fringe, 10-tap volumetric sun shafts, filmic contrast, lift / gamma / gain, teal shadows and peach highlights, film grain plus sub-LSB dither, speed-reactive vignette.

## Game modes

| Mode | What changes |
| --- | --- |
| **Cruise** | Guardrails on both sides, forgiving. Good first run. |
| **Sport** | The lake-side rail is removed. Grass and rock slow you down, the camera shakes when you scrape the mountain rail, and running into the lake drops you back on the road. |

Each mode stores its own record in `localStorage` (`rr:best-cruise`, `rr:best-sport`) as `{ lap, total, splits }` seconds, where `splits` are the three sector times of the best lap.

## What is in the game

- **3D world** rendered with WebGL through Three.js: perspective camera, ACES tone mapping, PCF soft shadows from a low sun just above the horizon, exponential fog that lifts the far peaks into mauve dusk haze.
- **Post-processing** (desktop, Graphics: High): an `EffectComposer` chain - scene render into a 4x MSAA half-float target (clean guardrails and edges), a hand-written HDR **bloom** (`src/bloom.js`: Karis-averaged bright pass with a soft knee, a 13-tap downsample chain, a tent-filtered upsample and one additive composite) on the sun glow, sun glitter, headlights and brake lights, `OutputPass` for ACES tone mapping and sRGB, then a colour-grade pass: radial speed blur and chromatic fringe that grow with speed, sun shafts (god rays) marching toward the sun's screen position, very light film grain, contrast, saturation, a **dusk split tone** (blue-violet shadows, a touch of peach in the highlights) and a speed-reactive vignette. If a GPU cannot render to a half-float target the game falls back to direct rendering automatically.
- **Environment reflections**: the sky is a real HDRI, so the image-based light is real too. `assets/sky/dusk.hdr` is parsed at boot (`src/sky.js`, a small Radiance RGBE decoder) into a float equirectangular texture, white-balanced so the upper-hemisphere irradiance is a clean blue dusk (R < G < B - a pink ambient would turn every green slope brown), and prefiltered with `PMREMGenerator` into `scene.environment`. Clearcoat car paint, glass, rims, the lake and the puddles all pick up the photographed sky; the directional sun is aimed at the brightest sample of the HDRI, so the light and the sky agree. Falls back to the old gradient sky and a tiny cubemap when the sky files are missing.
- **Sky and weather**: the dome is a **photograph**, not a shader gradient. The source is the CC0 Poly Haven HDRI *the sky is on fire*, resampled to two files in `assets/sky/`: a 2048x1024 equirectangular frame for the dome (`dusk.jpg`) and a 512x256 Radiance HDR for lighting (`dusk.hdr`). The source is a sunset whose horizon glows orange all the way round, so it is graded into a **wet after-rain dusk**: a blue-hour cool band is blended in away from the sun, a pink belt-of-Venus band sits above the horizon, the warm glow is kept only in a cone around the sun, the man-made clutter on the original horizon (a promenade, railings, a streetlight) is blurred away and the lower hemisphere is replaced with a cool ground gradient. The dome samples the panorama along the view direction (`AR.makeSkyDome` in `src/sky.js`), so clouds stay put in the world as the camera turns. The frame is stored with the ACES filmic curve inverted (solved analytically per channel through the RRT+ODT fit), so the renderer's own tone map lands back on the graded photograph: measured as rendered, the sky averages sRGB 156/141/193 with 0.30 mean saturation, and the low band 164/129/180. Distance haze takes the same lavender-pink band so far slopes wash into the sky. The sun's azimuth and elevation come from the brightest sample of the HDR. The old animated shader sky (cumulus deck, cirrus, sun disc, flare) is kept only as a fallback when the sky files fail to load.
- **Lake**: custom shader water tuned to a glacial alpine lake. Three scrolling layers of a tileable **ripple normal map** (generated from a Phillips wave spectrum, `assets/tex/water_n.jpg`) bend the surface; the reflected colour is sampled from a **real reflection probe**: a cube camera renders the sky, the mountains and the forest once at start-up and the water mirrors them, tinted towards the milky green of glacial water. Fresnel keeps the reflection subtle at steep angles and stronger towards the horizon, sun glitter adds a sparkling path, and the body colour runs from **dim turquoise at the shore to deep slate-teal** at dusk with depth read from a 256x256 terrain height map. An animated **white foam rim** hugs the shoreline where the water is shallow, and distance haze fades the far water into the horizon. The water plane is 12 km across.
- **Terrain**: a 122k vertex (about 244k triangle) alpine height field defined relative to the road: a steep flank cut into the mountain on the inside of the loop, ribbed buttresses and couloirs climbing to a snow-capped crest, the valley falling to the lake on the outside, and across the water a far range of ridges and valleys rising to about 480 m. The crest and the far range are built from **ridged noise**: four octaves on the crest, extra crag octaves on the upper face, and the far crest line is raised to a power (1.35) so the aretes stay knife-edged; the inner flank gained a crag term, the far range a crag term and a deeper valley cut. Vertex colours carry **ridge-and-gully shading** from the local curvature (convex crests brighten up to 1.2x, concave gullies darken to 0.72x) plus fine mottling, so the peaks read as folded rock instead of smooth lumps. It is shaded by a **splat shader** that blends four photographic ground textures (alpine meadow, forest floor, rock, snow - CC0 maps in `assets/tex/`), each normalised around its mean so it modulates the vertex hue: olive meadow near the lake, sun-bleached tussock higher up, banded rock on steep faces, scree under the snow line, ragged snow above 200 m and sand at the shore. Each material also brings its own **real normal map and ambient occlusion map** from the same Poly Haven set (`grass_n`, `forest_n`, `rock_n`, `grass_ao`, `forest_ao`), blended by the splat weights inside `normal_fragment_maps`. The spruce treeline sits at 166 m. Balanced builds a lighter 236x196 grid.
- **Road (matte after-rain asphalt, water lying in patches)**: a 2.9 km closed spline ribbon, 11.2 m wide, with a 1024x2048 albedo texture of **neutral grey tarmac** (`#463f3c` base: the warm cast cancels the blue dusk sky light, so the lane lands as neutral grey on screen): soft old-and-new surfacing mottling, coarse aggregate stones and sand, rubbered-in wheel tracks, a few repair patches with straight edges, tar seams across the lane every 6 m and hairline cracks. The painted lines are crisp and bright (`#e9ecf1`): **solid edge lines** 0.19 m wide set 0.15 m in from the asphalt edge with a little chip wear, and a **dashed centre line** (3 m dash, 3 m gap). A matching **grain normal map** is derived from the albedo luminance (softened 3x3, gradient scaled 2.6) and drives `normalMap` at 0.45, so the aggregate catches the low sun and the sky like real tarmac instead of reading as a painted slab. The wet maps (`roadWetMaps`, 512x2048, tiling with the albedo every 18 m) hold two data channels: **red is the water mask** (clearcoat amount) and **green is roughness**. After rain the water does not sit as beads: it **lies on the road in irregular sheets and shallow pools** (0.6 to 1.4 m across, built from 6 overlapping blobs so the outline is rag-edged), **runs in streaks down the wheel tracks**, **gathers along both kerb gutters** and creeps along in thin runnels, every shape wrapping round the 18 m tile so the repeat is seamless - about **18 % of the lane carries water**, the rest is **matte damp aggregate** (roughness 0.78 to 0.96, no clearcoat, `envMapIntensity` 0.8). Where water sits the albedo is **darkened in place** under the same mask (up to 42 % at full water: wet aggregate scatters less light, and the dark patch plus its sky reflection is what makes the water read as water rather than as a highlight). A second canvas derives the water **normal map** from the smoothed water mask (two 3x3 box passes, slope 2.4) plus a little of the aggregate grain showing through the film, so a sheet reflects as a flat mirror with a **soft meniscus at its edge** and slight ripples inside, instead of a round bead with its own glint. A gravel-and-grass shoulder ribbon closes the gap to the terrain bench; the uphill side is held by a coursed stone retaining wall and the valley side carries the guardrail.
- **Power lines**: timber utility poles every ~42 m just outside the valley-side guardrail, each with a cross arm, carrying three wires hung on a sagging parabola between pole tops (`LineSegments`), so poles and wires cut across the dusk sky and run beside the lake the way they do in the reference.
- **Guardrail**: a corrugated W-beam steel ribbon on instanced posts every 4 m along the valley side. It is hidden outside Cruise mode.
- **Forest and roadside**: real trees instead of cones. **ez-tree** (MIT, `vendor/ez-tree.umd.js`) generates full spruce, pine, aspen and bush trees at boot (branch tubes, photographic bark maps, alpha-cut leaf cards). Three pines (Medium, Large, Small), two aspens and two bushes are baked into alpha **impostor textures**, and that bake runs with the **HDRI sky as its environment light** so needles and leaves pick up the pink horizon from below and the blue cloud deck from above. The billboard material now multiplies the baked colour by a **neutral** factor (the old neon-green 1.5/2.25/1.45 boost is gone) and every instance gets a small multiplicative tint, so the forest is a range of dark blue-greens with olive and lighter individuals instead of one bright green. Trees are scattered by **stand noise** (forests grow in stands with clearings, not an even spread) with scale from half-size saplings to tall matriarchs; about 8,200 pines plus about 400 pale-leaved **aspens** on the lower slopes by the lake. 46 pines right beside the road are the **actual ez-tree meshes** (branches plus leaf cards, instanced with a plain lit foliage material because ez-tree's wind shader ignores the instance matrix). Because billboards cannot cast shadows, every near and mid tree gets a soft **contact-shadow blob** lying along the terrain normal, so the trees stand in the grass instead of floating. Around them: faceted boulders with a CC0 rock map, about 4,200 grass tufts (up to 950 on Balanced) whose blade silhouettes are stroked with the real CC0 grass photo, white reflector posts with red caps every 22 m, and timber power poles with sagging wires on the lake side.
- **Car**: a low, wide **GT race car** (about 10k triangles) built by **lofting rounded superellipse cross sections** along the body, in the silver-and-navy livery of the reference racer and scaled to **1.2** (4.78 m long, 2.3 m wide) so it fills the chase camera the way the reference does: a **silver clearcoat shell** (0xc2c8d0, metalness 0.86, clearcoat 1.0), a **navy lower shell** (0x22375c) lofted 1.4 cm proud around the bottom arc of the same sections so the two-tone split runs along the sills, a silver roof shell with a **race-red stripe down its centre** (a narrow loft along the same arc), navy pillars and closed ends. Livery and aero: a **tall rear wing** (race-red plane, carbon swan uprights, endplates and a gurney flap) with an **`00` roundel on each endplate**, **painted wide-body flares** standing 5 cm proud over all four arches, **`00` roundels on both doors** (the door patch is generated on the body surface itself, `sideDecal`, following the superellipse cross section, rather than floating as a flat card), red mirror caps, red dive planes on the front corners, a red pinstripe wrapped along both shoulders, a ducktail lip on the boot edge, and **red wheel centre caps**. Details layered on top: carbon wheel-arch liners, a shark-fin aerial, swept headlight lenses with dark housings and DRL strips, a full-width tail light bar (brake lights flare when braking), carbon front splitter, side skirts, diffuser with four fins, a twin kidney grille with chrome surround and lower intake, side intakes, hood vents, boot badge and shut line, **quad exhaust tips**, a number plate, and lathe-profiled tyres on dark barrels with polished lips, ten-spoke rims, brake discs and red calipers. A soft spot light throws the headlight beam down the road. The chase cameras sit 6.9 m (and 5.0 m in the close view) behind the car, and the hood camera 2.52 m ahead of its centre to clear the longer nose.
- **Driving**: arcade bicycle-model physics - power curve up to about 218 km/h, about 2.7 s to 100 km/h, braking with nose dive, chassis roll from lateral load, grip-limited steering, tail-out handbrake slides, grass grip and drag penalty off-road.
- **Camera**: four modes with damping, speed-based FOV kick and speed shake, kept above the terrain so it never clips into the mountain.
- **HUD**: glass panels - mode, lap, lap clock, best lap, minimap (2D canvas with car heading), speedometer arc on canvas with ticks, gear badge and digits, wrong-way warning, a centre **lap progress bar** with sector ticks and a moving car dot, and **sector split popups**: three checkpoints per lap compare your time against the record's sector splits and flash a green negative or red positive delta (the splits are saved with the record and printed on the results panel).
- **Menu and results**: wordmark title, mode cards, per-mode record cards, a **Graphics** selector (Ultra / High / Balanced / Performance, also on the pause screen), an animated countdown ring around 3-2-1-GO, and a results panel with a record badge, improvement over your previous record, lap splits, sector times and top speed.
- **Adaptive resolution**: during a race, if the frame rate stays under 40 fps for over a second the pixel ratio steps down (to 62 % of full) instead of stuttering.
- **Audio**: fully synthesised with WebAudio - two-oscillator engine that follows speed and throttle, wind and tyre noise layers, skid noise, countdown beeps, lap and finish chimes. Unlocks on the first key press or tap.
- **States**: loading, menu (cinematic orbit behind the menu), countdown 3-2-1-GO, race, pause (Esc, or automatically when the tab is hidden), results with lap splits, top speed and record.

## Project structure

```
index.html            markup: canvas, HUD, overlay, touch pads, credit pill
styles.css            glass HUD, panels, touch pads, countdown
src/util.js           math helpers, seeded PRNG, value/fbm/ridged noise, storage
src/path.js           RacePath: closed Catmull-Rom resampled to uniform arc length
src/terrain.js        course control points, elevation profile, terrain height field
src/vehicle.js        car physics (arcade bicycle model)
src/world.js          Three.js scene: photo sky dome, lake, terrain, wet road, shoulder, wall, rail, ez-tree forest, gate, signs, power lines
src/car.js            car mesh, environment cubemap, wheel/body animation
src/audio.js          WebAudio engine and effects
src/hud.js            speedometer and minimap canvases
src/bloom.js          HDR bloom pass for the post-processing chain
src/main.js           boot, input, camera, state machine, HUD text, panels
vendor/three.min.js   Three.js r170, bundled as a classic script (global THREE)
vendor/postfx.min.js  Three.js addons: EffectComposer, RenderPass, ShaderPass,
                      OutputPass (global POSTFX)
vendor/LICENSE-three.txt
assets/tex/           CC0 photographic textures: grass, forest floor, rock, snow, bark + their normal/AO maps
assets/sky/           real HDRI sky: dusk.jpg (equirect dome frame) and dusk.hdr (Radiance RGBE, for the environment light)
src/sky.js            Radiance HDR decoder, PMREM environment, sun direction, equirect sky dome shader
                      + a generated wave-spectrum water normal map (see assets/CREDITS.md)
assets/CREDITS.md     provenance and licence of every texture
screenshots/          captures from the running game (start line, countdown, pass road, lake bend, descent)
```

No module imports are needed at runtime: every file is a classic script attaching to `window.AR` (plus the global `THREE`), which is why the page can be opened straight from a local folder or served from any static host.

## How the world is built

1. `terrain.js` holds the 18 control points of the closed loop and builds a `RacePath` from them (uniform arc length, tangents, normals, curvature).
2. Elevation is a smooth periodic function of arc length: `15 + 30 * (1 - cos(2*pi*t)) + 4 * sin(4*pi*t)`, so the road climbs from 15 m to 76 m and returns to the start with a maximum grade of about 8 %.
3. Terrain height is defined relative to the nearest road point: a flat buried road bench 9.5 m either side, a 6.5 m grass verge, then a rising mountain wall on the inside of the loop and a falling valley into the lake on the outside, plus a far mountain ring beyond 230 m.
4. The road ribbon, rails, trees and signs are generated from the same path, so everything lines up at any point of the loop.

## Tuning

Cheap things to tweak:

| Where | What |
| --- | --- |
| `src/vehicle.js` `CFG` | `maxSpeed`, `accel`, `brake`, `grip`, `gripHand`, `latAccel`, `offGrip` |
| `src/terrain.js` | `CTRL` (course shape), `ROAD_HALF`, `SHELF`, `SNOW_LINE`, `TREELINE`, `LAPS`, `elevAt`, and `groundAt` for mountain shapes |
| `src/world.js` top | dusk palette: `SKY_TOP`, `SKY_MID`, `SKY_HZ`, `GLOW_COL`, `CLOUD_LIT`, `CLOUD_SHADE`, `FOG_COL`, `SUN_COL`, `LAKE_DEEP`, `LAKE_SHALLOW`, `TEXTURE_URLS`, `AR.TEX_MEAN`, and `sunDir` (0.55, 0.2, 0.45) in `createWorld` |
| `src/world.js` `makeRoad` | `clearcoat`, `clearcoatRoughness`, `clearcoatNormalScale`, `envMapIntensity`, and the `roadTexture()` / `roadRoughnessTexture()` canvases |
| `src/world.js` `makePowerLines` | `spacing`, `poleH`, `lat`, wire `sag` |
| `src/world.js` `makeWater` | shader constants: ripple UV scale (`p * 0.040`, `0.083`, `0.245`), reflection strength (`uReflAmt * 0.72`), foam rim (`smoothstep(0.85, 0.02, depth)`) |
| `src/world.js` `makeTerrain` | texture tile scales (`0.043` grass, `0.038` forest, `0.027` rock, `0.05` snow), detail contrast (`pow(det, 1.85)`), near-blade sample (`wp * 0.4`) |
| `src/main.js` `setupPostFX` | `AR.createBloom` options (`strength`, `radius`, `threshold`, `knee`); `GradeShader` uniforms `uVig`, `uSat`, `uCon`, `uAb` (fringe), `uSunVis`; `renderer.toneMappingExposure` |
| `src/main.js` `CP` | sector checkpoint fractions (0.25, 0.5, 0.75 of the lap) |
| `src/world.js` `makeForest` | `want` (3,600 / 14,000 trees), `nearCap` (650 / 1,700 full-detail crowns), shrub and boulder counts; `makeVergeGrass` for the grass tuft count |
| `src/main.js` `updateCamera` | chase distance, height, FOV per camera mode |
| `src/main.js` `gearFor` | gear thresholds in km/h |

## Deploy on Vercel

The repo is a plain static site and `vercel.json` adds cache headers for assets. No framework preset, no build command, no output directory.

```bash
npm i -g vercel      # once
vercel login
vercel               # preview deployment, accept the defaults
vercel --prod        # production deployment
```

Or through the dashboard: **Add New -> Project -> Import** the GitHub repo, set Framework Preset to *Other*, leave Build Command empty and Output Directory at the default (`.`) or empty, then Deploy.

## Put it on GitHub

```bash
cd ridge-runner
git init
git add .
git commit -m "Ridge Runner: 3D mountain pass driving game"
git branch -M main
git remote add origin https://github.com/<your-username>/ridge-runner.git
git push -u origin main
```

The same repo also works on GitHub Pages (Settings -> Pages -> deploy from `main` / root) and on Netlify, Cloudflare Pages or any static host.

## Browser support

Needs WebGL 2 (WebGL 1 also works). Chrome, Edge, Firefox and Safari on desktop; recent iOS/Android browsers with a `pointer: coarse` screen get the touch pads. If WebGL is unavailable the page shows a plain message instead of failing silently.

## Credits

- Game code, world, car, shaders and audio: developed by **Amitabh** - [linkedin.com/in/kamitabh](https://www.linkedin.com/in/kamitabh/)
- [Three.js](https://threejs.org/) r170 and its post-processing addons, MIT licensed (see `vendor/LICENSE-three.txt`)
- [ez-tree](https://github.com/dgreenheck/ez-tree) v1.1.0 by Daniel Greenheck, MIT licensed (`vendor/ez-tree.umd.js`, `vendor/LICENSE-ez-tree.txt`): generates the spruce, pine and bush trees; bark maps from TextureCan and Poly Haven (CC0)
- Ground, bark and sky: CC0 photographic maps from Texture Haven / Poly Haven (`aerial_grass_rock` with its normal and AO maps, `forrest_ground_03` with its normal and AO maps, `rock_05` with its normal map, `mossy_rock`, `Snow003`, `bark_brown_02`), resized for the web; the exact files and their origins are listed in `assets/CREDITS.md`
- Sky: the CC0 Poly Haven HDRI *the sky is on fire* (2K), graded to an after-rain blue-hour dusk and split into `assets/sky/dusk.jpg` (dome frame) and `assets/sky/dusk.hdr` (environment light), both generated for this project from that HDRI by `assets/CREDITS.md`'s description
- `assets/tex/water_n.jpg`: tileable lake ripple normal map generated for this project from a Phillips wave spectrum
- Everything else (asphalt, its grain normal map, markings, banner, signs, chevrons, grass tuft sprites, car and its livery, tree impostors, audio) is generated in code at runtime

The only network requests the game makes are for the files under `assets/tex/` (the ground, bark, normal and AO maps, plus the ripple normal) and the two sky files under `assets/sky/`; `vendor/` holds Three.js and ez-tree locally, so nothing is fetched from a CDN.

## License

MIT
