// The panorama is baked once on the GPU, then sampled by direction as the camera turns.
globalThis.SpaceSky = {
  vertex: `#version 300 es
  precision highp float;
  out vec2 uv;
  void main() {
    vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    uv = p;
    gl_Position = vec4(p*2.-1., 1., 1.);
  }`,
  panorama: `#version 300 es
  precision highp float;
  in vec2 uv;
  out vec4 frag;
  const float PI = 3.141592654;

  float hash(vec2 p) {
    vec3 q = fract(p.xyx*vec3(.1031,.1030,.0973));
    q += dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  float noise(vec2 p) {
    vec2 f=fract(p);
    vec2 i=floor(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)),f.x),
               mix(hash(i+vec2(0,1)),hash(i+1.),f.x), f.y);
  }
  float fbm(vec2 p) {
    float f=0., a=.52;
    for(int i=0;i<6;i++) {
      f += a*noise(p);
      p = mat2(1.62,1.25,-1.25,1.62)*p + 27.9;
      a *= .495;
    }
    return f;
  }
  vec3 stars(vec2 uv, float n, float rate, float size) {
    vec2 cell=uv*vec2(n,n*.1666667);
    vec2 id=floor(cell);
    float s=hash(id+56.11);
    if (s>rate) return vec3(0.);
    vec2 d=abs(fract(cell)-.12-.76*vec2(hash(id),hash(id+7.)));
    d*=4096./n;
    float v=1.-s/rate;
    float lum=exp(-dot(d,d)/(size*(.24+.9*v*v))) + .17*exp(-length(d)/1.9);
    if(size>1.5 && v>.4) {
      lum+=.55*exp(-min(d.x,d.y)*2.-length(d)*.35);
      lum+=.13*exp(-length(d)*.11);
    }
    return lum*mix(vec3(.25,.54,1.),vec3(1.,.72,.89),hash(id-1.8))*(.42+v*1.25);
  }
  // A tilted equatorial plane intersects the view ray on either side of the planet.
  vec3 planet(vec3 bg, vec3 ray, float az, float el, float radius, float tilt, bool ringed) {
    vec3 axis=vec3(sin(az)*cos(el),sin(el),-cos(az)*cos(el));
    vec3 side=vec3(cos(az),0,sin(az));
    vec3 up=cross(side,axis);
    vec2 p=vec2(dot(side,ray),dot(up,ray))/radius;
    p=mat2(cos(tilt),-sin(tilt),sin(tilt),cos(tilt))*p;
    float r=length(p);
    if (dot(ray,axis)<0. || r>3.25) return bg;
    vec3 light=normalize(vec3(-.88,.54,-.35));
    float lit=clamp(dot(vec3(p,0),light)*.48+.55,.0,1.);
    float d=abs(1.-r);
    vec3 halo=ringed?vec3(.18,.49,1.):vec3(.76,.31,.84);
    bg+=halo*(.23*exp(-d*3.)+.6*exp(-d*32.))*(.2+.9*lit);
    float rr=length(vec2(p.x,p.y*5.2));
    if (r<1.) {
      vec3 normal=vec3(p,sqrt(1.-r*r));
      float l=dot(normal,light);
      float m=fbm(normal.xy*4.+normal.z*2.);
      float band=p.y+.19*normal.z+.043*m;
      float t=fbm(vec2(p.x*2.,band*26.))*.55+.45*noise(vec2(14.,band*145.));
      if(!ringed) t=fbm(normal.xy*7.+normal.z*2.5);
      float ocean=.36+.7*t+.4*m;
      vec3 night=vec3(.037,.045,.155)+vec3(.093,.045,.2)*ocean*ocean;
      vec3 day=mix(vec3(.18,.13,.65),vec3(.28,.78,1.),smoothstep(-.03,.9,l));
      vec3 face=mix(night,day*ocean,smoothstep(-.17,.57,l));
      face+=vec3(.3,.08,.3)*(.5+.5*t)*pow(max(0.,-p.y),3.);
      face+=vec3(.32,.19,.51)*pow(r,9.)*(.4+lit);
      face+=halo*(1.+lit)*pow(r,35.);
      face+=vec3(.49,.68,1.)*pow(r,110.)*(.35+lit);
      if (ringed && p.y<0. && abs(band+.15)<.035) face*=.84;
      bg=mix(bg,face,smoothstep(0.,.012,1.-r));
    }
    if(ringed && (r>=1. || p.y<0.)) {
      float density=pow(noise(vec2(rr*94.,137.)),2.);
      float track=smoothstep(1.24,1.57,rr)*(1.-smoothstep(1.7,2.09,rr));
      float gap=smoothstep(0.,.035,abs(rr-1.755));
      float a=(.42+.48*density)*gap*track;
      a+=.76*exp(-420.*abs(rr-1.655))+.8*exp(-190.*abs(rr-1.48));
      a+=.8*exp(-155.*abs(rr-1.95))+.6*exp(-130.*abs(rr-2.17));
      vec3 color=mix(vec3(.16,.5,1.),vec3(.96,.51,1.),smoothstep(-1.6,.8,p.x));
      float shade=smoothstep(-.05,.2,p.y)*smoothstep(.55,1.55,p.x);
      bg+=((color+.25)*a+color*.22*exp(-abs(rr-1.7)*3.3))*(1.-.78*shade);
    }
    return bg;
  }
  // Distant city lights on the far side of the arena.
  vec3 skyline(vec3 color, vec2 p, float n, float scale, float phase) {
    vec2 q=vec2(p.x*n+phase,p.y);
    vec2 id=vec2(floor(q.x),phase);
    float rnd=hash(id);
    float x=fract(q.x)-.5;
    float y=q.y/scale;
    float width=.22+hash(id-7.)*.26;
    float height=.16+pow(rnd,4.)*.8+pow(rnd,15.)*.8;
    float edge=width-abs(x);
    float dy=height-y;
    vec3 neon=mix(vec3(.04,.53,1.),vec3(1.,.085,.63),step(.65,hash(id+3.)));
    float antenna=height*1.34;
    if (rnd>.85 && y<antenna && abs(x)<.032) color=neon*.66;
    if (dy>0. && edge>0. && (abs(x)<width*.55 || dy>.034+.14*rnd)) {
      color=vec3(.043,.033,.12) + vec3(.11,.045,.13)*y;
      if(edge<.055 && x<0.) color+=neon*.5;
      if (dy<.036 || (abs(x-.10)<.043 && rnd>.5 && dy<height*.72)) color+=neon*.93;
      if (abs(x)<.24 && fract(dy*17.)<.49 && hash(id+floor(dy*17.))>.62) color+=neon*.57;
    }
    if(rnd>.85) color+=neon*1.5*exp(-length(vec2(x*.3,antenna-y))*22.);
    return color;
  }
  void main() {
    float yaw=(uv.x-.5)*2.*PI;
    float el=uv.y*PI/3.-.24;
    vec3 dir=vec3(sin(yaw)*cos(el),sin(el),-cos(yaw)*cos(el));
    vec2 q=vec2(yaw,el);
    vec2 p=vec2(sin(yaw)*2.7,el*4.5+cos(yaw)*2.);
    float warp=fbm(p*1.24);
    float cloud=fbm(p*2.4+warp*3.);
    float dust=fbm(p*5.1+vec2(warp,cloud)*3.8);
    float vein=abs(el-.25-.14*sin(4.*yaw+1.)+.28*(warp-.5)+.3*(cloud-.5));
    float gas=exp(-vein*6.7)*smoothstep(.14,.86,cloud+.26*dust);
    vec3 col=vec3(.009,.014,.064)+vec3(.026,.034,.112)*warp;
    vec3 hue=mix(vec3(.02,.20,.88),vec3(.73,.07,.72),smoothstep(.31,.72,warp));
    col+=hue*(gas*gas*.73+.15*cloud*cloud);
    col+=vec3(.48,.24,.56)*gas*pow(dust,3.)*2.25;
    col+=stars(uv,640.,.115,.61)+stars(uv,240.,.176,1.12)+stars(uv,90.,.143,2.25);
    col=planet(col,dir,.383,.183,.126,.285,true);
    col=planet(col,dir,-.985,.159,.081,-.4,false);
    col=planet(col,dir,2.57,.225,.185,-.26,true);
    col=planet(col,dir,-2.36,.137,.041,-.6,false);
    float nearHorizon=exp(-abs(el)*11.);
    vec3 fog=mix(vec3(.15,.16,.86),vec3(.79,.075,.54),.5+.5*sin(6.*yaw-1.));
    col+=nearHorizon*(fog+.26*vec3(.025,.28,.7));
    if (el<.2) {
      col=skyline(col,vec2(uv.x,el),315.,.061,6.)+.37*nearHorizon*fog;
      col=skyline(col,vec2(uv.x,el),212.,.053,14.);
      col+=vec3(.35,.12,.8)*exp(-abs(el)*45.);
    }
    frag=vec4(col,1.);
  }`,
  arena: `#version 300 es
  precision highp float;
  in vec2 uv;
  out vec4 frag;
  uniform sampler2D space;
  uniform vec3 cam, front, up, right;
  uniform vec2 lens;
  uniform float radius;
  const float PI=3.141592654;
  vec2 skyUV(float a, float h) {
    return vec2(a/(PI*2.)+.5,(h+.24)*3./PI);
  }
  vec2 grid(vec2 p) {
    vec2 width=max(fwidth(p),vec2(.0001));
    vec2 dist=abs(fract(p+.5)-.5);
    return (1.-smoothstep(vec2(.0),width*1.12+.002,dist))*(1.-smoothstep(.075,.52,width));
  }
  void main() {
    vec3 ray=normalize(front+((uv.x-.5)*right*lens.x+(uv.y-.5)*up*lens.y)*2.);
    float az=atan(ray.x,-ray.z);
    float t=cam.y/max(-ray.y,.0001);
    vec2 p=cam.xz+ray.xz*t;
    vec2 line=grid(p/3.);
    vec2 major=grid(p/15.);
    float dist=length(p);
    float b=dot(cam.xz,ray.xz);
    float a=max(.00001,dot(ray.xz,ray.xz));
    float delta=b*b-a*(dot(cam.xz,cam.xz)-radius*radius);
    float hit=(-b+sqrt(max(delta,0.)))/a;
    float y=cam.y+hit*ray.y;
    vec3 color;
    if (ray.y>=0. || dist>radius) {
      color=textureLod(space,skyUV(az,asin(ray.y)),.25).rgb;
      if (ray.y<0.) color=mix(color,vec3(.015,.018,.078),smoothstep(.0,.087,-ray.y));
    } else {
      vec3 refl=textureLod(space,skyUV(az,-.65*ray.y),4.).rgb;
      float flicker=.5+.5*sin(az*5.);
      vec3 gridColor=mix(vec3(.035,.35,.85),vec3(.31,.105,.85),flicker);
      color=vec3(.012,.027,.083)+.16*refl+.025*flicker*vec3(.45,.0,.81);
      color+=gridColor*(.45*max(line.x,line.y)+.36*max(major.x,major.y));
      color+=vec3(.12,.39,.48)*min(line.x,line.y);
      vec2 cell=abs(fract(p/3.+.5)-.5);
      color+=.05*gridColor*exp(-min(cell.x,cell.y)*12.);
      color+=vec3(.72,.01,.075)*exp(-abs(radius-dist)*.62);
      float fade=smoothstep(16.,130.,t);
      color=mix(color,vec3(.083,.053,.23)+.14*vec3(.23,.17,.56)*flicker,.85*fade);
    }
    if (delta>0. && hit>0. && y>-.8 && y<5.) {
      vec2 border=cam.xz+ray.xz*hit;
      float s=atan(border.x,border.y)*radius;
      float stripe=step(.5,fract((s-abs(y-1.))*.58));
      float core=exp(-abs(y-1.9)*18.)+.62*exp(-abs(y-.08)*12.);
      float post=1.-smoothstep(0.,.18,abs(fract(s*.10+.5)-.5)*10.);
      float strength=1.-smoothstep(10.,100.,hit);
      vec3 edge=mix(vec3(.13,.36,.98),vec3(1.,.042,.19),strength);
      float bars=exp(-abs(y-1.9)*2.3)*.68+exp(-abs(y-.08)*2.)*.6+core;
      if (y>.0 && y<1.91) bars+=.17+.22*stripe*strength;
      if (y>.0 && y<3.) bars+=post;
      color+=edge*bars*(.55+.62*strength);
    }
    frag=vec4(color,1.);
  }`
};
