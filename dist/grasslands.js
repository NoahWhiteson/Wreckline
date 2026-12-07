import * as THREE from 'three';
import {mergeGeometries} from './vendor/BufferGeometryUtils.js';

const point=(x,z)=>({x,z});
const trees=[
  point(-29,-15),point(-20,-18),point(2,-29),point(10,-35),point(31,-14),point(44,-22),
  point(63,-32),point(81,-25),point(101,-39),point(121,-26),point(142,-34),point(162,-23),
  point(180,-33),point(198,-23),point(214,-41),point(-214,-29),point(-192,-31),point(-161,-28),
  point(-137,-43),point(-102,-26),point(-71,-19),point(-56,-35),
  point(26,-104),point(50,-92),point(84,-138),point(118,-110),point(168,-116),
  point(-35,-111),point(-81,-115),point(-116,-94),point(-156,-142),point(-200,-110),
  point(-38,91),point(-6,85),point(33,97),point(81,88),point(127,105),point(177,87),
  point(-66,115),point(-121,89),point(-155,101),point(-212,105)
];

function seeded(seed) {
  return ()=>{
    seed=(Math.imul(seed,1664525)+1013904223)|0;
    return (seed>>>0)/4294967296;
  };
}

function components(object) {
  object.updateMatrixWorld(true);
  const parts=new Map();
  const local=new THREE.Matrix4();
  const inverse=object.matrixWorld.clone().invert();
  object.traverse(mesh=>{
    if(!mesh.isMesh) return;
    const geometry=mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    for(const name of Object.keys(geometry.attributes)){
      if(name!=='position' && name!=='normal') geometry.deleteAttribute(name);
    }
    geometry.applyMatrix4(local.multiplyMatrices(inverse,mesh.matrixWorld));
    const material=mesh.material;
    if(!parts.has(material)) parts.set(material,[]);
    parts.get(material).push(geometry);
  });
  return [...parts].map(([material,geometries])=>{
    if(geometries.length===1) return [material,geometries[0]];
    const merged=mergeGeometries(geometries);
    geometries.forEach(geometry=>geometry.dispose());
    return [material,merged];
  });
}

function installWind(material,time) {
  material.side=THREE.DoubleSide;
  material.onBeforeCompile=shader=>{
    shader.uniforms.meadowTime=time;
    shader.vertexShader='uniform float meadowTime;\nvarying float bladeHeight;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       bladeHeight=clamp(position.y*3.1,0.,1.);
       vec3 anchor=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;
       float wind=sin(anchor.x*.179+anchor.z*.229-meadowTime*2.7);
       transformed.x+=wind*bladeHeight*bladeHeight*.126;
       transformed.z+=wind*bladeHeight*bladeHeight*.069;`
    );
    shader.fragmentShader='varying float bladeHeight;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>',
      '#include <color_fragment>\ndiffuseColor.rgb*=mix(vec3(.46,.68,.52),vec3(1.25,1.09,.71),bladeHeight);'
    );
  };
}

export function createGrasslandDressing(scene,asset,height,physics) {
  const clock={value:0};
  const transform=new THREE.Object3D();
  const find=name=>asset.getObjectByName(name.replaceAll(' ','_')) || asset.getObjectByName(name);
  function batch(name,count,shadows=false,wind=false){
    return components(find(name)).map(([material,geometry])=>{
      const paint=material.clone();
      if(wind) installWind(paint,clock);
      else if(name==='Meadow pennant' || name==='Buttercups' || name==='Checkered Ribbon') paint.side=THREE.DoubleSide;
      const instances=new THREE.InstancedMesh(geometry,paint,count);
      instances.frustumCulled=false;
      instances.castShadow=shadows;
      instances.receiveShadow=true;
      instances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      instances.count=0;
      scene.add(instances);
      return instances;
    });
  }
  function setAt(items,index,x,y,z,scale,rotation=0) {
    transform.position.set(x,y,z);
    transform.rotation.y=rotation;
    transform.scale.setScalar(scale);
    transform.updateMatrix();
    for(const mesh of items) mesh.setMatrixAt(index,transform.matrix);
  }
  function finalize(items,count) {
    for(const mesh of items){
      mesh.count=count;
      mesh.instanceMatrix.needsUpdate=true;
    }
  }
  const blades=batch('Grass patch',6500,false,true);
  const flowers=batch('Buttercups',520);
  const oaks=[batch('Oak 1',trees.length,true),batch('Oak 2',trees.length,true)];
  const pennants=batch('Meadow pennant',34,true);
  const gate=batch('Checkered Ribbon',18,true);
  const bluffs=batch('Orchid Bluff',10,true);
  const trunk=new THREE.CylinderGeometry(.22,.35,4.15,8).translate(0,1.98,0);
  const origin=new THREE.Vector3(),scale=new THREE.Vector3();
  const rotation=new THREE.Quaternion();
  const collisions=new Map();
  const treePositions=[];
  let cell='',propsCell='';
  const wrap=(coordinate,reference)=>coordinate+Math.round((reference-coordinate)/480)*480;

  function scatter(pos) {
    const cx=Math.floor(pos.x/11),cz=Math.floor(pos.z/11);
    const next=cx+','+cz;
    if(next===cell) return;
    cell=next;
    let grass=0,blooms=0;
    for(let z=cz-3;z<=cz+3;z++) for(let x=cx-3;x<=cx+3;x++){
      const random=seeded(Math.imul(x,59082791)^Math.imul(z,96574813));
      for(let n=0;n<128;n++){
        const xx=(x+random())*11,zz=(z+random())*11;
        const center=16+6*Math.sin(xx*.018);
        const fairway=Math.abs(zz-center)<10;
        if(fairway && random()<.29) continue;
        const size=(fairway?.43:.69)+random()*.70;
        setAt(blades,grass++,xx,height(xx,zz)+.007,zz,size,random()*Math.PI*2);
        if(!fairway && random()<.15 && blooms<520)
          setAt(flowers,blooms++,xx+.35,height(xx+.35,zz),zz,size);
      }
    }
    finalize(blades,grass);
    finalize(flowers,blooms);
  }

  function placeScenery(pos) {
    const key=[Math.floor(pos.x/24),Math.floor(pos.z/24)].join(',');
    if(key===propsCell) return;
    propsCell=key;
    treePositions.length=0;
    const counts=[0,0];
    trees.forEach(({x,z},index)=>{
      const wx=wrap(x,pos.x),wz=wrap(z,pos.z);
      const y=height(wx,wz)-.055;
      const size=1.08+(index%7)*.162;
      setAt(oaks[index%2],counts[index%2]++,wx,y,wz,size,index*.9);
      treePositions.push({wx,y,wz,size});
    });
    oaks.forEach((meshes,i)=>finalize(meshes,counts[i]));
    for(let i=0;i<34;i++){
      const x=wrap(i*14-224,pos.x);
      const z=wrap(i%2?40:-1,pos.z);
      setAt(pennants,i,x,height(x,z),z,.80+(i%3)*.095,i%2?-.38:.25);
    }
    finalize(pennants,34);
    for(let i=0;i<18;i++){
      const x=wrap(i*28-9,pos.x);
      const z=wrap(i%2?-21:-11,pos.z);
      setAt(gate,i,x,height(x,z),z,.72+(i%3)*.13,Math.PI*.49);
    }
    finalize(gate,18);
    for(let i=0;i<10;i++){
      const x=wrap(i*57-17,pos.x);
      const z=wrap(-(i%2===0?122:160),pos.z);
      setAt(bluffs,i,x,height(x,z)-.7,z,1.32+(i%3)*.24,i*.47);
    }
    finalize(bluffs,10);
  }

  function keepTrunks(pos) {
    const near=new Set();
    for(const {wx,y,wz,size} of treePositions){
      if(Math.hypot(wx-pos.x,wz-pos.z)>43) continue;
      const key=wx+','+wz;
      near.add(key);
      if(!collisions.has(key)){
        origin.set(wx,y,wz);
        scale.setScalar(size);
        collisions.set(key,physics.addLandmark(trunk,origin,rotation,scale));
      }
    }
    for(const [key,collider] of collisions){
      if(near.has(key)) continue;
      physics.removeLandmark(collider);
      collisions.delete(key);
    }
  }

  return (pos,time,update)=>{
    clock.value=time;
    if(update){
      scatter(pos);
      placeScenery(pos);
      keepTrunks(pos);
    }
  };
}
