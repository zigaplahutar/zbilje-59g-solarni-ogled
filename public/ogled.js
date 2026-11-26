import {T, OrbitControls, GLTFLoader, EXRLoader} from './assets/three-r180.js';
const $=id=>document.getElementById(id);
const site=JSON.parse($('site').textContent),sunData=site.solar,mods=site.panels;
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z), cv=p=>V(p[0],p[2],-p[1]);
async function assetBytes(name) {
 const response = await fetch(new URL('./assets/' + name, import.meta.url));
 if (!response.ok) throw new Error('Datoteka ' + name + ' ni dosegljiva (' + response.status + ').');
 return response.arrayBuffer();
}
function clock(t){return String(Math.floor(t/60)).padStart(2,'0')+':'+String(Math.round(t%60)).padStart(2,'0')}
const slider=$('time'),initial=690;slider.min=sunData.from;slider.max=sunData.to;slider.value=initial;$('dawn').textContent=clock(sunData.from);$('dusk').textContent=clock(sunData.to);
const canvas=$('view');const scene=new T.Scene();
const cam=new T.PerspectiveCamera(37,1,.12,1300);
let renderer;try{renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance',alpha:false})}catch(e){$('loadtext').textContent='Za 3D vključi strojno pospeševanje v brskalniku. Spodaj lahko odpreš render.';$('fallback').hidden=false;throw e}
const mobile=matchMedia('(max-width:720px)').matches;
renderer.setPixelRatio(Math.min(devicePixelRatio,mobile?1.6:1.8));renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.02;renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false;
const controls=new OrbitControls(cam,canvas);controls.enableDamping=false;controls.autoRotate=false;controls.minDistance=4.1;controls.maxDistance=66;controls.maxPolarAngle=1.49;controls.rotateSpeed=.65;controls.zoomSpeed=.84;controls.panSpeed=.57;controls.screenSpacePanning=true;
const homePos=cv([26,-47,23.7]),homeTarget=cv([0,0,5.7]);
let dirty=true,mode='orbit',yaw=0,pitch=0,ready=false,play=false,shade=true,lastT=0,playFloat=initial;const keys=new Set();const houseGroup=new T.Group();scene.add(houseGroup);
controls.addEventListener('change',()=>{dirty=true});
function orbitPose(p,target){controls.enabled=true;cam.position.copy(p);controls.target.copy(target);controls.update();dirty=true}
orbitPose(homePos,homeTarget);
const sun=new T.DirectionalLight(0xfff5e3,3);sun.castShadow=true;sun.shadow.mapSize.setScalar(mobile?2048:4096);Object.assign(sun.shadow.camera,{left:-27,right:27,top:27,bottom:-27,near:.5,far:145});sun.shadow.bias=-.00013;sun.shadow.normalBias=.027;sun.shadow.camera.updateProjectionMatrix();scene.add(sun,sun.target);
const hemi=new T.HemisphereLight(0xdce7f2,0x888978,1.3);scene.add(hemi);
scene.fog=new T.FogExp2(0xcbd3cc,.0035);
const skyMat=new T.ShaderMaterial({side:T.BackSide,depthWrite:false,uniforms:{lightDir:{value:V()},elev:{value:.7}},vertexShader:`
 varying vec3 ray;void main(){ray=(modelMatrix*vec4(position,1.)).xyz-cameraPosition;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
 fragmentShader:`varying vec3 ray;uniform vec3 lightDir;uniform float elev;
 float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.545);}
 float nz(vec2 p){vec2 a=floor(p),b=fract(p);b=b*b*(3.-2.*b);return mix(mix(h2(a),h2(a+vec2(1,0)),b.x),mix(h2(a+vec2(0,1)),h2(a+1.),b.x),b.y);}
 void main(){vec3 d=normalize(ray);float t=clamp(d.y,0.,1.),day=smoothstep(-.03,.47,elev);float sd=clamp(dot(d,lightDir),0.,1.);
 vec3 hor=mix(vec3(.87,.49,.32),vec3(.71,.80,.86),day);vec3 top=mix(vec3(.16,.26,.46),vec3(.17,.37,.63),day);
 vec3 col=mix(hor,top,pow(t,.53));col+=pow(sd,16.)*mix(vec3(.57,.29,.09),vec3(.14,.115,.08),day);col+=pow(sd,190.)*vec3(.74,.53,.30);
 vec2 pp=d.xz/max(.085,d.y+.045)*2.9;float cloud=.53*nz(pp)+.27*nz(pp*2.1)+.13*nz(pp*4.3)+.07*nz(pp*8.7);col=mix(col,vec3(.89,.88,.85),smoothstep(.59,.77,cloud)*smoothstep(.015,.20,t)*.32);
 col+=smoothstep(.999976,.999994,sd)*vec3(3.6,2.5,1.2);gl_FragColor=vec4(col,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 }`});
const sky=new T.Mesh(new T.SphereGeometry(970,36,23),skyMat);sky.frustumCulled=false;sky.renderOrder=-20;scene.add(sky);
const sunVector=V();
const showExposure = {value: 1};
const directBeam = {value: 0};

// Read the same directional shadow map as the physical materials. Each fragment
// has its own shadow visibility, including the boundary across a single cell.
function addSunlightView(material, isPanel) {
 const existingHook = material.onBeforeCompile;
 material.onBeforeCompile = function(shader, renderer) {
  existingHook.call(this, shader, renderer);
  shader.uniforms.showExposure = showExposure;
  shader.uniforms.directBeam = directBeam;
  shader.fragmentShader = 'uniform float showExposure;\nuniform float directBeam;\n' + shader.fragmentShader;
  shader.fragmentShader = shader.fragmentShader.replace('#include <colorspace_fragment>', `
   #include <colorspace_fragment>
   if (showExposure > 0.5) {
    float visibility = 1.0;
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
     DirectionalLightShadow ss = directionalLightShadows[0];
     visibility = getShadow(directionalShadowMap[0], ss.shadowMapSize, ss.shadowIntensity,
                            ss.shadowBias, ss.shadowRadius, vDirectionalShadowCoord[0]);
    #endif
    float incidence = max(0.0, dot(nonPerturbedNormal, directionalLights[0].direction));
    float strength = clamp(incidence * directBeam, 0.0, 1.0);
    vec3 weak = vec3(.75,.33,.12);
    vec3 mid = vec3(.99,.65,.15);
    vec3 strong = vec3(1.0,.94,.54);
    vec3 lit = mix(mix(weak, mid, smoothstep(0.0,.55,strength)),strong,smoothstep(.5,1.,strength));
    vec3 tint = mix(vec3(.075,.17,.30),lit,visibility*smoothstep(0.,.018,strength));
    float textureDetail = clamp(dot(diffuseColor.rgb,vec3(.21,.72,.07)),0.,1.);
    tint *= .83 + .17*sqrt(textureDetail);
    float sunlight = visibility * smoothstep(0.,.018,strength);
    gl_FragColor.rgb = mix(gl_FragColor.rgb * mix(.44,1.,sunlight),tint,${isPanel ? '0.96' : '0.52'});
    ${isPanel ? `
     #ifdef USE_MAP
      vec2 uv = vMapUv;
      vec2 edgePx = min(uv,1.0-uv)/max(fwidth(uv),vec2(.0001));
      float border = 1.0-smoothstep(.15,1.25,min(edgePx.x,edgePx.y));
      vec2 cells = uv*vec2(6.,18.);
      vec2 cellEdge = abs(fract(cells+.5)-.5) / max(fwidth(cells),vec2(.0001));
      float grid = (1.-smoothstep(.05,.65,min(cellEdge.x,cellEdge.y))) * (1.-smoothstep(.15,.60,max(fwidth(cells.x),fwidth(cells.y))));
      gl_FragColor.rgb *= 1.-.13*grid;
      gl_FragColor.rgb = mix(gl_FragColor.rgb,mix(vec3(.48,.63,.74),vec3(.19,.15,.09),sunlight),.89*border);
     #endif` : ''}

   }
  `);
 };
 material.customProgramCacheKey = () => isPanel ? 'exposure-panel-v1' : 'exposure-house-v1';
 material.needsUpdate=true;
}
function solar(t){
 const points=sunData.points,ts=Number(t),low=Math.min(points.length-2,Math.max(0,Math.floor((ts-sunData.from)/2))),a=points[low],b=points[low+1],q=T.MathUtils.clamp((ts-a[0])/(b[0]-a[0]),0,1),mix=i=>a[i]+(b[i]-a[i])*q;
 sunVector.set(mix(1),mix(3),-mix(2)).normalize();const alt=mix(4),z=sunVector.y,k=T.MathUtils.clamp(z*2.7,0,1);sun.target.position.set(0,4,0);sun.position.copy(sunVector).multiplyScalar(63).add(sun.target.position);
 sun.color.setRGB(1,.55+.40*k,.30+.55*k);sun.intensity=3.12*(1-Math.exp(-Math.max(0,z)*5.2));// Approximate clear-sky direct beam relative to a perpendicular surface at solar zenith.
 const mass = 1 / (Math.max(0,z) + .50572 * Math.pow(Math.max(1,alt + 6.07995),-1.6364));
 directBeam.value = z > 0 ? Math.min(1,Math.exp(-.14*(mass-1))) : 0;
 hemi.intensity=.38+.63*k;hemi.color.setRGB(.83+.12*k,.79+.17*k,.81+.19*k);hemi.groundColor.setHex(0x88836e);scene.environmentIntensity=.38+.32*k;
 skyMat.uniforms.lightDir.value.copy(sunVector);skyMat.uniforms.elev.value=z;scene.fog.color.setHex(k>.45?0xcad5d1:0xdcbd9d);
 $('clock').textContent=clock(t);$('solarpos').textContent='Višina '+Math.round(alt)+'°  ·  Azimut '+Math.round(mix(5))+'°';slider.style.setProperty('--p',100*(t-sunData.from)/(sunData.to-sunData.from)+'%');slider.setAttribute('aria-valuetext',clock(t)+' CEST');
 renderer.shadowMap.needsUpdate=true;dirty=true;
}
function showOverlay(enabled){
 shade=enabled;
 showExposure.value=enabled ? 1 : 0;
 $('shade').setAttribute('aria-pressed',String(enabled));
 $('legend').hidden=!enabled;
 dirty=true;
}
$('shade').onclick=()=>showOverlay(!shade);
function playSun(b){play=b;$('play').setAttribute('aria-pressed',String(b));$('play').setAttribute('aria-label',b?'Ustavi potek dneva':'Predvajaj potek dneva');$('playIcon').setAttribute('d',b?'M8 5v14M16 5v14':'m8 5 11 7-11 7z');playFloat=Number(slider.value);if(b&&playFloat>=sunData.to)playFloat=sunData.from}
$('play').onclick=()=>playSun(!play);slider.addEventListener('input',()=>{playSun(false);solar(+slider.value)});
function ground(x,z){const t=site.terrain,m=t.z.length-1,u=T.MathUtils.clamp((x-t.lo)/t.step,0,m-.001),v=T.MathUtils.clamp((-z-t.lo)/t.step,0,m-.001),i=Math.floor(u),j=Math.floor(v),du=u-i,dv=v-j;return (1-dv)*((1-du)*t.z[j][i]+du*t.z[j][i+1])+dv*((1-du)*t.z[j+1][i]+du*t.z[j+1][i+1])}
function blocked(x,z){if(Math.hypot(x,z)>52)return true;const y=-z,p=site.foot;let odd=false;for(let i=0,j=p.length-1;i<p.length;j=i++){const [ax,ay]=p[i],[bx,by]=p[j];if((ay>y)!=(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)odd=!odd;
 const dx=bx-ax,dy=by-ay,dd=dx*dx+dy*dy;if(!dd)continue;const t=T.MathUtils.clamp(((x-ax)*dx+(y-ay)*dy)/dd,0,1);if((x-ax-t*dx)**2+(y-ay-t*dy)**2<.40**2)return true}return odd}
function modeUI(){document.body.dataset.mode=mode;$('orbit').setAttribute('aria-pressed',String(mode==='orbit'));$('walk').setAttribute('aria-pressed',String(mode==='walk'));$('navhint').textContent=mode==='walk'?'WASD ali puščice za hojo · povleci za pogled':'Povleci za vrtenje · drsaj z dvema prstoma za približavo';$('touchpad').hidden=mode!=='walk';dirty=true}
function setWalk(){
 if(mode==='walk')return;mode='walk';controls.enabled=false;
 let d=cam.position.clone().sub(controls.target);d.y=0;if(d.length()<.5)d.set(.43,0,1);d.normalize();
 let pos=V(d.x*21,0,d.z*21);if(blocked(pos.x,pos.z))pos.set(6.6,0,19.8);
 pos.y=ground(pos.x,pos.z)+1.69;cam.position.copy(pos);const target=V(1.0,4.8,1.4),p=target.sub(pos).normalize();pitch=Math.asin(p.y);yaw=Math.atan2(-p.x,-p.z);look();modeUI()
}
function setOrbit(top=false){mode='orbit';keys.clear();orbitPose(top?cv([7,-15,42]):homePos,top?cv([0,0,6.0]):homeTarget);modeUI()}
function look(){cam.rotation.order='YXZ';cam.rotation.set(pitch,yaw,0,'YXZ');dirty=true}
$('orbit').onclick=()=>setOrbit();$('walk').onclick=setWalk;$('roof').onclick=()=>setOrbit(true);
let dragging=null;
canvas.addEventListener('pointerdown',e=>{if(mode!=='walk'||dragging)return;dragging=[e.pointerId,e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);canvas.focus({preventScroll:true})});
canvas.addEventListener('pointermove',e=>{if(mode!=='walk'||!dragging||e.pointerId!==dragging[0])return;yaw-=(e.clientX-dragging[1])*.004;pitch=T.MathUtils.clamp(pitch-(e.clientY-dragging[2])*.004,-1.38,1.38);dragging=[e.pointerId,e.clientX,e.clientY];look()});
const releaseDrag=()=>{dragging=null};canvas.addEventListener('pointerup',releaseDrag);canvas.addEventListener('pointercancel',releaseDrag);
const moveKeys=['KeyW','KeyA','KeyS','KeyD','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyQ','KeyE'];
window.addEventListener('keydown',e=>{if($('info').open)return;if(e.code==='Escape'){keys.clear();return}if(e.target instanceof HTMLInputElement && e.target===slider && !e.code.startsWith('Key'))return;
 if(e.code==='Home'){e.preventDefault();setOrbit();return}if(e.code==='ShiftLeft'||e.code==='ShiftRight'){keys.add(e.code);return}
 if(!moveKeys.includes(e.code))return;e.preventDefault();if(!ready)return;if(mode!=='walk')setWalk();keys.add(e.code)});
window.addEventListener('keyup',e=>keys.delete(e.code));window.addEventListener('blur',()=>{keys.clear();releaseDrag()});document.addEventListener('visibilitychange',()=>{if(document.hidden){keys.clear();playSun(false)}});
for(const b of $('touchpad').querySelectorAll('button')){b.addEventListener('pointerdown',e=>{e.preventDefault();b.setPointerCapture(e.pointerId);keys.add(b.dataset.key)});for(const ev of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(ev,()=>keys.delete(b.dataset.key))}
function move(dt){const a=k=>keys.has(k)?1:0,f=a('KeyW')+a('ArrowUp')-a('KeyS')-a('ArrowDown'),r=a('KeyD')+a('ArrowRight')-a('KeyA')-a('ArrowLeft'),turn=a('KeyQ')-a('KeyE');if(turn){yaw+=turn*dt*1.15;look()}if(!r&&!f)return;
 let mag=Math.hypot(f,r),k=dt*(a('ShiftLeft')||a('ShiftRight')?4.6:2.7)/mag;const dx=k*(-Math.sin(yaw)*f+Math.cos(yaw)*r),dz=k*(-Math.cos(yaw)*f-Math.sin(yaw)*r);
 if(!blocked(cam.position.x+dx,cam.position.z))cam.position.x+=dx;if(!blocked(cam.position.x,cam.position.z+dz))cam.position.z+=dz;cam.position.y=ground(cam.position.x,cam.position.z)+1.69;dirty=true
}
function resize(){const w=innerWidth,h=innerHeight;renderer.setSize(w,h,false);cam.aspect=w/h;cam.fov=w/h<1?55:37;cam.updateProjectionMatrix();dirty=true}window.addEventListener('resize',resize);resize();modeUI();solar(initial);
function tick(now){
 const dt=Math.min(.06,(now-(lastT||now))/1000);lastT=now;if(mode==='walk'&&keys.size)move(dt);
 if(play){playFloat=Math.min(sunData.to,playFloat+dt*14);let t=Math.floor(playFloat);if(+slider.value!==t){slider.value=t;solar(t)}if(t>=sunData.to)playSun(false)}
 if(dirty&&ready){sky.position.copy(cam.position);renderer.render(scene,cam);dirty=false}requestAnimationFrame(tick)
}requestAnimationFrame(tick);
$('about').onclick=()=>$('info').showModal();$('close').onclick=()=>$('info').close();$('info').addEventListener('click',e=>{if(e.target===$('info'))$('info').close()});$('screen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{}};
$('poster-btn').onclick=()=>{const link=document.createElement('a');link.download='Zbilje_59G_render.jpg';link.href=$('poster').src;link.click()};
async function load(){
 const [lighting, model] = await Promise.all([assetBytes('spruit-sunrise.exr'), assetBytes('zbilje-59g.glb')]);
 const exr=new EXRLoader().parse(lighting);const hdr=new T.DataTexture(exr.data,exr.width,exr.height,T.RGBAFormat,exr.type);hdr.mapping=T.EquirectangularReflectionMapping;hdr.colorSpace=T.LinearSRGBColorSpace;hdr.needsUpdate=true;
 const pm=new T.PMREMGenerator(renderer);scene.environment=pm.fromEquirectangular(hdr).texture;hdr.dispose();pm.dispose();
 const gltf=await new GLTFLoader().parseAsync(model, new URL('./assets/', import.meta.url).href);houseGroup.add(gltf.scene);
 const mappedMaterials=new Set();
 gltf.scene.traverse(o=>{if(!o.isMesh)return;
  let a=o,words=[];while(a&&a!==houseGroup){words.push(a.name);a=a.parent}const name=words.join(' ').toLowerCase();
  const distant=name.includes('krajina')||name.includes('obzorje');const groundpiece=/trata|tlakovano|prodni_pas|oddaljeno/.test(name);
  o.castShadow=!distant&&!groundpiece;o.receiveShadow=!distant;
  const ms=Array.isArray(o.material)?o.material:[o.material];for(const m of ms){const panel=m.name.startsWith('PV ·');
   const building=panel || /^(Apnena fasada|Cokel ·|Betonska kritina|Ravna streha|Slemenjak|Dimniški plašč|Strešna zasteklitev)/.test(m.name);
   if(building && !mappedMaterials.has(m)){addSunlightView(m,panel);mappedMaterials.add(m);}
   if(m.map)m.map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());if(m.name.includes('Listni šopi')){m.alphaTest=.48;m.transparent=false;m.depthWrite=true;m.side=T.DoubleSide;m.needsUpdate=true}}
 });
 houseGroup.updateMatrixWorld(true);
 showOverlay(shade);
 ready=true;dirty=true;solar(+slider.value);sky.position.copy(cam.position);renderer.render(scene,cam);document.body.classList.add('ready');$('loading').hidden=true;
 // Read-only state used for local viewing diagnostics.
 window.zbiljeView=()=>({ready,mode,position:cam.position.toArray(),target:controls.target.toArray(),time:+slider.value,sun:sunVector.toArray(),modules:mods.length,exposure:shade});
}
load().catch(err=>{console.error(err);$('loadtext').textContent='3D se ni odprl. Ogled lahko odpreš v Chromu, Safariju ali Firefoxu.';$('fallback').hidden=false});
