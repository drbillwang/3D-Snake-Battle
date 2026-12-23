// Local WebGL 2 renderer. World Y is up. Yaw 0 looks down the negative Z axis.
(() => {
  'use strict';
  const TAU = Math.PI * 2;
  const { sin, cos, atan2, hypot, abs, min, max } = Math;
  const mix = (a, b, t) => a + (b - a) * t;
  const colors = new Map();
  function rgb(hex) {
    if (!colors.has(hex)) {
      const n = parseInt(hex.slice(1), 16);
      colors.set(hex, [(n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]);
    }
    return colors.get(hex);
  }
  const camera = `
    uniform vec3 cam, right, front, up;
    uniform vec2 lens;
    vec4 project(vec3 p) {
      vec3 v=p-cam;
      float depth=dot(v,front);
      return vec4(vec2(dot(v,right),dot(v,up))/lens,depth*1.0004-.12,depth);
    }
  `;
  const shellVertex = `#version 300 es
    precision highp float;
    layout(location=0) in vec3 pos;
    layout(location=1) in vec3 norm;
    layout(location=2) in vec4 placement;
    layout(location=3) in vec4 facing;
    layout(location=4) in vec4 tint;
    out vec3 normal, eye, local, paint;
    out float glow, isHead;
    ${camera}
    void main(){
      vec3 r=vec3(facing.y,0.,facing.x);
      vec3 f=vec3(facing.x,0.,-facing.y);
      mat3 rot=mat3(r,vec3(0,1,0),f);
      vec3 model=pos;
      if (facing.w>1.5) {
        model.y+=.11*sin((model.z-1.48)*3.6+facing.z*8.)*(model.z-1.48);
        model.z=1.46+(pos.z-1.46)*(.68+.29*sin(facing.z*2.85));
      }
      vec3 world=placement.xyz+rot*model*placement.w;
      normal=rot*norm;
      eye=cam-world;
      glow=facing.z;
      isHead=facing.w;
      paint=tint.rgb;
      local=pos;
      gl_Position=project(world);
    }
  `;
  const shellFragment = `#version 300 es
    precision highp float;
    in vec3 normal, eye, local, paint;
    in float glow, isHead;
    out vec4 frag;
    float edgeAA;
    float strip(float d, float w) {
      return 1.-smoothstep(w,w+edgeAA,abs(d));
    }
    void main() {
      edgeAA=clamp(.57*length(fwidth(local)),.007,.064);
      if(isHead>1.5) {
        frag=vec4(1.,.05+.27*smoothstep(1.66,2.49,local.z),.36+.19*smoothstep(1.7,2.51,local.z),1.);
        return;
      }
      vec3 n=normalize(normal), v=normalize(eye);
      vec3 l=normalize(vec3(-.55,.87,.19));
      vec3 r=reflect(-v,n);
      float light=max(0.,dot(n,l));
      float rim=pow(1.-clamp(dot(v,n),0.,1.),2.6);
      float s=max(0.,dot(r,l));
      float u=abs(atan(local.x,local.y+.00002));
      float x=abs(local.x), y=local.y, z=local.z;
      vec3 base=paint*paint*vec3(1.,.83,1.);
      vec3 bright=.76*paint+.36;
      vec3 metal=vec3(.018,.03,.105)+paint*.086;
      vec3 ink=base*(.18+.48*light+.19*n.y)+paint*.084;
      float rough=1.;
      ink*=.83+.17*cos(6.*u);
      vec3 emit=vec3(0.);
      if(isHead<.5) {
        // Overlapping shells, inset vents and electroluminescent trim.
        float edge=z-.12*max(0.,1.-u/.95)+.12*max(0.,1.-abs(u-1.26)*2.);
        float seam=smoothstep(.17,.21,-edge);
        ink=mix(ink,metal,seam);
        ink*=1.-.79*strip(edge+.16,.026);
        emit+=strip(edge+.39,.049)*bright*.77;
        emit+=strip(edge-.54,.035)*base*.78;
        float vent=u-.13*z;
        ink*=1.-.68*strip(vent-.82,.039);
        if(z>-.2 && z<.26) {
          ink=mix(ink,metal,strip(vent-1.29,.18));
          emit+=strip(vent-1.29,.042)*bright;
        }
        ink=mix(ink,metal*.8,smoothstep(1.79,1.85,u));
        emit+=strip(u-1.8,.031)*base;
        emit+=base*glow*(.4+seam*.46);
      } else {
        // A continuous dark wraparound visor, sloped eyes, brow and jaw.
        float a=clamp((z+.25)*.72,0.,1.);
        float brow=.48-.31*a+.1*sin(a*3.14);
        float panel=smoothstep(-.45,-.33,z)*(1.-smoothstep(brow-.03,brow+.02,y))
                      *smoothstep(-.31,-.26,y);
        ink=mix(ink,metal*.47,panel);
        rough-=panel*.33;
        float slit=(z-.81)/.60;
        float path=y-(.125-.122*slit+.021*slit*slit);
        float aperture=.17*pow(max(0.,1.-slit*slit),.84);
        if(abs(slit)<1. && x>.43) {
          float mask=1.-smoothstep(aperture,aperture+.02,abs(path));
          emit+=paint*.54*exp(-abs(path)*5.)*max(0.,1.-abs(slit));
          emit+=mask*(vec3(.7,.92,.96)+paint*.46);
        }
        float mouth=y+.35-.105*max(z,0.);
        if(z>.0) ink=mix(ink,metal*.35,strip(mouth,.034));
        if(z>.48) emit+=strip(mouth+.054,.013)*paint*.5;

        if(z<-.29) {
          ink=mix(ink,metal,strip(z+.695-.18*x,.105));
          emit+=strip(z+.72-.18*x,.032)*bright;
          emit+=strip(u-1.3,.042)*bright;
        }
        if(z>1.1) ink*=1.-.94*(1.-smoothstep(.8,1.,length(vec2((x-.284)*21.,(z-1.356)*13.))));
        if(y>.25) {
          float crest=x-.54+.14*z;
          ink*=1.-.74*strip(crest,.014)*smoothstep(.3,.6,y);
          emit+=strip(crest+.038,.012)*base*.36;
          if (z<.94 && z>.05) {
            float band=x-.774+.16*z;
            ink*=1.-.78*strip(band,.064)*smoothstep(.0,.16,.94-z);
            emit+=paint*strip(band,.016)*step(.30,fract(z*5.));
          }
          if(z<.1 && z>-.46) {
            float chev=z+.66*x;
            ink=mix(ink,metal,strip(chev+.034,.053));
            emit+=strip(chev+.16,.031)*bright;
          }

        }
      }
      vec3 spec=vec3(.66,.88,1.)*(pow(s,34.)*.56+pow(s,190.)*.82);
      spec+=vec3(.38,.21,.89)*pow(max(0.,dot(r,normalize(vec3(.92,.34,-.5)))),16.);
      spec+=vec3(.39,.68,1.)*pow(max(0.,1.-abs(r.y-.32)),18.)*.36;
      vec3 col=ink+spec*rough+rim*(bright*.66)+emit;
      col+=paint*.37*pow(max(0.,-n.y),4.);
      col=mix(col,vec3(.15,.105,.38),smoothstep(18.,109.,length(eye))*.88);
      frag=vec4(col,1.);
    }
  `;
  // A single quad stream draws lit orbs, sparks and pools of light on the floor.
  const spriteVertex = `#version 300 es
    precision highp float;
    layout(location=2) in vec4 placement;
    layout(location=3) in vec4 tint;
    layout(location=4) in vec4 settings;
    layout(location=0) in vec2 corner;
    out vec2 xy;
    out vec4 color;
    out float kind;
    ${camera}
    void main() {
      xy=corner;
      kind=settings.x;
      color=tint;
      vec3 offset=kind<1.5 ? vec3(xy.x,0.,xy.y) : right*xy.x+up*xy.y;
      if(kind>3.5) offset=vec3(xy.x,0.,xy.y);
      if(kind>4.5) {
        vec3 side=vec3(cos(settings.y),0.,sin(settings.y));
        vec3 along=vec3(side.z,0.,-side.x);
        offset=.12*side*xy.x+along*xy.y;
      }
      gl_Position=project(placement.xyz+offset*placement.w);
    }
  `;
  const spriteFragment = `#version 300 es
    precision highp float;
    in vec2 xy;
    in vec4 color;
    in float kind;
    out vec4 frag;
    void main() {
      float d=length(xy);
      if(d>1.) discard;
      vec3 hue=color.rgb*color.rgb;
      if(kind<.5){
        frag=vec4(.0,.002,.015,color.a*pow(1.-d*d,2.));
      } else if(kind<1.5) {
        frag=vec4(hue,color.a*(exp(-7.*d*d)*.69+.51*exp(-d*3.6)));
      } else if(kind<2.5) {
        float r=d*4.2;
        float a=(1.-smoothstep(.9,1.08,r));
        float rim=smoothstep(.72,1.,r);
        float highlight=exp(-dot(xy+vec2(.07,-.085),xy+vec2(.07,-.085))*330.);
        vec3 light=hue*(1.5+.43*xy.y);
        light+=vec3(.42,.52,.57)*rim+vec3(.86)*highlight;
        float sparkle=pow(max(0.,1.-min(abs(xy.x),abs(xy.y))*32.),3.);
        vec3 c=a*light+hue*(1.14*exp(-3.25*d)+.31*sparkle*(1.-d));
        frag=vec4(c,color.a*(1.-smoothstep(.48,1.,d)));
      } else if(kind<3.5) {
        frag=vec4(color.rgb,color.a*exp(-d*d*5.));
      } else if(kind<4.5) {
        float line=abs(d-.83);
        float ring=exp(-line*58.)+.28*exp(-line*12.);
        frag=vec4(color.rgb+.22,color.a*ring);
      } else {
        frag=vec4(color.rgb+.2,color.a*(1.-d*d)*exp(-abs(xy.x)*5.));
      }
    }
  `;
  const post = `#version 300 es
    precision highp float;
    uniform sampler2D scene;
    uniform float speed, time;
    uniform vec2 impulse;
    in vec2 uv;
    out vec4 frag;
    void main() {
      vec2 p=uv-.5;
      vec3 c=textureLod(scene,uv,0.).rgb;
      vec3 blur=textureLod(scene,uv,2.5).rgb*.32+textureLod(scene,uv,4.1).rgb*.45
        +textureLod(scene,uv,5.5).rgb*.23;
      c+=max(vec3(0.),blur-.24)*.32;
      float d=dot(p,p);
      if(speed>.0) {
        float angle=atan(p.y,p.x);
        float streak=pow(max(0.,sin(angle*140.+4.*cos(11.*angle))),28.);
        float pulse=max(0.,sin(length(p)*17.-time*26.+sin(angle*21.)*14.));
        c+=vec3(.07,.62,1.)*(speed+impulse.x)*smoothstep(.08,.37,d)*(.26+streak*pulse);
      }
      if (impulse.x>.01) {
        vec2 split=p*impulse.x*d*.032;
        c.r=mix(c.r,textureLod(scene,uv-split,0.).r,.6);
        c.b=mix(c.b,textureLod(scene,uv+split,0.).b,.6);
      }
      c+=vec3(1.,.62,.23)*impulse.y*smoothstep(.09,.46,d)*.46;
      c*=1.-.42*d;
      frag=vec4(c,1.);
    }
  `;

  // Loft a mesh through elliptical sections (longitudinal position, width,
  // height, vertical offset). Central differences keep the highlights smooth.
  function shells(profile, sides) {
    const vertices = [], indices = [];
    const position = (i, theta) => {
      const [z, w, h, offset = 0] = profile[i];
      return [w * sin(theta), h * cos(theta) + offset, z];
    };
    for (let i = 0; i < profile.length; i++) {
      for (let j = 0; j < sides; j++) {
        const t = TAU * j / sides;
        const a = position(max(0, i - 1), t), b = position(min(profile.length - 1, i + 1), t);
        const nx = profile[i][2] * sin(t), ny = profile[i][1] * cos(t);
        const nz = -(nx * (b[0] - a[0]) + ny * (b[1] - a[1])) / (b[2] - a[2]);
        const length = hypot(nx, ny, nz);
        vertices.push(...position(i, t), nx / length, ny / length, nz / length);
        if (i > 0) {
          const v = i * sides + j, w = i * sides + (j + 1) % sides;
          indices.push(v, w, v - sides, w, w - sides, v - sides);
        }
      }
    }
    return { vertices, indices };
  }
  const head = [
    [-1.18,.01,.01], [-1.05,.68,.62], [-.78,.96,.84], [-.54,1.09,.94],
    [-.27,1.17,1], [0,1.18,.99], [.32,1.14,.93], [.66,1.04,.84,-.025],
    [.96,.93,.717,-.07], [1.2,.83,.58,-.103], [1.41,.61,.457,-.115],
    [1.51,.37,.316,-.12], [1.555,.16,.16,-.12], [1.56,.006,.005,-.12]
  ];
  const segment = [
    [-.87,.01,.01], [-.76,.65,.63], [-.46,.89,.86], [-.29,.94,.92],
    [-.22,.945,.925], [-.13,1,.98], [.1,1.02,1], [.38,.96,.94],
    [.58,.86,.83], [.76,.66,.62], [.89,.01,.01]
  ];
  const billboard = { vertices: [], indices: [] };

  class Batch {
    constructor(gl, shape) {
      this.gl = gl;
      this.vao = gl.createVertexArray();
      gl.bindVertexArray(this.vao);
      this.count = shape.indices.length;
      if (this.count) {
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(shape.vertices), gl.STATIC_DRAW);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(shape.indices), gl.STATIC_DRAW);
        for (let i = 0; i < 2; i++) {
          gl.enableVertexAttribArray(i);
          gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, i * 12);
        }
      } else {
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      }
      this.buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      for (let i = 0; i < 3; i++) {
        gl.enableVertexAttribArray(i + 2);
        gl.vertexAttribPointer(i + 2, 4, gl.FLOAT, false, 48, i * 16);
        gl.vertexAttribDivisor(i + 2, 1);
      }
      this.data = new Float32Array(12 * 512);
      this.n = 0;
      gl.bindVertexArray(null);
    }

    add(x, y, z, size, a, b, c, d, u, v = 0, w = 0) {
      if (this.n >= this.data.length) {
        const expanded = new Float32Array(this.data.length * 2);
        expanded.set(this.data);
        this.data = expanded;
      }
      const i = this.n, values = this.data;
      values[i] = x; values[i+1] = y; values[i+2] = z; values[i+3] = size;
      values[i+4] = a; values[i+5] = b; values[i+6] = c; values[i+7] = d;
      values[i+8] = u; values[i+9] = v; values[i+10] = w;
      this.n += 12;
    }

    draw() {
      if (!this.n) return;
      const gl = this.gl;
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0, this.n), gl.DYNAMIC_DRAW);
      if (this.count) {
        gl.drawElementsInstanced(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0, this.n / 12);
      } else {
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.n / 12);
      }
      gl.bindVertexArray(null);
      this.n = 0;
    }
  }

  class SpaceRenderer {
    constructor(canvas) {
      const gl = this.gl = canvas.getContext('webgl2', { alpha:false, antialias:false, depth:false });
      if (!gl) throw new Error('无法创建 WebGL 2 画布');
      this.canvas = canvas;
      this.bg = this.program(SpaceSky.vertex, SpaceSky.arena);
      this.armor = this.program(shellVertex, shellFragment);
      this.sprite = this.program(spriteVertex, spriteFragment);
      this.effect = this.program(SpaceSky.vertex, post);
      this.heads = new Batch(gl, shells(head, 52));
      this.tongue = new Batch(gl, {
        vertices:[[-.063,1.42],[.063,1.42],[-.077,2.03],[.077,2.03],[0,2.10],
          [-.18,2.52],[.18,2.52]].flatMap(([x,z])=>[x,-.215-.12*(z-1.42),z,0,1,0]),
        indices:[0,1,2, 2,1,3, 2,3,4, 2,4,5, 3,4,6]
      });
      this.parts = new Batch(gl, shells(segment, 28));
      this.farParts = new Batch(gl, shells(segment.filter((_, i) => i % 2 === 0), 12));
      this.shadows = new Batch(gl, billboard);
      this.pools = new Batch(gl, billboard);
      this.lights = new Batch(gl, billboard);
      const skyWidth = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE));
      this.sky = this.target(skyWidth, Math.round(skyWidth / 6), true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sky.frame);
      gl.viewport(0, 0, this.sky.w, this.sky.h);
      const skyProgram = this.program(SpaceSky.vertex, SpaceSky.panorama);
      gl.useProgram(skyProgram.id);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.deleteProgram(skyProgram.id);
      this.particles = [];
      this.reset();
    }

    program(vertex, fragment) {
      const gl = this.gl;
      const id = gl.createProgram();
      for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, code);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
        gl.attachShader(id, shader);
        gl.deleteShader(shader);
      }
      gl.linkProgram(id);
      if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(id));
      const locations = {};
      for (const name of ['cam','right','front','up','lens','time','speed','radius','impulse']) {
        locations[name] = gl.getUniformLocation(id, name);
      }
      return { id, ...locations };
    }

    target(w, h, panorama = false) {
      const gl = this.gl;
      const frame = gl.createFramebuffer(), tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, panorama ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      let depth;
      if (!panorama) {
        depth = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      }
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        throw new Error('无法创建渲染缓冲区');
      }
      return { frame, tex, depth, w, h };
    }

    resize() {
      const gl = this.gl, c = this.canvas;
      const scale = min(globalThis.devicePixelRatio || 1, 2, Math.sqrt(2880000 / max(1, c.clientWidth * c.clientHeight)));
      const w = max(1, Math.round(c.clientWidth * scale)), h = max(1, Math.round(c.clientHeight * scale));
      if (this.scene && this.scene.w === w && this.scene.h === h) return;
      if (this.scene) {
        gl.deleteTexture(this.scene.tex);
        gl.deleteFramebuffer(this.scene.frame);
        gl.deleteRenderbuffer(this.scene.depth);
      }
      c.width = w;
      c.height = h;
      this.scene = this.target(w, h);
    }

    reset(heading = 0) {
      this.yaw = heading;
      this.boost = 0;
      this.kick = this.reward = 0;
      this.bank = 0;
      this.particles.length = 0;
    }

    camera(x, y, z, yaw, pitch, lens, roll) {
      this.cx = x; this.cy = y; this.cz = z;
      const s = sin(yaw), c = cos(yaw), u = sin(pitch), v = cos(pitch);
      const a = cos(roll), b = sin(roll);
      this.front = [s*v, -u, -c*v];
      this.right = [c*a + s*u*b, v*b, s*a - c*u*b];
      this.up = [s*u*a - c*b, v*a, -c*u*a - s*b];
      this.ly = lens;
      this.lx = lens * this.scene.w / this.scene.h;
    }

    use(p) {
      const gl = this.gl;
      gl.useProgram(p.id);
      gl.uniform3f(p.cam, this.cx, this.cy, this.cz);
      gl.uniform3f(p.front, ...this.front);
      gl.uniform3f(p.up, ...this.up);
      gl.uniform3f(p.right, ...this.right);
      gl.uniform2f(p.lens, this.lx, this.ly);
    }

    project(x, y, z) {
      x -= this.cx; y -= this.cy; z -= this.cz;
      const along = v => v[0]*x + v[1]*y + v[2]*z;
      const d = along(this.front);
      if (d <= 0) return null;
      return { x: .5 + along(this.right) / (2 * d * this.lx),
               y: .5 - along(this.up) / (2 * d * this.ly), d };
    }

    orb(x, y, z, r, color) {
      const d = hypot(x - this.cx, z - this.cz);
      if (d > 103) return;
      const [a,b,c] = rgb(color);
      const fade = min(1, (103 - d) / 64);
      this.lights.add(x,y,z,max(r*4.2,d*.021),a,b,c,fade,2);
      this.pools.add(x,.012,z,r*4.4,a,b,c,.47*fade,1);
    }

    shell(x, y, z, h, radius, color, boost, isHead) {
      const dx = x - this.cx, dz = z - this.cz;
      const depth = dx*this.front[0] + (y-this.cy)*this.front[1] + dz*this.front[2];
      if (depth < -2 || depth > 122 || abs(dx*this.right[0]+dz*this.right[2]) > depth*this.lx+3) return;
      const batch = isHead ? this.heads : depth > 24 ? this.farParts : this.parts;
      const [a,b,c] = color;
      batch.add(x,y,z,radius,sin(h),cos(h),boost,isHead ? 1 : 0,a,b,c);
      this.shadows.add(x,.01,z,radius*2.2,0,0,0,.96,0);
      this.pools.add(x,.012,z,radius*2.67,a,b,c,.21+boost*.36,1);
      if (isHead || boost > .05) this.lights.add(x,y,z,radius*2.5,a,b,c,.18+boost*.19,3);
    }

    // A small separate scene lets the chosen livery be seen from the front.
    preview(t, color) {
      const aspect = this.scene.w / this.scene.h;
      const compact = aspect < 1.1;
      const lens = compact ? .69 : .52;
      this.camera(0, 2.74, 0, 0, compact ? .23 : .107, lens, 0);
      const col = rgb(color);
      const sway = sin(t*.85)*.042;
      const offset = compact ? -1.2 : (aspect-1.6)*.98;
      let x = 1.55 + offset, z = -4.88;
      for (let i = 0; i < 41; i++) {
        let a = -2.19 + min(i, 2)*.035 - max(0, min(i-2, 9))*.279;
        if (i > 10) a += min(i-10,10)*.318;
        if (i > 24) a -= min(i-24,10)*.25;
        a += sway*cos(i*.31);
        if(i === 0) a=-2.57+sway;
        if (i) {
          x -= sin(a) * .878;
          z += cos(a) * .878;
        }
        const y = .87 + .38*Math.exp(-i*.32) + .047*sin(t*1.7-i*.53);
        if (!i) this.tongue.add(x,y,z,.786,sin(a),cos(a),t,2,1,1,1);
        this.shell(x, y, z, a, (i ? .67 : .786) * min(1,(42-i)/5), col, 0, !i);
      }
      const food = [
        [-.095,.68,-4.4,.158,'#ff3199'], [3.00,.72,-4.37,.145,'#ffbd2a'],
        [4.80,1.12,-6.15,.156,'#b051ff'],

         [1.13,.71,-13,.128,'#69ff81'],
        [3.5,.67,-16,.146,'#ff4184'], [-2.2,.6,-5.2,.13,'#c05dff']
      ];
      for (const [fx,fy,fz,fr,fc] of food) this.orb(fx+offset,fy+.063*sin(t*1.4+fx*2),fz,fr,fc);
      const hues = ['#ff2894','#a860ff','#ffc122','#27e6fb','#52ff96'];
      for (let i=0; i<94; i++) {
        if (i < 18 || sin(i*127.74) < -.19) continue;
        const d = 12 + i*.49;
        this.orb(sin(i*127.74)*d,.52+.13*cos(t+i),-d,.14,hues[i%5]);
      }
    }

    burst(event, body) {
      const { type, x, z } = event;
      const color = rgb(type === 'kill' || type === 'chain' ? '#ffca44' : event.color);
      if (type === 'graze' || type === 'chain' || type === 'kill') {
        this.reward = type === 'kill' ? 1 : .56;
      }
      if (!this.reducedMotion && type !== 'eat') {
        this.particles.push({ x, z, color, age:0, life:.43, ring:true });
      }
      const count = body ? min(156, 40+body.length*3) : type === 'eat' ? 11 : 32;
      for (let i=0; i<count; i++) {
        const speed = 1+Math.random()*(body ? 8 : 5), angle = Math.random()*TAU;
        const origin = body ? body[Math.floor(i*body.length/count)] : event;
        this.particles.push({ x:origin.x, z:origin.z, color, age:0,
          vx:sin(angle)*speed, vz:cos(angle)*speed, vy:Math.random()*6,
          life:.27+Math.random()*(body ? .76 : .27) });
      }
    }

    chase(world, dt) {
      const p = world.player;
      // Yaw follows the head with short, frame-rate independent damping.
      const damp = 1-Math.exp(-dt*13);
      this.yaw = mix(this.yaw, p.heading, damp);
      this.boost = mix(this.boost, +p.boosting, 1-Math.exp(-dt*8));
      this.kick = mix(this.kick, +p.dashing, 1-Math.exp(-dt*(p.dashing ? 24 : 9)));
      this.reward = max(0, this.reward-dt*2.7);
      const thrust = this.reducedMotion ? 0 : this.kick;
      const bank = this.reducedMotion ? 0 : p.steer*(.043+.031*this.boost);
      this.bank = mix(this.bank, bank, 1-Math.exp(-dt*7));
      // Pull back briefly to show the trail of orbs at the crash site.
      const reveal = p.alive || this.reducedMotion ? 0 :
        1 - max(0,(p.respawnAt-world.time)/SpaceGame.RESPAWN_TIME) ** 3;
      const distance = 10.65 + this.boost*.94 + reveal*7;
      this.camera(p.x-sin(this.yaw)*distance, 6.9+this.boost*.35+reveal*6, p.z+cos(this.yaw)*distance,
        this.yaw, .312+reveal*.36, .673+this.boost*.054+thrust*.086, this.bank);
      for (const food of world.foods) {
        this.orb(food.x,.66+.091*sin(world.time*2.65+food.x+food.z),food.z,food.fromPlayer ? .3 : .244,food.color);
      }
      for (const s of world.snakes) {
        if (!s.alive) continue;
        const color = rgb(s.color);
        const size = s.radius;
        for (let i=0; i<s.body.length; i++) {
          const part = s.body[i], prev = s.body[i-1], next = s.body[i+1] || part;
          const angle = i ? atan2(prev.x-next.x, next.z-prev.z) : s.heading;
          const y=.697+.026*sin(world.time*5-i*.34);
          const glow = s === p ? this.boost*.61+thrust*.22 : s.boosting ? .69 : 0;
          this.shell(part.x, y, part.z, angle, size * (i ? 1 : 1.11) * min(1,(s.body.length-i+1)/4),
            color, glow, i===0);
          // Two slim wakes follow the actual turn arc, including when crossing the camera.
          if (s === p && i < 14 && glow > .04) {
            const intensity = glow * (.88+.25*sin(i*1.38-world.time*28));
            for (const side of [-.88,.88]) {
              this.lights.add(part.x+side*cos(angle),y-.17,part.z+side*sin(angle),
                1.09,...color,intensity,5,angle);
            }
          }
        }
      }
      for (let i=this.particles.length-1; i>=0; i--) {
        const fx=this.particles[i], t=fx.age+=dt;
        if (t>fx.life) { this.particles.splice(i,1); continue; }
        const fade=1-t/fx.life;
        if (fx.ring) {
          this.lights.add(fx.x,.08,fx.z,1+5*(1-fade*fade),...fx.color,fade,4);
          continue;
        }
        this.lights.add(fx.x+t*fx.vx, max(.07,.7+t*fx.vy-5*t*t),fx.z+t*fx.vz,
          .245*fade+.063, ...fx.color, fade*1.6, 3);
      }
    }

    draw(world, dt, time, previewColor = null) {
      this.resize();
      if (previewColor) this.preview(time, previewColor);
      else this.chase(world, dt);
      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.frame);
      gl.viewport(0,0,this.scene.w,this.scene.h);
      gl.depthMask(true);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);
      gl.bindTexture(gl.TEXTURE_2D, this.sky.tex);
      this.use(this.bg);
      gl.uniform1f(this.bg.radius, world ? world.radius : 100);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.BLEND);
      this.use(this.sprite);
      gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      this.shadows.draw();
      gl.blendFunc(gl.SRC_ALPHA,gl.ONE);
      this.pools.draw();
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      this.use(this.armor);
      this.heads.draw();
      this.tongue.draw();
      this.parts.draw();
      this.farParts.draw();
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      this.use(this.sprite);
      this.lights.draw();
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.bindTexture(gl.TEXTURE_2D,this.scene.tex);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.useProgram(this.effect.id);
      gl.uniform1f(this.effect.time,time);
      const motion = !previewColor && !this.reducedMotion;
      gl.uniform1f(this.effect.speed,motion ? this.boost : 0);
      gl.uniform2f(this.effect.impulse,motion ? this.kick : 0,motion ? this.reward : 0);
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
  }
  globalThis.SpaceRenderer = SpaceRenderer;
})();
