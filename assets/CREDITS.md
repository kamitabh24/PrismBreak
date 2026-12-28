# Asset credits

Every texture under `assets/tex/` and `assets/sky/` is either CC0 or generated
for this project. Nothing here needs attribution, but the sources are listed so
the build is reproducible.

## Photographic ground and bark textures (CC0)

Downscaled to 1024 px (bark: 512 px) and re-encoded as progressive JPEG for the
web. Originals are from the CC0 libraries of Texture Haven / Poly Haven,
obtained through the `aframe-enviropacks` npm package, which redistributes
them under CC0.

| File | Original map | Source library | Licence |
| --- | --- | --- | --- |
| `grass.jpg` | `aerial_grass_rock` (diffuse) | Poly Haven / Texture Haven | CC0 |
| `forest.jpg` | `forrest_ground_03` (diffuse) | Poly Haven / Texture Haven | CC0 |
| `rock.jpg` | `rock_05` (diffuse) | Poly Haven / Texture Haven | CC0 |
| `snow.jpg` | `Snow003` (colour) | Poly Haven / Texture Haven | CC0 |
| `bark.jpg` | `bark_brown_02` (diffuse) | Poly Haven / Texture Haven | CC0 |
| `grass_n.jpg` | `aerial_grass_rock` (normal, GL) | Poly Haven / Texture Haven | CC0 |
| `grass_ao.jpg` | `aerial_grass_rock` (ambient occlusion) | Poly Haven / Texture Haven | CC0 |
| `forest_n.jpg` | `forrest_ground_03` (normal, GL) | Poly Haven / Texture Haven | CC0 |
| `forest_ao.jpg` | `forrest_ground_03` (ambient occlusion) | Poly Haven / Texture Haven | CC0 |
| `rock_n.jpg` | `rock_05` (normal, GL) | Poly Haven / Texture Haven | CC0 |

CC0 1.0 Universal: https://creativecommons.org/publicdomain/zero/1.0/

## The sky (CC0 HDRI, graded for this game)

Both files under `assets/sky/` come from one CC0 Poly Haven HDRI,
`the_sky_is_on_fire` (2K), taken from the same `aframe-enviropacks` package.

| File | What it is |
| --- | --- |
| `dusk.jpg` | 2048x1024 equirectangular frame of the dome. Rotated so the sun sits at the game's sun azimuth, the horizon clutter of the original (promenade, railings, streetlight) blurred away, a blue-hour cool band blended in away from the sun with a pink belt-of-Venus band above the horizon, a cool ground gradient in the lower hemisphere, then graded, saturation-boosted and stored with the ACES filmic curve inverted (analytic inverse of three.js's RRT+ODT fit, exposure 0.95) so the renderer's tone map reproduces the graded photograph. |
| `dusk.hdr` | 512x256 Radiance RGBE (new-style RLE) of the same panorama, carrying real linear radiance for the environment light. White-balanced so the upper-hemisphere irradiance is a clean blue dusk (R < G < B) instead of magenta, which is what keeps the greenery green under image-based light. |

CC0 1.0 Universal: https://creativecommons.org/publicdomain/zero/1.0/

## Generated for this project

| File | How it was made |
| --- | --- |
| `water_n.jpg` | Tileable lake ripple normal map: Phillips wave spectrum, random phases, inverse FFT to a height field, normals from the gradient (512 px, seamless). |
| everything else | Drawn at runtime in canvas (asphalt and markings, the droplet wetness map and its droplet normal map, banner, chevrons, plates, grass tufts) in `src/world.js`. |

## Trees (ez-tree, MIT)

`vendor/ez-tree.umd.js` is the UMD build of **@dgreenheck/ez-tree** v1.1.0 (MIT,
copyright Daniel Greenheck, see `vendor/LICENSE-ez-tree.txt`). The game uses it
to generate real spruce, pine and bush trees (branch tubes plus alpha-cut leaf
cards) at boot; those trees are then baked into the billboard textures and
instanced as geometry along the road. The leaf cluster atlases and the bark
maps are bundled inside that file. Upstream bark sources (all CC0):
TextureCan pine/birch, Poly Haven `bark_brown_02` and `bark_willow_02`.
The billboard bake is lit by the HDRI environment above, so the impostors carry
the real sky's light.

## Code

Three.js r170 (MIT) is vendored in `vendor/three.min.js`; the post-processing
addons in `vendor/postfx.min.js` are the three.js examples, also MIT.
