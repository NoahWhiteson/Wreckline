import * as THREE from 'three';
import {condition,reduceCondition} from './part-health.js?v=1';

const windows={
  Windshield:['Windshield',72],Hatch:['Rear window',54],
  DoorL:['Left door glass',48],DoorR:['Right door glass',48],
  QuarterL:['Left quarter glass',38],QuarterR:['Right quarter glass',38]
};

export function createVehicleWear(scene, terrainHeight) {
  const paintMaterials = /enamel|steel|repair plates|charcoal/i;
  const shardGeometry = new THREE.BufferGeometry();
  shardGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -.5, -.35, 0, .52, -.2, 0, -.18, .66, 0
  ], 3));
  shardGeometry.computeVertexNormals();
  const shardMaterial = new THREE.MeshStandardMaterial({
    color: 0x668891, metalness: .65, roughness: .19, side: THREE.DoubleSide
  });
  const shards = new THREE.InstancedMesh(shardGeometry, shardMaterial, 120);
  shards.count = 0;
  shards.frustumCulled = false;
  scene.add(shards);
  const pieces = [];
  const transform = new THREE.Object3D();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  let seed = 42;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 36; i++) {
    const y = 34 + rand()*60, x = rand()*55, length = 11 + rand()*64;
    ctx.strokeStyle = 'rgba(255,255,255,' + (.16+rand()*.68) + ')';
    ctx.lineWidth = .7 + rand()*2.4;
    ctx.beginPath();
    ctx.moveTo(x,y);
    ctx.lineTo(x+length*.55,y+rand()*5-3);
    ctx.lineTo(x+length,y+rand()*8-4);
    ctx.stroke();
  }
  const abrasion = new THREE.CanvasTexture(canvas);
  const hitCenter = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const cross = new THREE.Vector3();
  const brushSphere = new THREE.Sphere();
  const meshBounds = new THREE.Box3();

  function attach(root) {
    const panes = [], surfaces = [];
    root.traverse(mesh => {
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      if (mesh.name.startsWith('GlassPane_')) {
        const [label,max]=windows[mesh.name.slice('GlassPane_'.length)]??['Window',49];
        panes.push({mesh, material:null, cracks:null, health:condition(label,max), broken:false});
      } else if (paintMaterials.test(mesh.material.name)) surfaces.push(mesh);
    });
    return {panes, surfaces, markings:new Map()};
  }

  function prepareAbrasion(state,mesh){
    const material = mesh.material.clone();
    const centers = Array.from({length:4}, () => new THREE.Vector4(0,0,0,0));
    const across = Array.from({length:4}, () => new THREE.Vector3());
    const along = Array.from({length:4}, () => new THREE.Vector3());
    const baseCompile=mesh.material.onBeforeCompile;
    const baseProgram=mesh.material.customProgramCacheKey();
    material.customProgramCacheKey=()=>baseProgram+' with localized abrasions';
    material.onBeforeCompile = shader => {
      baseCompile(shader);
      Object.assign(shader.uniforms, {
        wearMap:{value:abrasion}, wearCenters:{value:centers},
        wearAlong:{value:along}, wearAcross:{value:across}
      });
      shader.vertexShader = 'varying vec3 wearPosition;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\nwearPosition = transformed;');
      shader.fragmentShader = `varying vec3 wearPosition;
        uniform sampler2D wearMap;
        uniform vec4 wearCenters[4];
        uniform vec3 wearAlong[4], wearAcross[4];
      ` + shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        float wear = 0.0;
        for(int j=0;j<4;j++){
          vec3 delta = wearPosition-wearCenters[j].xyz;
          vec2 uv = vec2(dot(delta,wearAlong[j]),dot(delta,wearAcross[j]))+.5;
          if(wearCenters[j].w>0.0 && distance(delta,vec3(0.0))<wearCenters[j].w &&
            all(greaterThan(uv,vec2(0.0))) && all(lessThan(uv,vec2(1.0)))) {
            float falloff = 1.0-smoothstep(.24,.50,length(uv-.5));
            wear = max(wear,texture2D(wearMap,uv).a*falloff);
          }
        }
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.48,.41,.34),wear*.93);
      `);
    };
    const wear={material,centers,along,across,next:0};
    state.markings.set(mesh,wear);
    return wear;
  }

  function mark(state, point, direction, outward, radius) {
    brushSphere.set(point,radius);
    for (const mesh of state.surfaces) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      meshBounds.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
      if (!meshBounds.intersectsSphere(brushSphere)) continue;
      const wear=state.markings.get(mesh)??prepareAbrasion(state,mesh);
      mesh.material=wear.material;
      const index = wear.next++ % 4;
      mesh.worldToLocal(hitCenter.copy(point));
      mesh.worldToLocal(tangent.copy(point).add(direction)).sub(hitCenter);
      mesh.worldToLocal(normal.copy(point).add(outward)).sub(hitCenter).normalize();
      tangent.addScaledVector(normal,-tangent.dot(normal));
      if (tangent.lengthSq()<.001) tangent.set(1,0,0).addScaledVector(normal,-normal.x);
      if (tangent.lengthSq()<.001) tangent.set(0,0,1);
      tangent.normalize();
      cross.crossVectors(normal,tangent).normalize();
      wear.centers[index].set(hitCenter.x,hitCenter.y,hitCenter.z,radius*1.15);
      wear.along[index].copy(tangent).multiplyScalar(.63/radius);
      wear.across[index].copy(cross).multiplyScalar(1.44/radius);
    }
  }

  const triangle = new THREE.Triangle();
  const localHit = new THREE.Vector3(), nearest = new THREE.Vector3(), bary = new THREE.Vector3();
  const sample = new THREE.Vector3();
  function shatter(pane,outward,velocity){
    if(pane.broken) return;
    pane.broken=true;
    pane.health.hp=0;
    pane.mesh.visible=false;
    const {mesh} = pane;
    const {position} = mesh.geometry.attributes;
    const index = mesh.geometry.index;
    const count = (index?.count ?? position.count)/3;
    for (let i=0;i<26;i++) {
      const j = (i % count)*3;
      const a=rand(), b=rand()*(1-a);
      triangle.a.fromBufferAttribute(position,index ? index.getX(j) : j);
      triangle.b.fromBufferAttribute(position,index ? index.getX(j+1) : j+1);
      triangle.c.fromBufferAttribute(position,index ? index.getX(j+2) : j+2);
      const origin=triangle.a.clone().multiplyScalar(a).addScaledVector(triangle.b,b).addScaledVector(triangle.c,1-a-b);
      mesh.localToWorld(origin);
      const movement=velocity.clone().addScaledVector(outward,1+rand()*4)
        .add(new THREE.Vector3((rand()-.5)*4,rand()*2,(rand()-.5)*4));
      pieces.push({origin,movement,spin:rand()*22-11,angle:rand()*6,size:.035+rand()*.13,age:0});
    }
    if (pieces.length>120) pieces.splice(0,pieces.length-120);
  }

  function shatterAll(state,origin,velocity){
    for(const pane of state.panes){
      pane.mesh.geometry.computeBoundingBox();
      const center=pane.mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
      const direction=pane.mesh.localToWorld(center).sub(origin).normalize();
      shatter(pane,direction,velocity);
    }
  }

  function prepareGlass(pane){
    const segments=Array.from({length:72},()=>new THREE.Vector4());
    const count={value:0};
    const material=pane.mesh.material.clone();
    material.onBeforeCompile=shader=>{
      shader.uniforms.fractureSegments={value:segments};
      shader.uniforms.fractureCount=count;
      shader.vertexShader='varying vec2 glassUV;\n'+shader.vertexShader.replace(
        '#include <uv_vertex>','#include <uv_vertex>\nglassUV=uv;');
      shader.fragmentShader=`varying vec2 glassUV;
        uniform vec4 fractureSegments[72];
        uniform int fractureCount;
      `+shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        vec2 sampleUV=glassUV*vec2(1.45,1.0);
        float edgeWidth=clamp(length(fwidth(sampleUV))*.56,.0002,.025);
        float fracture=0.0;
        for(int i=0;i<72;i++){
          if(i>=fractureCount) break;
          vec4 line=fractureSegments[i];
          vec2 start=line.xy*vec2(1.45,1.0);
          vec2 ray=line.zw*vec2(1.45,1.0)-start;
          vec2 delta=sampleUV-start;
          float t=clamp(dot(delta,ray)/max(dot(ray,ray),.00001),0.0,1.0);
          float radius=mix(.0028,.0010,t);
          float dist=length(delta-ray*t);
          fracture=max(fracture,(1.0-smoothstep(max(0.0,radius-edgeWidth),radius+edgeWidth,dist))
            *min(1.0,radius*1.75/edgeWidth));
        }
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.38,.50,.56),fracture*.76);
      `).replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,.67,fracture);
      `).replace('#include <metalnessmap_fragment>',`
        #include <metalnessmap_fragment>
        metalnessFactor=mix(metalnessFactor,.04,fracture);
      `);
    };
    pane.material=material;
    pane.cracks={segments,count,next:0,origins:[]};
  }

  function stageMaterials(state){
    const original=[];
    for(const pane of state.panes){
      if(pane.broken) continue;
      if(!pane.cracks) prepareGlass(pane);
      original.push([pane.mesh,pane.mesh.material]);
      pane.mesh.material=pane.material;
    }
    for(const mesh of state.surfaces){
      if(!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const prepared=state.markings.get(mesh)??prepareAbrasion(state,mesh);
      original.push([mesh,mesh.material]);
      mesh.material=prepared.material;
    }
    return ()=>{for(const [mesh,material] of original) mesh.material=material;};
  }

  function glassImpact(state, point, outward, strength, velocity) {
    let hitPane = null, distance = Infinity, u = .5, v = .5;
    for (const pane of state.panes) {
      if (pane.broken) continue;
      const {mesh} = pane;
      const {position,uv} = mesh.geometry.attributes;
      const index = mesh.geometry.index;
      localHit.copy(point);
      mesh.worldToLocal(localHit);
      for (let i = 0; i < (index?.count ?? position.count); i+=3) {
        const a=index ? index.getX(i) : i, b=index ? index.getX(i+1) : i+1, c=index ? index.getX(i+2) : i+2;
        triangle.a.fromBufferAttribute(position,a);
        triangle.b.fromBufferAttribute(position,b);
        triangle.c.fromBufferAttribute(position,c);
        triangle.closestPointToPoint(localHit,nearest);
        const dist = mesh.localToWorld(sample.copy(nearest)).distanceTo(point);
        if (dist >= distance) continue;
        distance=dist;
        hitPane=pane;
        triangle.getBarycoord(nearest,bary);
        u=uv.getX(a)*bary.x+uv.getX(b)*bary.y+uv.getX(c)*bary.z;
        v=uv.getY(a)*bary.x+uv.getY(b)*bary.y+uv.getY(c)*bary.z;
      }
    }
    if (!hitPane || distance>1.58 || strength<.06) return;
    const health=hitPane.health;
    if(reduceCondition(health,strength*100*(1-distance*.26))){
      shatter(hitPane,outward,velocity);
      return health;
    }
    if(health.max-health.hp<7.5) return health;
    if (!hitPane.cracks) prepareGlass(hitPane);
    hitPane.mesh.material=hitPane.material;
    const cracks=hitPane.cracks;
    const origin=new THREE.Vector2(THREE.MathUtils.clamp(u,.018,.982),THREE.MathUtils.clamp(v,.018,.982));
    if(cracks.origins.some(existing=>existing.distanceToSquared(origin)<.0012)) return health;
    cracks.origins.push(origin);
    const add=(a,b)=>{
      cracks.segments[cracks.next].set(a.x,a.y,b.x,b.y);
      cracks.next=(cracks.next+1)%cracks.segments.length;
      cracks.count.value=Math.min(cracks.count.value+1,cracks.segments.length);
    };
    const rays=[];
    const offset=rand()*Math.PI*2;
    for(let i=0;i<8;i++){
      const angle=offset+i*Math.PI/4+(rand()-.5)*.49;
      const direction=new THREE.Vector2(Math.cos(angle)*.72,Math.sin(angle));
      const length=.13+rand()*.35+strength*.17;
      const elbow=origin.clone().addScaledVector(direction,length*.42);
      const tip=origin.clone().addScaledVector(direction,length);
      elbow.addScaledVector(new THREE.Vector2(-direction.y,direction.x),(rand()-.5)*.055);
      add(origin,elbow);
      add(elbow,tip);
      const fork=elbow.clone().addScaledVector(direction,length*.37);
      fork.addScaledVector(new THREE.Vector2(-direction.y,direction.x),(rand()-.5)*.20);
      add(elbow,fork);
      rays.push(elbow);
    }
    for(let i=0;i<rays.length;i++){
      if(rand()>.23) add(rays[i],rays[(i+1)%rays.length]);
    }
    return health;
  }

  function update(dt) {
    for (let i=pieces.length-1;i>=0;i--) {
      const part=pieces[i];
      part.age+=dt;
      if (part.age>1.65) { pieces.splice(i,1); continue; }
      part.origin.addScaledVector(part.movement,dt);
      part.movement.multiplyScalar(Math.exp(-dt*.7));
      part.movement.y-=9.81*dt;
      const floor=terrainHeight(part.origin.x,part.origin.z)+.04;
      if (part.origin.y<floor) {
        part.origin.y=floor;
        part.movement.y=Math.abs(part.movement.y)*.28;
        part.movement.x*=.64;
        part.movement.z*=.64;
      }
      part.angle+=part.spin*dt;
      transform.position.copy(part.origin);
      transform.rotation.set(part.angle,part.angle*.73,part.angle*1.5);
      transform.scale.setScalar(part.size*Math.min(1,(1.65-part.age)*5));
      transform.updateMatrix();
      shards.setMatrixAt(i,transform.matrix);
    }
    shards.count=pieces.length;
    shards.instanceMatrix.needsUpdate=true;
  }

  function dispose(state) {
    for (const pane of state.panes) {
      pane.material?.dispose();
    }
    for (const entry of state.markings.values()) entry.material.dispose();
  }

  return {attach,stageMaterials,mark,glassImpact,shatterAll,update,dispose,reset:()=>{pieces.length=0; shards.count=0;}};
}
