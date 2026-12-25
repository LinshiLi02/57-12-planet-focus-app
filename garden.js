import { crystal, hairs } from "./crystal.js";
import { addResident, enableTaps, loadResident } from "./residents.js";
import * as T from "three";
import { OrbitControls } from "three/addons/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// Planet name, Blender mesh, terrain, petals, contrasting blooms, pollen.
export const themes = [
  ["Daisy Meadow", "daisy", "#86c99b", "#fff6df", "#f6bba8", "#e5a324"],
  ["Lotus Lagoon", "lotus", "#efce72", "#f6a7b6", "#fff4e3", "#f9b63a"],
  ["Poppy Sunset", "poppy", "#abd477", "#89cae8", "#ffedd1", "#eca532"],
  ["Cosmos Valley", "cosmos", "#cfd995", "#f7afbb", "#fff6ea", "#f9b22f"],
  ["Lily Moon", "lily", "#f0bd60", "#fff4d4", "#ffb9c3", "#b55b28"],
  ["Marigold Hill", "marigold", "#d6dc82", "#ffad65", "#ffdf88", "#d88826"],
  ["Sakura Dream", "sakura", "#95bc8c", "#ffe5e2", "#ec9bab", "#ffc051"],
  ["Aster Mist", "aster", "#ebda76", "#cebaff", "#fff9fb", "#efa235"],
  ["Buttercup Bay", "buttercup", "#a9ce96", "#ffda60", "#fff7be", "#fca12b"],
  ["Camellia Snow", "camellia", "#b5d378", "#f0929b", "#fff5ea", "#ffcc57"]
].map(([name,id,land,petal,accent,center]) => ({name,id,land,petal,accent,center}));

export function themeFor(monday) {
  const week = (Date.parse(monday) - Date.UTC(2026, 6, 6)) / 604800000;
  return themes[((week % themes.length) + themes.length) % themes.length];
}

const loader = new GLTFLoader();
const models = new Map();
function model(theme) {
  if (!models.has(theme.id)) {
    models.set(theme.id, loader.loadAsync("assets/botanical/" + theme.id + ".glb").then(({scene}) => {
      const geometry = {};
      for (const name of ["Bloom", "Filaments", "Pollen"]) {
        geometry[name] = scene.getObjectByName(name).geometry;
      }
      return geometry;
    }).catch(error => { models.delete(theme.id); throw error; }));
  }
  return models.get(theme.id);
}

const up = new T.Vector3(0,1,0);
const sphere = new T.SphereGeometry(1, 12, 8);
const fiberLayers = 7;

// A tile of slightly crimped wool strands. Mipmaps blend them into soft
// felt on distant flowers without adding extra geometry to the bouquet.
function feltTexture() {
  const canvas = document.createElement("canvas");
  const size = 512;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#808080";
  ctx.fillRect(0,0,size,size);
  let seed = 471;
  function random() {
    seed = (Math.imul(1664525,seed)+1013904223) >>> 0;
    return seed/4294967296;
  }
  for (let i=0;i<16000;i++) {
    const x = random()*size, y = random()*size;
    const len = 12+random()*54, bend = (random()-.5)*18;
    const tilt = (random()-.5)*14, width = i<2000 ? 5 : .65+random();
    ctx.lineWidth = width;
    ctx.strokeStyle = random()<.5 ? "#ffffff" : "#000000";
    ctx.globalAlpha = width>2 ? .16 : .24;
    // Wrap fibers crossing the tile boundaries.
    const dx = x<16 ? size : x>size-16 ? -size : 0;
    for (const u of dx ? [x,x+dx] : [x]) {
      for (const v of y+len>size ? [y,y-size] : [y]) {
        ctx.beginPath();
        ctx.moveTo(u,v);
        ctx.bezierCurveTo(u+bend,v+len*.32,u+tilt-bend,v+len*.7,u+tilt,v+len);
        ctx.stroke();
      }
    }
  }
  const texture = new T.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  return texture;
}
const wool = feltTexture();

// The tiny stamens have no UVs. Sample the wool in local coordinates
// so the fine grain stays attached when the flower turns.
const stamens = new T.ShaderMaterial({
  side:T.DoubleSide,
  uniforms:{wool:{value:wool}},
  vertexShader:`
    varying vec3 tint, n, local;
    void main(){
      tint = instanceColor;
      local = position;
      n = normalMatrix * mat3(instanceMatrix) * normal;
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.);
    }
  `,
  fragmentShader:`
    varying vec3 tint, n, local;
    uniform sampler2D wool;
    void main(){
      vec3 normal = normalize(n) * (gl_FrontFacing ? 1. : -1.);
      float key = dot(normal,normalize(vec3(-.45,.75,.7)));
      float rim = pow(1.-abs(normal.z),2.);
      vec2 p = local.xy + local.z*vec2(.65,-.52);
      float nap = texture2D(wool,p*vec2(2.8,1.1)).r-.5;
      vec3 light = tint*(.64+.44*key+.48*nap)+vec3(.13,.085,.045)*rim;
      gl_FragColor = vec4(light,1.);
      #include <colorspace_fragment>
    }
  `
});

// The original Blender petals are sheets. Keep the middle layer intact
// and comb a short, sparse nap over both faces of each petal.
const petals = new T.ShaderMaterial({
  side:T.DoubleSide,
  defines:{LAYERS:fiberLayers},
  uniforms:{field:{value:hairs}, wool:{value:wool}, breeze:{value:0}, fillLight:{value:0}},
  vertexShader:`
    uniform float breeze;
    varying vec3 tint, n, local;
    varying float layer;
    varying vec2 napUV;
    void main(){
      float height = float(gl_InstanceID % LAYERS - LAYERS/2) / float(LAYERS/2);
      layer = abs(height);
      tint = instanceColor;
      local = position;
      napUV = uv;
      mat3 basis = mat3(instanceMatrix);
      vec3 p = position, bentNormal = normal;
      if (breeze > 0.) {
        // Two-joint petal rig: the root stays put, the tip follows a beat later.
        // All felt layers share the same bend and the same planet-space gust.
        vec3 anchor = instanceMatrix[3].xyz;
        float wave = breeze * 1.48 - dot(anchor, vec3(2.7,.8,1.3));
        vec3 wind = vec3(.96,.24,.18);
        vec3 localWind = wind * basis / length(basis[0]);
        float tip = 1. - uv.y;
        float sway = .071*sin(wave) + .029*sin(wave*1.63 + anchor.y);
        float flutter = .045*sin(wave*1.32 - .8 + dot(position.xz,vec2(1.7,1.1)));
        vec3 axis = cross(vec3(0.,1.,0.),localWind) * sway * smoothstep(.08,.8,tip);
        axis += cross(vec3(0.,1.,0.),position) * flutter * smoothstep(.46,1.,tip);
        // Small-angle rotations keep the nap aligned with the moving surface.
        p += cross(axis,p);
        bentNormal = normalize(normal + cross(axis,normal));
      }
      p += bentNormal * height * .014;
      n = normalMatrix * basis * (bentNormal / vec3(dot(basis[0],basis[0]),
        dot(basis[1],basis[1]),dot(basis[2],basis[2])));
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p,1.);
    }
  `,
  fragmentShader:`
    varying vec3 tint, n, local;
    varying float layer;
    varying vec2 napUV;
    uniform sampler2D field, wool;
    uniform float fillLight;
    void main(){
      vec2 comb = napUV;
      comb.x += .009*sin(18.85*comb.x+comb.y*7.) + .007*sin(comb.y*12.);
      comb += local.xz*.052;
      comb.y += .012*layer*layer;
      float strand = texture2D(wool,comb*vec2(1.4,.91)).r-.5;
      float locks = texture2D(wool,comb*vec2(.56,.36)+local.xz*.08).r-.5;
      float fiber = .90*strand+.57*locks;
      float fluff = texture2D(field,comb*vec2(1.25,.76)).r;
      if (layer>.1 && fluff+.38*fiber < .19+.69*layer) discard;

      // Blender's V coordinate runs from the tip (0) to the root (1).
      float t = 1.-napUV.y;
      float flank = abs(napUV.x*2.-1.);
      float dye = t+.09*flank*flank-.17*fiber+.025*sin(9.*local.x+6.*local.z);
      vec3 ivory = vec3(1.,.964,.909);
      vec3 gold = mix(vec3(.96,.39,.045),vec3(1.,.73,.21),smoothstep(.08,.27,t));
      vec3 c = mix(gold,ivory,smoothstep(.13,.40,t-.10*fiber));
      c = mix(c,pow(tint,vec3(1.24)),smoothstep(.39,.99,dye));
      vec3 normal = normalize(n) * (gl_FrontFacing ? 1. : -1.);
      float key = dot(normal,normalize(vec3(-.45,.75,.7)));
      float edge = pow(max(0.,1.-abs(normal.z)),2.);
      vec3 shade = vec3(.40,.37,.39) + fillLight*vec3(.12,.115,.09);
      vec3 diffuse = mix(shade,vec3(1.06,1.04,1.02),
                         smoothstep(-.83,1.,key));
      float depth = .66+.34*smoothstep(.08,.59,length(local.xz));
      float fold = 1.-.15*smoothstep(.68,1.,flank)*(1.-smoothstep(.38,.9,t));
      vec3 light = c*diffuse*depth*fold*(.95+.08*layer+.42*fiber);
      light += vec3(1.,.94,.84)*edge*(.07+.11*layer);
      gl_FragColor = vec4(light,1.);
      #include <colorspace_fragment>
    }
  `
});
const shellColors = ["#eb9eac","#fff3c2","#96def4","#f8b676","#b7a6f0","#fffaf4"];
const dustyRose = new T.Color("#df9c9e");
const companions = ["camellia","daisy","sakura"];
const target = 20;

// Interleave a front-facing spiral with its far side so each stage is balanced.
function location(i, spin) {
  const slot = [1,6,4,14,9,18,11,3,16,7,12,0,10,17,5,15,8,19,2,13][i%target];
  const z = 1-(slot+.5)*2/target;
  const angle = slot*2.399963 + .046*Math.sin(spin);
  const radius = Math.sqrt(1-z*z);
  return new T.Vector3(radius*Math.cos(angle),radius*Math.sin(angle),z);
}

// Batch identical shapes, including plush layers, into one draw call each.
function build(geometry, theme, records, preview, extras, resident) {
  const root = new T.Group(), batches = new Map();
  const {Bloom} = geometry;
  function place(mesh, material, color, parent, x,y,z,sx,sy=sx,sz=sx) {
    const part = new T.Object3D();
    part.position.set(x,y,z);
    part.scale.set(sx,sy,sz);
    part.updateMatrix();
    if (parent) part.matrix.premultiply(parent.matrix);
    const key = mesh.uuid + material.uuid;
    if (!batches.has(key)) batches.set(key, {mesh, material, parts:[]});
    batches.get(key).parts.push([part.matrix,new T.Color(color)]);
  }
  function anchor(n, height, turn=0) {
    const frame = new T.Object3D();
    frame.position.copy(n).multiplyScalar(height);
    frame.quaternion.setFromUnitVectors(up,n);
    frame.rotateY(turn);
    frame.updateMatrix();
    return frame;
  }
  function bloom(n,size,spin,color,shape=geometry,level=1) {
    const {Bloom, Filaments, Pollen} = shape;
    const frame = anchor(n,preview ? 0 : level,spin);
    if (!preview) {
      frame.rotateX(.09*Math.sin(spin));
      frame.updateMatrix();
    }
    const lift = preview ? 1 : .82+.13*Math.cos(spin);
    place(Bloom,petals,color,frame,0,0,0,size,size*lift,size);
    place(Filaments,stamens,"#df5138",frame,0,0,0,size,size*lift,size);
    place(Pollen,stamens,theme.center,frame,0,0,0,size,size*lift,size);
    place(sphere,stamens,"#ffba41",frame,0,.095*size*lift,0,.123*size,.103*size*lift,.123*size);
  }

  if (preview) {
    Bloom.computeBoundingSphere();
    const axis = new T.Vector3(.08,.48,.87).normalize();
    const size = 1.06/Bloom.boundingSphere.radius;
    bloom(axis,size,0,theme.petal);
    root.position.copy(Bloom.boundingSphere.center)
      .applyQuaternion(new T.Quaternion().setFromUnitVectors(up,axis))
      .multiplyScalar(-size);
  } else {
    const count = records.length;
    root.add(crystal(theme,count));
    const density = Math.min(1, Math.sqrt(target/Math.max(1,count)));
    const used = [];
    const palette = [theme.petal,theme.accent,...shellColors];
    // Each slot owns exactly one flower.
    const flowers = records.map((record,i)=>{
      const spin = record.spin ?? i*2.4;
      let n = location(i,spin);
      // Beyond the first bouquet, find gaps without relocating existing blooms.
      if (i>=target) {
        let best = -1;
        for (let j=0;j<48;j++) {
          const z = (j+.5)/24-1, r = Math.sqrt(1-z*z), a=spin+j*2.4;
          const candidate = new T.Vector3(r*Math.cos(a),r*Math.sin(a),z);
          let gap = Infinity;
          for (const p of used) gap = Math.min(gap,p.distanceToSquared(candidate));
          if (gap>best) { best=gap; n=candidate; }
        }
      }
      used.push(n);
      const size = (.372+(record.scale||.11)*.58+.055*Math.min(1,count/target))*density*.874;
      const color = new T.Color(i%3===0 ? theme.petal : palette[(i*5)%palette.length]);
      if (color.r > color.b && color.b > color.g && color.r-color.g > .2) color.lerp(dustyRose,.24);
      const shape = i%3===0 ? geometry : extras[(i+Math.floor(i/3))%extras.length];
      return {n,size,spin,color,shape};
    });
    const pet = resident && addResident(root,resident,flowers,wool);
    root.userData.resident = pet;
    for (const {n,size,spin,color,shape} of flowers) {
      bloom(n,size,spin,color,shape,1+.06*density);
    }
  }
  for (const {mesh,material,parts} of batches.values()) {
    const layers = material === petals ? fiberLayers : 1;
    const batch = new T.InstancedMesh(mesh,material,parts.length*layers);
    parts.forEach(([matrix,color],i)=>{
      for(let j=0;j<layers;j++) {
        const index = i*layers+j;
        batch.setMatrixAt(index,matrix);
        batch.setColorAt(index,color);
      }
    });
    root.add(batch);
  }
  return root;
}

export function createGarden(viewport,preview=false) {
  const scene = new T.Scene();
  const renderer = new T.WebGLRenderer({alpha:true,antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  const canvas = renderer.domElement;
  viewport.append(canvas);
  const camera = new T.OrthographicCamera(-1,1,1,-1,.1,20);
  camera.position.z = 5;
  const controls = new OrbitControls(camera,canvas);
  controls.enablePan = false;
  controls.enableZoom = false;
  controls.enableDamping = true;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  controls.autoRotate = !preview && !reduced;
  controls.autoRotateSpeed = .32;
  const sky = new T.HemisphereLight(0xfffbed,0xd0d9c8,1.84);
  const sun = new T.DirectionalLight(0xfff1d8,1.89);
  sun.position.set(-3,5,4);
  const rim = new T.DirectionalLight(0xfffaeb,2.46);
  rim.position.set(3,2,-3);
  scene.add(sky,sun,rim);
  let garden, request=0, last=0;
  const current = ()=>garden?.userData.resident;
  if (!preview) enableTaps(canvas,camera,current);
  function resize() {
    const {clientWidth:w,clientHeight:h} = canvas.parentElement;
    if (!w || !h) return;
    const scale = (preview ? 1.23 : 1.36 + .19*Math.min(1,(garden?.userData.count||0)/12))/Math.min(w,h);
    Object.assign(camera,{left:-w*scale,right:w*scale,top:h*scale,bottom:-h*scale});
    camera.updateProjectionMatrix();
    renderer.setSize(w,h,false);
    draw();
  }
  // Materials are shared with the collection, which always shows the rest pose.
  let breeze = 0;
  function draw() {
    petals.uniforms.breeze.value = breeze;
    petals.uniforms.fillLight.value = preview ? 0 : 1;
    renderer.render(scene,camera);
  }
  new ResizeObserver(resize).observe(canvas);
  renderer.setAnimationLoop(now=>{
    if (document.hidden || !canvas.clientWidth || now-last<1000/45) return;
    const dt = Math.min(.05,(now-last)/1000);
    current()?.update(dt,now,reduced);
    controls.update(dt);
    last=now;
    if (!preview && !reduced) breeze += dt;
    draw();
  });
  async function show(theme,records=[],day) {
    const token = ++request;
    const shapes = !preview && records.length>1 ? companions.map(id=>themes.find(t=>t.id===id)) : [];
    const [resident,geometry,...extras] = await Promise.all([
      preview ? null : loadResident(day), ...[theme,...shapes].map(model)
    ]);
    if (request !== token) return;
    if (garden) {
      scene.remove(garden);
      garden.children.forEach(child=>{
        child.dispose();
      });
    }
    garden = build(geometry,theme,records,preview,extras,resident);
    garden.userData.count = records.length;
    scene.add(garden);
    controls.reset();
    resize();
    canvas.dataset.model = theme.id;
  }
  function move(container) {
    container.append(canvas);
    resize();
  }
  return {show,move};
}
