// Opens the small models file made for phones (tools/lite.py) and gives back ordinary glTF parts.
export async function unpack(blob) { return new Uint8Array(await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }
/** name -> { gltf, bin }. bin holds plain floats and indices, as in the full models. */
export function models(raw) {
  const n = new DataView(raw.buffer, raw.byteOffset).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + n))), out = {}; let at = 4 + n;
  const steps = c => { const lo = raw.subarray(at, at + c), hi = raw.subarray(at + c, at + 2 * c), o = new Uint16Array(c); at += 2 * c; let v = 0; for (let i = 0; i < c; i++) { v = v + lo[i] + (hi[i] << 8) & 65535; o[i] = v; } return o; };
  // positions and texture places are stored one axis after the other, each as steps that start again at zero
  const axes = (c, w, [min, span]) => { const lo = raw.subarray(at, at + c * w), hi = raw.subarray(at + c * w, at + 2 * c * w), o = new Float32Array(c * w); at += 2 * c * w; for (let k = 0; k < w; k++) { let v = 0; for (let i = 0; i < c; i++) { v = v + lo[k * c + i] + (hi[k * c + i] << 8) & 65535; o[i * w + k] = min[k] + v / 65535 * span[k]; } } return o; };
  for (const [name, { gltf: g, meshes }] of Object.entries(head)) {
    const bufs = [], views = [], acc = []; let len = 0; const add = (a, type, comp, count, ext) => { bufs.push(a); views.push({ buffer: 0, byteOffset: len, byteLength: a.byteLength }); len += a.byteLength + 3 & ~3; acc.push({ bufferView: views.length - 1, componentType: comp, count, type, ...ext }); return acc.length - 1; };
    const done = meshes.map(m => m && { primitives: m.map(p => { const P = axes(p.n, 3, p.p), U = axes(p.n, 2, p.u), N = new Float32Array(p.n * 3); for (let k = 0; k < 3; k++) for (let i = 0; i < p.n; i++) N[i * 3 + k] = (raw[at + k * p.n + i] << 24 >> 24) / 127; at += p.n * 3; const I = steps(p.i); return { attributes: { POSITION: add(P, 'VEC3', 5126, p.n, { min: p.p[0], max: p.p[0].map((v, k) => v + p.p[1][k]) }), NORMAL: add(N, 'VEC3', 5126, p.n), TEXCOORD_0: add(U, 'VEC2', 5126, p.n) }, indices: add(I, 'SCALAR', 5123, p.i), material: p.mat }; }) });
    const any = done.find(Boolean); g.meshes = done.map(m => m || any); // parts the game never shows are not in the file
    const bin = new Uint8Array(len); bufs.forEach((a, i) => bin.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), views[i].byteOffset)); out[name] = { gltf: { ...g, accessors: acc, bufferViews: views, buffers: [{ byteLength: len, uri: name + '.bin' }] }, bin };
  } return out;
}
const lin = c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
/** Joins the sky picture and its glow into half floats. Both are RGBA bytes of w by h. */
export function skyData(lo, hi, w, h, half) { const A = new Uint16Array(256), B = new Uint16Array(256); for (let i = 0; i < 256; i++) { A[i] = half(lin(i / 255)); B[i] = half(lin(i / 255) * 14); } const o = new Uint16Array(w * h * 4), one = half(1); for (let i = 0; i < o.length; i += 4) { for (let k = 0; k < 3; k++) { const a = lo[i + k]; o[i + k] = a >= 250 ? Math.max(A[a], B[hi[i + k]]) : A[a]; } o[i + 3] = one; } return o; }
