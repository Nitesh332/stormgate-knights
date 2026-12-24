#!/usr/bin/env python3
"""Makes assets/lite, the small set for phones, from the full pictures and models. Run again after changing assets: python3 tools/lite.py (needs Pillow and numpy)"""
import gzip, json, os, numpy as np
from PIL import Image
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets'); L = os.path.join(R, 'lite'); os.makedirs(os.path.join(L, 'tex'), exist_ok=True)
def small(src, dst, px, q): os.makedirs(os.path.dirname(dst), exist_ok=True); Image.open(src).convert('RGB').resize((px, px), Image.LANCZOS).save(dst, 'WEBP', quality=q, method=6)
for f in sorted(os.listdir(f'{R}/tex')):
    n = f[:-4]; k = n[-1]; small(f'{R}/tex/{f}', f'{L}/tex/{n}.webp', 256 if k == 'r' else 512, {'d': 74, 'n': 72, 'r': 60}[k])
# models: only the parts the game shows, with 16 bit positions, 8 bit normals and stepwise indices, all in one squeezed file
USED = {'rock_moss_set_01': {0, 2, 3}, 'fern_02': {1, 2}}; body, head = [], {}
def put(a): body.append(a.tobytes()); return a.size
for m in sorted(os.listdir(f'{R}/models')):
    d = f'{R}/models/{m}'; g = json.load(open(f'{d}/{m}.gltf')); B = [open(f'{d}/{b["uri"]}', 'rb').read() for b in g['buffers']]
    for i in g['images']:
        n = os.path.basename(i['uri'])[:-4]; small(f'{d}/{i["uri"]}', f'{L}/models/{m}/{n}.webp', 256 if n.endswith(('_arm_1k', '_rough_1k')) else 512, 74); i['uri'] = n + '.webp'; i['mimeType'] = 'image/webp'
    def read(i):
        a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]; w = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]; t = {5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']]; assert v.get('byteStride') in (None, w * np.dtype(t).itemsize); return np.frombuffer(B[v['buffer']], t, a['count'] * w, v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, w)
    use = USED.get(m); parts = []; meshes = []
    for i, me in enumerate(g['meshes']):
        node = next(k for k, n in enumerate(g['nodes']) if n.get('mesh') == i)
        if use and node not in use: meshes.append(None); continue
        mine = []
        for p in me['primitives']:
            P, N, U, I = (read(p['attributes'][k]) for k in ('POSITION', 'NORMAL', 'TEXCOORD_0')), None, None, None
            P, N, U = P; I = read(p['indices']).ravel().astype(np.int64); o = {'n': len(P), 'i': len(I), 'mat': p.get('material', 0)}
            for k, a in (('p', P), ('u', U)):
                lo, hi = a.min(0).astype(float), a.max(0).astype(float); sp = np.where(hi > lo, hi - lo, 1); q = np.round((a - lo) / sp * 65535).astype(np.int64); s = np.diff(q, axis=0, prepend=0).astype(np.uint16).T; body.append((s & 255).astype(np.uint8).tobytes()); body.append((s >> 8).astype(np.uint8).tobytes()); o[k] = [lo.tolist(), sp.tolist()]
            put(np.round(N / np.maximum(1e-9, np.linalg.norm(N, axis=1, keepdims=True)) * 127).astype(np.int8).T); s = np.diff(I, prepend=0).astype(np.uint16); body.append((s & 255).astype(np.uint8).tobytes()); body.append((s >> 8).astype(np.uint8).tobytes()); assert len(P) < 65536; mine.append(o)
        meshes.append(mine)
    for k in ('accessors', 'bufferViews', 'buffers'): g.pop(k)
    head[m] = {'gltf': g, 'meshes': meshes}
h = json.dumps(head, separators=(',', ':')).encode(); raw = len(h).to_bytes(4, 'little') + h + b''.join(body); open(f'{L}/models.bin', 'wb').write(gzip.compress(raw, 9, mtime=0))
# the sky: what the screen can show in one picture, the glow above that in a small second one
b = open(f'{R}/sky.hdr', 'rb').read(); p = b.index(b'\n\n') + 2; e = b.index(b'\n', p); t = b[p:e].split(); H, W = int(t[1]), int(t[3]); p = e + 1; out = np.zeros((H, 4, W), np.uint8)
for y in range(H):
    assert b[p] == 2 and b[p + 1] == 2; p += 4
    for c in range(4):
        x = 0
        while x < W:
            n = b[p]; p += 1
            if n > 128: out[y, c, x:x + n - 128] = b[p]; p += 1; x += n - 128
            else: out[y, c, x:x + n] = np.frombuffer(b, np.uint8, n, p); p += n; x += n
lin = np.minimum(out[:, :3].transpose(0, 2, 1) * np.exp2(out[:, 3:4].transpose(0, 2, 1).astype(float) - 136), 14.); enc = lambda v: np.round(np.where(v <= .0031308, v * 12.92, 1.055 * np.clip(v, 1e-9, None) ** (1 / 2.4) - .055) * 255).clip(0, 255).astype(np.uint8)
Image.fromarray(enc(np.minimum(lin, 1))).save(f'{L}/sky.webp', quality=84, method=6)
hi = lin.reshape(H // 4, 4, W // 4, 4, 3).mean((1, 3)); Image.fromarray(enc(hi / 14)).save(f'{L}/sky_hi.webp', quality=88, method=6)
total = sum(os.path.getsize(os.path.join(a, f)) for a, _, c in os.walk(L) for f in c); print(f'assets/lite: {total / 1e6:.2f} MB; models {os.path.getsize(L + "/models.bin") / 1e6:.2f}, sky {os.path.getsize(L + "/sky.webp") / 1e6:.2f} + {os.path.getsize(L + "/sky_hi.webp") / 1e6:.2f}')
