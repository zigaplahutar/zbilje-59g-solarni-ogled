import { T } from '../assets/three-r180.js';

// Reuse the existing project's tree assets. Species and leaf detail are illustrative;
// placement, height and crown extent come from the Hotič measurement data.
export function createVegetation(templates, trees, hedges, terrainAt) {
  const group = new T.Group(); group.name = 'Izmerjena vegetacija · vizualna rekonstrukcija';
  const names = ['gaber', 'javor', 'lipa', 'smreka'];
  const matrices = new Map(names.map(name => [name, []]));
  let seed = 751, treeCount = 0, hedgeCount = 0;
  const random = () => { seed = (1664525 * seed + 1013904223) >>> 0; return seed / 4294967296; };
  const transform = (x, y, z, sx, sy, sz, yaw) => new T.Matrix4().compose(new T.Vector3(x, z, -y), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), yaw), new T.Vector3(sx, sy, sz));
  for (const tree of trees) {
    const base = tree.base ?? terrainAt(tree.x, tree.y), height = tree.height ?? tree.top - base;
    if (!Number.isFinite(height) || height < .7) continue;
    const radius = tree.radius ?? Math.min(4.5, height * .35);
    const name = names[Math.floor(random() * 3)];
    matrices.get(name).push(transform(tree.x, tree.y, base, radius / 3, height / 10, radius / 3, random() * Math.PI * 2));
    treeCount++;
  }
  templates.updateMatrixWorld(true);
  function instance(geometry, material, transforms) {
    if (!transforms.length) return;
    const object = new T.InstancedMesh(geometry, material, transforms.length);
    transforms.forEach((m, i) => object.setMatrixAt(i, m));
    object.castShadow = true; object.receiveShadow = true; object.computeBoundingSphere(); group.add(object);
  }
  for (const name of names) {
    const prototype = templates.getObjectByName(name), transforms = matrices.get(name);
    if (!prototype || !transforms.length) continue;
    const inverseRoot = prototype.matrixWorld.clone().invert();
    prototype.traverse(part => {
      if (!part.isMesh) return;
      const local = inverseRoot.clone().multiply(part.matrixWorld);
      instance(part.geometry, part.material, transforms.map(m => m.clone().multiply(local)));
    });
  }
  const hedgePrototype = templates.getObjectByName('gaber');
  let hedgeLeaves;
  hedgePrototype?.traverse(part => { if (part.isMesh && part.material.alphaTest > 0) hedgeLeaves = part; });
  if (hedgeLeaves) {
    const geometry = hedgeLeaves.geometry.clone(); geometry.computeBoundingBox();
    const box = geometry.boundingBox, originalHeight = box.max.y - box.min.y;
    geometry.translate(0, -box.min.y, 0);
    const transforms = [];
    for (const hedge of hedges) for (let j = 1; j < hedge.line.length; j++) {
      const a = hedge.line[j - 1], b = hedge.line[j], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const count = Math.max(1, Math.ceil(length / .75)), spacing = length / count;
      const yaw = Math.atan2(b[1] - a[1], b[0] - a[0]);
      for (let i = 0; i < count; i++) {
        const t = (i + .5) / count, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
        const height = (hedge.height || 1.8) * (.96 + random() * .08);
        transforms.push(transform(x, y, terrainAt(x, y), Math.max(.52, spacing * .72) / 3, height / originalHeight, (hedge.width || .85) * .62 / 3, yaw));
        hedgeCount++;
      }
    }
    instance(geometry, hedgeLeaves.material, transforms);
  }
  return { group, stats: { treeCount, hedgeCount } };
}
