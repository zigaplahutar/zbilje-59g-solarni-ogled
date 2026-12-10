import { T } from '../assets/three-r180.js';
import { createVegetation } from './vegetation.js';

export const cv = p => new T.Vector3(p[0], p[2], -p[1]);
const zAt = (p, x, y) => p[0] * x + p[1] * y + p[2];
const mix = (a, b, t) => a + (b - a) * t;
const seeded = seed => () => { seed = (1664525 * seed + 1013904223) >>> 0; return seed / 4294967296; };
const inRing = (p, ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
};

function surfaceTexture(kind) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const ctx = c.getContext('2d'), random = seeded(91 + kind.length);
  const image = ctx.createImageData(256, 256);
  for (let i = 0; i < image.data.length; i += 4) {
    const v = 186 + random() * 48;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = v; image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  if (kind === 'paving') {
    ctx.strokeStyle = '#777'; ctx.lineWidth = 2;
    for (let y = 0; y <= 256; y += 64) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
      for (let x = (y / 64 % 2) * 64; x <= 256; x += 128) {
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 64); ctx.stroke();
      }
    }
  }
  const texture = new T.CanvasTexture(c);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.colorSpace = T.SRGBColorSpace;
  texture.repeat.set(kind === 'paving' ? 1 : 2, kind === 'paving' ? 1 : 2);
  return texture;
}

function panelTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 320;
  const g = c.getContext('2d');
  g.fillStyle = '#0a1422'; g.fillRect(0, 0, 512, 320);
  const rand = seeded(340);
  for (let y = 0; y < 6; y++) for (let x = 0; x < 18; x++) {
    const xx = 5 + x * 28, yy = 6 + y * 51;
    const light = 16 + Math.floor(rand() * 5);
    g.fillStyle = `rgb(${light},${light + 8},${light + 17})`;
    g.fillRect(xx, yy, 26, 49);
    g.strokeStyle = '#334154'; g.lineWidth = .55;
    for (let k = 1; k < 5; k++) { g.beginPath(); g.moveTo(xx, yy + k * 9.8); g.lineTo(xx + 26, yy + k * 9.8); g.stroke(); }
  }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
}

export function buildModel(site, orthoTexture, vegetation = null) {
  const root = new T.Group(), house = new T.Group(), panels = new T.Group(), context = new T.Group(), dimensions = new T.Group(), groundDetails = new T.Group();
  root.add(house, panels, context, dimensions, groundDetails); dimensions.visible = false;
  const g = site.geometry, terrain = site.terrain, selectable = [], labels = [];
  const normalPlane = p => new T.Vector3(-p[0], -p[1], 1).normalize();
  const material = (color, props = {}) => new T.MeshStandardMaterial({ color, roughness: .8, ...props });
  const noise = surfaceTexture('stucco'), pavingTexture = surfaceTexture('paving');
  const mat = {
    facade: material('#e7e4dc', { bumpMap: noise, bumpScale: .025 }),
    plinth: material('#a8a6a0', { bumpMap: noise, bumpScale: .012 }),
    roof: material('#343a40', { roughness: .83, bumpMap: noise, bumpScale: .025 }),
    tile: material('#3e444a', { roughness: .76 }),
    membrane: material('#51575b', { bumpMap: noise, bumpScale: .018 }),
    metal: material('#43494b', { metalness: .5, roughness: .36 }),
    windowFrame: material('#393c3b', { metalness: .35, roughness: .48 }),
    glass: new T.MeshPhysicalMaterial({ color: '#596c77', metalness: .24, roughness: .12, clearcoat: 1, clearcoatRoughness: .08 }),
    wood: material('#a78b63', { bumpMap: noise, bumpScale: .018 }),
    grass: material('#77865b', { map: noise, roughness: 1 }),
    paving: material('#b7b4a9', { map: pavingTexture, bumpMap: pavingTexture, bumpScale: .015 }),
    gravel: material('#b6b3a5', { map: noise, roughness: 1 }),
    road: material('#656965', { map: noise, roughness: 1 }),
    trunk: material('#716451', { map: noise }),
    foliage: material('#63784e', { roughness: .92, side: T.DoubleSide }),
    rail: material('#858b8a', { metalness: .8, roughness: .35 }),
    pvFrame: material('#242c32', { metalness: .75, roughness: .28 }),
    pvGlass: new T.MeshPhysicalMaterial({ map: panelTexture(), roughness: .55, metalness: .02, clearcoat: .1, clearcoatRoughness: .65, specularIntensity: .23, envMapIntensity: .25 }),
    line: new T.LineBasicMaterial({ color: '#ba7d2c', depthTest: false }),
  };
  const mesh = (geometry, m, parent = house, name) => {
    const o = new T.Mesh(geometry, m); o.castShadow = true; o.receiveShadow = true;
    if (name) o.name = name; parent.add(o); return o;
  };
  function face3(points, m, parent = house, name) {
    const pos = [], indices = [];
    points.forEach(p => pos.push(p[0], p[2], -p[1]));
    for (let i = 1; i < points.length - 1; i++) indices.push(0, i, i + 1);
    const geom = new T.BufferGeometry(); geom.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geom.setIndex(indices); geom.computeVertexNormals();
    return mesh(geom, m, parent, name);
  }
  function poly(ring, plane, m, parent = house, offset = 0, holes = []) {
    const all = [...ring, ...holes.flat()];
    const triangles = T.ShapeUtils.triangulateShape(ring.map(p => new T.Vector2(...p)), holes.map(h => h.map(p => new T.Vector2(...p))));
    const pos = [], uv = [];
    all.forEach(([x, y]) => { pos.push(x, zAt(plane, x, y) + offset, -y); uv.push(x, y); });
    const geom = new T.BufferGeometry(); geom.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geom.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    // ShapeUtils triangles are CCW in the original east/north system.
    geom.setIndex(triangles.flat()); geom.computeVertexNormals();
    return mesh(geom, m, parent);
  }
  function tube(a, b, radius, m, parent = house, segments = 8) {
    const aa = cv(a), bb = cv(b), delta = bb.clone().sub(aa);
    const o = mesh(new T.CylinderGeometry(radius, radius, delta.length(), segments), m, parent);
    o.position.copy(aa).add(bb).multiplyScalar(.5); o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), delta.normalize()); return o;
  }
  function box(center, size, m, parent = house, angle = 0) {
    const o = mesh(new T.BoxGeometry(size[0], size[2], size[1]), m, parent);
    o.position.copy(cv(center)); o.rotation.y = angle; return o;
  }
  function terrainAt(x, y) {
    const loX = terrain.minX ?? terrain.lo, loY = terrain.minY ?? terrain.lo;
    const nx = terrain.z[0].length, ny = terrain.z.length;
    const xx = Math.max(0, Math.min(nx - 1.001, (x - loX) / terrain.step));
    const yy = Math.max(0, Math.min(ny - 1.001, (y - loY) / terrain.step));
    const i = Math.floor(xx), j = Math.floor(yy);
    const fx = xx - i, fy = yy - j;
    // Match the exact diagonal and piecewise planes of the rendered terrain.
    return fx + fy <= 1
      ? terrain.z[j][i] * (1 - fx - fy) + terrain.z[j][i + 1] * fx + terrain.z[j + 1][i] * fy
      : terrain.z[j + 1][i + 1] * (fx + fy - 1) + terrain.z[j][i + 1] * (1 - fy) + terrain.z[j + 1][i] * (1 - fx);
  }

  // The actual classified ground surface, with a matching georeferenced orthophoto.
  const nx = terrain.z[0].length, ny = terrain.z.length, tpos = [], tuv = [], ti = [];
  const tx = terrain.minX ?? terrain.lo, ty = terrain.minY ?? terrain.lo;
  const bounds = site.ortho.bounds;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = tx + i * terrain.step, y = ty + j * terrain.step;
    tpos.push(x, terrain.z[j][i] - .025, -y);
    tuv.push((x - bounds[0]) / (bounds[2] - bounds[0]), (y - bounds[1]) / (bounds[3] - bounds[1]));
    if (i < nx - 1 && j < ny - 1) { const n = j * nx + i; ti.push(n, n + 1, n + nx, n + 1, n + nx + 1, n + nx); }
  }
  const tg = new T.BufferGeometry(); tg.setAttribute('position', new T.Float32BufferAttribute(tpos, 3)); tg.setAttribute('uv', new T.Float32BufferAttribute(tuv, 2)); tg.setIndex(ti); tg.computeVertexNormals();
  const ground = mesh(tg, material('#ffffff', { map: orthoTexture, roughness: 1 }), root, 'Teren · LiDAR in POF'); ground.castShadow = false;
  const skirtY = Math.min(...terrain.z.flat()) - 8;
  const terrainOutline = [[tx, ty], [tx + (nx - 1) * terrain.step, ty], [tx + (nx - 1) * terrain.step, ty + (ny - 1) * terrain.step], [tx, ty + (ny - 1) * terrain.step]];
  const outside = mesh(new T.PlaneGeometry(2400, 2400), material('#a3ad91'), root); outside.rotation.x = -Math.PI / 2; outside.position.y = skirtY; outside.castShadow = false;

  // Ground finishes follow traced surface extents; their heights follow the measured terrain.
  function clipTriangle(polygon, triangle) {
    const cross = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const sign = Math.sign(cross(triangle[0], triangle[1], triangle[2]));
    let result = polygon;
    for (let k = 0; k < 3 && result.length; k++) {
      const a = triangle[k], b = triangle[(k + 1) % 3], input = result; result = [];
      for (let i = 0; i < input.length; i++) {
        const s = input[i], e = input[(i + 1) % input.length], ds = sign * cross(a, b, s), de = sign * cross(a, b, e);
        if (ds >= -1e-8) result.push(s);
        if ((ds >= 0) !== (de >= 0)) { const t = ds / (ds - de); result.push([mix(s[0], e[0], t), mix(s[1], e[1], t)]); }
      }
    }
    return result;
  }
  for (const f of site.features?.surfaces || []) {
    const ring = f.ring, p = [], uv = [];
    for (const indices of T.ShapeUtils.triangulateShape(ring.map(v => new T.Vector2(...v)), [])) {
      const triangle = indices.map(i => ring[i]);
      const i0 = Math.max(0, Math.floor((Math.min(...triangle.map(p => p[0])) - tx) / terrain.step));
      const i1 = Math.min(nx - 2, Math.floor((Math.max(...triangle.map(p => p[0])) - tx) / terrain.step));
      const j0 = Math.max(0, Math.floor((Math.min(...triangle.map(p => p[1])) - ty) / terrain.step));
      const j1 = Math.min(ny - 2, Math.floor((Math.max(...triangle.map(p => p[1])) - ty) / terrain.step));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = tx + i * terrain.step, y = ty + j * terrain.step, step = terrain.step;
        const gridTriangles = [[[x, y], [x + step, y], [x, y + step]], [[x + step, y], [x + step, y + step], [x, y + step]]];
        for (const gridTriangle of gridTriangles) {
          const clipped = clipTriangle(triangle, gridTriangle);
          for (let k = 1; k < clipped.length - 1; k++) for (const [px, py] of [clipped[0], clipped[k], clipped[k + 1]]) {
            p.push(px, terrainAt(px, py) + (f.material === 'grass' ? .018 : .036), -py); uv.push(px / 2, py / 2);
          }
        }
      }
    }
    const geom = new T.BufferGeometry(); geom.setAttribute('position', new T.Float32BufferAttribute(p, 3)); geom.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); geom.computeVertexNormals();
    const o = mesh(geom, mat[f.material] || mat.paving, groundDetails, f.name); o.castShadow = false;
  }


  mat.facade.side = mat.plinth.side = mat.membrane.side = mat.roof.side = mat.metal.side = T.DoubleSide;
  const uncertain = material('#717975', { side: T.DoubleSide, roughness: .8 });
  const uncertainWall = material('#a8aba2', { side: T.DoubleSide });
  const fmtLocal = (x, digits=2) => x.toFixed(digits).replace('.', ',');
  const F = new Map(g.facets.map(f=>[f.id,f]));
  const S1=F.get('S01');
  function wall(a,b,topA,topB,m=mat.facade,parent=house,baseA=null,baseB=null) {
    return face3([[...a,baseA ?? terrainAt(...a)],[...b,baseB ?? terrainAt(...b)],[...b,topB],[...a,topA]],m,parent);
  }
  for(const f of g.wallFaces) face3(f.vertices,mat.facade,house,'Fasada · približna');
  for(const f of g.joins) face3(f.vertices,uncertainWall,house,'Nejasen višinski stik '+f.pair);
  const textureCanvas=document.createElement('canvas');textureCanvas.width=textureCanvas.height=256;
  const tg2=textureCanvas.getContext('2d'), r2=seeded(110);
  const pix=tg2.createImageData(256,256);
  for(let i=0;i<pix.data.length;i+=4){const x=(i/4)%256,y=Math.floor(i/1024);const edge=(y<5||x<3)?-30:0;const shade=193+edge+7*Math.cos(x/256*Math.PI*2)+r2()*12;pix.data[i]=shade;pix.data[i+1]=shade;pix.data[i+2]=shade;pix.data[i+3]=255;}
  tg2.putImageData(pix,0,0);
  const roofTex=new T.CanvasTexture(textureCanvas);roofTex.wrapS=roofTex.wrapT=T.RepeatWrapping;roofTex.colorSpace=T.SRGBColorSpace;roofTex.anisotropy=4;
  const tileMat=material('#55595a',{map:roofTex,bumpMap:roofTex,bumpScale:.025,side:T.DoubleSide});
  function slopedSurface(ring,plane,holes=[],m=tileMat) {
    const o=poly(ring,plane,m,house,0,holes);
    if(m===tileMat) {
      const along=new T.Vector3(plane[1],-plane[0],0).normalize(), normal=normalPlane(plane), across=new T.Vector3().crossVectors(normal,along).normalize();
      const p=o.geometry.getAttribute('position'), uv=o.geometry.getAttribute('uv');
      for(let i=0;i<p.count;i++){const xyz=new T.Vector3(p.getX(i),-p.getZ(i),p.getY(i));uv.setXY(i,xyz.dot(along)/.31,xyz.dot(across)/.38);}
      uv.needsUpdate=true;
    }
    return o;
  }
  const register=(o,title,detail,metrics=[])=>{o.userData.selection={title,detail,metrics};selectable.push(o);};
  // Every surface is placed using the original east/north ring and its fitted Z plane.
  for(const f of g.facets) {
    const holes=f.id==='S01'?g.dormers.map(d=>d.ring):[];
    const o=slopedSurface(f.ring,f.plane,holes,f.review?uncertain:tileMat);
    register(o,f.label,f.review?'Površina oziroma rob še ni potrjen; pred projektiranjem potreben pregled.':'Ravnina rekonstruirana iz LiDAR točk; mere so preliminarne.',[
      {label:'Bruto površina',value:fmtLocal(f.areaM2)+' m²'},{label:'Naklon',value:fmtLocal(f.slopeDeg,1)+'°'},{label:'Azimut',value:fmtLocal(f.azimuthDeg,1)+'°'},{label:'Višinski razpon',value:fmtLocal(f.eaveM)+'–'+fmtLocal(f.ridgeM)+' m'}]);
    for(let i=0;i<f.ring.length;i++){
      const a=f.ring[i],b=f.ring[(i+1)%f.ring.length];if(Math.hypot(a[0]-b[0],a[1]-b[1])<.06)continue;
      const za=zAt(f.plane,...a),zb=zAt(f.plane,...b);
      wall(a,b,za,zb,mat.roof,house,za-.095,zb-.095);
      tube([...a,za+.023],[...b,zb+.023],.025,mat.metal);
    }
  }
  // Three measured gabled dormers: roof planes use the fitted Z equations, not decorative boxes.
  function opening(center,width,height,normalXY,divisions=2){
    if(height<.10||width<.15)return;
    const normal=new T.Vector3(normalXY[0],0,-normalXY[1]).normalize();
    const right=new T.Vector3().crossVectors(new T.Vector3(0,1,0),normal).normalize();
    const group=new T.Group();group.position.copy(cv(center));group.setRotationFromMatrix(new T.Matrix4().makeBasis(right,new T.Vector3(0,1,0),normal));house.add(group);
    const glazing=new T.Mesh(new T.BoxGeometry(width,height,.022),mat.glass);glazing.position.z=.036;group.add(glazing);
    const bar=(w,h,x,y)=>{const m=new T.Mesh(new T.BoxGeometry(w,h,.055),mat.windowFrame);m.position.set(x,y,.046);m.castShadow=true;group.add(m);};
    bar(width+.06,.045,0,height/2);bar(width+.06,.045,0,-height/2);bar(.045,height,-width/2,0);bar(.045,height,width/2,0);
    for(let i=1;i<divisions;i++)bar(.035,height,-width/2+i*width/divisions,0);
  }
  for(const d of g.dormers){
    const detail='Dve rekonstruirani ravnini, ocenjen obris in '+d.points+' višinskih LiDAR odbojev. Zasteklitev je ilustrativna.';
    const ms=[{label:'Širina',value:fmtLocal(d.width)+' m'},{label:'Globina',value:fmtLocal(d.depth)+' m'},{label:'Relativna višina',value:fmtLocal(d.height)+' m'}];
    const getZ=(p)=>Math.min(...d.facets.map(f=>zAt(f.plane,...p)));
    for(const f of d.facets){const o=slopedSurface(f.ring,f.plane);register(o,'Frčada '+d.id,detail,ms);}
    // Front edge is the first measured segment; split at the ridge front for the gable wall.
    const [a,b]=d.ring, front=d.ridge[0], back=d.ridge[1];
    const ring=[a,front,b,...d.ring.slice(2)];
    for(let i=0;i<ring.length;i++){
      const p=ring[i],q=ring[(i+1)%ring.length];const ta=getZ(p),tb=getZ(q);
      const ba=zAt(S1.plane,...p),bb=zAt(S1.plane,...q);
      if(Math.max(ta-ba,tb-bb)>.025) wall(p,q,Math.max(ba,ta),Math.max(bb,tb),mat.facade,house,ba,bb);
      if(Math.hypot(p[0]-q[0],p[1]-q[1])>.03) tube([...p,ta+.02],[...q,tb+.02],.023,mat.metal);
    }
    tube([...front,getZ(front)+.026],[...back,getZ(back)+.026],.032,mat.metal);
    const v=[front[0]-back[0],front[1]-back[1]],l=Math.hypot(...v),normal=v.map(x=>x/l);
    const w=Math.min(d.width*.42,.80), midBase=zAt(S1.plane,...front);
    const unit=[(b[0]-a[0])/d.width,(b[1]-a[1])/d.width];
    const tops=[-1,1].map(s=>getZ([front[0]+s*w/2*unit[0],front[1]+s*w/2*unit[1]]));
    const maxH=Math.min(...tops)-midBase-.14,wh=Math.min(.48,maxH);
    if(wh>.12)opening([front[0]+.018*normal[0],front[1]+.018*normal[1],midBase+.07+wh/2],w,wh,normal);
  }
  const o=g.feature, base=F.get(o.host).plane;
  const cap=poly(o.ring,[0,0,o.top],mat.metal,house);
  register(cap,'E1 · dvignjeni element','Verjeten dimnik. Zgornja višina iz '+o.points+' LiDAR točk; prerez in vrsta nista terensko potrjena.',[{label:'Zgornja višina (lokalna referenca)',value:fmtLocal(o.top)+' m'}]);
  o.ring.forEach((p,i)=>{const q=o.ring[(i+1)%o.ring.length];wall(p,q,o.top,o.top,mat.plinth,house,zAt(base,...p),zAt(base,...q));});
  // Subtle illustrative windows on sufficiently tall, long exterior wall segments.
  const wf=g.wallFaces.filter(f=>f.host!=='S05'&&f.host!=='S08');
  for(const f of wf){
    const [a,b,c,d]=f.vertices;const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(len<3.4)continue;const normal=[(b[1]-a[1])/len,-(b[0]-a[0])/len];
    const count=Math.floor(len/3.3);
    for(let i=1;i<=count;i++){const t=i/(count+1),x=mix(a[0],b[0],t),y=mix(a[1],b[1],t),groundZ=mix(a[2],b[2],t),topZ=mix(d[2],c[2],t);
      if(topZ-groundZ>2.05)opening([x+normal[0]*.026,y+normal[1]*.026,groundZ+1.35],1.08,.87,normal);
    }
  }
  for (const p of site.panels) {
    const normal = cv(p.normal), u = cv(p.u), v = cv(p.v);
    const group = new T.Group(); const matrix = new T.Matrix4().makeBasis(u, normal, v); matrix.setPosition(cv(p.center)); group.applyMatrix4(matrix); panels.add(group);
    const frame = new T.Mesh(new T.BoxGeometry(p.size[0], .030, p.size[1]), mat.pvFrame); frame.castShadow = frame.receiveShadow = true; group.add(frame);
    const glass = new T.Mesh(new T.BoxGeometry(p.size[0] - .026, .004, p.size[1] - .026), mat.pvGlass); glass.position.y = .017; glass.receiveShadow = true; group.add(glass);
    for (const t of [-.30, .30]) { const rail = new T.Mesh(new T.BoxGeometry(p.size[0] - .015, .032, .040), mat.rail); rail.position.set(0, -.075, p.size[1] * t); rail.castShadow = true; group.add(rail); }
    for (const x of [-1, 1]) for (const zz of [-1, 1]) { const clamp = new T.Mesh(new T.BoxGeometry(.040, .028, .055), mat.rail); clamp.position.set(x * (p.size[0] / 2 - .006), .029, zz * p.size[1] * .32); group.add(clamp); }
    const info={title:'Modul '+p.id,detail:'Predlagana postavitev · '+p.facet,metrics:[{label:'Nazivna moč',value:p.powerW+' W'},{label:'Mere',value:'1.800 × 1.134 mm'}]};
    frame.userData.selection=glass.userData.selection=info;selectable.push(frame,glass);
  }

  // Context buildings retain measured position and height. Facades remain a quiet backdrop.
  const neighborFacade = material('#c5c6bc'), neighborRoof = material('#555b5a'); neighborFacade.side = T.DoubleSide;
  for (const b of site.buildings || []) {
    if (b.displayRoofs?.length && b.wallFaces?.length) {
      for (const f of b.displayRoofs) poly(f.ring, f.plane, neighborRoof, context, 0, f.holes || []);
      for (const f of b.wallFaces) face3(f.vertices, neighborFacade, context);
      continue;
    }
    const ring = b.ring || b.footprint, base = b.base ?? terrainAt(...ring[0]);
    const top = b.top ?? base + b.height;
    const planes = b.facets || [{ ring, plane: [0, 0, top] }];
    for (const f of planes) poly(f.ring, f.plane, neighborRoof, context);
    ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; const z = point => {
      const fs = planes.filter(f => inRing(point, f.ring)); return fs.length ? Math.max(...fs.map(f => zAt(f.plane, ...point))) : top - Math.min(2.0, (top - base) * .22);
    }; wall(p, q, z(p), z(q), neighborFacade, context, base, base); });
  }

  let vegetationStats = { treeCount: 0, hedgeCount: 0 };
  const crowns = [];
  if (vegetation) {
    const planted = createVegetation(vegetation, site.trees || [], site.features?.hedges || [], terrainAt);
    context.add(planted.group); vegetationStats = planted.stats;
  } else {
  const leafGeo = new T.IcosahedronGeometry(1, 1), crand = seeded(751);
  for (const tree of site.trees || []) {
    const x = tree.x ?? tree.center?.[0], y = tree.y ?? tree.center?.[1];
    const base = tree.base ?? terrainAt(x, y), height = tree.height ?? tree.top - base;
    const radius = tree.radius ?? Math.min(4.5, height * .35);
    if (!Number.isFinite(height) || height < .7) continue;
    tube([x, y, base], [x, y, base + height * .69], Math.min(.25, height / 35), mat.trunk, context, 7);
    for (let n = 0; n < 20; n++) {
      const theta = n * 2.39996, yy = .44 + crand() * .44, r = radius * Math.sqrt(Math.max(0, 1 - ((yy - .65) / .35) ** 2)) * .65;
      const center = [x + Math.cos(theta) * r * crand(), y + Math.sin(theta) * r * crand(), base + height * yy];
      const matrix = new T.Matrix4().compose(cv(center), new T.Quaternion().setFromEuler(new T.Euler(crand(), crand(), crand())), new T.Vector3(radius * (.40 + crand() * .23), height * (.15 + crand() * .08), radius * (.40 + crand() * .23)));
      crowns.push({ matrix, color: new T.Color().setHSL(.21 + crand() * .055, .20 + crand() * .12, .28 + crand() * .14) });
    }
  }
  for (const h of site.features?.hedges || []) {
    for (let j = 1; j < h.line.length; j++) {
      const a = h.line[j - 1], b = h.line[j], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let dist = 0; dist < length; dist += .55) {
        const x = mix(a[0], b[0], dist / length), y = mix(a[1], b[1], dist / length), height = h.height || 1.2;
        crowns.push({ matrix: new T.Matrix4().compose(cv([x, y, terrainAt(x, y) + height * .52]), new T.Quaternion(), new T.Vector3(.50, height * .59, .50)), color: new T.Color('#667b50') });
      }
    }
  }
  if (crowns.length) {
    const inst = new T.InstancedMesh(leafGeo, mat.foliage, crowns.length);
    crowns.forEach((c, i) => { inst.setMatrixAt(i, c.matrix); inst.setColorAt(i, c.color); }); inst.castShadow = true; inst.receiveShadow = true; context.add(inst);
  }
  }

  function measurement(a, b, label, kind = 'length') {
    const points = [cv(a), cv(b)]; const line = new T.Line(new T.BufferGeometry().setFromPoints(points), mat.line); dimensions.add(line);
    const mid = a.map((v, i) => (v + b[i]) / 2);
    labels.push({ position: cv(mid), text: label, group: 'dimensions', kind });
    const delta = cv(b).sub(cv(a)).normalize(); const side = new T.Vector3().crossVectors(delta, new T.Vector3(0, 1, 0)); if(side.lengthSq()<1e-8)side.set(1,0,0);side.normalize().multiplyScalar(.20);
    for (const p of points) dimensions.add(new T.Line(new T.BufferGeometry().setFromPoints([p.clone().add(side), p.clone().sub(side)]), mat.line));
  }
  const fmt = n => Number(n).toFixed(2).replace('.', ',');
  // Dimensions use measured endpoints, with small visual offsets and witness marks.
  for(const m of g.measurements) measurement(m.a,m.b,m.label);
  const ridge = g.measurements[0], eave=g.measurements[2];
  const r=ridge.a.map((v,i)=>(v+ridge.b[i])/2);
  const e0=eave.a,e1=eave.b, dx=e1[0]-e0[0],dy=e1[1]-e0[1];
  const t=((r[0]-e0[0])*dx+(r[1]-e0[1])*dy)/(dx*dx+dy*dy);
  const e=[e0[0]+t*dx,e0[1]+t*dy,0];e[2]=zAt(S1.plane,...e.slice(0,2))+.22;
  const slope=Math.hypot(r[0]-e[0],r[1]-e[1],r[2]-e[2]);
  measurement(r,e,fmt(slope)+' m · po strešini');
  const h=[ridge.a[0],ridge.a[1]],zTop=zAt(S1.plane,...h),zGround=terrainAt(...h);
  measurement([...h,zGround],[...h,zTop],fmt(zTop-zGround)+' m · nad terenom','height');
  for(const d of g.dormers){
    const [a,b]=d.ring;
    const dz=Math.max(...d.facets.map(f=>Math.max(zAt(f.plane,...a),zAt(f.plane,...b))))+.12;
    measurement([...a,dz],[...b,dz],d.id+' · '+fmt(d.width)+' m');
  }
  return {root,house,panels,context,ground,groundDetails,dimensions,selectable,labels,center:g.center,terrainAt,stats:{roofPlanes:g.facets.length,dormers:g.dormers.length,panelCount:site.panels.length,...vegetationStats,proceduralFallback:!vegetation}};
}
