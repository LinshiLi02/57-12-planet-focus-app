import { crystal } from "./crystal.js";
import * as T from "three";
import { OrbitControls } from "three/addons/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// Planet name, Blender mesh, terrain, petals, contrasting blooms, pollen.
export const themes = [
  ["Daisy Meadow", "daisy", "#6bdb9c", "#fff6df", "#f6bba8", "#e5a324"],
  ["Lotus Lagoon", "lotus", "#73dbe1", "#f6a7b6", "#fff4e3", "#f9b63a"],
  ["Poppy Sunset", "poppy", "#ff996d", "#ffa188", "#ffedd1", "#eca532"],
  ["Cosmos Valley", "cosmos", "#ff90b6", "#f7afbb", "#fff6ea", "#f9b22f"],
  ["Lily Moon", "lily", "#b8a3f3", "#fff4d4", "#ffb9c3", "#b55b28"],
  ["Marigold Hill", "marigold", "#ffc35d", "#ffad65", "#ffdf88", "#d88826"],
  ["Sakura Dream", "sakura", "#ffb0b7", "#ffe5e2", "#ec9bab", "#ffc051"],
  ["Aster Mist", "aster", "#859ef3", "#cebaff", "#fff9fb", "#efa235"],
  ["Buttercup Bay", "buttercup", "#b4d96d", "#ffda60", "#fff7be", "#fca12b"],
  ["Camellia Snow", "camellia", "#ef7d9e", "#f0929b", "#fff5ea", "#ffcc57"]
].map(([name,id,land,petal,accent,center]) => ({name,id,land,petal,accent,center}));

export function themeFor(monday) {
  const week = (Date.parse(monday) - Date.UTC(2026, 6, 6)) / 604800000;
  return themes[((week % themes.length) + themes.length) % themes.length];
}

const loader = new GLTFLoader();
const models = new Map();
function model(theme) {
  if (!models.has(theme.id)) {
    models.set(theme.id, loader.loadAsync("assets/models/" + theme.id + ".glb").then(({scene}) => {
      const geometry = {};
      for (const name of ["Bloom", "Leaf", "Bud", "Filaments", "Pollen", "Grass"]) {
        const mesh = scene.getObjectByName(name).geometry;
        geometry[name] = mesh;
        if (name === "Filaments" || name === "Pollen") continue;
        const p = mesh.attributes.position;
        const colors = [];
        for (let i = 0; i < p.count; i++) {
          const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
          const r = Math.hypot(x, z);
          if (name === "Grass" || name === "Leaf") {
            const light = name === "Grass" ? .86+.72*y : .6+.65*r;
            colors.push(light,light,.84*light);
          } else {
            const t = 1 - mesh.attributes.uv.getY(i);
            const base = Math.exp(-t*5);
            const rim = Math.pow(t,4)*.36;
            colors.push(1.09-.22*base,1.03-.5*base+rim,1.05-.74*base+rim);
          }
        }
        mesh.setAttribute("color",new T.Float32BufferAttribute(colors,3));
      }
      return geometry;
    }).catch(error => { models.delete(theme.id); throw error; }));
  }
  return models.get(theme.id);
}

const up = new T.Vector3(0,1,0);
// Local petal coordinates keep the fine ribs in register as the flower turns.
function ribTexture() {
  const size = 256;
  const data = new Uint8Array(size*size*4);
  for (let y=0; y<size; y++) {
    for (let x=0; x<size; x++) {
      const u = x/size-.5, v = y/size;
      const phase = u*74 + 2*Math.sin(u*15+v*3) + v;
      const ribs = .45*Math.cos(phase) + .35*Math.cos(phase*2.7) + .2*Math.cos(phase*5.2);
      const value = Math.min(255, 237 + 18*ribs + 12*Math.abs(u));
      data.set([value,value,value,255],(y*size+x)*4);
    }
  }
  const map = new T.DataTexture(data,size,size);
  map.generateMipmaps = true;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}

const ribs = ribTexture();
const sphere = new T.SphereGeometry(1, 12, 8);
const smooth = new T.MeshStandardMaterial({roughness:.87,side:T.DoubleSide});
const satin = new T.MeshStandardMaterial({
  vertexColors:true, roughness:.34, side:T.DoubleSide, map:ribs,
  bumpMap:ribs, bumpScale:.01, emissive:0x624259, emissiveIntensity:.72,
  transparent:true, opacity:.94, depthWrite:true
});
const foliage = new T.MeshStandardMaterial({vertexColors:true,roughness:.85,side:T.DoubleSide,emissive:0x262b17});
const blades = new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide,emissive:0x47462b});
const foliageStem = new T.MeshLambertMaterial();
const stem = new T.CylinderGeometry(.005,.007,1,5);
const shellColors = ["#ff7da6","#fff3c2","#8fe4ff","#ffac67","#b6a0ff","#fdfafa"];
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

// Batch identical shapes, including pollen and foliage, into one draw call each.
function build(geometry, theme, records, preview, extras) {
  const root = new T.Group(), batches = new Map();
  const {Bloom, Leaf, Bud, Grass} = geometry;
  function place(mesh, material, color, parent, x,y,z,sx,sy=sx,sz=sx,turn=0) {
    const part = new T.Object3D();
    part.position.set(x,y,z);
    part.rotation.y = turn;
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
      const depth = level-1;
      place(sphere,smooth,"#93b764",frame,0,-depth*.44,0,size*.24,depth*.79,size*.24);
    }
    const lift = preview ? 1 : .82+.13*Math.cos(spin);
    place(Bloom,satin,color,frame,0,0,0,size,size*lift,size);
    place(Filaments,smooth,"#ffdc77",frame,0,0,0,size,size*lift,size);
    place(Pollen,smooth,theme.center,frame,0,0,0,size,size*lift,size);
    place(sphere,smooth,"#d8b44a",frame,0,.095*size*lift,0,.123*size,.103*size*lift,.123*size);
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
    records.forEach((record,i)=>{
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
      const size = (.372+(record.scale||.11)*.58)*density;
      const color = i%3===0 ? theme.petal : palette[(i*5)%palette.length];
      const shape = i%3===0 ? geometry : extras[(i+Math.floor(i/3))%extras.length];
      bloom(n,size,spin,color,shape,1+.095*density);
      const frame = anchor(n,.934,spin);
      for (let j=0;j<6;j++) {
        const turn = j*1.047+.21*Math.sin(spin+j);
        const length = size*(1.18+.15*Math.sin(turn*7));
        place(Leaf,foliage,j%2 ? "#8cc063" : "#b6d978",frame,0,0,0,length,size*.24,size,turn);
      }
      if (count<5 || i>=target) return;
      // Slender sprays extend beyond the main blossoms.
      for (let j=0;j<2;j++) {
        const a = j*2.094+spin;
        const near = new T.Vector3(.48*density*Math.cos(a),1,.48*density*Math.sin(a))
          .normalize().applyQuaternion(frame.quaternion);
        const fringe = anchor(near,.99,a);
        place(Grass,blades,"#b3d56a",fringe,0,0,0,.32,.53,.32);
        for(let k=0;k<5;k++){
          const branch=anchor(near,.98,a+k*2.4);
          branch.rotateX(.24+.39*Math.sin(i+k+3*j));
          branch.updateMatrix();
          const h=(.23+.20*Math.abs(Math.sin(i*3+k*11)))*density;
          place(stem,foliageStem,"#c0cd68",branch,0,h*.5,0,1,h,1);
          place(Bud,satin,k%2 ? "#ffdd55" : "#f2d3ff",branch,0,h,0,.068,.051,.068);
          place(sphere,smooth,"#fff3ad",branch,0,h*.74,0,.012);
        }
      }
    });

    // Place fillers in open gaps, not through the larger petals. Grow from
    // existing clusters only, leaving unearned parts of the crystal visible.
    if (count>=3) {
      const candidates = Array.from({length:420},(_,i)=>{
        const z = (i+.5)/210-1, r = Math.sqrt(1-z*z), a=i*2.399963;
        const n = new T.Vector3(r*Math.cos(a),r*Math.sin(a),z);
        const gap = Math.min(...used.map(p=>p.distanceTo(n)));
        return {n,gap,score:Math.min(.56,gap)};
      }).filter(p=>p.gap<.62*density);
      for(let i=0;i<Math.min(count*2,40);i++){
        const best = candidates.reduce((b,p)=>p.score>b.score?p:b,{score:0});
        if (best.score<.308*density) break;
        const color = shellColors[(i*5+2)%6];
        const size = Math.min(.27*density,best.score*.60);
        bloom(best.n,size,i*2.4,color,extras[i%3],1+.116*density);
        for(const p of candidates) {
          p.score = Math.min(p.score,p.n.distanceTo(best.n)*1.18);
        }
      }
    }
  }
  for (const {mesh,material,parts} of batches.values()) {
    const batch = new T.InstancedMesh(mesh,material,parts.length);
    parts.forEach(([matrix,color],i)=>{ batch.setMatrixAt(i,matrix); batch.setColorAt(i,color); });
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
  controls.autoRotate = !preview && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  controls.autoRotateSpeed = .32;
  const sky = new T.HemisphereLight(0xfffbed,0xd0d9c8,1.84);
  const sun = new T.DirectionalLight(0xfff1d8,1.89);
  sun.position.set(-3,5,4);
  const rim = new T.DirectionalLight(0xfffaeb,2.46);
  rim.position.set(3,2,-3);
  scene.add(sky,sun,rim);
  let garden, request=0, last=0;
  function resize() {
    const {clientWidth:w,clientHeight:h} = canvas.parentElement;
    if (!w || !h) return;
    const scale = (preview ? 1.23 : 1.36 + .19*Math.min(1,(garden?.userData.count||0)/12))/Math.min(w,h);
    Object.assign(camera,{left:-w*scale,right:w*scale,top:h*scale,bottom:-h*scale});
    camera.updateProjectionMatrix();
    renderer.setSize(w,h,false);
    renderer.render(scene,camera);
  }
  new ResizeObserver(resize).observe(canvas);
  renderer.setAnimationLoop(now=>{
    if (document.hidden || !canvas.clientWidth || now-last<1000/45) return;
    controls.update(Math.min(.05,(now-last)/1000));
    last=now;
    renderer.render(scene,camera);
  });
  async function show(theme,records=[]) {
    const token = ++request;
    const shapes = !preview && records.length>1 ? companions.map(id=>themes.find(t=>t.id===id)) : [];
    const [geometry,...extras] = await Promise.all([theme,...shapes].map(model));
    if (request !== token) return;
    if (garden) {
      scene.remove(garden);
      garden.children.forEach(child=>{
        child.dispose();
      });
    }
    garden = build(geometry,theme,records,preview,extras);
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
