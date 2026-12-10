import { T, OrbitControls, EXRLoader, GLTFLoader } from '../assets/three-r180.js';
import { buildModel, cv } from './model.js?v=4';
import { solarPosition } from './sun.js';
import { initPresentation } from './presentation.js?v=4';

const $ = id => document.getElementById(id);
const emit = detail => document.dispatchEvent(new CustomEvent('view-state', { detail }));
const mobile = matchMedia('(max-width:760px)').matches;
const reducedMotion = matchMedia('(prefers-reduced-motion:reduce)').matches;
let renderer, model, scene, camera, controls, site, ready = false, dirty = true;
let playing = false, touring = false, tourAngle = 0, lastTime = 0, tween = null;
let date = '2026-06-21', minutes = 780, view = 'home';
const layers = { panels: true, dimensions: true, facets: true, context: true };
const raycaster = new T.Raycaster(), pointer = new T.Vector2();
const canvas = $('view');
const sun = new T.DirectionalLight('#fff1d7', 3.0);
const hemi = new T.HemisphereLight('#d3e6ee', '#83856c', 1.35);
const fill = new T.AmbientLight('#e4e6d9', .18);
let skyMaterial, sunVector = new T.Vector3(), labelNodes = [], visibleDimensions = [], facetNodes = [], visibleFacets = [], selectedFacet = null;
const dimensionRay = new T.Raycaster();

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
  sun.intensity = pos.altitude > 0 ? 4.1 * (1 - Math.exp(-elevation * 5)) : 0;
  sun.color.setRGB(1, .63 + .32 * day, .40 + .48 * day);
  // Reduce indirect fill to reveal moving cast shadows while retaining readable shaded surfaces.
  hemi.intensity = .16 + .40 * day; fill.intensity = .045 + .035 * day; scene.environmentIntensity = .13 + .24 * day;
  skyMaterial?.uniforms.lightDir.value.copy(sunVector); if (skyMaterial) skyMaterial.uniforms.elev.value = pos.vector[2];
  scene.fog.color.setHex(day > .5 ? 0xbfcab6 : 0x7d8c84);
  renderer.shadowMap.needsUpdate = true; dirty = true;
  emit({ sunAltitude: pos.altitude, sunAzimuth: pos.azimuth, timeLabel: pos.timeLabel, minutes, date });
}

function viewPose(name) {
  const c = model.center, center = [c[0], c[1], 3.6];
  const poses = {
    home: { offset: [-21, -34, 33], target: center },
    roof: { offset: [-15, -29, 41], target: [c[0], c[1], 5.2] },
    top: { offset: [0, -.01, 49], target: [c[0], c[1], 1.2] },
    site: { offset: [-57, -61, 58], target: [c[0] + 1, c[1] + 6, 0] },
  };
  const pose = poses[name] || poses.home;
  if (innerWidth <= 760 && name !== 'site') pose.offset = pose.offset.map(x => x * 1.12);
  return { position: cv(pose.target.map((v, i) => v + pose.offset[i])), target: cv(pose.target) };
}
function setView(name, instant = false, keepFacet = false) {
  if (!ready) return;
  touring = false; view = name; if(!keepFacet){selectedFacet=null;model.highlightFacet(null);emit({facetId:null});} emit({ view, tour: false, selection: null });
  const pose = viewPose(name);
  if (instant || reducedMotion) { camera.position.copy(pose.position); controls.target.copy(pose.target); controls.update(); }
  else tween = { started: performance.now(), from: camera.position.clone(), to: pose.position, targetFrom: controls.target.clone(), targetTo: pose.target };
  dirty = true;
}
function selectFacet(id,{focus=false,reveal=false}={}){
  if(!model)return;
  const mesh=id?model.facetMeshes.get(id):null;
  selectedFacet=mesh?id:null;model.highlightFacet(selectedFacet);
  facetNodes.forEach(f=>f.element.setAttribute('aria-pressed',String(f.id===selectedFacet)));
  if(mesh&&reveal){
    const facet=model.roofLabels.find(f=>f.id===id);
    const onScreen=facet?.anchors.some(a=>{
      const p=screenPoint(a,canvas.clientWidth,canvas.clientHeight);
      return p.z>-1&&p.z<1&&p.x>0&&p.x<canvas.clientWidth&&p.y>0&&p.y<canvas.clientHeight&&isAnchorVisible(a);
    });
    if(!onScreen||view==='site')setView('top',false,true);
  }
  emit({facetId:selectedFacet,focusFacet:focus,selection:focus?(mesh?.userData.selection||null):null});
  dirty=true;
}
function syncLayers() {
  if (!model) return;
  model.house.visible = true; model.panels.visible = layers.panels;
  model.dimensions.visible = layers.dimensions; model.context.visible = layers.context;
  model.ground.visible = model.groundDetails.visible = true;
  renderer.shadowMap.needsUpdate = true; dirty = true; emit({ layers });
}
function screenPoint(p,width,height) {
  const v=p.clone().project(camera);
  return {x:(v.x*.5+.5)*width,y:(.5-v.y*.5)*height,z:v.z};
}
function overlaps(a,b,padding=6){
  return a.left<b.right+padding&&a.right>b.left-padding&&a.top<b.bottom+padding&&a.bottom>b.top-padding;
}
function isAnchorVisible(p){
  const q=p.clone().add(new T.Vector3(0,.09,0)),d=q.clone().sub(camera.position);
  const distance=d.length();if(distance<.2)return true;
  dimensionRay.set(camera.position,d.normalize());dimensionRay.near=.04;dimensionRay.far=Math.max(.04,distance-.13);
  return dimensionRay.intersectObjects(model.selectable.filter(o=>o.parent===model.house),false).length===0;
}
function updateLabels(){
  const width=canvas.clientWidth,height=canvas.clientHeight,occupied=[];
  visibleDimensions=[];
  const reserved=[...document.querySelectorAll('.project-heading,.top-tools,.layers,.sun-control,.view-controls,.project-panel,.selection-card')]
    .filter(e=>!e.hidden&&e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden')
    .map(e=>e.getBoundingClientRect()).filter(r=>r.right>0&&r.left<width&&r.bottom>0&&r.top<height);
  const hide=entry=>{entry.element.hidden=true;entry.group.style.display='none'};
  const inside=p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.z>-1&&p.z<1;
  for(const entry of labelNodes){
    hide(entry);
    if(!layers.dimensions||view==='site')continue;
    const {a,b,offset,kind,element,group}=entry;
    if(kind==='height'&&view==='top')continue;
    const anchorA=screenPoint(a,width,height),anchorB=screenPoint(b,width,height);
    const start=screenPoint(a.clone().add(offset),width,height),end=screenPoint(b.clone().add(offset),width,height);
    if(![anchorA,anchorB,start,end].every(inside))continue;
    const dx=end.x-start.x,dy=end.y-start.y,len=Math.hypot(dx,dy);
    if(len<(mobile?45:62))continue;
    // Do not display a measurement on a roof hidden behind the foreground roof.
    if(kind==='height'){
      if(!isAnchorVisible(b))continue;
    }else if([.2,.5,.8].filter(t=>isAnchorVisible(a.clone().lerp(b,t))).length<2)continue;
    element.hidden=false;
    const w=element.offsetWidth,h=element.offsetHeight;
    if(len<Math.min(w*.70,95)){hide(entry);continue}
    let placement=null;
    for(const t of [.5,.34,.66,.23,.77]){
      const x=start.x+t*dx,y=start.y+t*dy;
      const r={left:x-w/2,right:x+w/2,top:y-h/2,bottom:y+h/2};
      if(r.left<8||r.right>width-8||r.top<8||r.bottom>height-8||[...occupied,...reserved].some(b=>overlaps(r,b)))continue;
      placement={x,y,rect:r};break;
    }
    if(!placement){hide(entry);continue}
    const ux=dx/len,uy=dy/len,nx=-uy,ny=ux;
    const tick=mobile?6:8;
    const tickLine=p=>[{x:p.x-(ux+nx)*tick/2,y:p.y-(uy+ny)*tick/2},{x:p.x+(ux+nx)*tick/2,y:p.y+(uy+ny)*tick/2}];
    const extensions=[[anchorA,start],[anchorB,end]],main=[[start,end],tickLine(start),tickLine(end)];
    const pathFor=lines=>lines.map(([p,q])=>'M'+p.x.toFixed(2)+' '+p.y.toFixed(2)+' L'+q.x.toFixed(2)+' '+q.y.toFixed(2)).join(' ');
    entry.extension.setAttribute('d',pathFor(extensions));entry.extensionHalo.setAttribute('d',pathFor(extensions));
    entry.line.setAttribute('d',pathFor(main));entry.halo.setAttribute('d',pathFor(main));
    group.style.display='';
    element.style.transform='translate('+placement.x+'px,'+placement.y+'px) translate(-50%,-50%)';
    occupied.push(placement.rect);
    visibleDimensions.push({text:entry.label,extensions,main,...placement,w,h});
  }
  visibleFacets=[];
  // Draw only roof labels that can be seen in this view. Try nearby positions with
  // a leader line, never moving a label without its connection to the roof.
  const sorted=[...facetNodes].sort((a,b)=>(b.id===selectedFacet)-(a.id===selectedFacet)||b.area-a.area);
  const candidates=[[0,0],[0,-26],[0,26],[-46,0],[46,0],[-45,-26],[45,-26],[-45,26],[45,26],[0,-52],[0,52],[-76,-22],[76,-22],[-76,22],[76,22]];
  for(const entry of sorted){
    hide(entry);if(!layers.facets||view==='site')continue;
    const anchors=entry.anchors.filter(isAnchorVisible).map(p=>screenPoint(p,width,height)).filter(p=>inside(p)&&p.x>0&&p.x<width&&p.y>0&&p.y<height);
    if(!anchors.length)continue;
    entry.element.hidden=false;
    const w=entry.element.offsetWidth,h=entry.element.offsetHeight;
    let place=null;
    for(const [ox,oy] of candidates){
      for(const anchor of anchors){
        const x=anchor.x+ox,y=anchor.y+oy,r={left:x-w/2,right:x+w/2,top:y-h/2,bottom:y+h/2};
        if(r.left<8||r.right>width-8||r.top<8||r.bottom>height-8||[...occupied,...reserved].some(b=>overlaps(r,b,4)))continue;
        place={x,y,anchor,rect:r};break;
      }
      if(place)break;
    }
    if(!place){hide(entry);continue}
    const {x,y,anchor}=place;
    const dx=x-anchor.x,dy=y-anchor.y;
    // Terminate the leader at the edge of the label rather than under its text.
    const factor=Math.max(Math.abs(dx)/(w/2),Math.abs(dy)/(h/2));
    const end=factor>1?{x:x-dx/factor,y:y-dy/factor}:anchor;
    const path='M'+anchor.x.toFixed(2)+' '+anchor.y.toFixed(2)+' L'+end.x.toFixed(2)+' '+end.y.toFixed(2);
    entry.halo.setAttribute('d',path);entry.line.setAttribute('d',path);
    entry.group.style.display='';entry.element.style.transform='translate('+x+'px,'+y+'px) translate(-50%,-50%)';
    occupied.push(place.rect);visibleFacets.push({text:entry.text,x,y,w,h,anchor,end});
  }

}
function createLabels(){
  const layer=document.createElement('div');layer.className='measurement-labels';$('viewport').append(layer);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('class','dimension-lines');svg.setAttribute('aria-hidden','true');layer.append(svg);
  const path=(group,cls)=>{const p=document.createElementNS(svg.namespaceURI,'path');p.setAttribute('class',cls);group.append(p);return p;};
  for(const label of model.labels){
    const group=document.createElementNS(svg.namespaceURI,'g');svg.append(group);group.style.display='none';
    const extensionHalo=path(group,'dimension-extension-halo'),extension=path(group,'dimension-extension'),halo=path(group,'dimension-halo'),line=path(group,'dimension-stroke');
    const element=document.createElement('span');element.className='dimension-label';element.textContent=label.label;element.hidden=true;layer.append(element);
    labelNodes.push({...label,element,group,extensionHalo,extension,halo,line});
  }
  for(const label of model.roofLabels){
    const group=document.createElementNS(svg.namespaceURI,'g');svg.append(group);group.style.display='none';
    const halo=path(group,'roof-leader-halo'),line=path(group,'roof-leader');
    const element=document.createElement('button');element.type='button';element.className='roof-label';element.textContent=label.text;element.hidden=true;element.dataset.facet=label.id;element.setAttribute('aria-pressed','false');
    element.setAttribute('aria-label','Izberi strešino '+label.text);
    element.addEventListener('click',()=>selectFacet(label.id,{focus:true}));layer.append(element);
    facetNodes.push({...label,element,group,halo,line});
  }

}
function drawDimensionsOnImage(ctx){
  const draw=(segments,width,color,dash=[])=>{ctx.beginPath();for(const [a,b] of segments){ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y)}ctx.lineWidth=width;ctx.strokeStyle=color;ctx.setLineDash(dash);ctx.stroke();ctx.setLineDash([]);};
  for(const d of visibleDimensions){
    draw(d.extensions,3.8,'#fff9e9');draw(d.extensions,1.25,'#704610',[3,3]);
    draw(d.main,5,'#fff9e9');draw(d.main,2.4,'#704610');
    ctx.fillStyle='#fff9e9';ctx.fillRect(d.x-d.w/2,d.y-d.h/2,d.w,d.h);ctx.strokeStyle='#ad8148';ctx.lineWidth=1;ctx.strokeRect(d.x-d.w/2,d.y-d.h/2,d.w,d.h);
    ctx.font=(mobile?'600 10px':'650 13px')+' sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#65400d';ctx.fillText(d.text,d.x,d.y);
  }
  for(const d of visibleFacets){
    draw([[d.anchor,d.end]],3.5,'#f6f7ee');draw([[d.anchor,d.end]],1.5,'#294d40');
    ctx.fillStyle='#294d40';ctx.fillRect(d.x-d.w/2,d.y-d.h/2,d.w,d.h);ctx.strokeStyle='#f6f7ee';ctx.lineWidth=1;ctx.strokeRect(d.x-d.w/2,d.y-d.h/2,d.w,d.h);
    ctx.font=(mobile?'700 9px':'700 11px')+' sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#fff';ctx.fillText(d.text,d.x,d.y);
  }
  ctx.textAlign='start';ctx.textBaseline='alphabetic';
}
function screenshot() {
  render();
  const w = canvas.width, h = canvas.height, image = document.createElement('canvas'); image.width = w; image.height = h;
  const ctx = image.getContext('2d'); ctx.drawImage(canvas, 0, 0);
  const scale = w / canvas.clientWidth; ctx.scale(scale, scale);
  drawDimensionsOnImage(ctx);
  ctx.fillStyle = 'rgba(249,249,241,.94)'; ctx.fillRect(22, 22, 340, 82);
  ctx.fillStyle = '#294d40'; ctx.font = '600 23px sans-serif'; ctx.fillText('Pletovarje 2B', 40, 56);
  ctx.font = '12px sans-serif'; ctx.fillText('11,25 kWp · 25 modulov', 40, 81);
  ctx.fillStyle = 'rgba(249,249,241,.94)'; ctx.fillRect(22, canvas.clientHeight - 48, Math.min(640, canvas.clientWidth - 44), 27);
  ctx.fillStyle = '#3a5142'; ctx.font = '10px sans-serif'; ctx.fillText(`3D predstavitev · ${date} ${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(Math.round(minutes % 60)).padStart(2, '0')} · Predlagana postavitev`, 34, canvas.clientHeight - 30);
  image.toBlob(blob => { if (!blob) return; const a = document.createElement('a'); const url = URL.createObjectURL(blob); a.href = url; a.download = 'Pletovarje-2B-3D.png'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }, 'image/png');
  emit({ message: 'Posnetek 3D pogleda je pripravljen.' });
}
document.addEventListener('view-command', async event => {
  const { command, value } = event.detail || {};
  try {
    if (command === 'view') setView(value);
    if (command === 'facet') selectFacet(value,{reveal:true});
    if (command === 'layer' && value?.name in layers) {
      layers[value.name] = Boolean(value.enabled);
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
  if (!ready || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
  const rect = canvas.getBoundingClientRect(); pointer.set((e.clientX - rect.left) / rect.width * 2 - 1, -(e.clientY - rect.top) / rect.height * 2 + 1);
  raycaster.setFromCamera(pointer, camera); const hit = raycaster.intersectObjects(model.selectable.filter(o=>{for(let p=o;p;p=p.parent)if(!p.visible)return false;return true;}), false)[0];
  const selection=hit?.object.userData.selection||null;
  if(selection?.facetId)selectFacet(selection.facetId,{focus:true});
  else{selectFacet(null);emit({selection});}
  down=null;dirty=true;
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
      const radius = 45; camera.position.set(center.x + Math.sin(tourAngle) * radius, center.y + 19 + Math.sin(tourAngle * .5) * 3, center.z + Math.cos(tourAngle) * radius);
      controls.target.copy(center); controls.update(); dirty = true;
    }
    if (playing) { minutes += dt * 18; if (minutes > 1260) { minutes = 1260; playing = false; emit({ play: false }); } updateSun(); }
    if (dirty) render();
  }
  requestAnimationFrame(tick);
}

async function start() {
  site = await response('./site-data.json?v=4'); initPresentation(site);
  renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, mobile ? 1.5 : 1.8)); renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  scene = new T.Scene(); scene.background = new T.Color('#bbcbbd'); scene.fog = new T.FogExp2('#bfcab6', .005);
  camera = new T.PerspectiveCamera(38, 1, .1, 1500);
  controls = new OrbitControls(camera, canvas); controls.enableDamping = false; controls.minDistance = 5; controls.maxDistance = 200; controls.maxPolarAngle = Math.PI * .498;
  controls.rotateSpeed = .62; controls.zoomSpeed = .80; controls.panSpeed = .55; controls.addEventListener('change', () => { dirty = true; });
  sun.castShadow = true; sun.shadow.mapSize.setScalar(mobile ? 2048 : 4096);
  Object.assign(sun.shadow.camera, { left: -47, right: 47, top: 47, bottom: -47, near: .5, far: 240 });
  sun.shadow.bias = -.00006; sun.shadow.normalBias = .018; sun.shadow.radius = 1.15; sun.shadow.intensity = 1; sun.shadow.camera.updateProjectionMatrix(); scene.add(sun, sun.target, hemi, fill); createSky();
  emit({ loading: 'Sestavljam hišo, streho in izmerjeno okolico …' });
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
  createLabels(); ready = true; resize(); syncLayers(); setView('home', true); updateSun(); render();
  document.dispatchEvent(new CustomEvent('view-ready', { detail: { metrics: site.metrics } }));
  window.pletovarjeView = () => ({ ready, view, layers: { ...layers }, selectedFacet, visibleFacets:visibleFacets.map(f=>f.text), visibleDimensions:visibleDimensions.map(d=>d.text), date, minutes, position: camera.position.toArray(), target: controls.target.toArray(), sun: sunVector.toArray(), stats: model.stats, render: { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }, panels: site.panels.map(p => ({ id: p.id, size: p.size, center: p.center })) });
  requestAnimationFrame(tick);
}
start().catch(error => {
  console.error(error); if (!site) initPresentation({});
  emit({ error: '3D ogleda ni bilo mogoče naložiti. Poskusi v brskalniku Chrome, Safari ali Firefox z omogočenim grafičnim pospeševanjem.' });
});
