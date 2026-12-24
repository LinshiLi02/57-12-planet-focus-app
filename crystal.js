import * as T from "three";

// A single, repeatable hair field is sampled by every shell. Each texel
// stores a strand's length and tint so the fur stays rooted when rotated.
function hairField() {
  const size = 256;
  const data = new Uint8Array(size*size*4);
  let seed = 713;
  function random() {
    seed = Math.imul(1664525,seed)+1013904223 | 0;
    return (seed>>>0)/4294967296;
  }
  for (let i=0;i<data.length;i+=4) {
    data[i] = 255*random();
    data[i+1] = 255*random();
    data[i+2] = 255*random();
    data[i+3] = 255;
  }
  const texture = new T.DataTexture(data,size,size);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = texture.minFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export const hairs = hairField();
const globe = new T.SphereGeometry(1,112,72);
const layers = 24;
const coat = new T.InstancedBufferGeometry();
coat.index = globe.index;
coat.setAttribute("position",globe.attributes.position);
coat.setAttribute("uv",globe.attributes.uv);
coat.setAttribute("depth",new T.InstancedBufferAttribute(
  Float32Array.from({length:layers},(_,i)=>1-i/layers),1
));
coat.instanceCount = layers;
coat.boundingSphere = new T.Sphere(new T.Vector3(),1.15);

// Bend neighboring fibers together in small tufts. The outermost layer
// is drawn first, allowing depth testing to skip covered inner fragments.
const nap = {
  vertexShader:`
    attribute float depth;
    varying float t;
    varying vec2 hairUV;
    varying vec3 shade;
    uniform vec3 base;
    void main(){
      t = depth;
      vec3 p = position;
      vec3 waves = sin(p.yzx*13. + p.zxy*6. + 1.7*sin(p*7.));
      vec3 tufts = sin(p*29. + p.yzx*17. + waves);
      vec3 comb = waves*.037 + tufts*.012 + vec3(.025,-.035,.014);
      comb -= p * dot(comb,p);
      vec3 tip = p * (1. + depth*(.104+.014*waves.y+.009*tufts.x)) +
                 comb * depth * (.65+.35*depth);
      vec3 n = normalMatrix * normalize(p+.16*waves+.05*tufts);
      float sun = dot(n,normalize(vec3(-.50,.84,.54)));
      float edge = pow(1.-clamp((normalMatrix*p).z,0.,1.),3.);
      shade = base*(.83+.44*sun) + vec3(1.,.91,.56)*(.07*edge+.10*max(sun,0.));
      hairUV = uv * vec2(4.,2.);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(tip,1.);
    }
  `,
  fragmentShader:`
    uniform sampler2D field;
    varying float t;
    varying vec2 hairUV;
    varying vec3 shade;
    void main(){
      vec3 sampleHair = texture2D(field,hairUV).rgb;
      if (sampleHair.r < .31+.61*t) discard;
      vec3 light = shade*(.54+.62*t)*(.76+.48*sampleHair.g);
      light += vec3(.046,.039,.02)*t*t*sampleHair.b;
      gl_FragColor = vec4(light,1.);
      #include <colorspace_fragment>
    }
  `
};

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
  const color = new T.Color(theme.land).multiplyScalar(1-.16*Math.min(1,count/20));
  const core = new T.MeshLambertMaterial({color:color.clone().multiplyScalar(.48)});
  const fur = new T.ShaderMaterial({
    ...nap, uniforms:{field:{value:hairs},base:{value:color}}
  });
  group.add(new T.Mesh(globe,core),new T.Mesh(coat,fur));
  let wrap;
  if (count<12) {
    wrap = new T.Mesh(silk,veil.clone());
    wrap.material.opacity = .72*(1-count/12);
    wrap.rotation.set(.21,-.12,.4,"ZXY");
    group.add(wrap);
  }
  group.dispose = ()=>{
    core.dispose();
    fur.dispose();
    wrap?.material.dispose();
  };
  return group;
}
