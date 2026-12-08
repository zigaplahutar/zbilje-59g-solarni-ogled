"""Assemble the public presentation from separately retained, measured sources.

No source PDF, payment data, application state or approval flags are published.
Run with the analysis directory as the first argument. Coordinates remain metres
in the shared local EPSG:3794 frame; panel dimensions never scale with the image.
"""
import copy
import json
import math
from pathlib import Path
import shutil
import sys

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
ANALYSIS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT.parent / "analysis"
OUT = ROOT / "public" / "zgornji-hotic-18c"
OUT.mkdir(parents=True, exist_ok=True)

def read(name):
    return json.loads((ANALYSIS / name).read_text())

def area(ring):
    p = np.array(ring)
    return abs(float(np.sum(p[:, 0] * np.roll(p[:, 1], -1) - p[:, 1] * np.roll(p[:, 0], -1)))) / 2

def inside(point, ring):
    x, y = point
    result = False
    for a, b in zip(ring, ring[1:] + ring[:1]):
        if (a[1] > y) != (b[1] > y) and x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]:
            result = not result
    return result

def separation(poly_a, poly_b):
    """Separating-axis test for these convex, physical panel/dormer polygons."""
    for polygon in (poly_a, poly_b):
        for a, b in zip(polygon, polygon[1:] + polygon[:1]):
            edge = np.array(b) - a
            axis = np.array([-edge[1], edge[0]])
            pa, pb = np.array(poly_a) @ axis, np.array(poly_b) @ axis
            if max(pa) <= min(pb) + 1e-8 or max(pb) <= min(pa) + 1e-8:
                return True
    return False

raw = read('geo/semantic_geometry.json')
context = read('geo/site_context.json')
layout = read('offer/module_layout_from_pdf.json')
features = read('offer/site_features.json')
heights = {x['id']: x for x in read('geo/site_feature_heights.json')}
geometry = copy.deepcopy(raw)
geometry['main']['ridgeVEndpoints'] = geometry['main']['ridgeV']
geometry['main']['ridgeV'] = float(np.mean(geometry['main']['ridgeV']))
for d in geometry['dormers']:
    # The raw cap segmentation is noisy at individual edge returns. Use the
    # supported regularized top and keep that limitation visible in the UI.
    d['topSegments'] = []

labels = {
    'MAIN-EAST': 'Vzhodna strešina', 'MAIN-WEST': 'Zahodna strešina',
    'DORMER-EAST': 'Vzhodna frčada', 'DORMER-WEST': 'Zahodna frčada',
    'ANNEX-FLAT': 'Nižja streha na severu', 'CANOPY-EAST': 'Vzhodni nadstrešek',
}
for f in geometry['main']['facets'] + geometry['dormers'] + geometry['annex']:
    f['name'] = labels[f['id']]

u = np.array(geometry['axisU'])
v = np.array(geometry['axisV'])
main = geometry['main']
ridge_south, ridge_north = np.array(main['ridge'][0]), np.array(main['ridge'][1])
panels, checks = [], []
for record in layout['modules']:
    side = record['plane']
    facet = next(f for f in main['facets'] if f['id'] == 'MAIN-' + side.upper())
    plane = np.array(facet['plane'])
    cu, cv = record['center_uv']
    ridge = ridge_north * (1 - cv) + ridge_south * cv
    ridge_v = float(ridge[:2] @ v)
    eave_v = main['boundsV'][0 if side == 'west' else 1]
    xy = ridge[:2] + v * (eave_v - ridge_v) * cu
    z = float(plane[:2] @ xy + plane[2])
    normal = np.array([-plane[0], -plane[1], 1.0]); normal /= np.linalg.norm(normal)
    down_xy = v * (-1 if side == 'west' else 1)
    down = np.array([*down_xy, float(plane[:2] @ down_xy)]); down /= np.linalg.norm(down)
    across = np.cross(down, normal); across /= np.linalg.norm(across)
    roof_center = np.array([*xy, z])
    center = roof_center + normal * .15
    corners = [center + a * down * .9 + b * across * .567 for a, b in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
    base_corners = [p - normal * .15 for p in corners]
    polygon = [p[:2].tolist() for p in base_corners]
    mounted_polygon = [p[:2].tolist() for p in corners]
    roof_contained = all(inside(p, facet['fullRing']) for p in polygon + mounted_polygon)
    collisions = [d['id'] for d in geometry['dormers'] if not separation(mounted_polygon, d['ring'])]
    obstacle_collisions = [o['id'] for o in geometry.get('obstacles', []) if not separation(mounted_polygon, o['ring'])]
    panels.append({
        'id': record['id'], 'side': side, 'center': center.tolist(), 'u': down.tolist(),
        'v': across.tolist(), 'normal': normal.tolist(), 'size': [1.800, 1.134],
        'thickness': .030, 'mountingOffset': .150, 'corners': [p.tolist() for p in corners],
        'source': 'PDF page 6, raster-derived normalized center; physical dimensions from page 1',
    })
    checks.append({'id': record['id'], 'insideRoof': roof_contained, 'dormerCollisions': collisions, 'obstacleCollisions': obstacle_collisions,
                   'edgeLengthsM': [float(np.linalg.norm(corners[(i + 1) % 4] - p)) for i, p in enumerate(corners)],
                   'planeClearanceM': .150})

for i, p in enumerate(panels):
    p_poly = [x[:2] for x in p['corners']]
    for q in panels[i + 1:]:
        if p['side'] == q['side'] and not separation(p_poly, [x[:2] for x in q['corners']]):
            raise RuntimeError(f"Modules overlap: {p['id']} / {q['id']}")
assert len(panels) == 24 and sum(p['side'] == 'west' for p in panels) == 16
assert all(c['insideRoof'] and not c['dormerCollisions'] and not c['obstacleCollisions'] for c in checks), checks
assert all(all(abs(l - [1.8, 1.134, 1.8, 1.134][i]) < 1e-8 for i, l in enumerate(c['edgeLengthsM'])) for c in checks)

surfaces, hedges = [], []
material_map = {'grass': 'grass', 'paving': 'paving', 'road': 'road', 'sidewalk': 'paving', 'gravel_track': 'gravel'}
for f in features['features']:
    geom = f['geometry']
    if geom['type'] == 'Polygon' and f['kind'] in material_map and f.get('render_policy') != 'texture_only':
        surfaces.append({'id': f['id'], 'name': f['label_sl'], 'ring': geom['coordinates'],
                         'material': material_map[f['kind']], 'evidence': 'POF perimeter; LiDAR terrain height'})
    if f['kind'] == 'vegetation_row' and f['id'] in heights:
        h = heights[f['id']]
        hedges.append({'id': f['id'], 'line': geom['coordinates'], 'height': h['vegHeightP95'],
                       'width': f.get('approx_width_m', .75), 'confidence': h['confidence'],
                       'evidence': 'Manually traced POF row and classified LiDAR height estimate'})

buildings = []
for b in context['neighbors']:
    b = copy.deepcopy(b)
    for f in b.get('facets', []):
        for key in list(f):
            if key not in ['id', 'ring', 'plane', 'holes']:
                del f[key]
    buildings.append(b)

fits = raw['sourceAccuracy']['mainFits']
metrics = {
    'roofAreaM2': raw['metrics']['visibleRoofAreaM2'],
    'footprintAreaM2': area(raw['wall_footprint']),
    'buildingLengthM': float(np.diff(main['wallBoundsU'])[0]),
    'buildingWidthM': float(np.diff(main['wallBoundsV'])[0]),
    'mainRoofLengthM': main['lengthM'], 'mainRoofWidthM': main['widthM'],
    'ridgeHeightM': float(np.mean(main['ridgeHeightM'])),
    'eaveHeightM': float(np.mean(list(main['eaveHeightM'].values()))),
    'roofSlopeDeg': [f['pitchDeg'] for f in main['facets']],
    'pointCount': raw['metrics']['houseClass6PointsInsideModelFootprint'],
    'rmseM': float(np.mean([f['rmseM'] for f in fits.values()])), 'captureDate': '2024',
    'sitePointCount': raw['metrics']['sourcePointCount'],
    'edgeReviewM': .25, 'ridgeLengthM': main['ridgeLengthM'],
}

sources = [
    {'title': 'GURS CLSS · LiDAR 2024', 'detail': '1.091.339 točk na območju 160 × 160 m; izbrane glavne strešne ravnine in teren. EPSG:3794.', 'url': 'https://clss.si/'},
    {'title': 'GURS POF · list 485_105', 'detail': 'Georeferencirani ortofoto, izvorna ločljivost 0,16 m. Območje in robovi okolice so ročno preverjeni.', 'url': raw['sources'][1]['url']},
    {'title': 'GURS · kataster nepremičnin', 'detail': 'Stavba 1872, katastrska občina 1835 Hotič. Tloris pri tleh iz TEREN_GEOM.', 'url': 'https://www.e-prostor.gov.si/dostopi/javni-dostop/storitve/'},
    {'title': 'Položaj sonca · NOAA', 'detail': 'Astronomski izračun, slovenski lokalni čas CET/CEST. Prikaz senc ni nova energetska simulacija.', 'url': 'https://gml.noaa.gov/grad/solcalc/solareqns.PDF'},
]
facet_list = []
for f in geometry['main']['facets'] + geometry['dormers'] + geometry['annex']:
    area_actual = next(a['area_m2'] for a in raw['metrics']['perSurfaceArea'] if a['id'] == f['id'])
    facet_list.append({'id': f['id'], 'label': f['name'], 'areaM2': area_actual, 'slopeDeg': f['pitchDeg'],
                       'azimuthDeg': (f['azimuthDeg'] + raw['site']['convergence_deg']) % 360})

site = {
    'version': '2026-12-08.1', 'title': 'Zgornji Hotič 18C', 'address': 'Zgornji Hotič 18C, 1270 Litija',
    'geometry': geometry, 'terrain': context['terrain'], 'panels': panels,
    'buildings': buildings,
    'trees': [t for t in context['trees'] if t['height'] >= 3.5 and not inside([t['x'], t['y']], features['features'][0]['geometry']['coordinates'])],
    'features': {'surfaces': surfaces, 'hedges': hedges},
    'ortho': {'url': './site-ortho.jpg', 'bounds': [-80, -80, 80, 80], 'sourceResolutionM': .16},
    'pointCloud': {'url': './lidar-points.json', 'count': read('geo/point_cloud.json')['sampleCount'], 'format': 'x,y,z,classification,r,g,b', 'colors': 'POF sampled; not native LiDAR RGB'},
    'metrics': metrics, 'roofFacets': facet_list, 'sources': sources,
    'sun': {'date': '2026-06-21', 'minutes': 780},
    'measurementNote': 'Glavna streha meri približno 12,87 × 11,06 m. Mere strešnih robov in frčad so rekonstruirane iz LiDAR ter ortofota z ločljivostjo 0,16 m; podrobne robove je smiselno preveriti v pasu približno 0,25 m. Prileganje glavnih ravnin je okoli 4,2 cm, kar ni absolutna natančnost celotne izmere. Fasade, okna, teksture in položaji stebrov nadstreška so ilustrativni. Razpored 24 modulov je prenesen iz slike v ponudbi v dejanskih merah 1,800 × 1,134 m. Višine so relativne glede na lokalno referenco terena. LiDAR potrjuje dimnik približno 1,79 m nad strešino oziroma 0,57 m nad slemenom; njegov prerez in kapa sta zaradi redkih odbojev približna. Okoliške stavbe in vegetacija so poenostavljeni glede na izmerjeno lego ter višino; rastlinske vrste in podrobne oblike krošenj so ilustrativne. Ocenjena površina strešin vključuje približno 0,26 m² pod dimnikom.',
}
(OUT / 'site-data.json').write_text(json.dumps(site, ensure_ascii=False, separators=(',', ':')))
shutil.copyfile(ANALYSIS / 'geo/site_ortho.jpg', OUT / 'site-ortho.jpg')
shutil.copyfile(ANALYSIS / 'geo/point_cloud.json', OUT / 'lidar-points.json')
report = {'panels': checks, 'count': len(panels), 'roofSides': {'west': 16, 'east': 8},
          'physicalModuleDimensionsM': [1.8, 1.134, .030], 'noModuleOverlaps': True,
          'allInsideMeasuredMainRoof': True, 'noDormerFootprintCollisions': True, 'noObstacleFootprintCollisions': True,
          'layoutAccuracy': 'Raster reconstruction from source PDF; not a vector or field-approved placement.',
          'geometry': metrics, 'sourceSurveyStatus': raw['status']}
(ROOT / 'scripts' / 'hotic-geometry-validation.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))
print(json.dumps({'publicDataBytes': (OUT / 'site-data.json').stat().st_size, 'panels': len(panels), 'trees': len(site['trees']), 'contextBuildings': len(buildings), 'metrics': metrics}, ensure_ascii=False))
