import { box, base, group, noise, tint, ink, milk } from './kit.js'
import { noiseShader } from './shaders.js'
// Perspective harbor behind the orthographic cutaway. The surface, boats, city
// lights and sun all share one horizon.
export const skyFragment = `
varying vec2 vUv;
uniform float elapsed,aspect,dusk,pan,horizon,drift;
${noiseShader}
float pattern(vec2 p){
  float a=smoothNoise(p*.93);
  a+=.56*smoothNoise(p*2.3);
  a+=.28*smoothNoise(p*4.7);
  return a/1.84;
}
void main(){
  vec2 pt=vec2((vUv.x-.5)*aspect-pan,vUv.y);
  float hy=horizon;
  float alt=pt.y-hy;
  vec2 sun=vec2(min(.762,aspect*.441),hy+.047);
  vec2 v=floor(pt*400.)/400.-sun;
  float d=length(v), sx=abs(sun.x-pt.x);
  vec3 peach=vec3(1.,.712,.542),rose=vec3(.954,.536,.579),purple=vec3(.484,.475,.752);
  vec3 col=mix(peach,rose,clamp(alt*7.0,0.,1.));
  col=mix(col,purple,smoothstep(.09,.43,alt));
  col=mix(col,vec3(.566,.545,.784),smoothstep(.18,1.72,sx)*.48);
  col=mix(col,vec3(.086,.125,.29)+vec3(.55,.224,.26)*exp(-max(0.,alt)*12.),dusk);
  vec2 tx=floor(pt*vec2(240.,390.))/vec2(240.,390.);
  float cloud=pattern(tx*vec2(5.,77.)+vec2(sin(drift*.314159265)*.08,2.));
  col+=smoothstep(.51,.74,cloud)*mix(vec3(.14,.153,.125),vec3(.032,.016,.056),dusk);
  col+=.12*vec3(1.,.72,.49)*exp(-d*4.)*(1.-dusk);
  col+=mix(vec3(.62,.37,.10),vec3(.47,.61,1.),dusk)*exp(-d*22.)*.38;
  col=clamp(col,vec3(0.),vec3(1.,.775,.71));
  col=mix(col,mix(vec3(1.,1.,.827),vec3(.846,.90,1.),dusk),1.-smoothstep(.022,.024,d));
  if(dusk>.01){
    vec2 stars=floor(pt*vec2(500.,460.));
    if(hash(stars)>.9983)col+=vec3(.72,.815,1.)*dusk*smoothstep(.01,.11,alt);
  }
  // Stepped distant islands. No bitmap background.
  float hill=.008+pow(pattern(vec2(floor(pt.x*350.)/350.*6.,8.)),2.)*.126;
  hill*=1.-.83*(1.-smoothstep(.02,.18,sx));
  if(alt<hill)col=mix(vec3(.689,.506,.62)+.06*step(alt,.65*hill),vec3(.16,.181,.342),dusk);
  if(alt<.004){
    float dep=max(.0,-alt);
    float k=12./(.052+dep);
    vec2 pixel=floor(vec2((pt.x-sun.x)*k,pt.y*500.));
    float n=.5+.48*sin(6.2831853*(hash(pixel)+drift*.35));
    float ripple=smoothNoise(vec2(pixel.x*.12,pixel.y*.82+sin(drift*.9424778+pixel.x*.1)*.72));
    float glow=exp(-sx*(13.-dep*7.));
    vec3 sea=mix(vec3(.997,.685,.665),vec3(.439,.514,.686),smoothstep(.0,.45,dep+.091*sx));
    sea+=vec3(.151,.153,.119)*(ripple-.5)+.092*(n-.5);
    sea=mix(sea,vec3(.132,.213,.363)+.09*ripple,dusk);
    float streak=exp(-sx*(42.-dep*19.)*(.12+1.53*ripple));
    float stars=smoothstep(.626,.776,n)*smoothstep(.64,.82,ripple);
    col=sea+(vec3(.018,.007,.0)+mix(vec3(.58,.447,.20),vec3(.35,.5,.73),dusk)*(glow*.17+streak*(.21+n*.94)+stars*.084));
  }
  gl_FragColor=vec4(col,1.);
}`
export const farFragment = `
varying vec3 vPaint,vInfo,vN,vP,vLocal,vScale,vFace;
uniform float dusk,elapsed;
${noiseShader}
void main(){
  vec3 n=normalize(vN);
  float d=-vP.z;
  vec3 col=vPaint*(.72+n.y*.18+n.x*.12);
  if(vInfo.x>.5&&vInfo.x<2.5 && n.y<.5){
    vec2 q=vec2(abs(n.x)>.5?vLocal.z*vScale.z:vLocal.x*vScale.x,vLocal.y*vScale.y);
    vec2 seed=floor(q*vec2(1.37,1.3));
    float r=hash(seed+floor(vInfo.z*131.));
    vec2 ledge=fract(q*vec2(1.37,1.3));
    if(ledge.y<.65 && ledge.x<.58){
      col=mix(col,vPaint,r*.28);
      if(r>.752-dusk*.285)col=mix(col,vec3(1.,.78,.49),.78+.22*dusk);
      else col*=.88;
    }
  }
  col=mix(col,col*vec3(.38,.46,.64),dusk*(1.-step(.55,vInfo.y)));
  col=mix(col,vPaint,vInfo.y);
  float fog=smoothstep(40.,345.,d)*.76; if(d<110.)fog+=.13;
  col=mix(col,mix(vec3(1.,.68,.69),vec3(.36,.345,.574),dusk),fog);
  float nearTown=1.-smoothstep(45.,96.,d);
  if(vInfo.x>1.5){
    float balcony=smoothstep(.0,1.0,1.-abs(vP.x/d+.157)*1.79);
    col=mix(col,mix(vec3(.91,.665,.638),vec3(.172,.196,.345),dusk),.338*nearTown);
    col+=vec3(.352,.165,.094)*balcony*(1.-dusk);
  }
  gl_FragColor=vec4(col,1.);
}`
export function harbor(s) {
  const r = noise(125),
    far = group(s),
    boats = []
  for (let row = 0; row < 3; row++) {
    const z = -[343, 271, 202][row]
    let x = -260
    while (x < 256) {
      let w = r(2.4, 8.8),
        h = r(1.9, 21.5) * (1 - 0.203 * row),
        d = r(3.7, 9.0)
      const factor = Math.abs(x / -z - 0.456)
      if (factor > 0.031 + 0.064 * row) {
        h *= Math.min(0.86, 0.38 + factor * 2.27)
        let shade = r.one([0x7c77a8, 0x5b6892, 0xc0898f, 0x8383a2, 0x9b7691, 0x746e95])
        let p = z + r(-9, 9)
        base(far, shade, x, -0.1, p, w, h, d, 1)
        base(far, tint(shade, 0.82), x + w * 0.41, 0, p + 0.025, w * 0.15, h * 1.05, d + 0.11, 0)
        base(far, tint(shade, 0.78), x, h - 0.12, p, w * 0.73, r(0.25, 1.3), d * 0.66, 1)
        if (r() > 0.67) base(far, 0x676283, x, h, p, 0.17, r(1, 4.9), 0.2)
      }
      x += w + r(0.05, 2.8)
    }
  }
  // Closer residential blocks beyond the rails
  for (const sign of [-1, 1])
    for (let i = 0; i < 49; i++) {
      const depth = r(23, 55),
        x = sign * depth * r(0.63, 0.81)
      const w = r(2, 3.5),
        h = sign < 0 ? r(-1, 5.35) : r(-2.45, 0.25),
        c = r.one([0x656086, 0xc88973, 0xb6979a, 0x656d8f])
      base(far, c, x, -42.1, -depth, w, h + 36, 3.2, 2)
      base(far, tint(c, 0.8), x, h - 6.1, -depth, w + 0.25, 0.13, 3.45, 3)
      base(far, c, x, h - 6.1, -depth, w * 0.47, 0.72, 1.55, 2)
    }
  for (const z of [-73, -52, -31]) {
    for (let x = 0.586 * z; x < -0.129 * z; x += 2.65) {
      const h = r(-0.26, 2.27) - (74 + z) * 0.091
      const c = r.one([0xbc8876, 0xcd8b69, 0x7b6891, 0xe0a17a, 0xb77973])
      base(far, c, x, -62, z, 2.79, h + 62, 3.98, 2)
      base(far, tint(c, 0.89), x, h, z, 2.85, 0.162, 4.11, 3)
      base(far, tint(c, 1.08), x + 0.41, h, z, 1.22, r(0.23, 0.715), 2.11, 2)
      base(far, tint(c, 0.78), x - 0.64, h, z, 0.151, r(0.21, 0.78), 0.124, 3)
    }
  }
  for (const [x, z, k, dir] of [
    [40.67, -96, 0.86, 1],
    [30.54, -63, 0.673, -1],
    [23.424, -42, 0.645, 1],
  ]) {
    const g = group(s, x, 0, z, dir * -0.08 + 0.14)
    g.userData.moving = true
    g.scale.setScalar(k)
    const c = dir > 0 ? 0x235552 : 0xb34632
    base(g, 0x482c3e, 0, 0.04, 0, 4.76, 0.28, 1.4)
    base(g, c, 0, 0.31, 0, 5, 0.44, 1.5)
    base(g, 0xffdcad, 0, 0.75, 0, 4.48, 0.67, 1.36)
    base(g, 0xed8f57, 0, 1.4, 0, 4.68, 0.08, 1.48)
    base(g, milk, -0.25, 1.45, 0, 2.32, 0.6, 1)
    for (let i = 0; i < 11; i++) box(g, 0x242f4a, -2 + i * 0.4, 1.12, 0.69, 0.28, 0.35, 0.04)
    for (let i = 0; i < 4; i++) box(g, 0x242f4a, -1 + i * 0.5, 1.76, 0.51, 0.39, 0.32, 0.04)
    base(g, ink, -0.34, 2, 0, 0.055, 0.8, 0.06)
    base(g, 0xe55033, -0.1, 2.53, 0, 0.4, 0.22, 0.08)
    for (let k = 0; k < 17; k++)
      box(g, 0xffcfb9, r(-3.2, 3) - dir * 1.1, 0.035, r(-1.5, 1.5), r(0.2, 1.2), 0.03, 0.12, 0, 0.65)
    boats.push([g, x, dir, z])
  }
  return (t) => {
    for (const [g, x, dir, z] of boats) {
      g.position.x = x + dir * (Math.sin((t * Math.PI) / 10 + z) * 0.686)
      g.position.y = Math.sin((t * Math.PI) / 2 + z) * 0.046
    }
  }
}
