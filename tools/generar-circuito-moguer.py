"""Genera escenarios/moguer-circuito.json para Rallys a partir del callejero OSM
y las zonas/edificios/relieve de Moguer-3d.

Uso:
    python tools/generar-circuito-moguer.py [ruta_osm_calles.json] [ruta_moguer_3d]
"""
import collections
import heapq
import json
import math
import os
import sys

CX0, CY0 = 691697.0, 4127550.0
RODABLE = {
    'residential', 'tertiary', 'unclassified', 'living_street', 'service',
    'primary', 'secondary', 'tertiary_link', 'primary_link', 'secondary_link',
    'track', 'pedestrian', 'road'
}
FIRME = {
    'track': ('tierra', 0.68, 'tierra'),
    'path': ('tierra', 0.68, 'tierra'),
    'service': ('asfalto', 0.96, 'asfalto'),
    'residential': ('asfalto', 1.0, 'asfalto'),
    'tertiary': ('asfalto', 1.0, 'asfalto'),
    'tertiary_link': ('asfalto', 1.0, 'asfalto'),
    'secondary': ('asfalto', 1.0, 'asfalto'),
    'secondary_link': ('asfalto', 1.0, 'asfalto'),
    'primary': ('asfalto', 1.0, 'asfalto'),
    'primary_link': ('asfalto', 1.0, 'asfalto'),
    'unclassified': ('asfalto', 0.96, 'asfalto'),
    'living_street': ('adoquin', 0.86, 'adoquin'),
    'pedestrian': ('losas', 0.92, 'andalucia'),
    'road': ('asfalto', 0.96, 'asfalto'),
}


def utm29_local(lat, lon):
    a, f = 6378137.0, 1 / 298.257222101
    e2 = f * (2 - f)
    k0, lon0 = 0.9996, math.radians(-9.0)
    lat, lon = math.radians(lat), math.radians(lon)
    s = math.sin(lat)
    N = a / math.sqrt(1 - e2 * s * s)
    T = math.tan(lat) ** 2
    C = e2 / (1 - e2) * math.cos(lat) ** 2
    A = (lon - lon0) * math.cos(lat)
    M = a * (
        (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * lat
        - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * math.sin(2 * lat)
        + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * math.sin(4 * lat)
        - (35 * e2 ** 3 / 3072) * math.sin(6 * lat)
    )
    easting = k0 * N * (
        A + (1 - T + C) * A ** 3 / 6
        + (5 - 18 * T + T * T + 72 * C - 58 * e2 / (1 - e2)) * A ** 5 / 120
    ) + 500000.0
    northing = k0 * (
        M + N * math.tan(lat) * (
            A * A / 2
            + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24
            + (61 - 58 * T + T * T + 600 * C - 330 * e2 / (1 - e2)) * A ** 6 / 720
        )
    )
    return easting - CX0, -(northing - CY0)


def dist_seg_pt(px, pz, ax, az, bx, bz):
    vx, vz = bx - ax, bz - az
    l2 = vx * vx + vz * vz
    if l2 < 1e-10:
        return math.hypot(px - ax, pz - az), ax, az
    u = max(0.0, min(1.0, ((px - ax) * vx + (pz - az) * vz) / l2))
    qx, qz = ax + vx * u, az + vz * u
    return math.hypot(px - qx, pz - qz), qx, qz


def cota_local(esc, lx, lz):
    mdt = esc['mdt']
    nx, ny, paso, z = mdt['nx'], mdt['ny'], mdt['paso'], mdt['z']
    cx0, cz0 = esc['caja'][0], esc['caja'][1]
    fx = (lx - cx0) / paso - 0.5
    fy = (lz - cz0) / paso - 0.5
    i = min(max(int(math.floor(fx)), 0), nx - 2)
    j = min(max(int(math.floor(fy)), 0), ny - 2)
    tx = min(max(fx - i, 0.0), 1.0)
    ty = min(max(fy - j, 0.0), 1.0)
    a = z[j * nx + i] * (1 - tx) + z[j * nx + i + 1] * tx
    b = z[(j + 1) * nx + i] * (1 - tx) + z[(j + 1) * nx + i + 1] * tx
    return a * (1 - ty) + b * ty


def clean_ccw_ring(ring):
    pts = []
    for p in ring:
        x, z = round(float(p[0]), 1), round(float(p[1]), 1)
        if not pts or math.hypot(x - pts[-1][0], z - pts[-1][1]) >= 0.05:
            pts.append([x, z])
    if len(pts) > 1 and math.hypot(pts[0][0] - pts[-1][0], pts[0][1] - pts[-1][1]) < 0.05:
        pts.pop()
    if len(pts) < 3:
        return None
    area2 = 0.0
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        area2 += pts[i][0] * pts[j][1] - pts[j][0] * pts[i][1]
    if abs(area2) < 1.0:
        return None
    if area2 < 0:
        pts.reverse()
    return pts


def pt_in_poly(px, pz, ring):
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, zi = ring[i]
        xj, zj = ring[j]
        if ((zi > pz) != (zj > pz)) and (px < (xj - xi) * (pz - zi) / ((zj - zi) or 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def resample_closed(pts, step=4.5):
    n = len(pts)
    cum = [0.0]
    for i in range(n):
        a = pts[i]
        b = pts[(i + 1) % n]
        cum.append(cum[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    total = cum[-1]
    count = max(20, int(round(total / step)))
    ds = total / count
    out = []
    j = 0
    for k in range(count):
        target = k * ds
        while j + 1 < len(cum) and cum[j + 1] < target:
            j += 1
        a = pts[j % n]
        b = pts[(j + 1) % n]
        seg_l = cum[j + 1] - cum[j]
        t = (target - cum[j]) / seg_l if seg_l > 1e-6 else 0.0
        out.append([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
    return out


def main():
    aqui = os.path.dirname(os.path.abspath(__file__))
    raiz = os.path.abspath(os.path.join(aqui, '..'))
    osm_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(raiz, '..', 'osm_calles.json')
    moguer_dir = sys.argv[2] if len(sys.argv) > 2 else os.path.abspath(os.path.join(raiz, '..', 'Moguer-3d', 'demo'))

    zonas = json.load(open(os.path.join(moguer_dir, 'zonas.json'), encoding='utf-8'))
    zset = {(z['x'], z['y']): z for z in zonas}
    for z in zonas:
        b0, b1, b2, b3 = z['bbox']
        z['dx'] = (b0 + b2) * 0.5 - CX0
        z['dz'] = -((b1 + b3) * 0.5 - CY0)

    def zone_at(x, z):
        gx = math.floor((x + CX0 - 690047.0) / 300.0)
        gy = math.floor((CY0 - z - 4125300.0) / 300.0)
        return zset.get((gx, gy))

    # Load all Catastro walls, closed building polygons, and zone data
    wall_grid = collections.defaultdict(list)
    all_walls = []
    raw_casas = []
    vistos_casas = set()
    street_widths = collections.defaultdict(list)
    zone_data = {}

    for idx_z, zn in enumerate(zonas):
        if zn['fachadas'] == 0 and zn['casas'] == 0:
            continue
        bp = os.path.join(moguer_dir, 'zonas', zn['id'], 'base.json')
        if not os.path.exists(bp):
            continue
        b = json.load(open(bp, encoding='utf-8'))
        esc = b['escena']
        zone_data[zn['id']] = (zn, esc)
        for cl in esc.get('calles', []):
            if cl.get('ancho') and cl.get('nombre'):
                street_widths[cl['nombre'].lower()].append(cl['ancho'])
        zdx, zdz = zn['dx'], zn['dz']
        for c in esc.get('casas', []):
            if c.get('fuera'):
                continue
            r = c['r']
            pts_w = clean_ccw_ring([[p[0] + zdx, p[1] + zdz] for p in r])
            if pts_w:
                cx_p = round(sum(p[0] for p in pts_w) / len(pts_w), 1)
                cz_p = round(sum(p[1] for p in pts_w) / len(pts_w), 1)
                ck = (cx_p, cz_p, len(pts_w))
                if ck not in vistos_casas:
                    vistos_casas.add(ck)
                    raw_casas.append(pts_w)
            for k in range(len(r)):
                a, bpt = r[k], r[(k + 1) % len(r)]
                m = (a[0] + zdx, a[1] + zdz, bpt[0] + zdx, bpt[1] + zdz)
                idx = len(all_walls)
                all_walls.append(m)
                for cx in range(int(min(m[0], m[2]) // 30), int(max(m[0], m[2]) // 30) + 1):
                    for cz in range(int(min(m[1], m[3]) // 30), int(max(m[1], m[3]) // 30) + 1):
                        wall_grid[(cx, cz)].append(idx)
    print(f'Loaded {len(zone_data)} urban zones, {len(all_walls)} walls, {len(raw_casas)} closed polygons', flush=True)

    # Iglesia de Santa Maria de la Granada footprint (scaled in Z to match EscenaMoguer._cargarIglesia)
    iglesia_poly = None
    ig_path = os.path.join(moguer_dir, 'iglesia.json')
    if os.path.exists(ig_path):
        ig = json.load(open(ig_path, encoding='utf-8'))
        ix = ig['utm'][0] - CX0
        iz = -(ig['utm'][1] - CY0)
        ang = ig.get('giro', 0.0)
        ca, sa = math.cos(ang), math.sin(ang)
        f_z, shift_z = 0.945, -1.70
        huella = ig.get('huella') or []
        ring_ig = []
        for en in huella:
            wx, wz = en[0] - CX0, -(en[1] - CY0)
            dx, dz = wx - ix, wz - iz
            lx = dx * ca - dz * sa
            lz = dx * sa + dz * ca
            if lz > 31.0:
                lz = 30.29 if lx > 0 else 31.75
            lz2 = lz * f_z + shift_z
            ring_ig.append([ix + lx * ca + lz2 * sa, iz - lx * sa + lz2 * ca])
        iglesia_poly = clean_ccw_ring(ring_ig)
        if iglesia_poly:
            raw_casas.append(iglesia_poly)
            n_ig = len(iglesia_poly)
            for k in range(n_ig):
                a, bpt = iglesia_poly[k], iglesia_poly[(k + 1) % n_ig]
                m = (a[0], a[1], bpt[0], bpt[1])
                idx = len(all_walls)
                all_walls.append(m)
                for cx in range(int(min(m[0], m[2]) // 30), int(max(m[0], m[2]) // 30) + 1):
                    for cz in range(int(min(m[1], m[3]) // 30), int(max(m[1], m[3]) // 30) + 1):
                        wall_grid[(cx, cz)].append(idx)

    def nearest_walls(x, z):
        cands = set()
        for cx in range(int(x // 30) - 1, int(x // 30) + 2):
            for cz in range(int(z // 30) - 1, int(z // 30) + 2):
                cands.update(wall_grid.get((cx, cz), ()))
        return cands

    def wall_clearance(x, z):
        best_d = 99.0
        best_pt = None
        for idx in nearest_walls(x, z):
            d, qx, qz = dist_seg_pt(x, z, *all_walls[idx])
            if d < best_d:
                best_d = d
                best_pt = (qx, qz)
        return best_d, best_pt

    # Build OSM graph
    osm = json.load(open(osm_path, encoding='utf-8-sig'))['elements']
    S = 0.5

    def node_of(p):
        return (round(p[0] / S), round(p[1] / S))

    segs = {}
    G = collections.defaultdict(list)
    for w in osm:
        t = w.get('tags', {})
        hw = t.get('highway')
        if hw not in RODABLE:
            continue
        pts = [utm29_local(p['lat'], p['lon']) for p in (w.get('geometry') or []) if p]
        if len(pts) < 2:
            continue
        width = None
        for ck in ('width', 'est_width'):
            v = (t.get(ck) or '').replace(',', '.').strip()
            if v.replace('.', '', 1).isdigit():
                width = float(v)
                break
        name = t.get('name') or t.get('ref') or ''
        for i in range(len(pts) - 1):
            a, b = node_of(pts[i]), node_of(pts[i + 1])
            if a == b:
                continue
            k = tuple(sorted([a, b]))
            if k not in segs:
                mx, mz = (pts[i][0] + pts[i + 1][0]) * 0.5, (pts[i][1] + pts[i + 1][1]) * 0.5
                c0, _ = wall_clearance(pts[i][0], pts[i][1])
                cm, _ = wall_clearance(mx, mz)
                c1, _ = wall_clearance(pts[i + 1][0], pts[i + 1][1])
                clr = min(c0, cm, c1)
                segs[k] = dict(name=name, hw=hw, width=width, L=math.dist(pts[i], pts[i + 1]),
                               p0=pts[i], p1=pts[i + 1], clr=clr)
                G[a].append((b, k))
                G[b].append((a, k))

    comp = {}
    best_c = []
    for n in G:
        if n in comp:
            continue
        q = [n]; c = [n]; comp[n] = True
        while q:
            u = q.pop()
            for v, _ in G[u]:
                if v not in comp:
                    comp[v] = True; q.append(v); c.append(v)
        if len(c) > len(best_c):
            best_c = c
    G_main = set(best_c)
    print(f'OSM graph: {len(segs)} segs, {len(G_main)} main nodes', flush=True)

    def near_node(x, z, name_hint=None):
        if name_hint:
            cands = set()
            for (a, b), s in segs.items():
                if s['name'] == name_hint and a in G_main and b in G_main:
                    cands.add(a); cands.add(b)
            if cands:
                return min(cands, key=lambda n: (n[0] * S - x) ** 2 + (n[1] * S - z) ** 2)
        return min(G_main, key=lambda n: (n[0] * S - x) ** 2 + (n[1] * S - z) ** 2)

    # Closed loop waypoints:
    # Start straight on wide Calle Andalucia -> westbound -> San Francisco -> Ribera -> Santo Cristo
    # -> Zenobia Camprubi -> Av. Constitucion -> track de tierra -> Av. del V Centenario -> Ctra. Mazagon
    # -> Calle Venida de la Virgen -> Calle Fuentes -> Calle Betanzos -> Plaza Ntra. Sra. de Montemayor (Iglesia!)
    # -> Calle Francisco Garfias / Calle Reyes Catolicos -> Calle Andalucia (or Plaza del Cabildo center -> Calle Andalucia)
    waypoints = [
        (-165.6, -28.7, 'Calle Andalucía'),
        (-238.4, -56.5, 'Calle Andalucía'),
        (-350.0, -140.0, 'Calle San Francisco'),
        (-530.0, -320.0, 'Calle Ribera'),
        (-250.0, -310.0, 'Calle Zenobia Camprubí'),
        (260.0, -580.0, 'Avenida de la Constitución'),
        (441.9, -126.2, 'Calle Zalamea la Real'),
        (437.8, 239.4, 'Calle Valverde'),
        (440.0, 340.0, 'Calle Venida de la Virgen'),
        (220.0, 220.0, 'Calle Fuentes'),
        (159.9, 96.1, 'Calle Betanzos'),
        (73.9, 3.7, 'Plaza de Nuestra Señora de Montemayor'),
        (18.9, 4.8, 'Calle Francisco Garfias'),
        (-47.8, 7.6, 'Plaza del Cabildo'),
        (-101.6, -1.0, 'Calle Andalucía'),
        (-165.6, -28.7, 'Calle Andalucía'),
    ]

    used_nodes = set()
    used_edges = set()

    def dijkstra(src, dst):
        d = {src: 0.0}; prev = {}; pq = [(0.0, src)]
        while pq:
            du, u = heapq.heappop(pq)
            if u == dst:
                break
            if du > d.get(u, 1e18):
                continue
            for v, e in G[u]:
                if v not in G_main:
                    continue
                s = segs[e]
                zn = zone_at(v[0] * S, v[1] * S)
                wpen = 1.0 if s['clr'] >= 2.0 else (5.0 if s['clr'] >= 1.5 else 40.0)
                pen = (50.0 if (v in used_nodes or e in used_edges) else 1.0) * (1.0 if zn else 30.0) * wpen
                nd = du + s['L'] * pen
                if nd < d.get(v, 1e18):
                    d[v] = nd; prev[v] = (u, e); heapq.heappush(pq, (nd, v))
        r = [dst]; evs = []; cur = dst
        while cur != src:
            u, e = prev[cur]; evs.append(e); cur = u; r.append(cur)
        return r[::-1], evs[::-1]

    print('Running Dijkstra waypoints...', flush=True)
    all_nodes = []; all_evs = []
    for i in range(len(waypoints) - 1):
        s = near_node(*waypoints[i]); t = near_node(*waypoints[i + 1])
        rn, re = dijkstra(s, t)
        for n in rn[1:-1]:
            used_nodes.add(n)
        for e in re:
            used_edges.add(e)
        if i == 0:
            all_nodes.extend(rn)
        else:
            all_nodes.extend(rn[1:])
        all_evs.extend(re)
    print(f'Dijkstra done: {len(all_nodes)} nodes', flush=True)

    # Raw polyline + segment metadata
    raw_pts = [[n[0] * S, n[1] * S] for n in all_nodes[:-1]]
    raw_segs = [segs[e] for e in all_evs]

    # Map each raw vertex to street metadata
    def seg_meta(s):
        nm = s['name'] or 'Tramo de Moguer'
        firme, agarre, tex = FIRME.get(s['hw'], ('asfalto', 1.0, 'asfalto'))
        if nm == 'Calle Andalucía':
            firme, agarre, tex = 'losas', 0.92, 'andalucia'
        elif 'Plaza' in nm and s['hw'] == 'pedestrian':
            firme, agarre, tex = 'adoquin', 0.88, 'adoquin'
        return nm, firme, agarre, tex, s['hw'], s['width']

    raw_meta = [seg_meta(s) for s in raw_segs]

    # Resample closed loop evenly (~4.5 m)
    pts = resample_closed(raw_pts, step=4.5)
    N = len(pts)

    # Corner-weighted Laplacian smoothing (3 passes) to ease sharp junctions
    for _ in range(3):
        nxt = []
        for i in range(N):
            a = pts[(i - 1) % N]
            b = pts[i]
            c = pts[(i + 1) % N]
            v1x, v1z = b[0] - a[0], b[1] - a[1]
            v2x, v2z = c[0] - b[0], c[1] - b[1]
            l1, l2 = math.hypot(v1x, v1z) or 1, math.hypot(v2x, v2z) or 1
            dot = max(-1.0, min(1.0, (v1x * v2x + v1z * v2z) / (l1 * l2)))
            ang = math.degrees(math.acos(dot))
            w = 0.42 if ang > 40 else 0.18
            mx, mz = (a[0] + c[0]) * 0.5, (a[1] + c[1]) * 0.5
            nxt.append([b[0] * (1 - w) + mx * w, b[1] * (1 - w) + mz * w])
        pts = nxt

    # Wall-repulsion centering between Catastro facades (14 iterations)
    for it in range(14):
        nxt = [p[:] for p in pts]
        for i in range(N):
            px, pz = pts[i]
            cands = nearest_walls(px, pz)
            push_x, push_z = 0.0, 0.0
            for idx in cands:
                d, qx, qz = dist_seg_pt(px, pz, *all_walls[idx])
                if d < 3.2:
                    nx = (px - qx) / (d if d > 1e-4 else 1.0)
                    nz = (pz - qz) / (d if d > 1e-4 else 1.0)
                    if d <= 1e-4:
                        nx, nz = 0.0, 1.0
                    f = (3.2 - d) * 0.35
                    push_x += nx * f
                    push_z += nz * f
            # Limit single step
            pl = math.hypot(push_x, push_z)
            if pl > 1.2:
                push_x *= 1.2 / pl
                push_z *= 1.2 / pl
            nxt[i][0] += push_x
            nxt[i][1] += push_z
        # Light smoothing after repulsion (skip last 3 passes to avoid cutting tight corners)
        if it < 11:
            sm = []
            for i in range(N):
                a = nxt[(i - 1) % N]
                b = nxt[i]
                c = nxt[(i + 1) % N]
                sm.append([b[0] * 0.72 + (a[0] + c[0]) * 0.14, b[1] * 0.72 + (a[1] + c[1]) * 0.14])
            pts = sm
        else:
            pts = nxt

    # Re-resample evenly (~4.5 m)
    pts = resample_closed(pts, step=4.5)
    N = len(pts)

    # Final post-resample wall clearance pass (keeps resampled points clear of corners)
    for _ in range(3):
        for i in range(N):
            px, pz = pts[i]
            push_x, push_z = 0.0, 0.0
            for idx in nearest_walls(px, pz):
                d, qx, qz = dist_seg_pt(px, pz, *all_walls[idx])
                if d < 2.2:
                    nx = (px - qx) / (d if d > 1e-4 else 1.0)
                    nz = (pz - qz) / (d if d > 1e-4 else 1.0)
                    f = (2.2 - d) * 0.45
                    push_x += nx * f
                    push_z += nz * f
            pl = math.hypot(push_x, push_z)
            if pl > 0.6:
                push_x *= 0.6 / pl
                push_z *= 0.6 / pl
            pts[i][0] += push_x
            pts[i][1] += push_z

    # Rotate index 0 to the straightest wide point on Calle Andalucia so start grid is clean!
    best_idx = 0
    best_score = -1e9
    for i in range(N):
        x, z = pts[i]
        # Prefer Calle Andalucia around (-170, -30)
        dist_ca = math.hypot(x - (-165.0), z - (-28.0))
        if dist_ca < 60.0:
            a = pts[(i - 4) % N]; b = pts[i]; c = pts[(i + 4) % N]
            v1x, v1z = b[0] - a[0], b[1] - a[1]
            v2x, v2z = c[0] - b[0], c[1] - b[1]
            l1, l2 = math.hypot(v1x, v1z) or 1, math.hypot(v2x, v2z) or 1
            straight = (v1x * v2x + v1z * v2z) / (l1 * l2)
            clr, _ = wall_clearance(x, z)
            sc = straight * 10.0 + min(clr, 5.0) - dist_ca * 0.02
            if sc > best_score:
                best_score = sc
                best_idx = i
    pts = pts[best_idx:] + pts[:best_idx]

    # Sample elevations, street metadata, and widths along final closed loop
    def nearest_raw_meta(x, z):
        best_d = 1e18
        best_m = raw_meta[0]
        for k in range(len(raw_pts)):
            a = raw_pts[k]
            b = raw_pts[(k + 1) % len(raw_pts)]
            d, _, _ = dist_seg_pt(x, z, a[0], a[1], b[0], b[1])
            if d < best_d:
                best_d = d
                best_m = raw_meta[min(k, len(raw_meta) - 1)]
        return best_m

    eje = []
    tramos = []
    cum_m = 0.0
    out_zones = 0
    zonas_orden = []
    zonas_vistos = set()

    for i in range(N):
        x, z = pts[i]
        nxt_p = pts[(i + 1) % N]
        seg_l = math.hypot(nxt_p[0] - x, nxt_p[1] - z)
        zn = zone_at(x, z)
        if zn:
            if zn['id'] not in zonas_vistos:
                zonas_vistos.add(zn['id'])
                zonas_orden.append(zn['id'])
            if zn['id'] not in zone_data:
                bp = os.path.join(moguer_dir, 'zonas', zn['id'], 'base.json')
                b = json.load(open(bp, encoding='utf-8'))
                zone_data[zn['id']] = (zn, b['escena'])
            _, esc = zone_data[zn['id']]
            y = cota_local(esc, x - zn['dx'], z - zn['dz']) + 0.03
        else:
            out_zones += 1
            y = eje[-1][2] if eje else 45.0
        eje.append([round(x, 2), round(z, 2), round(y, 2)])

        nm, firme, agarre, tex, hw, osm_w = nearest_raw_meta(x, z)
        clr, _ = wall_clearance(x, z)
        cat_w_list = street_widths.get(nm.lower())
        cat_w = sum(cat_w_list) / len(cat_w_list) if cat_w_list else None
        if clr < 12.0:
            ancho = max(4.4, min(14.0, clr * 1.9))
        elif cat_w:
            ancho = max(5.0, min(14.0, cat_w))
        elif osm_w:
            ancho = max(5.0, min(14.0, osm_w))
        else:
            ancho = 7.5 if hw in ('primary', 'tertiary') else 6.0

        tramos.append({
            'i': i,
            'calle': nm,
            'tipo': hw,
            'firme': firme,
            'agarre': agarre,
            'tex': tex,
            'ancho': round(ancho, 2),
            'm': round(cum_m, 2),
            'largo': round(seg_l, 2),
        })
        cum_m += seg_l

    # Expand zonas_orden with immediate 1-ring neighbors for seamless preload
    vecinas = []
    for zid in list(zonas_orden):
        zn = next(z for z in zonas if z['id'] == zid)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                z2 = zset.get((zn['x'] + dx, zn['y'] + dy))
                if z2 and z2['id'] not in zonas_vistos:
                    zonas_vistos.add(z2['id'])
                    vecinas.append(z2['id'])
    zonas_ruta = zonas_orden + vecinas

    # Export complete closed Catastro building polygons within 45m of the circuit (no holes!)
    eje_grid = collections.defaultdict(list)
    for i, p in enumerate(eje):
        eje_grid[(int(p[0] // 40), int(p[1] // 40))].append(i)

    def min_dist_to_axis(ax, az, bx, bz):
        mx, mz = (ax + bx) * 0.5, (az + bz) * 0.5
        best = 1e9
        for cx in range(int(mx // 40) - 1, int(mx // 40) + 2):
            for cz in range(int(mz // 40) - 1, int(mz // 40) + 2):
                for idx in eje_grid.get((cx, cz), ()):
                    p0 = eje[idx]
                    p1 = eje[(idx + 1) % N]
                    d0, _, _ = dist_seg_pt(ax, az, p0[0], p0[1], p1[0], p1[1])
                    d1, _, _ = dist_seg_pt(bx, bz, p0[0], p0[1], p1[0], p1[1])
                    dm, _, _ = dist_seg_pt(mx, mz, p0[0], p0[1], p1[0], p1[1])
                    dp, _, _ = dist_seg_pt(p0[0], p0[1], ax, az, bx, bz)
                    best = min(best, d0, d1, dm, dp)
        return best

    casas = []
    for pts_w in raw_casas:
        mn_x = min(p[0] for p in pts_w); mx_x = max(p[0] for p in pts_w)
        mn_z = min(p[1] for p in pts_w); mx_z = max(p[1] for p in pts_w)
        cands_idx = set()
        for cx in range(int((mn_x - 45) // 40), int((mx_x + 45) // 40) + 1):
            for cz in range(int((mn_z - 45) // 40), int((mx_z + 45) // 40) + 1):
                cands_idx.update(eje_grid.get((cx, cz), ()))
        if not cands_idx:
            continue
        best_v = 1e9
        for idx in cands_idx:
            ex, ez = eje[idx][0], eje[idx][1]
            for px, pz in pts_w:
                d = math.hypot(ex - px, ez - pz)
                if d < best_v:
                    best_v = d
        if best_v <= 45.0:
            casas.append(pts_w)

    # Verify 0 eje points lie inside any exported polygon and measure min clearance
    eje_inside = 0
    final_min_clr = 99.0
    iglesia_min_clr = 99.0
    for pidx, pts_w in enumerate(casas):
        mn_x = min(p[0] for p in pts_w) - 2.0; mx_x = max(p[0] for p in pts_w) + 2.0
        mn_z = min(p[1] for p in pts_w) - 2.0; mx_z = max(p[1] for p in pts_w) + 2.0
        n_w = len(pts_w)
        for i in range(N):
            ex, ez = eje[i][0], eje[i][1]
            if ex < mn_x or ex > mx_x or ez < mn_z or ez > mx_z:
                continue
            if pt_in_poly(ex, ez, pts_w):
                eje_inside += 1
            for k in range(n_w):
                a, bpt = pts_w[k], pts_w[(k + 1) % n_w]
                d, _, _ = dist_seg_pt(ex, ez, a[0], a[1], bpt[0], bpt[1])
                if d < final_min_clr:
                    final_min_clr = d
                if pts_w is iglesia_poly and d < iglesia_min_clr:
                    iglesia_min_clr = d

    # Place 8 evenly spaced checkpoints (indices along eje; 0 is Start/Finish meta/inicio)
    n_cp = 8
    controles = [int(round((k + 1) * N / (n_cp + 1))) for k in range(n_cp)]

    # Detect sharp turns (> 38 deg over ~25 m) for rally chevron signs
    curvas = []
    step_win = max(2, int(round(12.5 / 4.5)))
    last_curva_i = -99
    for i in range(N):
        a = eje[(i - step_win) % N]
        b = eje[i]
        c = eje[(i + step_win) % N]
        v1x, v1z = b[0] - a[0], b[1] - a[1]
        v2x, v2z = c[0] - b[0], c[1] - b[1]
        l1, l2 = math.hypot(v1x, v1z) or 1, math.hypot(v2x, v2z) or 1
        ang = math.degrees(math.acos(max(-1.0, min(1.0, (v1x * v2x + v1z * v2z) / (l1 * l2)))))
        if ang > 38.0 and (i - last_curva_i) > step_win * 2:
            cross = v1x * v2z - v1z * v2x  # >0 turns right/left depending on coords
            tx, tz = (v1x / l1 + v2x / l2), (v1z / l1 + v2z / l2)
            tl = math.hypot(tx, tz) or 1
            tx /= tl; tz /= tl
            # Outside of the bend
            side = 1.0 if cross > 0 else -1.0
            nx, nz = -tz * side, tx * side
            half_w = tramos[i]['ancho'] * 0.5 + 0.9
            sx, sz = b[0] + nx * half_w, b[1] + nz * half_w
            # Ensure sign doesn't sit inside a building or on the road
            sc, _ = wall_clearance(sx, sz)
            d_axis = min_dist_to_axis(sx, sz, sx, sz)
            if sc > 0.7 and d_axis >= tramos[i]['ancho'] * 0.5 + 0.6:
                # Face oncoming traffic
                ang_rad = math.atan2(-v1x, -v1z)
                curvas.append({
                    'i': i,
                    'x': round(sx, 2),
                    'z': round(sz, 2),
                    'y': round(b[2], 2),
                    'rot': round(ang_rad, 3),
                    'lado': 1 if cross > 0 else -1,
                    'ang': round(ang, 1),
                })
                last_curva_i = i

    # Detect side-street junctions (desvios) where non-circuit OSM roads branch off the circuit
    print('Detecting curvas & desvios...', flush=True)
    desvios = []
    desvio_pts = []
    for k_seg, s in segs.items():
        if s['hw'] not in ('residential', 'tertiary', 'unclassified', 'primary', 'secondary', 'track', 'pedestrian', 'living_street'):
            continue
        for p_end, p_other in [(s['p0'], s['p1']), (s['p1'], s['p0'])]:
            best_i = None
            best_d = 1e9
            for cx in range(int(p_end[0] // 40) - 1, int(p_end[0] // 40) + 2):
                for cz in range(int(p_end[1] // 40) - 1, int(p_end[1] // 40) + 2):
                    for idx in eje_grid.get((cx, cz), ()):
                        d = math.hypot(eje[idx][0] - p_end[0], eje[idx][1] - p_end[1])
                        if d < best_d:
                            best_d = d
                            best_i = idx
            if best_i is None or best_d > 7.5:
                continue
            other_idxs = []
            for cx in range(int(p_other[0] // 40) - 1, int(p_other[0] // 40) + 2):
                for cz in range(int(p_other[1] // 40) - 1, int(p_other[1] // 40) + 2):
                    other_idxs.extend(eje_grid.get((cx, cz), ()))
            if not other_idxs:
                d_other = 99.0
            else:
                d_other = min(math.hypot(eje[idx][0] - p_other[0], eje[idx][1] - p_other[1]) for idx in other_idxs)
            if d_other < 11.0:
                continue
            dx, dz = p_other[0] - p_end[0], p_other[1] - p_end[1]
            dl = math.hypot(dx, dz) or 1
            dx /= dl; dz /= dl
            half_w = tramos[best_i]['ancho'] * 0.5 + 1.6
            bx = eje[best_i][0] + dx * half_w
            bz = eje[best_i][1] + dz * half_w
            if any(math.hypot(bx - ox, bz - oz) < 10.0 for ox, oz in desvio_pts):
                continue
            clr, _ = wall_clearance(bx, bz)
            if clr < 0.8:
                continue
            ang_bar = math.atan2(-dx, -dz)
            ancho_bar = round(min(6.5, max(3.6, clr * 1.4)), 2)
            hw_b = ancho_bar * 0.5
            cb, sb = math.cos(ang_bar), math.sin(ang_bar)
            bax, baz = bx - cb * hw_b, bz + sb * hw_b
            bbx, bbz = bx + cb * hw_b, bz - sb * hw_b
            # Verify entire barrier segment clears every point of the circuit road!
            d_bar_axis = min_dist_to_axis(bax, baz, bbx, bbz)
            if d_bar_axis < tramos[best_i]['ancho'] * 0.5 + 1.2:
                continue
            desvios.append({
                'x': round(bx, 2),
                'z': round(bz, 2),
                'y': round(eje[best_i][2], 2),
                'rot': round(ang_bar, 3),
                'ancho': ancho_bar,
            })
            desvio_pts.append((bx, bz))

    # Build hitos from distinct street segments
    hitos = []
    last_nm = None
    for i, t in enumerate(tramos):
        if t['calle'] != last_nm and (not hitos or i - hitos[-1][1] > 18):
            hitos.append([t['calle'], i])
            last_nm = t['calle']

    # Check max turn angle along resampled loop
    max_turn = 0.0
    for i in range(N):
        a = eje[(i - 1) % N]; b = eje[i]; c = eje[(i + 1) % N]
        v1x, v1z = b[0] - a[0], b[1] - a[1]
        v2x, v2z = c[0] - b[0], c[1] - b[1]
        l1, l2 = math.hypot(v1x, v1z) or 1, math.hypot(v2x, v2z) or 1
        ang = math.degrees(math.acos(max(-1.0, min(1.0, (v1x * v2x + v1z * v2z) / (l1 * l2)))))
        if ang > max_turn:
            max_turn = ang

    salida_json = {
        'id': 'moguer',
        'nombre': 'Circuito de Moguer',
        'cerrado': True,
        'largo': round(cum_m, 1),
        'salida': 0,
        'marco': {'cx0': CX0, 'cy0': CY0},
        'eje': eje,
        'tramos': tramos,
        'controles': controles,
        'hitos': hitos,
        'curvas': curvas,
        'desvios': desvios,
        'casas': casas,
        'zonasRuta': zonas_ruta,
    }

    destino = os.path.join(raiz, 'escenarios', 'moguer-circuito.json')
    with open(destino, 'w', encoding='utf-8') as f:
        json.dump(salida_json, f, separators=(',', ':'), ensure_ascii=False)

    print(f'Circuito generado: {destino} ({os.path.getsize(destino)/1024:.1f} KB)')
    print(f'  Largo: {cum_m:.1f} m, puntos eje: {N}, fuera de zonas: {out_zones}')
    print(f'  Min distancia a casas: {final_min_clr:.2f} m (Iglesia: {iglesia_min_clr:.2f} m, eje dentro: {eje_inside}), max giro: {max_turn:.1f} deg')
    print(f'  Controles: {controles}')
    print(f'  Curvas (chevrons): {len(curvas)}, Desvios (vallas): {len(desvios)}, Casas: {len(casas)}, Zonas ruta: {len(zonas_ruta)}')
    seq = []
    for t in tramos:
        if not seq or seq[-1][0] != t['calle']:
            seq.append([t['calle'], t['firme'], t['largo']])
        else:
            seq[-1][2] += t['largo']
    for nm, fm, l in seq:
        print(f'    {l:6.1f}m | {fm:8s} | {nm}')


if __name__ == '__main__':
    main()
