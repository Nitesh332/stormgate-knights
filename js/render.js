// Frame pipeline: HDR scene, contact shading from depth, bloom, colour grade.
import * as T from 'three';
import { UnrealBloomPass } from '../vendor/addons/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from '../vendor/addons/postprocessing/Pass.js';
export const QUALITY = {
  low: { n: 'Low', px: .85, msaa: 0, shadow: 1024, grass: 0, span: 30, veg: .4, ao: 0, bloom: false, lod: .4, box: 40, every: 2 },
  medium: { n: 'Medium', px: 1, msaa: 2, shadow: 1536, grass: 26000, span: 34, veg: .6, ao: 0, bloom: true, lod: .5, box: 44, every: 2 },
  high: { n: 'High', px: 1.2, msaa: 2, shadow: 2048, grass: 56000, span: 42, veg: .8, ao: 8, bloom: true, lod: .7, box: 48, every: 2 },
  ultra: { n: 'Ultra', px: 1.5, msaa: 4, shadow: 4096, grass: 120000, span: 50, veg: 1, ao: 14, bloom: true, lod: 1.15, box: 60, every: 1 }
};
const VS = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const mk = (fragmentShader, uniforms) => new T.ShaderMaterial({ vertexShader: VS, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
export class Pipeline {
  constructor(r) { this.r = r;
    this.aoM = mk(`varying vec2 vUv;uniform sampler2D tD;uniform mat4 iP;uniform vec2 px;uniform float sc;
vec3 vp(vec2 u){vec4 p=iP*vec4(u*2.-1.,texture2D(tD,u).r*2.-1.,1.);return p.xyz/p.w;}
void main(){vec3 p=vp(vUv);if(p.z<-140.){gl_FragColor=vec4(1.);return;}vec3 a=vp(vUv+vec2(px.x,0.))-p,b=p-vp(vUv-vec2(px.x,0.)),c=vp(vUv+vec2(0.,px.y))-p,d=p-vp(vUv-vec2(0.,px.y));vec3 dx=abs(a.z)<abs(b.z)?a:b,dy=abs(c.z)<abs(d.z)?c:d;vec3 n=normalize(cross(dx,dy));
float an=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.2831,R=.75,o=0.;float rp=clamp(R*sc/-p.z,.004,.16);for(int i=0;i<AON;i++){float t=(float(i)+.5)/float(AON),g=an+float(i)*2.39996;vec2 of=vec2(cos(g),sin(g))*t*rp;of.x*=px.x/px.y;vec3 q=vp(vUv+of)-p;float l=length(q);o+=max(0.,dot(n,q)/(l+1e-4)-.12)*smoothstep(R*1.6,R*.3,l);}
float ao=clamp(1.-o/float(AON)*1.75,0.,1.);gl_FragColor=vec4(mix(ao,1.,smoothstep(60.,140.,-p.z)),-p.z/200.,0.,1.);}`, { tD: { value: null }, iP: { value: new T.Matrix4() }, px: { value: new T.Vector2() }, sc: { value: 1 } });
    this.aoM.defines = { AON: 14 };
    this.blM = mk('varying vec2 vUv;uniform sampler2D tA;uniform vec2 px;void main(){vec2 c=texture2D(tA,vUv).rg;float s=0.,w=0.;for(int x=-2;x<=1;x++)for(int y=-2;y<=1;y++){vec2 q=texture2D(tA,vUv+(vec2(float(x),float(y))+.5)*px).rg;float k=exp(-abs(q.g-c.g)*260./(1.+c.g*18.));s+=q.r*k;w+=k;}gl_FragColor=vec4(s/w,c.g,0.,1.);}', { tA: { value: null }, px: { value: new T.Vector2() } });
    this.cpM = mk(`varying vec2 vUv;uniform sampler2D tC,tA,tD;uniform float ao;uniform mat4 iPV;uniform vec3 cam,sun,fogC,sunC;void main(){vec3 c=texture2D(tC,vUv).rgb;if(!(c.r+c.g+c.b<1e5))c=vec3(.15);float z=texture2D(tD,vUv).r;vec4 w=iPV*vec4(vUv*2.-1.,z*2.-1.,1.);vec3 d=w.xyz/w.w-cam;float l=length(d);vec3 v=d/l;if(ao>.5&&z<1.)c*=mix(1.,texture2D(tA,vUv).r,.85);
if(z<.99999){float k=.34,hh=cam.y;float f=.0011*exp(-max(hh,0.)*.018)*(1.-exp(-l*v.y*.018))/(abs(v.y)<1e-4?1e-4*.018*sign(v.y+1e-9):v.y*.018);f=1.-exp(-max(f,0.));float s=pow(max(0.,dot(v,sun)),6.);c=mix(c,fogC+sunC*s*.5,clamp(f,0.,1.));}gl_FragColor=vec4(min(c,vec3(16.)),1.);}`, { tC: { value: null }, tA: { value: null }, tD: { value: null }, ao: { value: 1 }, iPV: { value: new T.Matrix4() }, cam: { value: new T.Vector3() }, sun: { value: new T.Vector3() }, fogC: { value: new T.Color(.47, .59, .76) }, sunC: { value: new T.Color(1, .8, .55) } });
    this.outM = mk(`varying vec2 vUv;uniform sampler2D tC;uniform float ex,hurt,time,grey;uniform vec2 px;
vec3 aces(vec3 v){v=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*v;vec3 a=v*(v+.0245786)-.000090537,b=v*(.983729*v+.432951)+.238081;return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*(a/b),0.,1.);}
void main(){vec2 q=vUv-.5;vec3 c=texture2D(tC,vUv).rgb;vec3 b=(texture2D(tC,vUv+vec2(px.x,0.)).rgb+texture2D(tC,vUv-vec2(px.x,0.)).rgb+texture2D(tC,vUv+vec2(0.,px.y)).rgb+texture2D(tC,vUv-vec2(0.,px.y)).rgb)*.25;c=max(vec3(0.),c+clamp((c-b)*.35,-.12,.12));c*=ex*(1.-dot(q,q)*.62);c=aces(c);float l=dot(c,vec3(.2126,.7152,.0722));c=mix(vec3(l),c,mix(1.06,.12,grey));c=mix(c*vec3(.95,.99,1.06),c*vec3(1.05,1.01,.94),smoothstep(.08,.75,l));c=mix(c,vec3(l*.7+.12,.015,.01),hurt*smoothstep(.16,.62,dot(q,q)*1.7));
c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));c+=(fract(sin(dot(gl_FragCoord.xy+time,vec2(12.9898,78.233)))*43758.5453)-.5)*.018;gl_FragColor=vec4(c,1.);}`, { tC: { value: null }, ex: { value: 1 }, hurt: { value: 0 }, time: { value: 0 }, grey: { value: 0 }, px: { value: new T.Vector2() } });
    this.q = new FullScreenQuad(); this.bloom = new UnrealBloomPass(new T.Vector2(256, 256), .28, .55, 1.15);
  }
  setup(Q, w, h, k = 1) { this.Q = Q; if (Q.ao && this.aoM.defines.AON !== Q.ao) { this.aoM.defines.AON = Q.ao; this.aoM.needsUpdate = true; } const pr = Math.min(devicePixelRatio || 1, Q.px) * k; this.r.setPixelRatio(pr); this.r.setSize(w, h, false); const W = Math.max(2, Math.floor(w * pr)), H = Math.max(2, Math.floor(h * pr)); for (const t of [this.rt, this.c, this.a, this.a2]) t?.dispose(); this.rt?.depthTexture?.dispose(); this.rt = new T.WebGLRenderTarget(W, H, { type: T.HalfFloatType, samples: Q.msaa, depthTexture: new T.DepthTexture(W, H, T.UnsignedIntType) }); this.c = new T.WebGLRenderTarget(W, H, { type: T.HalfFloatType, depthBuffer: false }); const w2 = W >> 1, h2 = H >> 1; this.a = new T.WebGLRenderTarget(w2, h2, { type: T.HalfFloatType, depthBuffer: false }); this.a2 = this.a.clone(); this.bloom.setSize(W * .6 | 0, H * .6 | 0); this.aoM.uniforms.px.value.set(1 / w2, 1 / h2); this.blM.uniforms.px.value.set(1 / w2, 1 / h2); this.outM.uniforms.px.value.set(1 / W, 1 / H); }
  pass(m, t) { this.q.material = m; this.r.setRenderTarget(t); this.q.render(this.r); }
  render(scene, cam) { const r = this.r; r.setRenderTarget(this.rt); r.render(scene, cam); this.info = { calls: r.info.render.calls, tris: r.info.render.triangles };
    if (this.Q.ao) { const u = this.aoM.uniforms; u.tD.value = this.rt.depthTexture; u.iP.value.copy(cam.projectionMatrixInverse); u.sc.value = cam.projectionMatrix.elements[5] * .5; this.pass(this.aoM, this.a); this.blM.uniforms.tA.value = this.a.texture; this.pass(this.blM, this.a2); }
    const c = this.cpM.uniforms; c.tC.value = this.rt.texture; c.tD.value = this.rt.depthTexture; c.tA.value = this.a2.texture; c.ao.value = this.Q.ao ? 1 : 0; c.iPV.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse); c.cam.value.setFromMatrixPosition(cam.matrixWorld); this.pass(this.cpM, this.c);
    if (this.Q.bloom) this.bloom.render(r, null, this.c, 0, false); this.outM.uniforms.tC.value = this.c.texture; this.pass(this.outM, null); }
}
