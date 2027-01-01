export const blockVertex = `
attribute vec3 aMeta;
varying vec3 vPaint,vInfo,vN,vP,vLocal,vScale,vFace;
void main(){
  mat4 m=modelMatrix*instanceMatrix;
  vec4 p=m*vec4(position,1.0);
  vP=p.xyz;vFace=normal;
  vN=normalize(mat3(m)*normal);
  vLocal=position;
  vScale=vec3(length(m[0].xyz),length(m[1].xyz),length(m[2].xyz));
  vPaint=instanceColor;
  vInfo=aMeta;
  gl_Position=projectionMatrix*viewMatrix*p;
}`
export const noiseShader = `
float hash(vec2 v){
  vec3 a=fract(vec3(v.xyx)*vec3(.1031,.1030,.0973));a+=dot(a,a.yzx+33.33);return fract((a.x+a.y)*a.z);
}
float smoothNoise(vec2 p){
  vec2 q=floor(p),f=fract(p);
  vec2 t=f*f*(3.-2.*f);
  return mix(mix(hash(q),hash(q+vec2(1,0)),t.x),mix(hash(q+vec2(0,1)),hash(q+1.),t.x),t.y);
}
`
export const blockFragment = `
varying vec3 vPaint,vInfo,vN,vP,vLocal,vScale,vFace;
uniform mat4 sunVP;
uniform sampler2D shadowTex,groundMap;
uniform vec3 stance[18];
uniform vec3 lightDir,eyeDir;
uniform float elapsed,dusk,shadowScale;
uniform vec3 lamps[8];
uniform vec4 envelope;
${noiseShader}
float visibility(vec3 nd){
  vec3 q=(sunVP*vec4(vP+.009*nd,1.)).xyz*.5+.5;
  if(q.z>1.||q.z<0.||q.x<0.||q.y<0.||q.x>1.||q.y>1.)return 1.;
  float bias=.00018+min(.00044,.00012/(.15+abs(dot(lightDir,nd))));
  float d=q.z-bias;
  float start=textureLod(shadowTex,q.xy,0.).x;
  float radius=shadowScale*clamp((d-start)*39.+1.34,1.70,4.79);
  float lit=0.;
  vec2 r=vec2(.216,.002);
  for(int i=0;i<12;i++){
    lit+=step(d,textureLod(shadowTex,q.xy+r*radius,0.).x);
    r=mat2(-.7374,.6755,-.6755,-.7374)*r*sqrt(1.+1./float(i+1));
  }
  return lit/12.;
}
float timber(vec3 p,vec3 n,float style){
  vec2 st;
  if(style==1.)st=p.xz+vec2(p.y,p.y)*vec2(abs(n.x),abs(n.z));
  else if(style==2.)st=p.zx+vec2(p.y,p.y)*vec2(abs(n.z),abs(n.x));
  else st=p.yx+vec2(p.z,p.z)*vec2(abs(n.y),abs(n.x));
  st+=vInfo.z*60.;
  float grain=smoothNoise(st*vec2(1.15,54.)+smoothNoise(st*1.8)*1.9);
  float split=smoothNoise(st*vec2(1.32,9.8));
  return (grain-.45)*.114+(split-.5)*.13;
}
void main(){
  vec3 nd=normalize(vN);
  float style=floor(vInfo.x+.5), seed=vInfo.z;
  vec3 albedo=vPaint;
  if(style>0.&&style<4.)albedo*=1.+timber(vLocal*vScale,vFace,style);
  float beam=max(dot(nd,lightDir),0.);
  float visible=beam>.0001?visibility(nd):0.;
  float sun=visible*pow(beam,.75);
  float sky=.55+.45*nd.y;
  float front=max(0.,dot(nd,normalize(vec3(-.62,.58,.30))));
  float bounce=exp(-.56*max(.0,vP.y));
  vec3 ambient=mix(vec3(.46,.406,.44),vec3(.744,.753,.85),sky);
  ambient+=front*vec3(.114,.113,.112)+bounce*vec3(.055,.027,.0);
  ambient*=mix(vec3(1.),vec3(.487,.552,.76),dusk);
  vec3 direct=sun*mix(vec3(1.05,.72,.266),vec3(.14,.15,.26),dusk);
  vec3 lambert=ambient+direct;
  float depth=mix(.98,1.,smoothstep(-2.,.0,vP.y));
  if(vP.y<.055 && vP.y>-.848 && nd.y>.94 && style!=6.){
    float ao=textureLod(groundMap,(vP.xz+vec2(11.,8.))/vec2(22.,16.),0.).r;
    for(int j=0;j<18;j++){
      vec3 d=vP-stance[j];d.xz+=vec2(.048,-.068);
      float area=(j<6)?.46:.048;
      float u=dot(d.xz,d.xz)/area;
      float falloff=1.-smoothstep(.19,.77,abs(d.y));
      ao*=1.-exp(-u)*falloff*(j<6?.43:.46);
    }
    depth*=min(1.,ao+.08*sun);
    lambert*=vec3(.07,.081,.14)+depth*vec3(.93,.919,.86);
  }
  if(vP.y<-.9&&style==1.)lambert*=vec3(.79,.78,.81);
  if(style==5.)lambert+=vec3(.097,.045,.011)*(.74+.26*nd.y)*(1.-dusk*.52);
  vec3 edgeLight=vec3(.21,.116,.053)*max(0.,.4+nd.y)*(.7+.3*nd.x);
  lambert+=edgeLight*(1.-dusk)*(.12+.88*step(4.5,style));
  vec3 lampTint=vec3(0.);
  for(int i=0;i<8;i++){
    vec3 v=lamps[i]-vP;
    float q=dot(v,v);
    float f=clamp(1.-q*.049,0.,1.);
    lampTint+=(i==7?vec3(.08,.62,.88):vec3(1.,.63,.28))*((max(.0,dot(nd,v)*inversesqrt(.001+q))*.76+.24)*f*f/(.32+q*1.16));
  }
  lambert+=min(lampTint,vec3(.62,.54,.46))*(.45+dusk*1.47);
  // A broad bounce from the warm window glass across the walkway.
  lambert+=vec3(.58,.272,.105)*dusk*exp(-.113*dot(vP.xz*vec2(.55,1.)-vec2(-1.,.36),vP.xz*vec2(.55,1.)-vec2(-1.,.36)))*(.73+.28*nd.y);
  vec3 toLetter=envelope.xyz-vP;
  float d2=dot(toLetter,toLetter);
  float litFace=max(.0,dot(toLetter,nd)*inversesqrt(.001+d2));
  float falloff=pow(1.-smoothstep(.05,2.3,d2),2.);
  lambert+=vec3(.57,.312,.037)*(.75+dusk*.68)*litFace*falloff*envelope.w;
  vec3 clr=albedo*lambert;
  clr+=vec3(.036,.025,.036)*mix(1.,.68,dusk)*(1.-albedo);
  // Bright bevels on the small, milled voxel edges.
  vec3 q=(.5-abs(vLocal))*vScale+abs(vFace)*2.;
  float edge=min(min(q.x,q.y),q.z);
  float bevel=1.-smoothstep(.0,min(.015,min(min(vScale.x,vScale.y),vScale.z)*.11),edge);
  float topRim=step(q.y,min(q.x,q.z))*step(0.,vLocal.y);
  vec3 rim=mix(vec3(.53,.6,.82),vec3(1.,.70,.30),.28+.72*topRim);
  clr+=rim*bevel*(style==4.?.155:.085)*(1.+sun*.9+topRim*.63)*mix(1.,.63,dusk);
  if(style==4.||style==8.){
    vec3 H=normalize(lightDir+eyeDir);
    clr+=vec3(1.,.88,.70)*pow(max(.0,dot(H,nd)),32.)*visible*.095;
    clr+=vec3(.10,.09,.13)*(.65+.35*nd.y)*pow(1.-clamp(dot(eyeDir,nd),.0,1.),2.5);
  }
  if(style==6.)clr+=albedo*vec3(.15,.12,.012)*max(0.,nd.z)*(1.-dusk);
  float power=vInfo.y;
  if(style==7.)power*=.2+.82*step(.38,fract(sin(mod(floor(elapsed*2.+seed*21.),40.)+seed*54.)*137.633));
  clr=mix(clr,albedo*(1.+max(0.,power-1.)),min(1.,power));
  // Soft toe and highlight roll-off; preserve apricot-tinted reflections.
  vec3 over=max(vec3(0.),clr-.82);clr=min(clr,vec3(.82))+.231*over/(.21+over);
  float warmAir=smoothstep(1.55,6.75,-vP.z)*clamp(1.-abs(vP.x)*.19,0.,1.);
  clr+=vec3(.244,.127,.032)*warmAir*(1.-dusk);
  gl_FragColor=vec4(clr,1.);
}`
export const screenVertex = `
varying vec2 vUv;
void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`
export const postFragment = `
varying vec2 vUv;
uniform sampler2D colorMap,depthMap,glowMap;
uniform vec2 pixel, worldSize;
uniform float clipSpan,dusk,aoSize;
uniform sampler2D shadowTex;
uniform mat4 sunVP;
uniform vec3 camX,camY,camPos,eyeDir;
${noiseShader}
vec3 eyePoint(vec2 uv){
  float d=textureLod(depthMap,uv,0.).r;
  return vec3((uv-.5)*worldSize,-d*clipSpan);
}
// Integrate a short ray through warm air where the back windows are visible
// to the sun. Sampling the shadow map keeps shafts tied to the slats.
vec3 shafts(vec2 uv){
  vec3 p=eyePoint(uv);
  if(p.z< -56.||dusk>.985)return vec3(0.);
  vec3 P=camPos+p.x*camX+p.y*camY+(p.z-.1)*eyeDir;
  if(P.y>4.12||P.z>1.7||P.z< -6.02||P.x< -6.5||P.x>6.8)return vec3(0.);
  vec3 q=(sunVP*vec4(P,1.)).xyz*.5+.5;
  vec3 stepS=(sunVP*vec4(eyeDir,0.)).xyz*.5;
  float light=.0;
  float start=.5+.84*(hash(gl_FragCoord.xy)-.5);
  float length0=min(5.,max(0.,(4.085-P.y)/max(.10,eyeDir.y)));
  for(int i=0;i<9;i++){
    float d=length0*(float(i)+start)/9.;
    vec3 x=P+eyeDir*d;
    vec3 s=q+d*stepS;
    vec2 win=x.xy+vec2(.165,.498)*(x.z+5.65);
    float through=smoothstep(-5.61,-4.63,x.z)*(1.-smoothstep(3.81,4.18,win.y));
    through*=smoothstep(-4.98,-3.92,win.x)*(1.-smoothstep(3.36,4.45,win.x));
    float visible=step(s.z-.00005,textureLod(shadowTex,s.xy,0.).r);
    light+=through*(.24+.76*visible);
  }
  return vec3(.054,.027,.007)*light*(length0/9.)*(1.-dusk);
}
float contact(vec2 uv){
  vec3 p=eyePoint(uv);
  if(p.z<-.998*clipSpan)return 1.;
  vec2 ex=vec2(pixel.x,0.),ey=vec2(0.,pixel.y);
  vec3 a=eyePoint(uv+ex)-p,b=p-eyePoint(uv-ex),c=eyePoint(uv+ey)-p,d=p-eyePoint(uv-ey);
  vec3 n=normalize(cross(abs(a.z)<abs(b.z)?a:b,abs(c.z)<abs(d.z)?c:d));
  float angle=6.283185*hash(gl_FragCoord.xy);
  vec2 dir=vec2(cos(angle),sin(angle));
  float sum=0.;
  const int samples=20;
  for(int i=0;i<samples;i++){
    float f=(float(i)+.5)/float(samples);
    float r=worldSize.y*pixel.y*1.55+aoSize*f*f;
    vec2 q=uv+dir*r/worldSize;
    vec3 v=eyePoint(q)-p;
    float dist=max(.0005,length(v));
    float h=max(0.,dot(n,v)/dist-.15);
    sum+=h*max(0.,1.-dist/(aoSize*1.5))*smoothstep(.01,.045,dist);
    dir=mat2(-.737369,.67549,-.67549,-.737369)*dir;
  }
  return max(.43,1.-sum*(2.42/float(samples)));
}
void main(){
  vec3 col=texture2D(colorMap,vUv).rgb;
  float shade=contact(vUv);
  col*=mix(vec3(.05,.09,.17),vec3(1.),shade);
  col+=shafts(vUv);
  vec3 glow=texture2D(glowMap,vUv).rgb;
  col+=glow*mix(.245,.62,dusk);
  float k=dot(col,vec3(.265,.61,.125));
  col=mix(vec3(k),col,1.092);
  col=(col-.45)*1.069+.45;
  col+=vec3(.015,.003,-.008)*(1.-dusk);
  col+=vec3(.093,.038,.006)*(1.-dusk)*exp(-8.*length(vUv-vec2(.423,.325)+vec2(0.,-.372)));
  col*=1.033-.132*dot(vUv-.5,vUv-.5);
  col+=.009*(hash(floor(gl_FragCoord.xy))-.5);
  gl_FragColor=vec4(col,1.);
}`
export const glowFragment = `
varying vec2 vUv;
uniform sampler2D colorMap;
uniform vec2 dir;
uniform bool extract;
vec3 sampleGlow(vec2 v){
  vec3 col=texture2D(colorMap,v).rgb;
  if(extract) col*=smoothstep(.72,1.02,dot(col,vec3(.40,.42,.18)));
  return col;
}
void main(){
  vec3 col=sampleGlow(vUv)*.163;
  for(int i=1;i<=6;i++){
    float f=float(i);
    col+=.163*exp(-f*f/12.)*(sampleGlow(vUv+dir*f)+sampleGlow(vUv-dir*f));
  }
  gl_FragColor=vec4(col,1.);
}`
