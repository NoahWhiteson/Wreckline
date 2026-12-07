import * as THREE from 'three';
import {carParts} from './car-build.js?v=traits-1';

function editablePart(mesh){
  const name=mesh.name.replaceAll('_',' ');
  if(/^Crowned pressed bonnet/.test(name)) return 'hood';
  if(/^Crowned pressed roof/.test(name)) return 'roof';
  if(/^Rear hatch (deck|skin)/.test(name)) return 'trunk';
  if(/^(Interlocking rally tread|Sidewall)/.test(name)) return 'tires';
  return null;
}

function makeFinish(original){
  const material=original.clone();
  const paint={value:new THREE.Color()};
  const opacity={value:0};
  material.onBeforeCompile=(shader,renderer)=>{
    original.onBeforeCompile(shader,renderer);
    shader.uniforms.wrecklinePaint=paint;
    shader.uniforms.wrecklinePaintOpacity=opacity;
    shader.fragmentShader=`uniform vec3 wrecklinePaint;
      uniform float wrecklinePaintOpacity;
      ${shader.fragmentShader}`.replace('#include <roughnessmap_fragment>',`
      float wear=clamp(.65+dot(diffuseColor.rgb,vec3(.2126,.7152,.0722))*.65,.65,1.09);
      diffuseColor.rgb=mix(diffuseColor.rgb,wrecklinePaint*wear,wrecklinePaintOpacity);
      #include <roughnessmap_fragment>
    `);
  };
  material.customProgramCacheKey=()=>`wreckline-finish:${original.customProgramCacheKey()}`;
  return {material,paint,opacity};
}

export function bindCarParts(root){
  const parts=new Map();
  const tint=new THREE.Color('#ffc55e');
  root.traverse(mesh=>{
    if(!mesh.isMesh || Array.isArray(mesh.material)) return;
    const key=editablePart(mesh);
    if(key) parts.set(mesh,{key,stock:mesh.material,finish:null});
  });

  function update(build,{highlight=false,selected=null,painting=false}={}){
    for(const [mesh,part] of parts){
      const {key,stock}=part;
      const choice=build[key];
      const color=choice.paint ?? (choice.upgraded?carParts[key].finish:null);
      const shaded=highlight && !(painting && key===selected);
      if(!color && !shaded){
        mesh.material=stock;
        continue;
      }
      const {material,paint,opacity}=part.finish??=makeFinish(stock);
      opacity.value=color?1:0;
      if(color) paint.value.set(color);
      material.roughness=choice.upgraded && key!=='tires'?Math.min(.47,stock.roughness):stock.roughness;
      material.emissive.copy(shaded?tint:stock.emissive);
      material.emissiveIntensity=shaded?(selected===key ? .24 : .07):stock.emissiveIntensity;
      mesh.material=material;
    }
  }

  return {
    update,
    partOf:mesh=>parts.get(mesh)?.key,
    dispose(){ for(const part of parts.values()) part.finish?.material.dispose(); }
  };
}
