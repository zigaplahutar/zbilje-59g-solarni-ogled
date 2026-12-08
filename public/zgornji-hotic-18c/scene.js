import { T, OrbitControls, EXRLoader, GLTFLoader } from '../assets/three-r180.js';
import { buildModel, cv } from './model.js';
import { solarPosition } from './sun.js';
import { initPresentation } from './presentation.js';

const $ = id => document.getElementById(id);
const emit = detail => document.dispatchEvent(new CustomEvent('view-state', { detail }));
const mobile = matchMedia('(max-width:760px)').matches;
const reducedMotion = matchMedia('(prefers-reduced-motion:reduce)').matches;
let renderer, model, scene, camera, controls, site, points, ready = false, dirty = true;
let playing = false, touring = false, tourAngle = 0, lastTime = 0, tween = null;
let date = '2026-06-21', minutes = 780, view = 'home';
const layers = { panels: true, dimensions: false, points: false, context: true };
const raycaster = new T.Raycaster(), pointer = new T.Vector2();
const canvas = $('view');
const sun = new T.DirectionalLight('#fff1d7', 3.0);
const hemi = new T.HemisphereLight('#d3e6ee', '#83856c', 1.35);
const fill = new T.AmbientLight('#e4e6d9', .18);
let skyMaterial, sunVector = new T.Vector3(), labelNodes = [];

async function response(url, kind = 'json') {
  const res = await fetch(new URL(url, import.meta.url));
  if (!res.ok) throw new Error(`Podatki niso dosegljivi (${res.status}).`);
  return kind === 'bytes' ? res.arrayBuffer() : res.json();
}
function render() {
  if (!renderer || !ready) return;
  renderer.render(scene, camera);
  updateLabels(); dirty = false;
}
function resize() {
  if (!renderer) return;
  const width = canvas.clientWidth, height = canvas.clientHeight;
  renderer.setSize(width, height, false); camera.aspect = width / height;
  camera.fov = width < 761 ? 48 : 38;
  // Keep the house in the open part of the screen, away from the information panel.
  const panel = $('project-panel');
  const offset = width > 760 && !document.body.classList.contains('panel-hidden') ? (panel?.offsetWidth || 350) / 2 : 0;
  camera.setViewOffset(width, height, offset, width <= 760 ? height * .11 : -height * .035, width, height);
  camera.updateProjectionMatrix(); dirty = true;
}
function createSky() {
  skyMaterial = new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false,
    uniforms: { lightDir: { value: new T.Vector3() }, elev: { value: .65 } },
    vertexShader: 'varying vec3 ray;void main(){ray=(modelMatrix*vec4(position,1.)).xyz-cameraPosition;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 ray;uniform vec3 lightDir;uniform float elev;
      void main(){vec3 d=normalize(ray);float h=clamp(d.y,0.,1.);float daylight=smoothstep(-.13,.45,elev);float s=clamp(dot(d,lightDir),0.,1.);
      vec3 horizon=mix(vec3(.41,.36,.33),vec3(.79,.85,.85),daylight);vec3 zenith=mix(vec3(.035,.07,.12),vec3(.34,.55,.72),daylight);
      vec3 color=mix(horizon,zenith,pow(h,.48));color+=pow(s,28.)*vec3(.09,.065,.035);color+=smoothstep(.99995,.99999,s)*vec3(3.,2.3,1.5);
      gl_FragColor=vec4(color,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`
  });
  const sky = new T.Mesh(new T.SphereGeometry(1100, 32, 20), skyMaterial); sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);
}
function updateSun() {
  if (!site || !scene) return;
  const pos = solarPosition(date, minutes, site.geometry.site.latitude, site.geometry.site.longitude, site.geometry.site.convergence_deg);
  sunVector.copy(cv(pos.vector));
  const center = model ? cv(model.center) : new T.Vector3(-5, 5, -4);
  sun.target.position.copy(center); sun.position.copy(center).addScaledVector(sunVector, 100);
  const elevation = Math.max(0, pos.vector[2]), day = T.MathUtils.clamp((elevation + .12) * 2.8, 0, 1);
  sun.intensity = pos.altitude > 0 ? 3.4 * (1 - Math.exp(-elevation * 5)) : 0;
  sun.color.setRGB(1, .63 + .32 * day, .40 + .48 * day);
  hemi.intensity = .22 + .95 * day; fill.intensity = .07 + .13 * day; scene.environmentIntensity = .22 + .52 * day;
  skyMaterial?.uniforms.lightDir.value.copy(sunVector); if (skyMaterial) skyMaterial.uniforms.elev.value = pos.vector[2];
  scene.fog.color.setHex(day > .5 ? 0xbfcab6 : 0x7d8c84);
  renderer.shadowMap.needsUpdate = true; dirty = true;
  emit({ sunAltitude: pos.altitude, sunAzimuth: pos.azimuth, timeLabel: pos.timeLabel, minutes, date });
}

function viewPose(name) {
  const c = model.center, center = [c[0], c[1], 3.6];
  const poses = {
    home: { offset: [-25, -31, 20.5], target: center },
    roof: { offset: [-18, -22, 24], target: [c[0], c[1], 5.2] },
    top: { offset: [0, -.01, 41], target: [c[0], c[1], 1.2] },
    site: { offset: [-57, -61, 58], target: [c[0] + 1, c[1] + 6, 0] },
  };
  const pose = poses[name] || poses.home;
  if (innerWidth <= 760 && name !== 'site') pose.offset = pose.offset.map(x => x * 1.12);
  return { position: cv(pose.target.map((v, i) => v + pose.offset[i])), target: cv(pose.target) };
}
function setView(name, instant = false) {
  if (!ready) return;
  touring = false; view = name; emit({ view, tour: false, selection: null });
  const pose = viewPose(name);
  if (instant || reducedMotion) { camera.position.copy(pose.position); controls.target.copy(pose.target); controls.update(); }
  else tween = { started: performance.now(), from: camera.position.clone(), to: pose.position, targetFrom: controls.target.clone(), targetTo: pose.target };
  dirty = true;
}
function syncLayers() {
  if (!model) return;
  model.house.visible = !layers.points; model.panels.visible = layers.panels && !layers.points;
  model.dimensions.visible = layers.dimensions; model.context.visible = layers.context && !layers.points;
  model.ground.visible = model.groundDetails.visible = !layers.points;
  if (points) points.visible = layers.points;
  renderer.shadowMap.needsUpdate = true; dirty = true; emit({ layers });
}
async function loadPoints() {
  if (points || !site.pointCloud) return;
  emit({ message: 'Način LiDAR prikazuje dejanske merjene točke.' });
  const data = await response(site.pointCloud.url);
  const positions = [], colors = [], rows = data.points || data;
  if (Array.isArray(rows)) {
    for (const p of rows) {
      positions.push(p[0], p[2], -p[1]);
      const offset = p.length >= 7 ? 4 : 3;
      colors.push((p[offset] ?? 180) / 255, (p[offset + 1] ?? 193) / 255, (p[offset + 2] ?? 170) / 255);
    }
  } else {
    for (let i = 0; i < data.positions.length; i += 3) positions.push(data.positions[i], data.positions[i + 2], -data.positions[i + 1]);
    for (const v of data.colors || []) colors.push(v > 1 ? v / 255 : v);
  }
  const geom = new T.BufferGeometry(); geom.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  if (colors.length === positions.length) geom.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  const mat = new T.PointsMaterial({ size: .15, vertexColors: colors.length === positions.length, color: '#ffffff', sizeAttenuation: true });
  points = new T.Points(geom, mat); points.name = 'Izvorni LiDAR'; scene.add(points); syncLayers();
}
function updateLabels() {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  const occupied = [];
  for (const { element, position, kind } of labelNodes) {
    const projected = position.clone().project(camera);
    const show = layers.dimensions && !(kind === 'height' && view === 'top') && projected.z < 1 && projected.z > -1 && Math.abs(projected.x) < 1 && Math.abs(projected.y) < 1;
    element.hidden = !show;
    if (show) {
      const x = (projected.x * .5 + .5) * width; let y = (-projected.y * .5 + .5) * height;
      for (const previous of occupied) if (Math.abs(x - previous.x) < (element.offsetWidth + previous.width) / 2 + 8 && Math.abs(y - previous.y) < 32) y = previous.y + 34;
      element.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`;
      occupied.push({ x, y, width: element.offsetWidth });
    }
  }
}
function createLabels() {
  const layer = document.createElement('div'); layer.className = 'measurement-labels'; $('viewport').append(layer);
  for (const label of model.labels) {
    const element = document.createElement('span'); element.className = 'dimension-label'; element.textContent = label.text; element.hidden = true; layer.append(element); labelNodes.push({ ...label, element });
  }
}
function screenshot() {
  render();
  const w = canvas.width, h = canvas.height, image = document.createElement('canvas'); image.width = w; image.height = h;
  const ctx = image.getContext('2d'); ctx.drawImage(canvas, 0, 0);
  const scale = w / canvas.clientWidth; ctx.scale(scale, scale);
  ctx.fillStyle = 'rgba(249,249,241,.94)'; ctx.fillRect(22, 22, 340, 82);
  ctx.fillStyle = '#294d40'; ctx.font = '600 23px sans-serif'; ctx.fillText('Zgornji Hotič 18C', 40, 56);
  ctx.font = '12px sans-serif'; ctx.fillText('11,76 kWp · 24 modulov · 32 kWh', 40, 81);
  ctx.fillStyle = 'rgba(249,249,241,.94)'; ctx.fillRect(22, canvas.clientHeight - 48, Math.min(640, canvas.clientWidth - 44), 27);
  ctx.fillStyle = '#3a5142'; ctx.font = '10px sans-serif'; ctx.fillText(`3D predstavitev · LiDAR/POF 2024 · ${date} ${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(Math.round(minutes % 60)).padStart(2, '0')} · Fasade ilustrativne`, 34, canvas.clientHeight - 30);
  image.toBlob(blob => { if (!blob) return; const a = document.createElement('a'); const url = URL.createObjectURL(blob); a.href = url; a.download = 'Zgornji-Hotic-18C-3D.png'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }, 'image/png');
  emit({ message: 'Posnetek 3D pogleda je pripravljen.' });
}
document.addEventListener('view-command', async event => {
  const { command, value } = event.detail || {};
  try {
    if (command === 'view') setView(value);
    if (command === 'layer' && value?.name in layers) {
      layers[value.name] = Boolean(value.enabled);
      if (value.name === 'points' && value.enabled) await loadPoints();
      syncLayers();
    }
    if (command === 'sun') { date = value.date; minutes = value.minutes; playing = false; updateSun(); }
    if (command === 'play') { playing = Boolean(value); if (playing && minutes >= 21 * 60) minutes = 5 * 60; }
    if (command === 'tour') { touring = Boolean(value); tween = null; tourAngle = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z); }
    if (command === 'screenshot') screenshot();
    if (command === 'fullscreen') {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
      else emit({ message: 'Brskalnik ne podpira celozaslonskega načina.' });
    }
  } catch (error) { emit({ message: error.message }); console.error(error); }
});

let down = null;
canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; if (touring || tween) { touring = false; tween = null; emit({ tour: false }); } });
canvas.addEventListener('pointerup', e => {
  if (!ready || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5 || layers.points) return;
  const rect = canvas.getBoundingClientRect(); pointer.set((e.clientX - rect.left) / rect.width * 2 - 1, -(e.clientY - rect.top) / rect.height * 2 + 1);
  raycaster.setFromCamera(pointer, camera); const hit = raycaster.intersectObjects(model.selectable, false)[0];
  emit({ selection: hit?.object.userData.selection || null }); down = null;
});
canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); ready = false; emit({ error: 'Grafični prikaz se je prekinil. Osveži stran za ponoven ogled.' }); });
window.addEventListener('resize', resize);
new MutationObserver(resize).observe(document.body, { attributes: true, attributeFilter: ['class'] });
document.addEventListener('visibilitychange', () => { if (document.hidden) { playing = touring = false; } else dirty = true; });
window.addEventListener('keydown', e => { if (e.key === 'Home' && !/INPUT|TEXTAREA/.test(e.target.tagName)) { e.preventDefault(); setView('home'); } });

function tick(now) {
  const dt = Math.min(.075, (now - (lastTime || now)) / 1000); lastTime = now;
  if (ready && !document.hidden) {
    if (tween) {
      const t = Math.min(1, (now - tween.started) / 750), ease = t * t * (3 - 2 * t);
      camera.position.lerpVectors(tween.from, tween.to, ease); controls.target.lerpVectors(tween.targetFrom, tween.targetTo, ease); controls.update(); dirty = true;
      if (t === 1) tween = null;
    }
    if (touring) {
      tourAngle += dt * .095;
      const center = cv([model.center[0], model.center[1], 4.1]);
      const radius = 37; camera.position.set(center.x + Math.sin(tourAngle) * radius, center.y + 19 + Math.sin(tourAngle * .5) * 3, center.z + Math.cos(tourAngle) * radius);
      controls.target.copy(center); controls.update(); dirty = true;
    }
    if (playing) { minutes += dt * 18; if (minutes > 1260) { minutes = 1260; playing = false; emit({ play: false }); } updateSun(); }
    if (dirty) render();
  }
  requestAnimationFrame(tick);
}

async function start() {
  site = await response('./site-data.json'); initPresentation(site);
  renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, mobile ? 1.5 : 1.8)); renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
  scene = new T.Scene(); scene.background = new T.Color('#bbcbbd'); scene.fog = new T.FogExp2('#bfcab6', .005);
  camera = new T.PerspectiveCamera(38, 1, .1, 1500);
  controls = new OrbitControls(camera, canvas); controls.enableDamping = false; controls.minDistance = 5; controls.maxDistance = 200; controls.maxPolarAngle = Math.PI * .48;
  controls.rotateSpeed = .62; controls.zoomSpeed = .80; controls.panSpeed = .55; controls.addEventListener('change', () => { dirty = true; });
  sun.castShadow = true; sun.shadow.mapSize.setScalar(mobile ? 2048 : 4096);
  Object.assign(sun.shadow.camera, { left: -47, right: 47, top: 47, bottom: -47, near: .5, far: 240 });
  sun.shadow.bias = -.00007; sun.shadow.normalBias = .018; sun.shadow.camera.updateProjectionMatrix(); scene.add(sun, sun.target, hemi, fill); createSky();
  emit({ loading: 'Sestavljam hišo, module in izmerjeno okolico …' });
  const loader = new T.TextureLoader();
  const [ortho, vegetation] = await Promise.all([
    loader.loadAsync(new URL(site.ortho.url, import.meta.url).href),
    new GLTFLoader().loadAsync(new URL('./vegetation.glb', import.meta.url).href).catch(() => null),
  ]);
  ortho.colorSpace = T.SRGBColorSpace; ortho.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  model = buildModel(site, ortho, vegetation?.scene); scene.add(model.root);
  try {
    const bytes = await response('../assets/spruit-sunrise.exr', 'bytes'); const exr = new EXRLoader().parse(bytes);
    const hdr = new T.DataTexture(exr.data, exr.width, exr.height, T.RGBAFormat, exr.type); hdr.mapping = T.EquirectangularReflectionMapping; hdr.colorSpace = T.LinearSRGBColorSpace; hdr.needsUpdate = true;
    const generator = new T.PMREMGenerator(renderer); scene.environment = generator.fromEquirectangular(hdr).texture; generator.dispose(); hdr.dispose();
  } catch { /* The measured scene remains usable with direct and hemispherical lighting. */ }
  createLabels(); ready = true; resize(); setView('home', true); updateSun(); render();
  document.dispatchEvent(new CustomEvent('view-ready', { detail: { metrics: site.metrics } }));
  window.hoticView = () => ({ ready, view, layers: { ...layers }, date, minutes, position: camera.position.toArray(), target: controls.target.toArray(), sun: sunVector.toArray(), stats: model.stats, render: { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }, panels: site.panels.map(p => ({ id: p.id, size: p.size, center: p.center })) });
  requestAnimationFrame(tick);
}
start().catch(error => {
  console.error(error); if (!site) initPresentation({});
  emit({ error: '3D ogleda ni bilo mogoče naložiti. Poskusi v brskalniku Chrome, Safari ali Firefox z omogočenim grafičnim pospeševanjem.' });
});
