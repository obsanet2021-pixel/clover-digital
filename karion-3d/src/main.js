import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import './style.css';

gsap.registerPlugin(ScrollTrigger);
const $ = (id) => document.getElementById(id);
const ui = {
  host: $('scene'), loading: $('loading'), loadingText: $('loading-text'), error: $('error'),
  status: $('load-status'), dot: $('dot'), fill: $('progress-fill'), frame: $('frame-readout'), pct: $('pct-readout'),
  hud: $('hud'), veil: $('veil'), exp: $('experience'),
  devToggle: $('dev-toggle'), devBody: $('dev-body'), camBlender: $('cam-blender'), camFree: $('cam-free'),
  play: $('play'), reset: $('reset'), dProgress: $('d-progress'), dTime: $('d-time'), dCam: $('d-cam'), dClips: $('d-clips'),
};
const FPS = 24;               // Blender scene frame rate (400 camera samples over 16.625 s)
const SOURCE_ASPECT = 16 / 9; // aspect ratio of the exported Blender camera

/* ---------- renderer / scene ---------- */
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
ui.host.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#07090a');
scene.fog = new THREE.FogExp2('#07090a', 0.006);

RectAreaLightUniformsLib.init();
const pmrem = new THREE.PMREMGenerator(renderer);
const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = envTex;
scene.environmentIntensity = 0.18;

// Rendering cameras. The exported Blender camera is a node *inside* the glTF scene graph; the camera we
// actually render with (renderCam) is a separate object whose world transform + FOV are copied from it each frame.
const renderCam = new THREE.PerspectiveCamera(12, window.innerWidth / window.innerHeight, 0.1, 1000);
const freeCam = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.05, 2000);
const orbit = new OrbitControls(freeCam, renderer.domElement);
orbit.enableDamping = true; orbit.dampingFactor = 0.07; orbit.enabled = false;

/* ---------- state ---------- */
const S = {
  ready: false, root: null, exportedCam: null, mixer: null, clips: [], duration: 16.625,
  target: 0, current: 0, lastTime: -1, mode: 'blender', playing: false,
  characterAnimated: false, bounds: null, info: null, hero: null,
};
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();

function applyFov(aspect) {
  // Blender's FOV is fixed to the wider frame side. Keep the source horizontal FOV on portrait/narrow screens.
  const baseV = THREE.MathUtils.degToRad(S.exportedCam ? S.exportedCam.fov : 11.56);
  const hHalf = Math.tan(baseV / 2) * SOURCE_ASPECT;
  renderCam.fov = aspect >= SOURCE_ASPECT ? THREE.MathUtils.radToDeg(baseV) : THREE.MathUtils.radToDeg(2 * Math.atan(hHalf / aspect));
  renderCam.aspect = aspect; renderCam.updateProjectionMatrix();
}
function syncBlenderCamera() {
  S.exportedCam.updateWorldMatrix(true, false);            // includes Camera_Orbit_Anchor parent chain
  S.exportedCam.matrixWorld.decompose(_p, _q, _s);
  renderCam.position.copy(_p); renderCam.quaternion.copy(_q);
}
const activeCam = () => (S.mode === 'blender' && S.exportedCam ? renderCam : freeCam);

function setMode(mode) {
  if (mode === 'blender' && !S.exportedCam) return;
  if (mode === 'free' && S.mode !== 'free') { freeCam.position.copy(renderCam.position); freeCam.quaternion.copy(renderCam.quaternion); freeCam.fov = Math.max(renderCam.fov, 20); freeCam.updateProjectionMatrix(); focusFreeOnHero(); }
  S.mode = mode; orbit.enabled = mode === 'free';
  ui.camBlender.classList.toggle('on', mode === 'blender'); ui.camFree.classList.toggle('on', mode === 'free');
}
function focusFreeOnHero() {   // free cam starts where the Blender camera is, orbiting the character
  const c = new THREE.Box3().setFromObject(S.hero).getCenter(new THREE.Vector3());
  freeCam.position.lerp(c, 0.55); freeCam.near = 0.05; freeCam.far = 2000;   // step closer so we're inside the set
  orbit.target.copy(c); orbit.minDistance = 0.5; orbit.maxDistance = 120; orbit.update();
}
function frameFreeView() {
  if (!S.bounds) return;
  const c = S.bounds.center, r = S.bounds.size.length() * 0.5;
  freeCam.fov = 40; freeCam.position.set(c.x + r * 0.9, c.y + r * 0.45, c.z - r * 1.5); freeCam.near = 0.05; freeCam.far = r * 40;
  freeCam.updateProjectionMatrix(); orbit.target.copy(c); orbit.minDistance = r * 0.05; orbit.maxDistance = r * 6; orbit.update();
}

/* ---------- timeline (single source of truth: S.target 0..1) ---------- */
function applyTimeline(p) {
  const t = p * S.duration;
  const tm = Math.min(t, S.duration - 1e-4);   // mixer wraps at exactly `duration`; stay a hair inside the last frame
  if (S.mixer && Math.abs(tm - S.lastTime) > 1e-7) {
    S.mixer.setTime(tm);                       // exact, absolute pose for time t – no accumulated playback, works backwards
    S.lastTime = tm;
    if (S.characterAnimated) renderer.shadowMap.needsUpdate = true;
  }
  if (S.exportedCam) syncBlenderCamera();
  const f = Math.round(t * FPS) + 1;
  ui.fill.style.width = `${p * 100}%`;
  ui.frame.textContent = `FRAME ${String(f).padStart(3, '0')} / ${Math.round(S.duration * FPS) + 1}`;
  ui.pct.textContent = `${String(Math.round(p * 100)).padStart(2, '0')}%`;
  document.querySelectorAll('.chapters p').forEach((el, i, all) => {
    const a = +el.dataset.at, b = all[i + 1] ? +all[i + 1].dataset.at : 2;
    el.classList.toggle('on', p >= a && p < b);
  });
}
function scrollRange() { return Math.max(1, ui.exp.offsetHeight - window.innerHeight); }
function scrollToProgress(p) { window.scrollTo(0, ui.exp.offsetTop + p * scrollRange()); }

ScrollTrigger.create({
  trigger: ui.exp, start: 'top top', end: 'bottom bottom',
  onUpdate: (self) => { if (!S.playing) S.target = self.progress; },
  onToggle: (self) => ui.hud.classList.toggle('on', self.isActive),
  onRefresh: (self) => { if (!S.playing) S.target = self.progress; },
});
gsap.timeline({ scrollTrigger: { trigger: '.intro', start: 'top top', end: 'bottom top', scrub: true } })
  .fromTo('#intro-inner', { y: 0, opacity: 1, filter: 'blur(0px)' }, { y: -90, opacity: 0, filter: 'blur(14px)', ease: 'none' }, 0)
  .fromTo('.cue', { opacity: 1 }, { opacity: 0, ease: 'none', duration: 0.3 }, 0)
  .fromTo(ui.veil, { opacity: 0.92 }, { opacity: 0, ease: 'power1.in' }, 0);
gsap.fromTo(ui.veil, { opacity: 0 }, { opacity: 0.9, ease: 'none', immediateRender: false,
  scrollTrigger: { trigger: '.outro', start: 'top bottom', end: 'top 25%', scrub: true } });

/* ---------- load ---------- */
function rebuildLights(root) {
  // The GLB carries the 8 Blender Area lights only as empty nodes (no KHR_lights_punctual). Recreate them at the
  // exported node positions so placement matches Blender; intensities are art-directed (Blender watts don't transfer).
  const created = [];
  root.updateMatrixWorld(true);
  const lightsNode = root.getObjectByName('Lights');
  const aim = new THREE.Vector3(0, 1, -2.8);
  (lightsNode ? lightsNode.children : []).forEach((n, i) => {
    const pos = n.getWorldPosition(new THREE.Vector3());
    let L;
    if (pos.y > 5) { L = new THREE.RectAreaLight(0xfff0dc, 2.2, 3.2, 3.2); }                   // overhead softboxes
    else if (pos.z < -10) { L = new THREE.RectAreaLight(0xcfe3ff, 3.5, 5, 5); }                 // far rim/key panels
    else { L = new THREE.PointLight(0xff6a2a, 6, 8, 2); }                                     // low glow near the lava base
    L.position.copy(pos); if (L.isRectAreaLight) L.lookAt(L.position.y > 5 ? new THREE.Vector3(pos.x, 0, pos.z) : aim);
    scene.add(L); created.push(L);
  });
  const sun = new THREE.DirectionalLight(0xfff1d8, 0.9);   // shadow-casting key (RectAreaLights can't cast shadows)
  sun.position.set(-4, 12, 4); sun.target.position.set(0, 0, -3); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 30 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target); created.push(sun);
  return created;
}

function prepareMaterials(root) {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const stats = { materials: new Set(), textures: new Set(), emissiveClamped: 0 };
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = !o.isSkinnedMesh || true; o.receiveShadow = true; o.frustumCulled = !o.isSkinnedMesh;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach((m) => {
      stats.materials.add(m);
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap']) if (m[k]) { m[k].anisotropy = maxAniso; stats.textures.add(m[k]); }
      if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;           // base color is sRGB; data maps stay linear
      if (m.emissiveMap) m.emissiveMap.colorSpace = THREE.SRGBColorSpace;
      // Blender emission strengths (up to ~536) blow out without Blender's bloom/filmic pipeline; clamp for the web.
      if (m.emissiveIntensity > 4) { m.emissiveIntensity = 4; stats.emissiveClamped++; }
      // Exporter artifact: a textured PBR surface exported with plain-white emission and no emissive map/strength
      // (Blender's default 'Emission' socket) would glow flat white. Zero it so the diffuse texture shows.
      if (!m.emissiveMap && m.map && m.emissive.r > 0.99 && m.emissive.g > 0.99 && m.emissive.b > 0.99 && m.emissiveIntensity === 1) { m.emissive.set(0x000000); stats.emissiveZeroed = (stats.emissiveZeroed || 0) + 1; m.userData.emissiveZeroed = true; }
      m.needsUpdate = true;
    });
  });
  return stats;
}


// Blender's "Molten Lava" is a procedural node tree: glTF only keeps black base + flat white emission, which renders as
// plain white. Browser-side replacement: world-space noise shader producing crust + glowing veins.
function lavaify(m) {
  m.color.set(0x060302); m.emissive.set(0xffffff); m.emissiveIntensity = 1;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLavaP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLavaP = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vLavaP;
float h31(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float vn(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ float n = vn(vLavaP*1.6)*.55 + vn(vLavaP*3.7)*.3 + vn(vLavaP*8.0)*.15;
  vec3 lc = mix(vec3(.18,.008,0.), vec3(1.,.26,.03), smoothstep(.40,.60,n));
  lc = mix(lc, vec3(1.,.75,.25), smoothstep(.68,.86,n));
  totalEmissiveRadiance = lc * 1.8; }`);
  };
  m.customProgramCacheKey = () => 'lava-v1';
}

function describeClips(clips) {
  return clips.map((c) => {
    let moving = 0; const interp = new Set();
    c.tracks.forEach((t) => {
      const n = t.times.length, s = t.getValueSize(); let d = 0;
      for (let k = 1; k < n && !d; k++) for (let j = 0; j < s; j++) if (Math.abs(t.values[k * s + j] - t.values[j]) > 1e-5) { d = 1; break; }
      moving += d;
      interp.add(t.getInterpolation() === THREE.InterpolateDiscrete ? 'STEP' : 'LINEAR/SMOOTH');
    });
    return { name: c.name, duration: c.duration, tracks: c.tracks.length, movingTracks: moving, interpolation: [...interp].join('+'), samples: Math.max(...c.tracks.map((t) => t.times.length)) };
  });
}

new GLTFLoader().load('/models/karion-animation.glb', (gltf) => {
  const root = gltf.scene; S.root = root; scene.add(root);
  root.traverse((o) => { if (o.isCamera && !S.exportedCam) S.exportedCam = o; });
  // glTF primitive with no material (Sphere.001 prim #7) falls back to a white default; Blender had it as an unassigned slot.
  root.traverse((o) => { if (o.isSkinnedMesh) S.hero = o; });
  const mats = prepareMaterials(root);
  root.traverse((o) => { if (o.isMesh) { const a = Array.isArray(o.material) ? o.material : [o.material]; a.forEach((m, i) => { if (m.name === '' && o.isSkinnedMesh) { const dm = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.6 }); if (Array.isArray(o.material)) o.material[i] = dm; else o.material = dm; } }); } });
  root.traverse((o) => { if (o.isMesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m.name === 'Molten Lava' && !m.userData.lava) { m.userData.lava = 1; lavaify(m); } }); });
  S.lights = rebuildLights(root);

  const box = new THREE.Box3();
  root.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) box.expandByObject(o); });
  if (S.hero) { S.hero.updateWorldMatrix(true, true); box.expandByObject(S.hero); }
  S.bounds = { center: box.getCenter(new THREE.Vector3()), size: box.getSize(new THREE.Vector3()) };

  S.clips = gltf.animations; S.duration = Math.max(...S.clips.map((c) => c.duration));
  S.clipInfo = describeClips(S.clips);
  S.characterAnimated = S.clipInfo.some((c) => !/camera/i.test(c.name) && c.movingTracks > 0);
  renderer.shadowMap.autoUpdate = false;     // scene is static unless the character clip really moves; shadows refresh on demand
  renderer.shadowMap.needsUpdate = true;

  S.mixer = new THREE.AnimationMixer(root);
  S.clips.forEach((c) => S.mixer.clipAction(c).play());
  applyFov(window.innerWidth / window.innerHeight);
  applyTimeline(0);
  frameFreeView();
  setMode(S.exportedCam ? 'blender' : 'free');

  let skinned = 0, bones = 0, meshes = 0, cams = 0, tris = 0;
  root.traverse((o) => { if (o.isMesh) { meshes++; const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; } if (o.isSkinnedMesh) { skinned++; bones += o.skeleton.bones.length; } if (o.isCamera) cams++; });
  S.info = { meshes, skinnedMeshes: skinned, bones, cameras: cams, triangles: Math.round(tris), materials: mats.materials.size, textures: mats.textures.size, emissiveClamped: mats.emissiveClamped, emissiveZeroed: mats.emissiveZeroed || 0, clips: S.clipInfo, bounds: { size: S.bounds.size.toArray(), center: S.bounds.center.toArray() } };
  ui.dClips.innerHTML = S.clipInfo.map((c) => `<div><b>${c.name}</b> · ${c.duration.toFixed(2)}s · ${c.tracks} tracks · ${c.samples} keys · ${c.interpolation}${/camera/i.test(c.name) ? '' : c.movingTracks ? '' : '<br><u>⚠ static pose — all keys identical</u>'}</div>`).join('');
  console.info('[karion] scene info', S.info);

  ui.loading.hidden = true; ui.status.textContent = 'SCENE READY'; ui.dot.classList.add('ready');
  S.ready = true; dirty = true; ScrollTrigger.refresh();
}, (e) => { if (e.total) ui.loadingText.textContent = `LOADING SCENE · ${Math.round((e.loaded / e.total) * 100)}%`; },
(err) => {
  console.error(err); ui.loading.hidden = true; ui.error.hidden = false; ui.status.textContent = 'LOAD ERROR';
  ui.error.textContent = 'The GLB failed to load. Run via the Vite server (npm run dev) and check the console.';
});

/* ---------- loop ---------- */
const clock = new THREE.Clock();
let dirty = true, lastKey = '';   // render-on-demand: the scene is static except for timeline / free-cam / resize
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  if (S.ready) {
    if (S.playing) {
      S.target = Math.min(1, S.target + dt / S.duration);
      scrollToProgress(S.target);
      if (S.target >= 1) setPlaying(false);
    }
    S.current += (S.target - S.current) * (1 - Math.exp(-dt * 9));   // damped follow = smooth in both directions
    if (Math.abs(S.target - S.current) < 1e-4) S.current = S.target;
    applyTimeline(S.current);
    if (S.mode === 'free' && orbit.update()) dirty = true;
    const key = `${S.current}|${S.mode}`; if (key !== lastKey) { lastKey = key; dirty = true; }
    ui.dProgress.textContent = S.current.toFixed(3);
    ui.dTime.textContent = `${(S.current * S.duration).toFixed(3)} / ${S.duration.toFixed(3)} s`;
    ui.dCam.textContent = `${renderCam.position.x.toFixed(2)}, ${renderCam.position.y.toFixed(2)}, ${renderCam.position.z.toFixed(2)}`;
  }
  if (dirty) { dirty = false; renderer.render(scene, activeCam()); }
});

/* ---------- controls ---------- */
function setPlaying(v) { S.playing = v; ui.play.textContent = v ? '❚❚ PAUSE' : '▶ PLAY'; ui.play.classList.toggle('on', v); }
ui.camBlender.onclick = () => setMode('blender'); ui.camFree.onclick = () => setMode('free');
ui.play.onclick = () => { if (!S.playing && S.target >= 1) { S.target = 0; S.current = 0; } if (!S.playing) scrollToProgress(S.target); setPlaying(!S.playing); };
ui.reset.onclick = () => { setPlaying(false); window.scrollTo({ top: 0, behavior: 'smooth' }); };
ui.devToggle.onclick = () => { ui.devBody.hidden = !ui.devBody.hidden; };
window.addEventListener('keydown', (e) => { if (e.key === 'd' || e.key === 'D') ui.devBody.hidden = !ui.devBody.hidden; });
if (new URLSearchParams(location.search).has('dev')) ui.devBody.hidden = false;
window.addEventListener('wheel', () => { if (S.playing) setPlaying(false); }, { passive: true });

function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h); freeCam.aspect = w / h; freeCam.updateProjectionMatrix(); applyFov(w / h); ScrollTrigger.refresh(); dirty = true;
}
window.addEventListener('resize', onResize);

/* ---------- dispose ---------- */
function dispose() {
  renderer.setAnimationLoop(null); S.mixer?.stopAllAction(); orbit.dispose();
  scene.traverse((o) => {
    o.geometry?.dispose?.(); o.skeleton?.dispose?.();
    (Array.isArray(o.material) ? o.material : o.material ? [o.material] : []).forEach((m) => { Object.values(m).forEach((v) => v?.isTexture && v.dispose()); m.dispose(); });
  });
  envTex.dispose(); pmrem.dispose(); renderer.dispose(); ScrollTrigger.getAll().forEach((t) => t.kill());
}
window.addEventListener('pagehide', dispose);
if (import.meta.hot) import.meta.hot.dispose(dispose);

/* ---------- verification hooks (read-only inspection + deterministic scroll) ---------- */
window.__karion = {
  get ready() { return S.ready; }, get info() { return S.info; },
  scrollToProgress, settle: () => { S.current = S.target; applyTimeline(S.current); },
  state() {
    return {
      target: S.target, current: S.current, time: S.current * S.duration, mode: S.mode,
      renderCam: { pos: renderCam.position.toArray(), fov: renderCam.fov, aspect: renderCam.aspect },
      exportedCamWorld: S.exportedCam ? S.exportedCam.getWorldPosition(new THREE.Vector3()).toArray() : null,
      mixerTime: S.mixer?.time, heroBones: S.hero ? S.hero.skeleton.bones.length : 0,
    };
  },
  skinProbe(n = 4000) {   // compare bind-pose vs skinned vertex positions on the hero mesh
    const m = S.hero; if (!m) return null; m.updateWorldMatrix(true, true); m.skeleton.update();
    const pos = m.geometry.attributes.position, step = Math.floor(pos.count / n), a = new THREE.Vector3(), b = new THREE.Vector3();
    let moved = 0, bad = 0, maxD = 0; const bb = new THREE.Box3();
    for (let i = 0; i < pos.count; i += step) { a.fromBufferAttribute(pos, i); m.getVertexPosition(i, b); if (!isFinite(b.x + b.y + b.z)) bad++; const d = a.distanceTo(b); if (d > 1e-4) moved++; maxD = Math.max(maxD, d); bb.expandByPoint(b); }
    return { sampled: Math.floor(pos.count / step), movedFromBind: moved, nonFinite: bad, maxDisplacement: maxD, skinnedBoxSize: bb.getSize(new THREE.Vector3()).toArray() };
  },
  textureReport() {
    const out = []; const seen = new Set();
    S.root.traverse((o) => { if (!o.isMesh) return; (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (seen.has(m)) return; seen.add(m);
      for (const k of ['map', 'normalMap', 'roughnessMap', 'emissiveMap']) if (m[k]) out.push({ material: m.name, slot: k, w: m[k].image?.width, h: m[k].image?.height, cs: m[k].colorSpace || 'linear' }); }); });
    return out;
  },
};
