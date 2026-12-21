import * as T from "three";

// A view-space reflection map keeps the window highlights fixed as the velvet
// and embedded flecks rotate. Bake it once per palette, not per animation frame.
const reflections = new Map();
function reflection(theme) {
  if (reflections.has(theme.id)) return reflections.get(theme.id);
  const size = 512;
  const data = new Uint8Array(size*size*4);
  const base = new T.Color(theme.land).convertLinearToSRGB();
  const ice = new T.Color(.65,.91,1);
  const ivory = new T.Color(1,.97,.80);
  const c = new T.Color();
  const band = (d,w)=>Math.exp(-(d*d)/(w*w));
  function spark(x,y,r) {
    return Math.exp(-Math.sqrt(x*x+y*y)*3/r) + Math.exp(-14*Math.sqrt(Math.abs(x*y))/r-(x*x+y*y)/(r*r));
  }
  for (let i=0;i<size*size;i++) {
    const x = ((i%size+.5)/size-.5)/.495;
    const y = ((Math.floor(i/size)+.5)/size-.5)/.495;
    const r = Math.sqrt(x*x+y*y);
    const z = Math.sqrt(Math.max(0,1-r*r));
    const h = y+.055*Math.sin(4*x+2*z)+.04*Math.sin(4*y-3*z);
    const arc = Math.sqrt((x+.08)**2+(h-.05)**2);
    c.copy(base).lerp(ice,.86*T.MathUtils.smoothstep(-h,0,.92))
      .lerp(ivory,.24*T.MathUtils.smoothstep(h,.1,.9));
    c.multiplyScalar(.72+.27*z+.09*h+.046*Math.sin(23*arc+2*x));
    const u=.79*x+.61*y, v=-.61*x+.79*y;
    const gleam = .59*band(v-.68+.52*u*u,.083)*band(u+.02,.38)
      +.68*band(v-.69+.52*u*u,.024)*band(u+.09,.25)
      +.65*band(v+.76-.48*u*u,.041)*band(u-.05,.32)
      +.43*band(r-.8,.013)*band(x-.12,.42)*Math.max(y,0)
      +spark(x+.71,y-.17,.16)+spark(x-.56,y-.56,.105)
      +spark(x-.30,y+.67,.076)+spark(x+.1,y-.82,.05);
    const grain = (T.MathUtils.euclideanModulo(Math.sin(i*738.18)*131.4,1)-.5)*.10;
    c.lerp(ice,.72*(1-z)**2);
    c.addScalar(.16*band(h+.08,.36)*z+.13*band(h+.52,.11)
      +.09*band(arc-.61,.08)+.22*band(arc-.78,.022)*Math.max(-y,0)
      +.24*band(r-.93,.05)+.14*band(r-.84,.012)*Math.max(x-.4*y,0)+gleam+grain);
    data[4*i]=Math.min(255,255*c.r);
    data[4*i+1]=Math.min(255,255*c.g);
    data[4*i+2]=Math.min(255,255*c.b);
    data[4*i+3]=255;
  }
  const texture = new T.DataTexture(data,size,size);
  texture.colorSpace = T.SRGBColorSpace;
  texture.magFilter = texture.minFilter = T.LinearFilter;
  texture.needsUpdate = true;
  reflections.set(theme.id,texture);
  return texture;
}

const globe = new T.SphereGeometry(1,112,80);
const fuzz = new T.BufferGeometry();
const glitter = new T.BufferGeometry();
const fibers = [], seeds = [];
for (let i=0; i<36000; i++) {
  const y = (i+.5)/18000-1, a = i*2.39996323;
  const n = new T.Vector3(Math.cos(a)*Math.sqrt(1-y*y),y,Math.sin(a)*Math.sqrt(1-y*y));
  fibers.push(...n.toArray());
  const tip = n.multiplyScalar(1.002+.028*Math.sin(27.37*i)**4);
  tip.x += .009*Math.sin(n.y*10);
  tip.y += .012;
  fibers.push(...tip.toArray());
  if (i%139===0) seeds.push(...n.toArray());
}
fuzz.setAttribute("position",new T.Float32BufferAttribute(fibers,3));
glitter.setAttribute("position",new T.Float32BufferAttribute(seeds,3));
const pile = new T.LineBasicMaterial({color:0xfffdec,transparent:true,opacity:.16,depthWrite:false});
const motes = new T.PointsMaterial({color:0xfffee7,size:1.8,transparent:true,opacity:.87,depthWrite:false});

// An organza ribbon wraps behind the globe and crosses the near side.
function ribbon() {
  const positions=[], alpha=[], faces=[];
  for (let i=0; i<=256; i++) {
    const a = i*Math.PI/128;
    for (let j=0;j<=8;j++) {
      const w = j/4-1;
      const radius = 1.25+.045*Math.sin(a*5)+.05*w*Math.sin(a*4);
      const x = radius*Math.cos(a);
      const z = radius*Math.sin(a);
      const y = .11*Math.sin(3*a)+.09*Math.cos(5*a)+w*(.078+.044*Math.sin(4*a));
      positions.push(x,y,z);
      alpha.push(1,1,.94,Math.abs(w)===1 ? .69 : .105+.06*Math.sin(11*w+a*2));
      const k=i*9+j;
      if(i && j) faces.push(k-10,k-9,k,k-10,k,k-1);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position",new T.Float32BufferAttribute(positions,3));
  geo.setAttribute("color",new T.Float32BufferAttribute(alpha,4));
  geo.setIndex(faces);
  return geo;
}
const silk = ribbon();
const veil = new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,transparent:true,depthWrite:false});
export function crystal(theme,count) {
  const group = new T.Group();
  const material = new T.MeshMatcapMaterial({matcap:reflection(theme)});
  material.color.lerp(new T.Color(0x94b499),Math.min(1,count/20));
  group.add(new T.Mesh(globe,material),new T.LineSegments(fuzz,pile),new T.Points(glitter,motes));
  let wrap;
  if (count<12) {
    wrap = new T.Mesh(silk,veil.clone());
    wrap.material.opacity = 1-count/12;
    wrap.rotation.set(.21,-.12,.4,"ZXY");
    group.add(wrap);
  }
  group.dispose = ()=>{
    material.dispose();
    wrap?.material.dispose();
  };
  return group;
}
