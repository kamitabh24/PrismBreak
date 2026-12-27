# Prism Break

A brick breaker arcade game in a single HTML file. No build step, no dependencies, deploys to Vercel as a static site.

## Features

- 5 hand-designed levels (a full pattern, a diamond, a totem, a checkerboard, a fortress), then tougher cycles of the same with faster balls
- Bricks with 1, 2 or 3 hit points, each colour-coded
- Power-ups that drop from bricks: **W** wide paddle (10 s), **M** multiball, **S** slow ball (6 s), **+** extra life
- Combo scoring: every brick broken before the ball touches the paddle raises the multiplier, up to x6
- Level clear bonus scaled by level and remaining lives
- Ball trail, particles, screen shake, hit flash, Web Audio sound effects
- Pause, mute, saved best score in localStorage, touch / mouse / keyboard controls
- Respects `prefers-reduced-motion`

## Controls

| Input | Action |
| --- | --- |
| Mouse move or finger drag | Move paddle |
| A / D or left / right arrows | Move paddle |
| Space or click | Serve the ball |
| P or Esc | Pause / resume |
| M | Sound on / off |
| Enter, Space or R | Start / next level / restart |

## Run locally

Open `index.html` in a browser, or run `npx serve .`

## Deploy to Vercel