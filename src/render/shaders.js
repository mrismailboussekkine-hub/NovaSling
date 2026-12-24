// All GLSL. Colour is linear light; the material buffer stores sqrt(colour).

const HEAD = '#version 300 es\nprecision highp float;\nprecision highp sampler2D;\n';

export const FULL_VS = `${HEAD}out vec2 uv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); uv=p; gl_Position=vec4(p*2.-1.,0,1); }`;

// uView = centre.xy, scale.xy (clip units per world unit); uRoll = cos, sin
const VIEW = `uniform vec4 uView; uniform vec2 uRoll;
vec2 toClip(vec2 w){ vec2 d=w-uView.xy; d=vec2(d.x*uRoll.x-d.y*uRoll.y, d.x*uRoll.y+d.y*uRoll.x); return d*uView.zw; }
vec2 toWorld(vec2 c){ vec2 d=c/uView.zw; return uView.xy+vec2(d.x*uRoll.x+d.y*uRoll.y, -d.x*uRoll.y+d.y*uRoll.x); }
`;
const HASH = `float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
`;

// Film curve and screen gamma in one, for shaders that write finished colour.
// Takes the square root of the light. Fitted to film() below, never off by more than 0.0015.
const TONE = `uniform float uFade; vec3 toneRoot(vec3 s){ return clamp(s*(.6001+s*(1.3346+s*9.5272))/(1.+s*(.688+s*(1.8017+s*9.3004))),0.,1.); } vec3 tone(vec3 x){ return toneRoot(sqrt(max(x,0.))); }
`;

// ── Baked, tileable material textures ───────────────────────────────────────
const TILE = `${HASH}
float vn(vec2 p,vec2 per){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
 float a=hash(mod(i,per)),b=hash(mod(i+vec2(1,0),per)),c=hash(mod(i+vec2(0,1),per)),d=hash(mod(i+1.,per));
 return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
float fbm(vec2 u,float s){ float v=0.,a=.5; for(int i=0;i<6;i++){ v+=a*vn(u*s+float(i)*17.,vec2(s)); s*=2.; a*=.5; } return v; }
`;
export const PAPER_FS = `${HEAD}in vec2 uv; out vec4 o; ${TILE}
float fibre(vec2 u){ vec2 a=vec2(u.x+u.y,u.y), b=vec2(u.x,u.y-u.x); float w=vn(u*6.,vec2(6.))*.12;
 float f=1.-abs(2.*vn(vec2(a.x*7.,(a.y+w)*150.),vec2(7.,150.))-1.); float g=1.-abs(2.*vn(vec2((b.x+w)*130.,b.y*6.),vec2(130.,6.))-1.);
 return pow(f,7.)*.6+pow(g,8.)*.5; }
float height(vec2 u){ return fbm(u,16.)*.55+vn(u*128.,vec2(128.))*.16+vn(u*256.,vec2(256.))*.1+fibre(u)*.3; }
void main(){ float h=clamp(height(uv),0.,1.)*255.; o=vec4(floor(h)/255.,fract(h),h/255.,fbm(uv+.31,4.)); }`;

export const LEAF_FS = `${HEAD}in vec2 uv; out vec4 o; ${TILE}
float cell(vec2 u,float s){ vec2 p=u*s,i=floor(p); float d1=9.,d2=9.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=i+vec2(x,y),w=mod(g,vec2(s)); vec2 q=g+vec2(hash(w),hash(w+57.))-p; float d=dot(q,q); if(d<d1){d2=d1;d1=d;}else if(d<d2)d2=d; } return sqrt(d2)-sqrt(d1); }
float height(vec2 u){ float w=fbm(u,6.); vec2 q=u+vec2(w-.5,fbm(u+.4,6.)-.5)*.09; return cell(q,9.)*.5+cell(q+.2,23.)*.24+fbm(u,24.)*.34; }
void main(){ float h=clamp(height(uv)*.7,0.,1.)*255.; float w=vn(uv*8.,vec2(8.))*.6+vn(uv*16.,vec2(16.))*.3;
 o=vec4(floor(h)/255.,fract(h),smoothstep(.0,.05,cell(uv+vec2(w-.45)*.1,14.)),fbm(uv+.6,5.)); }`;
// Heights arrive packed in two bytes; this turns them into slopes. Baking in
// two passes keeps the compiler from unrolling the noise three times over.
export const SLOPE_FS = `${HEAD}in vec2 uv; out vec4 o; uniform sampler2D uSrc; uniform float uGain;
float h(ivec2 p){ vec2 t=texelFetch(uSrc,p&511,0).rg; return t.x+t.y/255.; }
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); float a=h(p); vec4 t=texelFetch(uSrc,p,0); o=vec4(clamp(vec2(a-h(p+ivec2(1,0)),a-h(p+ivec2(0,1)))*uGain,-.5,.5)+.5,t.ba); }`;

// ── Material pass ───────────────────────────────────────────────────────────
export const PAGE_FS = `${HEAD}in vec2 uv; out vec4 o; ${VIEW}
uniform sampler2D uPaper; uniform vec3 uPage,uStain; uniform vec2 uSize; uniform float uAge;
void main(){ vec2 w=toWorld(uv*2.-1.); vec4 a=texture(uPaper,w/1500.),b=texture(uPaper,w/420.+.37),c=texture(uPaper,w/4700.+.13);
 float m=c.a*.75+a.a*.5+b.a*.15; float t=smoothstep(.38,.92,m);
 vec3 col=mix(uStain,uPage,.3+.7*t); col*=.9+.25*b.b; col=mix(col,uPage*1.25,.10*smoothstep(.55,.9,a.b));
 vec2 q=abs(w-uSize*.5)-uSize*.5-46.; float edge=max(q.x,q.y)+(a.a-.5)*26.+(b.a-.5)*8.;
 float worn=smoothstep(-260.,0.,edge); col=mix(col,uStain*.75,worn*(.4+.5*a.a)*uAge);
 float off=smoothstep(-1.5,1.5,edge); vec3 desk=vec3(.020,.013,.010)*(.6+.9*texture(uPaper,vec2(w.x/3000.,w.y/260.)).a);
 float rim=smoothstep(-5.,-1.,edge)*(1.-off); col+=rim*.10; col=mix(col,desk,off); o=vec4(sqrt(col),0.); }`;

export const CHART_VS = `${HEAD}layout(location=0) in vec4 aPos; layout(location=1) in vec3 aW; ${VIEW}
uniform float uPx; out float vS,vH,vA;
void main(){ float hw=max(aW.x,.42*uPx); vA=aW.y*min(1.,aW.x/hw+.25); float e=hw+uPx; vH=hw/uPx; vS=aW.z*e/uPx; gl_Position=vec4(toClip(aPos.xy+aPos.zw*e),0,1); }`;
export const CHART_FS = `${HEAD}in float vS,vH,vA; out vec4 o; uniform vec3 uColor; uniform float uAlpha;
void main(){ float a=clamp(vH+.5-abs(vS),0.,1.)*vA*uAlpha; o=vec4(sqrt(uColor),a); }`;

export const GILD_VS = `${HEAD}layout(location=0) in vec2 aPos; ${VIEW} out vec2 w; void main(){ w=aPos; gl_Position=vec4(toClip(aPos),0,1); }`;
export const GILD_FS = `${HEAD}in vec2 w; out vec4 o; uniform sampler2D uPaper,uLeafTex; uniform vec3 uLeaf; uniform vec4 uFire; uniform float uAlpha;
void main(){ float d=distance(w,uFire.xy); vec4 l=texture(uLeafTex,w/300.),p=texture(uPaper,w/520.+uFire.w);
 float n=l.a*.55+p.a*.3+p.b*.35-.1; float grow=smoothstep(0.,60.,uFire.z*1900.-d+(n-.5)*150.); float age=max(0.,uFire.z-d/1900.);
 float keep=smoothstep(-.02,.02,1.04-age*uAlpha-n*.86+ (l.b-1.)*.12); o=vec4(sqrt(uLeaf*(.82+.3*l.a)),grow*keep); }`;

// ── Engraved creatures ──────────────────────────────────────────────────────
export const BEAST_VS = `${HEAD}layout(location=0) in vec2 aUv; ${VIEW}
uniform vec4 uBox; uniform vec4 uPose; uniform vec4 uAnim; out vec2 uv; out vec2 w;
// uPose: offset.xy, scale, lift   uAnim: kind, time, amount, lean
void main(){ uv=aUv; vec2 p=(aUv-.5)*vec2(4.,2.6); float t=uAnim.y,k=uAnim.x,a=uAnim.z; vec2 q=p;
 if(k<.5){ // bound
  float s=sin(t*5.2); q.y-=max(0.,s)*.26*a; float leg=smoothstep(.05,.75,p.y); q.x+=leg*sin(t*5.2+1.1+(p.x>0.?0.:2.4))*.24*a; float r=cos(t*5.2)*.10*a*p.x; q.y-=r; }
 else if(k<1.5){ // swim
  float tail=smoothstep(1.1,-1.6,p.x); q.y+=sin(p.x*2.3+t*3.1)*(.03+.24*tail*tail)*a; q.x+=cos(p.x*2.+t*3.1)*.03*a; }
 else if(k<2.5){ // flap
  float wing=smoothstep(.16,.6,abs(p.x)); float f=sin(t*6.4-abs(p.x)*1.1); q.x=sign(p.x)*(abs(p.x)-wing*(abs(p.x)-.16)*(.30-.30*f)*a); q.y-=wing*f*.2*a*abs(p.x); q.y+=sin(t*6.4+1.7)*.05*a; }
 else if(k<3.5){ // slither
  q.y+=sin(p.x*3.6-t*4.2)*.10*a; q.x+=cos(p.x*3.6-t*4.2)*.03*a; }
 else if(k<4.5){ // sail
  float r=sin(t*1.35)*.085*a; q=vec2(p.x*cos(r)-p.y*sin(r),p.x*sin(r)+p.y*cos(r)); q.y+=sin(t*2.7)*.035*a; q.x+=smoothstep(.3,-1.,p.y)*sin(t*2.1+p.y*3.)*.02*a; }
 else if(k<5.5){ // glide
  float up=smoothstep(.1,-.9,p.y); q.x+=up*sin(t*2.)*.07*a; q.y+=smoothstep(.2,-1.,p.x)*sin(t*4.)*.16*a; q.x+=smoothstep(.2,1.,p.y)*sin(t*2.+1.)*.05*a; }
 else if(k<6.5){ // walk
  float leg=smoothstep(.2,.9,p.y); q.x+=leg*sin(t*3.+sign(p.x)*1.4+p.x*2.)*.12*a; q.y-=abs(sin(t*3.))*.03*a; float trunk=smoothstep(1.,1.4,p.x)*smoothstep(-.3,.6,p.y); q.x+=trunk*sin(t*2.)*.10*a; q.y-=trunk*(.5+.5*sin(t*2.))*.22*a; }
 else { // wave
  float f=smoothstep(.1,-1.,p.y); q.x+=f*sin(t*2.2+p.x*2.4)*.07*a; float r=sin(t*1.6)*.05*a; q=vec2(q.x*cos(r)-(q.y-.8)*sin(r),q.x*sin(r)+(q.y-.8)*cos(r)+.8); }
 float r=uAnim.w; q=vec2(q.x*cos(r)-q.y*sin(r),q.x*sin(r)+q.y*cos(r));
 w=uBox.xy+(q*uPose.z)*uBox.z+uPose.xy; gl_Position=vec4(toClip(w),0,1); }`;
export const BEAST_FS = `${HEAD}in vec2 uv; in vec2 w; out vec4 o; uniform sampler2D uRelief,uPaper; uniform vec3 uColor; uniform vec4 uEtch; uniform int uMode; uniform vec2 uLight;
// uEtch: progress, density, alpha, erase
void main(){ vec4 r=texture(uRelief,uv); float n=texture(uPaper,w/600.).a;
 if(uMode==0){ float s=textureLod(uRelief,uv,3.5).b; o=vec4(vec3(0.),s*uEtch.z); return; }
 float rev=smoothstep(0.,.10,uEtch.x*1.35-(uv.x*.55+n*.55+.1)); if(r.b*rev<.004) discard;
 if(uMode==1){ o=vec4(sqrt(uColor),smoothstep(.3,.7,r.b)*rev*uEtch.z); return; }
 vec2 e=vec2(1./768.,0.); float hx=texture(uRelief,uv+e.xy).r-texture(uRelief,uv-e.xy).r, hy=texture(uRelief,uv+e.yx*1.54).r-texture(uRelief,uv-e.yx*1.54).r;
 vec3 N=normalize(vec3(-hx*7.,-hy*7.,1.)); float lum=clamp(dot(N,normalize(vec3(uLight,.75)))*.62+.34+r.r*.12,0.,1.);
 float c=(uv.y*uEtch.y+r.r*uEtch.y*.085+uv.x*uEtch.y*.16); float fw=fwidth(c); float tri=abs(fract(c)-.5)*2.;
 lum=smoothstep(.12,.98,lum); float wid=mix(.07,.86,lum); float hatch=1.-smoothstep(wid-fw*1.6,wid+fw*1.6,tri); hatch=mix(hatch,wid,smoothstep(.32,.7,fw));
 float cc=(uv.x*uEtch.y*1.15-r.r*uEtch.y*.07); float f2=fwidth(cc); float cross=smoothstep(.82-f2*2.,.82+f2*2.,abs(fract(cc)-.5)*2.)*step(lum,.30); hatch*=1.-cross*.7;
 float groove=smoothstep(.16,.5,textureLod(uRelief,uv,1.8).g); float a=max(hatch*smoothstep(.45,.6,r.b)*(1.-groove*.85)*(1.-smoothstep(.3,.7,r.a)),smoothstep(.25,.7,r.g)); o=vec4(sqrt(uColor*(.72+.5*lum)),clamp(a,0.,1.)*rev*uEtch.z); }`;

// ── The shape batch: one shader, three output modes ─────────────────────────
export const BATCH_VS = `${HEAD}layout(location=0) in vec4 aPos; layout(location=1) in vec4 aCol; layout(location=2) in vec4 aK; ${VIEW}
out vec2 uv; out vec4 col; flat out vec2 kp; out vec2 al; out vec2 w; out vec2 scr;
void main(){ uv=aPos.zw; col=aCol; kp=aK.xy; al=aK.zw; w=aPos.xy; vec2 c=toClip(aPos.xy); scr=c*.5+.5; gl_Position=vec4(c,0,1); }`;
const batchFS = lite => `${HEAD}in vec2 uv; in vec4 col; flat in vec2 kp; in vec2 al; in vec2 w; in vec2 scr; out vec4 o; ${HASH}${lite ? TONE : ''}
uniform sampler2D uLabels,uLeafTex,uLight; uniform int uMode; uniform float uTime,uAmbient,uPx;
void main(){ int k=int(kp.x+.5); float a=1.; vec3 c=col.rgb; float d=length(uv);
 if(k==1){ a=max(0.,1.-d); a=a*a*(.35+.65*a*a); }
 else if(k==2){ float f=fwidth(d)+1e-4; a=1.-smoothstep(1.-f*1.5,1.,d); }
 else if(k==3){ float f=fwidth(d)+1e-4,m=1.-kp.y; a=smoothstep(kp.y+f,kp.y*.35,abs(d-m))*(1.-smoothstep(1.-f,1.+f*.5,d)); }
 else if(k==4){ vec2 p=abs(uv); float r=max(0.,1.-d); a=r*r*(.05/(p.x+.045)+.05/(p.y+.045))*.55+pow(r,7.)*.9; }
 else if(k==5){ a=texture(uLabels,uv).r; }
 else if(k==6){ a=clamp((1.-abs(uv.y))*kp.y/max(uPx,.001),0.,1.); }
 else if(k==7){ vec4 l=texture(uLeafTex,w/90.+kp.y); float s=.5+.9*sin(kp.y*40.+uTime*7.+uv.x*2.); a=step(max(abs(uv.x),abs(uv.y))+l.a*.5,1.18); c*=.35+max(0.,s)*1.5; }
 else if(k==8){ float an=atan(uv.y,uv.x),t=uTime*1.7+kp.y*50.; float r=.70+.075*sin(an*3.+t)+.055*sin(an*5.-t*1.3)+.035*sin(an*8.+t*.7); float f=fwidth(d)+1e-4; a=1.-smoothstep(r-f,r+f,d);
  vec2 n=uv/max(r,.01); float z=sqrt(max(0.,1.-dot(n,n))); float s=pow(max(0.,dot(normalize(vec3(n,z+.12)),normalize(vec3(-.42,-.60,.68)))),26.); float big=step(1.5,kp.y); s=mix(s,pow(s,5.)*.5,big); c=c*(.7+.5*z)+vec3(.55,.62,.8)*s*.9+vec3(.10,.12,.2)*pow(1.-z,3.)*mix(1.,.45,big); }
 else if(k==9){ float x=uv.x,y=abs(uv.y); float n=hash(floor(vec2(w*.35)+floor(uTime*18.)))*.3; a=smoothstep(1.,.15,y+x*x*.55+n*x); a*=1.-smoothstep(.75,1.,x); c=mix(c*vec3(1.25,1.1,.95),c*vec3(1.,.38,.10),smoothstep(.0,.9,x+y*.6)); }
 else if(k==10){ float y=1.-abs(uv.y); a=y*y*(.35+.65*y); }
 if(uMode>0){ o=vec4(sqrt(max(c,0.)),a*col.a); return; }
 if(al.y>0.){ vec3 L=texture(uLight,scr).rgb; c*=mix(vec3(1.),vec3(uAmbient)*1.1+L*1.25,al.y); }
 a*=col.a; ${lite ? 'vec3 g=tone(c*a); o=vec4(mix(tone(c)*a,g,al.x),mix(a,max(g.r,max(g.g,g.b))*.75,al.x))*vec4(vec3(uFade),1.);' : 'o=vec4(c*a,a*(1.-al.x));'} }`;
export const BATCH_FS = batchFS(false), ACTOR_LITE_FS = batchFS(true);

// ── The light path ──────────────────────────────────────────────────────────
// For computers drawing without a graphics chip, where every pixel is paid for
// by the processor. The page is baked once per plate, and light, film and
// vignette happen in a single pass straight to the screen.
// Corners carry the world position, so no pixel has to work it out.
export const LITE_VS = `${HEAD}${VIEW} uniform vec4 uMap; out vec2 uv,w,st; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); uv=p; p=p*2.-1.; w=toWorld(p); st=w*uMap.xy+uMap.zw; gl_Position=vec4(p,0,1); }`;
export const SHEET_FS = `${HEAD}in vec2 st; out vec4 o; uniform sampler2D uSheet; void main(){ o=texture(uSheet,st,-.35); }`;
/** Paper grain and the embossed creature, as slopes: xy slope, z blotches. */
export const GRAIN_FS = `${HEAD}in vec2 w; out vec4 o; uniform sampler2D uPaper,uRelief; uniform vec4 uBox; uniform float uEmboss;
void main(){ vec4 p=texture(uPaper,w/300.),b=texture(uPaper,w/760.+.21); vec2 n=((p.xy-.5)*1.5+(b.xy-.5)*.9);
 vec2 q=(w-uBox.xy)/(uBox.z*vec2(4.,2.6))+.5; if(uEmboss>0.&&all(greaterThan(q,vec2(0.)))&&all(lessThan(q,vec2(1.)))){ vec2 k=vec2(1./768.,1./499.)*1.5;
  n-=vec2(textureLod(uRelief,q+vec2(k.x,0),1.).r-textureLod(uRelief,q-vec2(k.x,0),1.).r,textureLod(uRelief,q+vec2(0,k.y),1.).r-textureLod(uRelief,q-vec2(0,k.y),1.).r)*uEmboss*3.2; }
 o=vec4(clamp(n*.25+.5,0.,1.),b.a,1.); }`;
/** All the light falling on the page, at half size: it is smooth, so nobody can tell. */
export const GLOW_FS = `${HEAD}in vec2 uv,w,st; out vec4 o; uniform sampler2D uLight,uGrain; uniform vec4 uEmber; uniform vec3 uEmberCol,uTint; uniform float uAmbient,uVig;
void main(){ vec4 p=texture(uGrain,st); vec3 L=texture(uLight,uv).rgb; vec2 n=p.xy*4.-2.;
 vec2 de=uEmber.xy-w; float r2=dot(de,de),cut=clamp(1.21-r2*7.6e-7,0.,1.),att=uEmber.z/(1.+r2*2.381e-5)*cut*cut,re=max(0.,1.+dot(n,de)*inversesqrt(r2+3600.)*2.1);
 vec2 v=(uv-.5)*vec2(1.,.92); float vg=1.-dot(v,v)*uVig; vec3 T=uAmbient*(1.+dot(n,vec2(-.3375,-.465)))+L*1.2+uEmberCol*(att*re*1.62);
 o=vec4(sqrt(T*uTint)*vg/2.2,p.z); }`;
export const LITE_FS = `${HEAD}in vec2 uv,w,st; out vec4 o; ${TONE}
uniform sampler2D uMat,uGlow,uInk,uLeafTex; uniform vec2 uInkSize; uniform vec4 uEmber; uniform vec3 uEmberCol,uInkCol; uniform float uInkOn,uTime;
void main(){ vec4 m=texture(uMat,uv),g=texture(uGlow,uv); vec3 q=g.rgb*2.2,s=m.rgb*q;
 if(m.a>.02){ vec4 l=texture(uLeafTex,w/210.); vec2 N=(l.xy-.5)*1.9; float env=smoothstep(-.55,.85,N.x*.8-N.y*1.1+.22*sin((w.x+w.y)*.0045+uTime*.35)); env=.55+.75*env*env;
  vec2 de=uEmber.xy-w; float r2=dot(de,de),sh=max(0.,1.+dot(N,de)*inversesqrt(r2+3600.)*1.6); sh*=sh/(1.+r2*2.381e-5)*uEmber.z; s=mix(s,sqrt((s*s*(env+sh*.35)+uEmberCol*sh*sh*.10)*(.72+.28*l.b)),m.a); }
 if(uInkOn>0.){ vec4 k=texture(uInk,((w+(g.a-.5)*vec2(60.,-46.))/14.+.5)/uInkSize);
  if(k.r>.03||k.g>.01){ float body=smoothstep(.42,.54,k.r),rim=smoothstep(.80,.46,k.r)*body; vec3 c=s*s*mix(vec3(1.),vec3(.42,.42,.52),smoothstep(.10,.5,k.r)),T=q*q;
   c=mix(c,uInkCol*(1.+T*.6+rim*3.)+T*rim*.05,body); float h=k.g; c+=mix(vec3(1.,.16,.02),vec3(1.,.72,.25),h)*(h*h*.7+h*(1.-h)*.4)*uEmberCol.r; s=sqrt(c); } }
 o=vec4(toneRoot(s)*uFade,1.); }`;

// ── Light, composite, post ──────────────────────────────────────────────────
export const COMPOSITE_FS = `${HEAD}in vec2 uv; out vec4 o; ${VIEW}
uniform sampler2D uMat,uLight,uInk,uPaper,uLeafTex,uRelief; uniform vec2 uLightPx,uInkSize; uniform vec4 uEmber; uniform vec3 uEmberCol,uInkCol; uniform float uAmbient,uInkOn,uEmboss,uTime,uDetail; uniform vec4 uBox;
vec4 inkAt(vec2 w){ vec2 p=w/14.+.5; vec2 i=floor(p-.5)+.5,f=p-i; vec2 w0=f*(-.5+f*(1.-.5*f)); // smooth cubic, two-tap per axis
 vec2 g0=(1.-f)*(1.-f)*(1.-f)/6., g3=f*f*f/6., g1=2./3.-.5*f*f*(2.-f), g2=1.-g0-g1-g3; vec2 s0=g0+g1,s1=g2+g3,a=(i-1.+g1/s0)/uInkSize,b=(i+1.+g3/s1)/uInkSize;
 return (texture(uInk,a)*s0.x+texture(uInk,vec2(b.x,a.y))*s1.x)*s0.y+(texture(uInk,vec2(a.x,b.y))*s0.x+texture(uInk,b)*s1.x)*s1.y; }
float lum(vec3 c){ return dot(c,vec3(.35,.5,.15)); }
void main(){ vec2 w=toWorld(uv*2.-1.); vec4 m=texture(uMat,uv); vec3 base=m.rgb*m.rgb; vec3 L=texture(uLight,uv).rgb;
 vec2 e=uLightPx*1.5; vec2 g=vec2(lum(texture(uLight,uv+vec2(e.x,0)).rgb)-lum(texture(uLight,uv-vec2(e.x,0)).rgb), -(lum(texture(uLight,uv+vec2(0,e.y)).rgb)-lum(texture(uLight,uv-vec2(0,e.y)).rgb)));
 float gl=length(g); vec2 dir=g/(gl+.03);
 vec2 de=uEmber.xy-w; float r=length(de); float att=uEmber.z/(1.+r*r/42000.)*smoothstep(1150.,200.,r); vec3 E=uEmberCol*att; vec2 ed=de/(r+60.);
 vec4 p1=texture(uPaper,w/300.),p2=texture(uPaper,w/760.+.21); vec2 n=((p1.xy-.5)*1.5+(p2.xy-.5)*.9)*uDetail;
 float emb=0.;
 if(uEmboss>0.){ vec2 q=(w-uBox.xy)/(uBox.z*vec2(4.,2.6))+.5; if(all(greaterThan(q,vec2(0.)))&&all(lessThan(q,vec2(1.)))){ vec2 k=vec2(1./768.,1./499.)*1.5; float a=textureLod(uRelief,q+vec2(k.x,0),1.).r-textureLod(uRelief,q-vec2(k.x,0),1.).r,b=textureLod(uRelief,q+vec2(0,k.y),1.).r-textureLod(uRelief,q-vec2(0,k.y),1.).r; n-=vec2(a,b)*uEmboss*3.2; } }
 float rel=dot(n,dir)*1.5, re=dot(n,ed)*2.1; float amb=uAmbient*(1.+dot(n,vec2(-.45,-.62))*.75);
 vec3 paper=base*(amb+L*max(0.,1.+rel)*1.15+E*max(0.,1.+re)*1.5)+(E*max(0.,1.+re*1.4)*.040+L*max(0.,1.+rel*1.4)*.028)*(.35+base*2.);
 vec3 col=paper;
 if(m.a>.004){ vec4 l=texture(uLeafTex,w/210.); vec2 ln=(l.xy-.5)*2.; vec3 N=normalize(vec3(ln*.85+n*.35,1.)); 
  vec3 le=normalize(vec3(de,95.)); vec3 H=normalize(le+vec3(0,0,1)); float sp=pow(max(dot(N,H),0.),46.)*att*1.6; float sh=pow(max(dot(N,H),0.),7.)*att;
  float env=smoothstep(-.55,.85,N.x*.8-N.y*1.1+.22*sin((w.x+w.y)*.0045+uTime*.35)); env=.30+.95*env*env;
  vec3 G=base*(uAmbient*env*1.15+L*(.55+.75*env)+uEmberCol*sh*1.5)+(base*.5+.5*uEmberCol)*sp*1.5; G*=.72+.28*l.b; col=mix(paper,G,m.a); }
 if(uInkOn>0.){ vec4 d=texture(uPaper,w/210.+.3); vec2 q=w+(vec2(p2.a,d.a)-.5)*52.+(vec2(d.b,p1.b)-.5)*22.; vec4 k=inkAt(q);
  if(k.r>.03||k.g>.01){ vec4 kx=inkAt(q+vec2(9,0)),ky=inkAt(q+vec2(0,9)); float body=smoothstep(.44,.52,k.r); float halo=smoothstep(.10,.5,k.r);
   col*=mix(vec3(1.),vec3(.42,.42,.52),halo); vec2 gn=vec2(k.r-kx.r,k.r-ky.r)*2.6; vec2 sw=(texture(uPaper,w/520.+vec2(uTime*.006,uTime*.004)).xy-.5)*1.1; vec3 N=normalize(vec3(gn+sw*.55,1.));
   vec3 le=normalize(vec3(de,120.)); float s=pow(max(dot(N,normalize(le+vec3(0,0,1))),0.),90.)*att*2.2; float s2=pow(max(dot(N,normalize(vec3(-.35,-.55,1.))),0.),70.)*.10; float rim=smoothstep(.75,.46,k.r)*body;
   vec3 ink=uInkCol*(1.+L*2.)+uEmberCol*s+vec3(.55,.65,.95)*s2*(.4+uAmbient)+uInkCol*rim*3.+L*.05*rim; col=mix(col,ink,body);
   float h=k.g; float front=h*(1.-h)*4.; vec3 fire=mix(vec3(1.,.16,.02),vec3(1.,.72,.25),h); float spark=smoothstep(.35,.8,d.b+h*.35); col+=fire*(h*h*.9*spark+front*.10)*uEmberCol.r; col*=1.-.35*smoothstep(.0,.35,h)*(1.-h); } }
 o=vec4(max(col,0.),1.); }`;

export const DOWN_FS = `${HEAD}in vec2 uv; out vec4 o; uniform sampler2D uSrc; uniform vec2 uPxl; uniform float uCut;
void main(){ vec3 c=texture(uSrc,uv+uPxl*vec2(-1,-1)).rgb+texture(uSrc,uv+uPxl*vec2(1,-1)).rgb+texture(uSrc,uv+uPxl*vec2(-1,1)).rgb+texture(uSrc,uv+uPxl).rgb; c*.25; c*=.25;
 if(uCut>0.){ float l=max(c.r,max(c.g,c.b)); c*=max(0.,l-uCut)/max(l,1e-4); c=min(c,vec3(12.)); } o=vec4(c,1); }`;
export const UP_FS = `${HEAD}in vec2 uv; out vec4 o; uniform sampler2D uSrc; uniform vec2 uPxl; uniform float uGain;
void main(){ vec3 c=(texture(uSrc,uv+uPxl*vec2(-1,-1)).rgb+texture(uSrc,uv+uPxl*vec2(1,-1)).rgb+texture(uSrc,uv+uPxl*vec2(-1,1)).rgb+texture(uSrc,uv+uPxl).rgb)*.25; o=vec4(c*uGain,1); }`;

export const FINAL_FS = `${HEAD}in vec2 uv; out vec4 o; ${HASH}
uniform sampler2D uHdr,uBloom; uniform vec2 uRes; uniform float uTime,uBloomK,uVig,uFade,uGrain,uSat; uniform vec4 uShock,uShock2; uniform vec3 uTint;
vec2 shock(vec2 p,vec4 s){ if(s.w<=0.) return vec2(0.); vec2 d=p-s.xy; float r=length(d),k=(r-s.z)/90.; return d/(r+1.)*exp(-k*k)*s.w; }
vec3 film(vec3 x){ x*=.92; return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){ vec2 p=uv*uRes; vec2 off=(shock(p,uShock)+shock(p,uShock2))/uRes; vec2 q=uv-off; vec3 c;
 if(dot(off,off)>1e-9){ c=vec3(texture(uHdr,q-off*.35).r,texture(uHdr,q).g,texture(uHdr,q+off*.35).b); } else c=texture(uHdr,q).rgb;
 c+=texture(uBloom,q).rgb*uBloomK; vec2 v=(uv-.5)*vec2(1.,.92); float vg=1.-dot(v,v)*uVig; c*=vg*vg; c*=uTint; c=film(c);
 float l=dot(c,vec3(.3,.55,.15)); c=mix(vec3(l),c,uSat); c=pow(c,vec3(1./2.2)); c+=(hash(p+fract(uTime)*311.)-.5)*uGrain; o=vec4(c*uFade,1.); }`;

// ── Page turn ───────────────────────────────────────────────────────────────
export const TURN_VS = `${HEAD}layout(location=0) in vec2 aUv; uniform float uT,uAspect,uFlip; out vec2 uv; out float th; out float vz;
void main(){ uv=aUv; vec2 p=vec2(aUv.x*uAspect,aUv.y); vec2 n=normalize(vec2(1.,-.30+.30*uT)); float R=.17; float c=mix(uAspect,-.30,uT);
 float d=dot(p,n)-c; float z=0.; th=0.; if(d>0.){ float a=d/R; if(a<3.14159){ p+=n*(sin(a)*R-d); z=R*(1.-cos(a)); th=a; } else { p+=n*(-(d-3.14159*R)-d); z=2.*R; th=3.14159; } }
 vz=z; vec2 q=vec2(p.x/uAspect,p.y)*2.-1.; q*=1.+z*.42; if(uFlip>.5) q.x=-q.x; gl_Position=vec4(q,.5-z*.4,1.); }`;
export const TURN_FS = `${HEAD}in vec2 uv; in float th; in float vz; out vec4 o; uniform sampler2D uPageTex,uPaper; uniform vec3 uBack; uniform float uFlip;
void main(){ vec2 u=uFlip>.5?vec2(1.-uv.x,uv.y):uv; vec3 f=texture(uPageTex,u).rgb; vec4 p=texture(uPaper,uv*vec2(3.2,1.8));
 if(th<1.5708){ float s=1.-.55*smoothstep(.0,1.57,th); s+=.22*exp(-pow((th-.55)/.22,2.)); o=vec4(f*s,1.); }
 else { float s=.50+.55*sin(th)+.10*(p.b-.5); vec3 b=uBack*(.82+.36*p.a); b=mix(b,f*uBack*1.4,.10); o=vec4(b*s,1.); } }`;
export const SHADE_FS = `${HEAD}in vec2 uv; out vec4 o; uniform float uT,uAspect,uFlip;
void main(){ vec2 u=uFlip>.5?vec2(1.-uv.x,uv.y):uv; vec2 p=vec2(u.x*uAspect,u.y); vec2 n=normalize(vec2(1.,-.30+.30*uT)); float c=mix(uAspect,-.30,uT); float d=dot(p,n)-c; float a=smoothstep(.75,.0,d)*smoothstep(-.2,.05,d)*.62*(1.-uT*.6); o=vec4(0,0,0,a); }`;
