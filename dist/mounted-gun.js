import * as THREE from 'three';

export const gunBurstSeconds=3;
export const gunReloadSeconds=20;
const {clamp,damp}=THREE.MathUtils;
const up=new THREE.Vector3(0,1,0);

export function createMountedGun(scene,spec,cast,onHit,onFire){
  const state={label:spec.label,active:0,reload:0,failed:false,duration:gunBurstSeconds,reloadTime:gunReloadSeconds};
  const shell=new THREE.CylinderGeometry(.027,.010,1,6);
  const tracers=Array.from({length:20},()=>{
    const material=new THREE.MeshBasicMaterial({color:spec.color,transparent:true,depthWrite:false,
      toneMapped:false,blending:THREE.AdditiveBlending});
    const glow=new THREE.Mesh(shell,material);
    const core=new THREE.Mesh(shell,new THREE.MeshBasicMaterial({color:0xfff6db,transparent:true,
      depthWrite:false,toneMapped:false,blending:THREE.AdditiveBlending}));
    glow.visible=core.visible=false;
    scene.add(glow,core);
    return {glow,core,start:new THREE.Vector3(),direction:new THREE.Vector3(),age:1,distance:0};
  });
  const rotation=new THREE.Quaternion(),inverse=new THREE.Quaternion();
  const origin=new THREE.Vector3(),muzzle=new THREE.Vector3(),neutral=new THREE.Vector3();
  const point=new THREE.Vector3(),ray=new THREE.Vector3(),local=new THREE.Vector3();
  const direction=new THREE.Vector3(),lateral=new THREE.Vector3(),vertical=new THREE.Vector3();
  let cursor=0,shotNumber=0,untilShot=0,untilScan=0,yaw=0,pitch=0,assistYaw=0,assistPitch=0;

  function reset(){
    state.active=state.reload=0;
    state.failed=false;
    untilShot=untilScan=yaw=pitch=assistYaw=assistPitch=shotNumber=0;
    for(const tracer of tracers){
      tracer.age=1;
      tracer.glow.visible=tracer.core.visible=false;
    }
  }

  function start(){
    if(state.failed || state.reload>0 || state.active>0) return false;
    state.active=gunBurstSeconds;
    untilShot=untilScan=0;
    return true;
  }

  function aimVector(out,yawAngle,pitchAngle){
    const radius=Math.cos(pitchAngle);
    return out.set(Math.cos(yawAngle)*radius,Math.sin(pitchAngle),Math.sin(yawAngle)*radius).applyQuaternion(rotation);
  }

  function scan(player,rivals,manualYaw){
    aimVector(neutral,manualYaw,-.038);
    let best=Infinity;
    assistYaw=manualYaw;
    assistPitch=-.038;
    for(const rival of rivals){
      if(rival===player || rival.exploded || rival.finishTime!==null) continue;
      for(let i=-1;i<4;i++){
        const tire=i>=0?rival.sim.tires[i]:null;
        if(tire && (rival.sim.loss[i] || tire.flat)) continue;
        if(tire) point.copy(tire.collider.translation());
        else point.copy(rival.sim.rigid.translation()).y+=1.04;
        ray.subVectors(point,origin);
        const distance=ray.length();
        if(distance<.7 || distance>spec.range) continue;
        ray.divideScalar(distance);
        const alignment=neutral.dot(ray);
        if(alignment<.916) continue;
        const score=(1-alignment)*4+distance/spec.range*.20-(tire ? .072 : 0);
        if(score>=best) continue;
        const hit=cast(origin,ray,distance+.08,player.sim);
        if(!hit || !rival.sim.handles.has(hit.collider.handle) ||
          (tire && hit.collider.handle!==tire.collider.handle)) continue;
        best=score;
        local.copy(ray).applyQuaternion(inverse);
        assistYaw=clamp(Math.atan2(local.z,local.x),-.64,.64);
        assistPitch=clamp(Math.asin(clamp(local.y,-1,1)),-.42,.24);
      }
    }
  }

  function fire(player,rivals,time){
    shotNumber++;
    aimVector(direction,yaw,pitch);
    lateral.crossVectors(direction,up).normalize();
    vertical.crossVectors(lateral,direction).normalize();
    // Deliberate spread keeps the assist from landing every shot.
    const scatter=spec.scatter*(.63+(shotNumber%5)*.17);
    direction.addScaledVector(lateral,Math.sin(shotNumber*2.399)*scatter)
      .addScaledVector(vertical,Math.sin(shotNumber*4.571)*scatter*.78).normalize();
    if(player.kits?.muzzle(muzzle)) muzzle.sub(player.position).add(player.sim.rigid.translation());
    else muzzle.copy(origin);
    if(spec.barrels===2) muzzle.addScaledVector(lateral,(shotNumber%2===0?1:-1)*.195);
    const hit=cast(muzzle,direction,spec.range,player.sim);
    const distance=hit?.timeOfImpact??spec.range;
    const tracer=tracers[cursor++%tracers.length];
    tracer.start.copy(muzzle);
    tracer.direction.copy(direction);
    tracer.age=0;
    tracer.distance=distance;
    player.kits?.trigger('weapon');
    onFire?.(spec);
    if(hit){
      const rival=rivals.find(driver=>driver!==player && driver.sim.handles.has(hit.collider.handle));
      const part=rival?.sim.partHandles.get(hit.collider.handle);
      point.copy(muzzle).addScaledVector(direction,distance);
      onHit?.(rival,part,point,hit.normal,spec,time);
    }
  }

  function step(dt,time,player,rivals,live,steer=0){
    state.failed=player.partHealth.weapon.hp<=0;
    if(state.reload>0) state.reload=Math.max(0,state.reload-dt);
    if(state.reload<1e-6) state.reload=0;
    if(!live || state.failed){
      if(state.active>0) state.reload=gunReloadSeconds;
      state.active=0;
    }
    if(!state.active){
      if(yaw || pitch){
        yaw=Math.abs(yaw)<.001?0:damp(yaw,0,7,dt);
        pitch=Math.abs(pitch)<.001?0:damp(pitch,0,7,dt);
        player.kits?.aimWeapon(yaw,pitch);
      }
      return;
    }
    rotation.copy(player.sim.rigid.rotation());
    inverse.copy(rotation).invert();
    origin.set(.12,2.16,0).applyQuaternion(rotation).add(player.sim.rigid.translation());
    const manualYaw=steer*.30;
    untilScan-=dt;
    if(untilScan<=0){
      scan(player,rivals,manualYaw);
      untilScan=.082;
    }
    yaw=damp(yaw,assistYaw,10,dt);
    pitch=damp(pitch,assistPitch,10,dt);
    player.kits?.aimWeapon(yaw,pitch);
    untilShot-=dt;
    if(untilShot<=0){
      fire(player,rivals,time);
      untilShot+=spec.interval;
    }
    state.active=Math.max(0,state.active-dt);
    if(state.active<1e-6){
      state.active=0;
      state.reload=gunReloadSeconds;
    }
  }

  function draw(dt){
    for(const tracer of tracers){
      tracer.glow.visible=tracer.core.visible=false;
      if(tracer.age>.42) continue;
      tracer.age+=dt;
      const traveled=tracer.age*188;
      const head=Math.min(traveled,tracer.distance);
      const tail=Math.max(0,traveled-10.4);
      if(head<=tail) continue;
      const {glow,core,start,direction:heading}=tracer;
      const fade=Math.min(1,(head-tail)/4.2);
      glow.visible=core.visible=true;
      glow.position.copy(start).addScaledVector(heading,(head+tail)*.5);
      glow.quaternion.setFromUnitVectors(up,heading);
      glow.scale.set(1.48,head-tail,1.48);
      glow.material.opacity=fade*.53;
      core.position.copy(glow.position);
      core.quaternion.copy(glow.quaternion);
      core.scale.set(.50,head-tail,.50);
      core.material.opacity=fade*.94;
    }
  }

  return {state,reset,start,step,draw};
}
