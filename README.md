# Aqua Rush

A hyper-casual **boat racing game** that runs in the browser. Steer a pink speedboat
down a turquoise canal, collect coins, hit boost pads and beat the pack over two laps.

Built with **plain HTML, CSS and JavaScript (Canvas 2D)**. No framework, no build
step, no dependencies, no external assets, no network calls, and no branding to
strip out. It is a static site: drop it on Vercel and it is live.

![Aqua Rush](https://img.shields.io/badge/stack-vanilla%20JS%20%2B%20Canvas%202D-2fd3da)
![License](https://img.shields.io/badge/license-MIT-c62f7c)

---

## Features

- **Racing** against 3 to 5 AI boats with gentle rubber-banding, lane changes and a
  difficulty ramp per level.
- **Canal physics**: the boat accelerates, drifts, and bounces off the foam banks
  with a splash, a shake and a speed penalty.
- **Coins** floating along the racing line (44 per level, re-seeded every level).
- **Boost pads** that refill the turbo meter, plus a manual turbo with a draining meter.
- **Hyper-casual HUD**: level pill, progress bar with percentage, coin counter,
  race timer, live position, lap badge, boost meter and a turquoise route map.
- **Two laps per race**, a 3-2-1-GO countdown, results screen with time, coins,
  finishing place and level best, and a **Next level** unlock.
- **Controls for desktop and mobile**: keyboard, mouse drag, touch drag, a Turbo button.
- **Endless levels**: winning unlocks the next level, and rivals get faster each time.
- **Best times and unlocked level** are saved in `localStorage` (safely no-op if blocked).
- **Small WebAudio sound effects** (pickup, bump, boost, finish) with no audio files.
- **Responsive canvas** with device-pixel-ratio scaling and safe-area insets.

## Play it

Open `index.html` in any modern browser. That is the whole game.

### Controls

| Action | Desktop | Mobile |
| --- | --- | --- |
| Steer | `A` / `D` or `←` / `→` | Touch and slide left or right |
| Turbo | `Space` (hold) / `W` / `↑` | Hold the **Turbo** button |
| Pause | `P` or `Esc` | Switch away from the tab |
| Restart | `R` | Restart on the pause or results screen |
| Mute / unmute | `M` | - |
| Confirm | `Enter` | Tap the button |

The boat drives itself forward; you only steer. Hitting the banks costs speed, so
stay in the channel and cut the corners wide.

---

## Run locally

No install step is required, but you can serve it on `http://localhost:3000`:

```bash
# option 1: Python (works out of the box on macOS and Linux)
npm run dev

# option 2: any static server you already have
npx serve .

# option 3: just open the file
open index.html
```

`npm run dev` runs `python3 -m http.server 3000`.

---

## Deploy to Vercel

The project is a static site at the repository root, so Vercel needs no build
command and no output directory. `vercel.json` only adds clean URLs and a few
security and caching headers.

### Option A: Deploy from the Vercel dashboard (recommended)

1. Push this folder to a new GitHub repository.
2. Go to <https://vercel.com/new> and import that repository.
3. Framework preset: **Other**. Build command: *(leave empty)*. Output directory: *(leave empty)*.
4. Click **Deploy**. Every push to `main` now redeploys automatically.

### Option B: Deploy from the terminal

```bash
npm i -g vercel      # once
vercel               # first deploy, answers a few questions
vercel --prod        # promote to production
```

### Option C: Deploy a single file

`index.html`, `styles.css` and `app.js` are the only runtime files, so you can also
drag the folder into any static host: Netlify Drop, Cloudflare Pages, GitHub Pages,
Firebase Hosting, or an S3 bucket.

### About `vercel.json`

| Setting | Value | Why |
| --- | --- | --- |
| `cleanUrls` | `true` | `/index.html` is served as `/` |
| `X-Content-Type-Options` | `nosniff` | stops MIME sniffing |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | privacy on outbound links |
| `Permissions-Policy` | geolocation, microphone, camera, payment off | the game needs none of them |
| `Cache-Control` on assets | 1 hour, revalidate | fast loads, no stale code after a deploy |

---

## Project structure

```
aqua-rush/
├── index.html        page shell and HUD markup
├── styles.css        HUD, overlay, buttons, responsive layout
├── app.js            the whole game: track, physics, AI, rendering, audio
├── package.json      metadata and local dev scripts
├── vercel.json       Vercel config (static, headers)
├── LICENSE           MIT
├── .gitignore
└── README.md
```

### What lives where in `app.js`

| Section | What it does |
| --- | --- |
| helpers | math, seeded random numbers, ordinal and time formatting |
| DOM | element lookups, canvas sizing and DPR handling |
| store | `localStorage` wrapper that never throws |
| sound | tiny WebAudio synth, unlocked on first tap |
| the canal | closed Catmull-Rom loop sampled into a 336 point polyline with tangents and normals |
| scenery | lily pads and rocks placed outside the banks (seeded, so they never change) |
| race setup | boats, coins, boost pads, starting grid, camera |
| simulation | player physics, bank collision, lap counting, coins, pads, AI rivals, particles |
| rendering | water, canal, foam, decor, finish line, coins, pads, boats, route map |
| input | keyboard, pointer, touch turbo, pause, blur handling |
| frame loop | fixed-clamp `dt`, tick then render, `requestAnimationFrame` |

---

## How it works

### The track

The canal is a closed loop defined by 14 control points:

```js
const CTRL = [
  [420, 1160], [520, 640], [940, 400], [1420, 520], [1760, 800],
  [2160, 640], [2540, 420], [2900, 720], [2740, 1180], [2320, 1380],
  [1840, 1280], [1420, 1520], [920, 1640], [600, 1480]
];
```

Each segment is a Catmull-Rom spline sampled 24 times, giving 336 points. Every point
stores its arc length `s`, its unit tangent `(dx, dy)` and its unit normal `(nx, ny)`,
so the game can answer two questions cheaply: *where am I along the track* (`arcAt`)
and *where is the track at distance s* (`sampleAt`, a binary search).

The canal is drawn by stroking one path several times: a soft white halo, the foam
bank, a pale shore, then the turquoise water on top. Because the water stroke is
narrower than the foam stroke, a white bank is revealed on both edges for free.
About 340 animated bubbles are then stamped along the banks.

### Racing physics

- The boat accelerates toward a target speed (base `330`, turbo `330 x 1.45`).
- Steering rotates the heading, scaled by how fast the boat is moving.
- Each frame the nearest track point is found in a small window around the last one,
  which is cheap and stable. If the boat is further from the centreline than
  `HALF_W - 14`, it is pushed back onto the edge, slowed down and its heading is
  nudged along the canal.
- Progress is the sum of along-track deltas, with wrap handling at the start line,
  which gives the lap counter and the percentage on the HUD.

### Rivals

Rivals are simpler than the player: each has an arc-length position, a lane offset
and a base speed. They advance along the track at their target speed, wander inside
their lane with a sine wave, and get a small rubber-band adjustment so races stay
close. Their positions are derived from `sampleAt`, so they can never leave the canal.

### Levels

`level = 1` is winnable by a first-time player. Each level adds pace to the rivals
(`+1.8%` per level, capped after level 9), and every second level adds a rival up to
five. Winning a level saves `maxLevel`, so the next session starts further in.

---

## Tuning

All gameplay constants sit together near the top of `app.js`:

| Constant | Default | Effect |
| --- | --- | --- |
| `LAPS` | `2` | laps per race |
| `HALF_W` | `128` | half width of the canal in world units |
| `PLAYER_BASE` | `330` | cruising speed, world units per second |
| `BOOST_MULT` | `1.45` | turbo speed multiplier |
| `TURN_RATE` | `2.55` | steering rate, radians per second |
| `SUB` | `24` | spline samples per control segment (smoother corners) |

To redesign the circuit, edit `CTRL`. Keep non-adjacent sections at least
`2 * HALF_W + 40` units apart (300 by default) so the banks do not overlap.
One lap is about 6,570 units, roughly 20 seconds at cruising speed.

---

## Browser support

Chrome, Edge, Firefox and Safari, desktop and mobile, from about 2021 onward. The
game needs Canvas 2D, `Path2D`, `pointer` events, `requestAnimationFrame` and
`const`/arrow functions. WebAudio is optional: if it is unavailable, the game is
silent rather than broken.

---

## License

MIT. See [LICENSE](LICENSE).
