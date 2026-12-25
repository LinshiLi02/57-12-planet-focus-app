import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const residents = [
  {id:"ladybug", radius:.196, heading:-.58},
  {id:"sheep", radius:.236, heading:.39},
  {id:"rabbit", radius:.216, heading:-.36},
  {id:"hedgehog", radius:.232, heading:.51}
];

// A shuffled bag per four local dates, shared by every tab and device.
// Swap the first pair at a boundary if it would repeat yesterday's last pick.
function bag(block) {
  const order = [...residents];
  // Mix consecutive block numbers before each draw to avoid patterned shuffles.
  let seed = block;
  for (let i=order.length-1; i>0; i--) {
    seed = (seed + 0x9e3779b9) >>> 0;
    let draw = Math.imul(seed ^ (seed >>> 16), 0x21f0aaad);
    draw = Math.imul(draw ^ (draw >>> 15), 0x735a2d97);
    const j = Math.floor((i+1)*((draw ^ (draw >>> 15)) >>> 0)/4294967296);
    [order[i],order[j]] = [order[j],order[i]];
  }
  return order;
}

function dailyResident(day) {
  const index = Date.parse(day)/86400000;
  const block = Math.floor(index/residents.length);
  const order = bag(block);
  if (order[0]===bag(block-1).at(-1)) [order[0],order[1]]=[order[1],order[0]];
  return order[index-block*residents.length];
}
const vertical = new T.Vector3(0,1,0);
const outward = new T.Vector3(0,0,1);
let models;
export async function loadResident(day) {
  if (!models) {
    models = new GLTFLoader().loadAsync("assets/residents.glb").catch(error=>{
      console.warn("Planet residents unavailable",error);
      models = null;
      return null;
    });
  }
  const glb = await models;
  const animal = dailyResident(day);
  return glb && {...animal,model:glb.scene.getObjectByName(animal.id)};
}

// Brush the felt across all three local planes, with no UV seams at the ears.
function feltMaterial(wool) {
  return new T.ShaderMaterial({
  uniforms:{wool:{value:wool}},
  vertexColors:true,
  vertexShader:`
    #include <skinning_pars_vertex>
    varying vec3 tint, n, local, axis;
    void main(){
      tint = color.rgb;
      local = position;
      axis = normal;
      #include <skinbase_vertex>
      #include <beginnormal_vertex>
      #include <skinnormal_vertex>
      #include <begin_vertex>
      #include <skinning_vertex>
      n = normalMatrix * objectNormal;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed,1.);
    }
  `,
  fragmentShader:`
    varying vec3 tint, n, local, axis;
    uniform sampler2D wool;
    void main(){
      vec3 normal = normalize(n);
      float key = dot(normal,normalize(vec3(-.46,.62,.66)));
      float rim = 1.-abs(normal.z);
      vec3 p = local*.42 + .011*sin(local.yzx*16.+local.zxy*3.);
      vec3 w = axis*axis;
      vec3 nap = vec3(texture2D(wool,p.zy).r,texture2D(wool,p.xz).r,texture2D(wool,p.xy).r);
      float fiber = dot(nap,w)/max(dot(w,vec3(1.)),.01)-.5;
      float tufts = texture2D(wool,p.xy*.32+p.z*.11).r-.5;
      float plush = smoothstep(.025,.14,tint.r);
      vec3 shade = mix(vec3(.39,.335,.33),vec3(1.14,1.09,1.03),.5+.5*key);
      vec3 light = tint*shade*(1.+(.72*fiber+.29*tufts)*plush);
      light += vec3(.105,.085,.069)*rim*rim*plush;
      gl_FragColor = vec4(light,1.);
      #include <colorspace_fragment>
    }
  `
  });
}

function shadowMaterial() {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 64;
  const ctx = tile.getContext("2d");
  const fade = ctx.createRadialGradient(32,32,0,32,32,32);
  fade.addColorStop(0,"rgba(60,36,17,.72)");
  fade.addColorStop(.6,"rgba(60,36,17,.42)");
  fade.addColorStop(1,"rgba(60,36,17,0)");
  ctx.fillStyle = fade;
  ctx.fillRect(0,0,64,64);
  return new T.MeshBasicMaterial({map:new T.CanvasTexture(tile), transparent:true, depthWrite:false});
}
const shadow = shadowMaterial();
const patch = new T.PlaneGeometry(2.94,3.12);

// Prefer the near hemisphere, choosing open patches between existing blooms.
function settle(flowers) {
  const home = new T.Vector3(-.14,.245,.96).normalize();
  let best = -Infinity, point;
  for (let k=0;k<540;k++) {
    const z = 1-k/900;
    const r = Math.sqrt(1-z*z), a = k*2.399963;
    const p = k ? new T.Vector3(Math.cos(a)*r,Math.sin(a)*r,z) : home;
    let gap = .71;
    for (const flower of flowers) gap = Math.min(gap,p.distanceTo(flower.n));
    const score = gap-.25*p.distanceTo(home);
    if (score>best) {best=score; point=p;}
    if (score===.71) break;
  }
  return point;
}

const flipMs = 530;
const faceMs = 3000;

// Grow tapered fibers from the Blender length mask. Each triangle belongs
// to one rigid bone on the rabbit, so the coat can share its skeleton.
let rabbitCoat;
function makeCoat(mesh) {
  const {position,normal,color,uv,skinIndex,skinWeight} = mesh.attributes;
  const points=[], normals=[], colors=[], joints=[], weights=[];
  const p = new T.Vector3(), n = new T.Vector3(), c = new T.Vector3();
  const tip = new T.Vector3(), side = new T.Vector3(), tmp = new T.Vector3();
  const sample = (out,attr,a,b,d,u,v)=>out.fromBufferAttribute(attr,a).multiplyScalar(1-u)
    .addScaledVector(tmp.fromBufferAttribute(attr,b),u-v)
    .addScaledVector(tmp.fromBufferAttribute(attr,d),v);
  let seed = 193;
  const random = () => (seed = (Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
  function write(v,i,light) {
    points.push(v.x,v.y,v.z);
    normals.push(n.x,n.y,n.z);
    colors.push(c.x*light,c.y*light,c.z*light);
    joints.push(skinIndex.getX(i),skinIndex.getY(i),skinIndex.getZ(i),skinIndex.getW(i));
    weights.push(skinWeight.getX(i),skinWeight.getY(i),skinWeight.getZ(i),skinWeight.getW(i));
  }
  for (let j=0;j<mesh.index.count;j+=3) {
    const [a,b,d] = mesh.index.array.subarray(j,j+3);
    if (uv.getX(a)+uv.getX(b)+uv.getX(d)===0) continue;
    p.fromBufferAttribute(position,a);
    side.fromBufferAttribute(position,b).sub(p);
    tmp.fromBufferAttribute(position,d).sub(p);
    const count = Math.floor(side.cross(tmp).length()*890+random());
    for (let k=0;k<count;k++) {
      const u = Math.sqrt(random()), v = random()*u;
      sample(p,position,a,b,d,u,v);
      sample(n,normal,a,b,d,u,v).normalize();
      sample(c,color,a,b,d,u,v);
      const len = ((1-u)*uv.getX(a)+(u-v)*uv.getX(b)+v*uv.getX(d))*(.56+.47*random());
      if (len<.012) continue;
      // Brush the nap towards the tail, varying the angle within each tuft.
      tmp.set(.29*Math.sin(15*p.y+6*p.z)+random()*.7-.35,-.58,random()*.7-.35);
      tmp.addScaledVector(n,-tmp.dot(n));
      tip.copy(p).addScaledVector(n,len).addScaledVector(tmp,len);
      side.set(random()-.5,random()-.5,random()-.5).cross(n).setLength(.005+random()*.005);
      p.addScaledVector(n,-.004);
      const shade = .86+.25*random();
      write(tmp.copy(p).sub(side),a,shade*.91);
      write(tmp.copy(p).add(side),a,shade*.91);
      write(tip,a,shade*1.13);
    }
  }
  const coat = new T.BufferGeometry();
  coat.setAttribute("position",new T.Float32BufferAttribute(points,3));
  coat.setAttribute("normal",new T.Float32BufferAttribute(normals,3));
  coat.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  coat.setAttribute("skinIndex",new T.Uint16BufferAttribute(joints,4));
  coat.setAttribute("skinWeight",new T.Float32BufferAttribute(weights,4));
  return coat;
}

// Clone the Blender hierarchy so switching weeks never reuses a posed skeleton.
function riggedBody({id,model},wool) {
  const body = new T.SkinnedMesh(model.geometry,feltMaterial(wool));
  body.name = id;
  const root = model.skeleton.getBoneByName(id+"_body").clone();
  body.add(root);
  const bones = model.skeleton.bones.map(b=>root.getObjectByName(b.name));
  body.bind(new T.Skeleton(bones,model.skeleton.boneInverses),model.bindMatrix);
  if (id==="rabbit" && model.geometry.attributes.uv) {
    rabbitCoat ??= makeCoat(model.geometry);
    const fur = new T.SkinnedMesh(rabbitCoat,body.material);
    fur.material.side = T.DoubleSide;
    fur.bind(body.skeleton,body.bindMatrix);
    fur.raycast = ()=>{};
    body.add(fur);
  }
  return body;
}

const tau = 2*Math.PI;
const strides = {rabbit:.35, sheep:.32, hedgehog:.20, ladybug:.16};

function paddle(bone, time, weight) {
  const beat = tau*2.9*time + .45*Math.sin(5*time);
  const effort = weight*T.MathUtils.smoothstep(time,0,.18)
    *(1-T.MathUtils.smoothstep(time,faceMs/1000-.4,faceMs/1000))
    *(1-.83*Math.exp(-(((time-1.38)/.29)**2)));
  const twist = effort*Math.sin(beat*.5);
  const bob = effort*Math.sin(beat-.6);
  const trunk = bone("body"), neck = bone("neck");
  trunk.rotation.z += .16*twist;
  trunk.rotation.y += .19*twist;
  trunk.rotation.x += .062*bob;
  trunk.position.x += .043*twist;
  neck.rotation.z -= .075*effort*Math.sin(beat*.5-.6);
  neck.rotation.x -= .08*bob;

  for (const side of ["L","R"]) {
    const sign = side==="L" ? -1 : 1;
    bone("ear"+side).rotation.z += .19*effort*Math.sin(beat-.7+sign*.6);
    for (let i=0;i<3;i++) {
      const foot = bone("leg"+i+side);
      const cycle = beat-2.4*i;
      foot.rotation.z += .54*effort*Math.sin(cycle);
      foot.rotation.y -= .35*(sign*effort+effort*Math.cos(cycle));
    }
  }
}

// A quick push and a softer release. Offsetting the time lets the head
// and ears follow the paws instead of moving the whole rig in lockstep.
function pulse(t, peak, rise, fall) {
  return T.MathUtils.smootherstep(t,peak-rise,peak)
    - T.MathUtils.smootherstep(t,peak,peak+fall);
}

function curlHedgehog(bone, t, weight) {
  const tuck = weight*(pulse(t,.48,.45,.72)+.58*pulse(t,2.03,.52,.75));
  const lean = weight*(pulse(t,.65,.54,.83)-.7*pulse(t,2.15,.62,.77));
  bone("body").rotation.z += .038*lean;
  bone("neck").rotation.x += .042*tuck;
  bone("neck").rotation.z -= .025*lean;
  for (const side of ["L","R"]) {
    const sign = side==="L" ? -1 : 1;
    const u = t-(sign<0 ? 0 : .17);
    const flex = weight*(pulse(u,.36,.34,.56)+.58*pulse(u,1.85,.38,.65));
    const fore = bone("fore"+side), hind = bone("hind"+side);
    fore.rotation.x -= .09*flex;
    fore.rotation.z += sign*.105*tuck;
    hind.rotation.x += .11*flex;
    hind.rotation.z -= sign*.07*flex;
  }
}

function wriggleSheep(bone, t, weight) {
  const trunk = bone("body"), neck = bone("neck");
  const rock = time => pulse(time,.43,.38,.53) - .82*pulse(time,1.01,.42,.62)
    + .72*pulse(time,1.93,.44,.45) - .52*pulse(time,2.43,.34,.44);
  const lean = weight*rock(t), follow = weight*rock(t-.095);
  const tuck = weight*(pulse(t,.25,.25,.51)+.72*pulse(t,1.66,.37,.53));
  trunk.rotation.z += .105*lean;
  trunk.rotation.y += .095*follow;
  trunk.rotation.x -= .046*tuck;
  trunk.position.x += .036*follow;
  neck.rotation.z += .105*follow-.15*lean;
  neck.rotation.x += .07*tuck-.052*Math.abs(follow);

  // Alternate diagonal pairs, then give one last little kick.
  const kicks = time => pulse(time,.30,.23,.36)+.76*pulse(time,.92,.24,.37)
    + .92*pulse(time,1.79,.26,.32)+.6*pulse(time,2.30,.2,.32);
  for (const side of ["L","R"]) {
    const sign = side==="L" ? -1 : 1;
    const fore = bone("fore"+side), hind = bone("hind"+side);
    const hoof = weight*kicks(t-(sign<0 ? 0 : .275));
    const reach = weight*kicks(t-(sign<0 ? .36 : .085));
    hind.rotation.x -= .38*hoof;
    hind.rotation.z += sign*(.24*hoof-.12*tuck);
    fore.rotation.x -= .32*reach;
    fore.rotation.y += sign*(.14*reach-.1*tuck);
    fore.rotation.z += sign*(.12*reach-.16*tuck);
    bone("ear"+side).rotation.z += .29*(follow-lean)
      - sign*.21*weight*kicks(t-(sign<0 ? .17 : .4));
  }
}

// The mesh's +Y points forward and +Z points towards the ground when prone.
function pose(body,phase,age,steer,weight,faceTime,faceWeight) {
  const id = body.name;
  const bone = key=>body.skeleton.getBoneByName(id+"_"+key);
  const trunk = bone("body"), neck = bone("neck");
  const step = Math.sin(phase)*weight;
  const lift = Math.sin(phase*2-.7)*weight;
  const look = Math.sin(age*1.45)*.07 + steer*.18;
  trunk.rotation.set(.026*lift,.05*step,.028*step);
  trunk.position.set(.018*step,0,-.017*lift);
  neck.rotation.set(.05*lift,0,look*weight-.034*step);
  const rabbit = id==="rabbit";
  const curious = faceWeight*(.5-.5*Math.cos(Math.PI*Math.min(1,faceTime/.6)));
  const spring = Math.max(0,Math.sin(phase))**2;
  const tuck = Math.max(0,-Math.sin(phase))**2;
  if (rabbit) {
    trunk.position.z = (.041*tuck-.205*spring)*weight;
    trunk.rotation.set(-.13*lift,.012*step,0);
    trunk.scale.set(1+.036*tuck*weight,1+.063*step,1-.044*tuck*weight);
    neck.rotation.x = -.08*step;
    neck.rotation.z += curious*(.14+.046*Math.sin(faceTime*3.2));
    neck.rotation.x += .053*curious*Math.sin(faceTime*4.8);
  }
  if (id==="sheep" || rabbit) {
    const tail = bone("tail");
    tail.rotation.set((rabbit ? .23 : .14)*lift,0,.31*Math.sin(phase-.6)*weight);
  }
  if (id==="hedgehog") {
    trunk.position.x = .046*step;
    trunk.rotation.y = .102*step;
    neck.rotation.z -= .05*step;
  }
  for (const side of ["L","R"]) {
    const sign = side==="L" ? -1 : 1;
    const ear = bone("ear"+side);
    if (ear) {
      const flick = Math.sin(phase-.8+sign*.27)*weight;
      if (rabbit) {
        const twitch = Math.exp(-(((faceTime-1.57)/.19)**2))*curious;
        ear.rotation.set(.22*flick+.1*twitch,0,
          sign*(.087*flick+.06*curious)+(side==="R" ? -.22 : .08)*twitch);
      }
      else if (id==="sheep") ear.rotation.set(0,.21*flick,sign*.17*lift);
      else ear.rotation.z = sign*.2*Math.sin(phase*.65+sign*.64)*weight;
    }
    if (id==="ladybug") {
      // The middle foot moves with the opposite front and rear feet.
      for (let i=0;i<3;i++) {
        const cycle = phase+i*Math.PI+(sign<0?Math.PI:0);
        const foot = bone("leg"+i+side);
        foot.rotation.z = sign*.42*Math.cos(cycle)*weight;
        foot.rotation.y = sign*.29*Math.max(0,Math.sin(cycle))*weight;
      }
    } else {
      const fore = bone("fore"+side), hind = bone("hind"+side);
      const swing = rabbit ? step : step*sign;
      fore.rotation.set(-.31*swing,0,0);
      hind.rotation.set((rabbit ? .27 : .31)*swing,0,sign*(rabbit ? .045 : .11)*swing);
      if (rabbit) {
        // A brief blink, then a little paw lift while the rabbit looks up.
        const blink = Math.exp(-(((faceTime-.91)/.081)**2))*faceWeight;
        bone("eye"+side).scale.y = 1-.94*blink;
        fore.rotation.z = sign*curious*(.09+.035*Math.sin(faceTime*4));
        if (side==="R") fore.rotation.x -= .105*curious;
      }
    }
  }
  if (!rabbit && faceWeight && faceTime>0) {
    if (id==="ladybug") paddle(bone,faceTime,faceWeight);
    else if (id==="hedgehog") curlHedgehog(bone,faceTime,faceWeight);
    else wriggleSheep(bone,faceTime,faceWeight);
  }
}

export function addResident(root, animal, flowers, wool) {
  const frame = new T.Group();
  const body = riggedBody(animal,wool);
  const origin = settle(flowers), normal = origin.clone();
  const factor = Math.min(1,Math.sqrt(12/Math.max(1,flowers.length)));
  const size = animal.radius*factor;
  // Keep a little walking room in a full garden without moving flower centers.
  const obstacles = flowers.map(flower=>{
    const gap = origin.distanceTo(flower.n);
    const room = 1.13*gap-size;
    flower.size = T.MathUtils.clamp(room,.54*flower.size,flower.size);
    return {center:flower.n,limit:Math.min(gap*.85,(flower.size+size)*.87)};
  });
  frame.scale.setScalar(size);
  frame.add(new T.Mesh(patch,shadow),body);
  frame.dispose = ()=>{
    body.skeleton.dispose();
    body.material.dispose();
  };
  root.add(frame);

  let heading = animal.heading, age = 0, phase = 0, steer = 0;
  let turn = 0, turnSide = 1, weight = 0;
  let started = null, align = 0;
  const next = new T.Vector3(), forward = new T.Vector3();
  function walk(dt) {
    age += dt;
    // Look ahead to start rounding the corner before reaching the boundary.
    forward.copy(vertical).applyQuaternion(frame.quaternion);
    function blocked(distance) {
      next.copy(normal).addScaledVector(forward,distance).normalize();
      if (next.dot(origin)<.945 && next.dot(origin)<normal.dot(origin)) return true;
      return obstacles.some(({center,limit})=>
        next.distanceTo(center)<limit && next.dot(center)>normal.dot(center));
    }
    if (turn<=0 && blocked(.055)) {
      turnSide = Math.sin(age*1.7)>0 ? 1 : -1;
      turn = 1.56;
    }
    const desired = turn>0 ? turnSide*1.85*Math.sin(Math.PI*turn/1.56) : Math.sin(age*1.12)*.32;
    steer = T.MathUtils.damp(steer,desired,6,dt);
    heading += steer*dt;
    turn = Math.max(0,turn-dt);

    const pace = (.052+.012*Math.cos(age*1.76))*(1-.31*Math.abs(steer));
    phase += tau*(pace/size+.10*Math.abs(steer))*dt/strides[animal.id];
    const drive = animal.id==="rabbit" ? 4*Math.max(0,Math.sin(phase))**2 : 1-.13*Math.cos(2*phase);
    if (!blocked(dt*pace*drive)) normal.copy(next);
  }

  function flip(camera) {
    if (started!==null) return;
    const up = vertical.clone().applyQuaternion(camera.quaternion)
      .applyQuaternion(frame.quaternion.clone().invert());
    align = Math.atan2(-up.x,up.y);
    started = performance.now();
  }

  function update(dt,now,reduced) {
    // Use the full elapsed time for the pose even after a background tab resumes.
    const duration = reduced ? 0 : flipMs;
    const elapsed = started===null ? Infinity : Math.max(0,now-started);
    const left = duration*2+faceMs-elapsed;
    if (left<=0) started = null;
    const walking = started===null && !reduced;
    const t = started===null ? 0 : reduced ? 1 :
      T.MathUtils.smootherstep(Math.min(elapsed,left),0,duration);
    if (walking && dt) walk(dt);
    weight = reduced ? 0 : T.MathUtils.damp(weight,walking?1:0,10,dt);
    const faceTime = started===null ? 0 : Math.max(0,elapsed-duration)/1000;
    pose(body,phase,age,steer,weight*(1-t),faceTime,reduced ? 0 : t);
    frame.quaternion.setFromUnitVectors(outward,normal);
    frame.rotateZ(heading+t*align);
    frame.position.copy(normal).multiplyScalar(1.101);
    body.position.z = .49+.46*Math.sin(Math.PI*t);
    body.rotation.set(0,Math.PI*(1-t),0);
  }
  update(0,0,false);
  return {normal,body,update,flip};
}

export function enableTaps(canvas,camera,current) {
  const ray = new T.Raycaster();
  const point = new T.Vector3();
  const pointer = new T.Vector2();
  let start;
  canvas.addEventListener("pointerdown",e=>{
    start = e.isPrimary && e.button===0 ? {id:e.pointerId,x:e.clientX,y:e.clientY} : null;
  });
  canvas.addEventListener("pointermove",e=>{
    if (start && Math.hypot(e.clientX-start.x,e.clientY-start.y)>7) start=null;
  });
  canvas.addEventListener("pointercancel",()=>{start=null;});
  canvas.addEventListener("pointerup",e=>{
    if (start?.id!==e.pointerId) return;
    start=null;
    const pet = current();
    if (!pet || pet.normal.dot(camera.position)<=0) return;
    const rect = canvas.getBoundingClientRect();
    pointer.set(2*(e.clientX-rect.left)/rect.width-1,1-2*(e.clientY-rect.top)/rect.height);
    ray.setFromCamera(pointer,camera);
    pet.body.getWorldPosition(point).project(camera);
    const distance = Math.hypot((point.x-pointer.x)*rect.width,(point.y-pointer.y)*rect.height)/2;
    pet.body.computeBoundingSphere();
    if ((e.pointerType==="touch" && distance<22) || ray.intersectObject(pet.body,false).length) {
      pet.flip(camera);
    }
  });
}
