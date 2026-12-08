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
    pvGlass: new T.MeshPhysicalMaterial({ map: panelTexture(), roughness: .24, metalness: .13, clearcoat: .8, clearcoatRoughness: .25 }),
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

  const main = g.main, axisU = g.axisU, axisV = g.axisV;
  const along = (u, v) => [u * axisU[0] + v * axisV[0], u * axisU[1] + v * axisV[1]];
  const roofValue = (x, y) => Math.min(...main.facets.map(f => zAt(f.plane, x, y)));
  const ub = main.boundsU, vb = main.boundsV, rv = main.ridgeV;
  const wu = main.wallBoundsU || ub, wv = main.wallBoundsV || vb;
  const mainWall = [along(wu[0], wv[0]), along(wu[1], wv[0]), along(wu[1], wv[1]), along(wu[0], wv[1])];
  mat.facade.side = mat.plinth.side = mat.membrane.side = mat.roof.side = T.DoubleSide;
  function wall(a, b, topA, topB, m = mat.facade, parent = house, baseA = null, baseB = null) {
    const ba = baseA ?? terrainAt(...a), bb = baseB ?? terrainAt(...b);
    return face3([[...a, ba], [...b, bb], [...b, topB], [...a, topA]], m, parent);
  }
  mainWall.forEach((a, i) => {
    const b = mainWall[(i + 1) % mainWall.length];
    if (Math.abs(a[0] * axisU[0] + a[1] * axisU[1] - (b[0] * axisU[0] + b[1] * axisU[1])) < .1) {
      const u = a[0] * axisU[0] + a[1] * axisU[1], mid = along(u, rv);
      wall(a, mid, roofValue(...a) - .08, roofValue(...mid) - .08);
      wall(mid, b, roofValue(...mid) - .08, roofValue(...b) - .08);
    } else wall(a, b, roofValue(...a) - .08, roofValue(...b) - .08);
    wall(a, b, terrainAt(...a) + .32, terrainAt(...b) + .32, mat.plinth);
  });

  // Main roof planes stay measured; individual tiles are material detail, not survey features.
  const tileTransforms = [], tileColors = [], rand = seeded(160);
  for (const f of main.facets) {
    for (const visible of f.visiblePolygons || [{ ring: f.ring, holes: f.holes || [] }]) {
      const roof = poly(visible.ring, f.plane, mat.roof, house, 0, visible.holes);
      roof.userData.selection = { title: f.name || f.id, detail: 'Ravnina prilagojena izmerjenim točkam LiDAR.', metrics: [{ label: 'Naklon', value: `${(Math.atan(Math.hypot(f.plane[0], f.plane[1])) * 180 / Math.PI).toFixed(1).replace('.', ',')}°` }] }; selectable.push(roof);
    }
    const n = normalPlane(f.plane), ridgeDir = new T.Vector3(axisU[0], axisU[1], f.plane[0] * axisU[0] + f.plane[1] * axisU[1]).normalize();
    const across = new T.Vector3().crossVectors(ridgeDir, n).normalize();
    const vMin = Math.min(...f.ring.map(p => p[0] * across.x + p[1] * across.y + zAt(f.plane, ...p) * across.z));
    const vMax = Math.max(...f.ring.map(p => p[0] * across.x + p[1] * across.y + zAt(f.plane, ...p) * across.z));
    const p0 = new T.Vector3(0, 0, f.plane[2]);
    for (let u = ub[0] + .15; u < ub[1]; u += .30) for (let v = vMin + .17; v < vMax; v += .34) {
      const center = p0.clone().addScaledVector(ridgeDir, (u - p0.dot(ridgeDir)) / (axisU[0] * ridgeDir.x + axisU[1] * ridgeDir.y)).addScaledVector(across, v - p0.dot(across));
      if (!inRing([center.x, center.y], f.ring)) continue;
      const corners = [-1, 1].flatMap(a => [-1, 1].map(b => center.clone().addScaledVector(ridgeDir, .15 * a).addScaledVector(across, .17 * b)));
      if (!corners.every(p => inRing([p.x, p.y], f.ring))) continue;
      if (g.dormers.some(d => corners.some(p => inRing([p.x, p.y], d.ring)))) continue;
      const m = new T.Matrix4().makeBasis(cv(ridgeDir.toArray()), cv(n.toArray()), cv(across.toArray()));
      m.setPosition(cv(center.addScaledVector(n, .013).toArray())); tileTransforms.push(m);
      tileColors.push(new T.Color().setRGB(.76 + rand() * .14, .79 + rand() * .12, .82 + rand() * .10));
    }
    f.ring.forEach((a, i) => { const b = f.ring[(i + 1) % f.ring.length]; wall(a, b, zAt(f.plane, ...a), zAt(f.plane, ...b), mat.roof, house, zAt(f.plane, ...a) - .13, zAt(f.plane, ...b) - .13); });
  }
  if (tileTransforms.length) {
    const inst = new T.InstancedMesh(new T.BoxGeometry(.291, .026, .337), mat.tile, tileTransforms.length);
    tileTransforms.forEach((m, i) => { inst.setMatrixAt(i, m); inst.setColorAt(i, tileColors[i]); }); inst.castShadow = true; inst.receiveShadow = true; house.add(inst);
  }
  const ridgeA = main.ridge[0], ridgeB = main.ridge[1];
  tube(ridgeA.map((v, i) => v + (i === 2 ? .04 : 0)), ridgeB.map((v, i) => v + (i === 2 ? .04 : 0)), .09, mat.metal);
  for (const v of vb) {
    const a = along(ub[0], v), b = along(ub[1], v);
    const za = roofValue(...a) - .13, zb = roofValue(...b) - .13;
    tube([...a, za], [...b, zb], .072, mat.metal);
    for (const p of [a, b]) {
      const end = p === a ? 0 : 1;
      const atWall = along(wu[end], v === vb[0] ? wv[0] : wv[1]);
      const joinZ = roofValue(...p) - .42, groundZ = terrainAt(...atWall);
      tube([...p, roofValue(...p) - .14], [...atWall, joinZ], .045, mat.metal);
      tube([...atWall, joinZ], [...atWall, groundZ + .18], .045, mat.metal);
    }
  }

  for (const d of g.dormers) {
    const top = poly(d.ring, d.plane, mat.membrane, house, .04);
    top.userData.selection = { title: d.name || 'Frčada', detail: 'Obris in višina rekonstruirana iz LiDAR ter preverjena na ortofotu.' }; selectable.push(top);
    d.ring.forEach((a, i) => {
      const b = d.ring[(i + 1) % d.ring.length];
      const ta = zAt(d.plane, ...a), tb = zAt(d.plane, ...b);
      wall(a, b, ta, tb, mat.facade, house, Math.min(ta, zAt(d.basePlane, ...a)), Math.min(tb, zAt(d.basePlane, ...b)));
      tube([...a, ta + .055], [...b, tb + .055], .035, mat.metal);
    });
    for (const s of d.topSegments || []) poly(s.ring, s.plane, mat.membrane, house, .048);
  }
  for (const a of g.annex || []) {
    const o = poly(a.ring, a.plane, mat.membrane, house, .025);
    o.userData.selection = { title: a.name || 'Nižja streha', detail: 'Nižji strešni del iz LiDAR in ortofota.' }; selectable.push(o);
    a.ring.forEach((p, i) => {
      const q = a.ring[(i + 1) % a.ring.length];
      if (a.id !== 'CANOPY-EAST') wall(p, q, zAt(a.plane, ...p) - .05, zAt(a.plane, ...q) - .05);
      else if (i === 1 || i === 2) tube([...p, terrainAt(...p)], [...p, zAt(a.plane, ...p) - .06], .06, mat.metal);
      wall(p, q, zAt(a.plane, ...p), zAt(a.plane, ...q), mat.metal, house, zAt(a.plane, ...p) - .13, zAt(a.plane, ...q) - .13);
      tube([...p, zAt(a.plane, ...p) + .055], [...q, zAt(a.plane, ...q) + .055], .045, mat.metal);
    });
  }

  // Chimneys/vents are added only when supported by the measurement audit.
  for (const o of g.obstacles || []) {
    const base = o.basePlane || main.facets.find(f => inRing(o.ring[0], f.ring))?.plane || main.facets[0].plane;
    const topZ = o.topHeightM ?? o.topZ ?? Math.max(...o.ring.map(p => zAt(base, ...p))) + o.height;
    const cap = poly(o.ring, [0, 0, topZ], mat.metal, house);
    cap.userData.selection = { title: 'Dimnik', detail: 'Položaj in višina potrjena v LiDAR; prerez in oblika kape sta približna.', metrics: [{ label: 'Nad strešino', value: 'približno 1,79 m' }, { label: 'Nad slemenom', value: 'približno 0,57 m' }] }; selectable.push(cap);
    o.ring.forEach((p, i) => wall(p, o.ring[(i + 1) % o.ring.length], topZ, topZ, mat.plinth, house, zAt(base, ...p), zAt(base, ...o.ring[(i + 1) % o.ring.length])));
  }

  // Facade openings are explicitly illustrative: the aerial data does not measure windows.
  function opening(center, width, height, normalXY, divisions = 1) {
    const normal = new T.Vector3(normalXY[0], 0, -normalXY[1]).normalize();
    const right = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), normal).normalize();
    const basis = new T.Matrix4().makeBasis(right, new T.Vector3(0, 1, 0), normal);
    const group = new T.Group(); group.position.copy(cv(center)); group.setRotationFromMatrix(basis); house.add(group);
    const glazing = new T.Mesh(new T.BoxGeometry(width, height, .028), mat.glass); glazing.position.z = .045; glazing.castShadow = false; group.add(glazing);
    const bar = (w, h, x, y) => { const m = new T.Mesh(new T.BoxGeometry(w, h, .09), mat.windowFrame); m.position.set(x, y, .06); m.castShadow = true; group.add(m); };
    bar(width + .12, .065, 0, height / 2); bar(width + .12, .065, 0, -height / 2);
    bar(.065, height, -width / 2, 0); bar(.065, height, width / 2, 0);
    for (let i = 1; i < divisions; i++) bar(.04, height, -width / 2 + i * width / divisions, 0);
    const sill = new T.Mesh(new T.BoxGeometry(width + .18, .055, .20), mat.plinth); sill.position.set(0, -height / 2 - .06, .08); group.add(sill);
  }
  const minU = wu[0], maxU = wu[1];
  const frontU = Math.abs(axisU[1]) > .3 ? (axisU[1] > 0 ? minU : maxU) : minU;
  const frontNormal = [axisU[0] * (frontU === minU ? -1 : 1), axisU[1] * (frontU === minU ? -1 : 1)];
  const frontCenter = along(frontU, rv), fground = terrainAt(...frontCenter);
  opening([...along(frontU, rv - 1.35), fground + 1.24], 2.45, 2.20, frontNormal, 3);
  opening([...along(frontU, rv + 2.0), fground + 1.55], 1.35, 1.20, frontNormal, 2);
  opening([...along(frontU, rv - 1.4), fground + 4.65], 1.18, 1.30, frontNormal, 2);
  opening([...along(frontU, rv + 1.4), fground + 4.65], 1.18, 1.30, frontNormal, 2);
  for (const v of wv) {
    const normal = [axisV[0] * (v < rv ? -1 : 1), axisV[1] * (v < rv ? -1 : 1)];
    for (const t of [.22, .58, .82]) {
      const p = along(mix(minU, maxU, t), v);
      opening([...p, terrainAt(...p) + 1.65], 1.25, 1.18, normal, 2);
    }
  }
  for (const d of g.dormers) {
    const center = d.ring.reduce((s, p) => [s[0] + p[0] / d.ring.length, s[1] + p[1] / d.ring.length], [0, 0]);
    const isEast = center[0] * axisV[0] + center[1] * axisV[1] > rv;
    const side = isEast ? 1 : -1;
    const sorted = d.ring.map((p, i) => ({ a: p, b: d.ring[(i + 1) % d.ring.length], score: side * (p[0] * axisV[0] + p[1] * axisV[1] + d.ring[(i + 1) % d.ring.length][0] * axisV[0] + d.ring[(i + 1) % d.ring.length][1] * axisV[1]) / 2 })).sort((a, b) => b.score - a.score);
    const edge = sorted[0], p = [mix(edge.a[0], edge.b[0], .5), mix(edge.a[1], edge.b[1], .5)], topZ = zAt(d.plane, ...p);
    opening([...p, topZ - .85], Math.max(.8, Math.min(2.4, Math.hypot(edge.b[0] - edge.a[0], edge.b[1] - edge.a[1]) - .5)), 1.18, [axisV[0] * side, axisV[1] * side], 2);
  }

  for (const p of site.panels) {
    const normal = cv(p.normal), u = cv(p.u), v = cv(p.v);
    const group = new T.Group(); const matrix = new T.Matrix4().makeBasis(u, normal, v); matrix.setPosition(cv(p.center)); group.applyMatrix4(matrix); panels.add(group);
    const frame = new T.Mesh(new T.BoxGeometry(p.size[0], .030, p.size[1]), mat.pvFrame); frame.castShadow = frame.receiveShadow = true; group.add(frame);
    const glass = new T.Mesh(new T.BoxGeometry(p.size[0] - .026, .004, p.size[1] - .026), mat.pvGlass); glass.position.y = .017; glass.receiveShadow = true; group.add(glass);
    for (const t of [-.30, .30]) { const rail = new T.Mesh(new T.BoxGeometry(p.size[0] + .10, .032, .040), mat.rail); rail.position.set(0, -.085, p.size[1] * t); rail.castShadow = true; group.add(rail); }
    for (const x of [-1, 1]) for (const zz of [-1, 1]) { const clamp = new T.Mesh(new T.BoxGeometry(.040, .028, .055), mat.rail); clamp.position.set(x * (p.size[0] / 2 - .006), .029, zz * p.size[1] * .32); group.add(clamp); }
    frame.userData.selection = { title: `Modul ${p.id}`, detail: `${p.side === 'west' ? 'Zahodna' : 'Vzhodna'} strešina · LONGi Hi-MO X10`, metrics: [{ label: 'Nazivna moč', value: '490 W' }, { label: 'Mere modula', value: '1.800 × 1.134 × 30 mm' }, { label: 'Razpored', value: 'Prenos iz PDF, str. 6' }] }; selectable.push(frame, glass); glass.userData.selection = frame.userData.selection;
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
    const delta = cv(b).sub(cv(a)).normalize(); const side = new T.Vector3().crossVectors(delta, new T.Vector3(0, 1, 0)).normalize().multiplyScalar(.20);
    for (const p of points) dimensions.add(new T.Line(new T.BufferGeometry().setFromPoints([p.clone().add(side), p.clone().sub(side)]), mat.line));
  }
  const fmt = n => Number(n).toFixed(2).replace('.', ',');
  const ridgeLen = cv(ridgeA).distanceTo(cv(ridgeB));
  measurement(ridgeA.map((v, i) => v + (i === 2 ? .65 : 0)), ridgeB.map((v, i) => v + (i === 2 ? .65 : 0)), `${fmt(ridgeLen)} m · sleme`);
  const wa = along(frontU, vb[0]), wb = along(frontU, vb[1]);
  measurement([...wa, Math.min(roofValue(...wa), roofValue(...wb)) - .5], [...wb, Math.min(roofValue(...wa), roofValue(...wb)) - .5], `${fmt(vb[1] - vb[0])} m · širina strehe`);
  const heightP = along(frontU, rv);
  measurement([...heightP, terrainAt(...heightP)], [...heightP, roofValue(...heightP)], `${fmt(roofValue(...heightP) - terrainAt(...heightP))} m · nad terenom`, 'height');

  const center = ridgeA.map((v, i) => (v + ridgeB[i]) / 2);
  return { root, house, panels, context, ground, groundDetails, dimensions, selectable, labels, center, terrainAt, stats: { tiles: tileTransforms.length, panelCount: site.panels.length, ...vegetationStats, proceduralFallback: !vegetation } };
}
