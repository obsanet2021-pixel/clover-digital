# Karion — scroll-controlled 3D (Three.js + GSAP ScrollTrigger)

Uses the supplied `karion-animation.glb` unmodified (`public/models/`).

## Run
```
npm install
npm run dev        # http://127.0.0.1:5173
npm run build      # production build -> dist/
```
Press **D** (or the DEV tab, or `?dev` in the URL) for the test panel: Blender cam / free cam, play-pause, reset, live progress/time/camera, clip inspector.

## How it works
- One timeline value (0..1) from ScrollTrigger over the `#experience` section, damped each frame.
- `AnimationMixer.setTime()` sets the absolute pose for both clips (never `update(dt)`), so backward scrolling is exact.
- The exported camera node stays in the scene graph; each frame its **world transform** is copied to the real render camera (FOV adjusted to keep the 16:9 horizontal FOV on narrow screens).
- Render-on-demand: frames render only when timeline / free cam / size changes.

## Findings about the GLB
- Camera clip: 400 samples, LINEAR, a straight dolly z -91 -> -18.9 (no rotation). Works.
- **Character clip `Karion-FCD`: 285 channels, 2 keys each, STEP, all keys identical = a held pose.** Not an import issue; the file contains no character motion. Re-export from Blender with the motion baked to real keyframes (frames 1-400) and animation sampling enabled; no code change is needed.
- The 8 Blender Area lights exported as empty nodes. They are recreated at the same positions with art-directed intensities (not Blender-accurate).
- "Molten Lava" is procedural in Blender (exports as flat white emission) -> replaced by a noise shader in `lavaify()`.
- Emission strengths up to 536 are clamped to 4; one textured material exported with plain-white emission is zeroed.

## Tested (headless Chromium, software GL) / not tested
Tested: load, textures, skinning sanity, camera == GLB keyframes at 0/25/50/75/100% forward and back, wheel scrolling, build.
Not tested: real-GPU performance (1.1M-vertex hero mesh + shadows), mobile layout, play/pause, intro transition visuals.
`scripts/verify*.py` need `pip install playwright` + a running `npm run preview -- --port 4173`. `verify/` holds screenshots.
