# Ridge Runner

A 3D lakeside mountain pass driving game for the browser. You drive an orange sports coupe up a closed alpine pass road at golden hour: lakeside straight, climb to the summit, three switchbacks, a hairpin and a quick S-bend descent. Two laps, time attack, best lap saved in the browser.

Built with [Three.js](https://threejs.org/) (r170, vendored locally). No framework, no bundler, no build step: open `index.html` and drive.

Developed by **Amitabh** - [linkedin.com/in/kamitabh](https://www.linkedin.com/in/kamitabh/)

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

## Graphics quality

The menu has a **Graphics** switch:

| Setting | What it does |
| --- | --- |
| **High** | Full post-processing chain (MSAA target, bloom, god rays, speed blur, fringe, grain, grade), pixel ratio up to 1.75, full terrain grid (300x256), 1500 trees and shrubs. |
| **Balanced** | Post-processing off (direct render with ACES tone mapping), pixel ratio capped at 1.15 and a 1.4 MP budget, lighter terrain grid, fewer trees. |

Touch devices start in Balanced. The choice is saved in `rr:quality`.

## Game modes

| Mode | What changes |
| --- | --- |
| **Cruise** | Guardrails on both sides, forgiving. Good first run. |
| **Sport** | The lake-side rail is removed. Grass and rock slow you down, the camera shakes when you scrape the mountain rail, and running into the lake drops you back on the road. |

Each mode stores its own record in `localStorage` (`rr:best-cruise`, `rr:best-sport`) as `{ lap, total, splits }` seconds, where `splits` are the three sector times of the best lap.

## What is in the game

- **3D world** rendered with WebGL through Three.js: perspective camera, ACES tone mapping, PCF soft shadows from a low sun, linear fog that blends the far mountains into the horizon.
- **Post-processing** (desktop, Graphics: High): an `EffectComposer` chain - scene render into a 4x MSAA half-float target (clean guardrails and edges), `UnrealBloomPass` on the sun glow, sun glitter, headlights and brake lights, `OutputPass` for ACES tone mapping and sRGB, then a colour-grade pass: radial speed blur and chromatic fringe that grow with speed, sun shafts (god rays) marching toward the sun's screen position, very light film grain, contrast, saturation, warm highlights and a speed-reactive vignette. If a GPU cannot render to a half-float target the game falls back to direct rendering automatically.
- **Environment reflections**: a prefiltered PMREM environment built from the sky shader itself (`applyEnvironment`), so the clearcoat car paint, glass, rims and wet road reflect the sunset sky. Falls back to a tiny gradient cubemap when PMREM is unavailable.
- **Sky**: custom shader dome - blue zenith, warm horizon band, two layers of procedural clouds and wisps drifting slowly, sun disc and glow, plus an additive sun flare sprite that only shows when the sun is in front of you.
- **Lake**: custom shader water - crossing wave trains plus slow value-noise ripples near the camera, Fresnel blend with an analytic sky reflection, shimmering sun glitter, and distance haze. A coarse terrain height map (160x160 data texture) is sampled in the shader for depth: **turquoise shallows** and an animated **white foam line** along the shore, deep blue farther out, and calmer waves near land. The water is 9 km across, so it meets the fog at the horizon.
- **Terrain**: a 77k vertex (about 154k triangle) height field defined relative to the road (mountain wall on the inside of the loop, valley falling to the lake on the outside, then a far shore mountain ring), with vertex colours (grass, rock on steep faces, snow above 128 m, sand at the shoreline) multiplied by a tiled procedural detail texture and a tiled procedural normal map, so close ground has grain and lit relief instead of flat colour. Touch devices build a lighter 210x180 grid.
- **Road**: a 2.9 km closed spline ribbon with shoulders and a **wet asphalt** physical material: dark procedural asphalt (grain, wheel tracks, edge lines, centre dashes, cracks), a roughness map with a water film in the wheel tracks and scattered puddle blobs, clearcoat sheen and sky reflections. Start/finish gantry with a banner and checkered strip, and red/white chevron boards on the tightest bends.
- **Guardrails**: steel band with posts every 5 m, instanced. The lake-side rail is hidden in Sport mode.
- **Forest and roadside**: about 1500 spruce trees (four instanced parts each), 320 shrubs and 220 boulders as instanced meshes, density and size driven by height and slope; white marker posts with red caps every 22 m along the mountain verge.
- **Car**: a smooth sports coupe (about 8.6k triangles) built by **lofting rounded superellipse cross sections** along the body: a curved orange clearcoat shell (narrow tail, wide rear haunches, waisted doors, tapered low nose) with closed ends, a dark glass cabin loft with fastback rear screen and raked windscreen, and a painted roof shell lofted 1.8 cm proud of the glass. Details layered on top: torus wheel arches, painted A and C pillars, roof antenna, swept headlight lenses with dark housings and DRL strips, a full-width tail light bar (brake lights flare when braking), carbon front splitter, side skirts, diffuser with four fins, grille, side intakes, hood vents, rear wing with end plates and uprights, mirrors on arms, twin exhausts, a number plate, and **lathe-profiled tyres** on dark barrels with polished lips, ten-spoke rims, brake discs and red calipers. A soft spot light throws the headlight beam down the road.
- **Driving**: arcade bicycle-model physics - power curve up to about 218 km/h, about 2.7 s to 100 km/h, braking with nose dive, chassis roll from lateral load, grip-limited steering, tail-out handbrake slides, grass grip and drag penalty off-road.
- **Camera**: four modes with damping, speed-based FOV kick and speed shake, kept above the terrain so it never clips into the mountain.
- **HUD**: glass panels - mode, lap, lap clock, best lap, minimap (2D canvas with car heading), speedometer arc on canvas with ticks, gear badge and digits, wrong-way warning, a centre **lap progress bar** with sector ticks and a moving car dot, and **sector split popups**: three checkpoints per lap compare your time against the record's sector splits and flash a green negative or red positive delta (the splits are saved with the record and printed on the results panel).
- **Menu and results**: wordmark title, mode cards, per-mode record cards, a **Graphics** toggle (High / Balanced), an animated countdown ring around 3-2-1-GO, and a results panel with a record badge, improvement over your previous record, lap splits, sector times and top speed.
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
src/world.js          Three.js scene: sky, lake, terrain, road, rails, forest, gate, signs
src/car.js            car mesh, environment cubemap, wheel/body animation
src/audio.js          WebAudio engine and effects
src/hud.js            speedometer and minimap canvases
src/main.js           boot, input, camera, state machine, HUD text, panels
vendor/three.min.js   Three.js r170, bundled as a classic script (global THREE)
vendor/postfx.min.js  Three.js addons: EffectComposer, RenderPass, ShaderPass,
                      UnrealBloomPass, OutputPass (global POSTFX)
vendor/LICENSE-three.txt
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
| `src/terrain.js` | `CTRL` (course shape), `ROAD_HALF`, `SHELF`, `SNOW_LINE`, `LAPS`, `elevAt` |
| `src/world.js` top | `SKY_TOP`, `SKY_HZ`, `SUN_COL`, `LAKE_DEEP`, `LAKE_SHALLOW`, and `sunDir` in `createWorld` |
| `src/main.js` `setupPostFX` | bloom `strength`, `radius`, `threshold`; `GradeShader` uniforms `uVig`, `uSat`, `uCon`, `uAb` (fringe), `uSunVis` multiplier for the god rays |
| `src/main.js` `CP` | sector checkpoint fractions (0.25, 0.5, 0.75 of the lap) |
| `src/world.js` `makeForest` | tree count (760), rock count (190) |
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
- Everything else (textures, models, sounds) is generated procedurally at runtime. No external assets are loaded, so the game works offline.

## License

MIT
