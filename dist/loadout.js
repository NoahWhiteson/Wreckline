import * as THREE from 'three';

import {factoryBoost,factoryPulse} from './car-build.js?v=mounted-1';
const weapons={
  pulse:factoryPulse,
  smoke:{charges:2,cooldown:5.5},
  guard:{charges:1,cooldown:3.4}
};
const {clamp}=THREE.MathUtils;

export function createLoadout(scene,terrainHeight,maps,announce,gun) {
  const tool=Object.fromEntries(Object.entries(weapons).map(([name,spec])=>[name,{...spec,left:spec.charges,delay:0,failed:false}]));
  const state={fuel:1,boosting:false,tool,available:false,boostAvailable:false,selected:'pulse',guard:0,gun:gun?.state};
  const requests=new Set();
  const pulse=new THREE.Mesh(
    new THREE.RingGeometry(.84,1,64).rotateX(-Math.PI/2),
    new THREE.MeshBasicMaterial({color:0xc6a2ff,transparent:true,depthWrite:false,side:THREE.DoubleSide})
  );
  pulse.visible=false;
  scene.add(pulse);
  const sprites=maps.length?Array.from({length:12},(_,i)=>{
    const sprite=new THREE.Sprite(new THREE.SpriteMaterial({
      map:maps[i%maps.length],color:0xa385db,transparent:true,opacity:0,depthWrite:false,fog:true
    }));
    sprite.visible=false;
    scene.add(sprite);
    return sprite;
  }):[];
  let recharge=0,empty=false,pulseAge=10;
  const smoke={age:10,x:0,z:0};
  const life=3.8;

  function reset() {
    requests.clear();
    state.fuel=1;
    state.boosting=false;
    state.available=false;
    state.boostAvailable=false;
    state.selected='pulse';
    state.guard=0;
    empty=false;
    recharge=0;
    pulseAge=smoke.age=10;
    gun?.reset();
    pulse.visible=false;
    for(const sprite of sprites) sprite.visible=false;
    for(const item of Object.values(tool)) {
      item.left=item.charges;
      item.delay=0;
      item.failed=false;
    }
    announce('');
  }

  function triggerPulse(player,rivals,time) {
    const pos=player.sim.rigid.translation();
    pulse.position.set(pos.x,terrainHeight(pos.x,pos.z)+.40,pos.z);
    pulseAge=0;
    let total=0;
    for(const rival of rivals) {
      if(rival===player || rival.finishTime!==null) continue;
      const body=rival.sim.rigid;
      const p=body.translation();
      const distance=Math.hypot(p.x-pos.x,p.z-pos.z);
      if(distance>factoryPulse.range || Math.abs(p.y-pos.y)>4) continue;
      const v=body.linvel();
      const scale=body.mass()*(factoryPulse.minSlow+(1-distance/factoryPulse.range)*(factoryPulse.maxSlow-factoryPulse.minSlow));
      body.applyImpulse({x:-v.x*scale,y:0,z:-v.z*scale},true);
      rival.disruptedUntil=Math.max(rival.disruptedUntil,time+factoryPulse.disable);
      total++;
    }
    announce(total ? 'Pulse hit '+total+(total===1?' rival':' rivals') : 'Pulse fired');
  }

  function triggerSmoke(player) {
    const pos=player.sim.rigid.translation();
    const direction=player.sim.heading;
    smoke.age=0;
    smoke.x=pos.x-direction.x*2.6;
    smoke.z=pos.z-direction.z*2.6;
    announce('Smoke deployed');
  }

  function step(dt,time,player,rivals,input,boost=factoryBoost) {
    state.available=input.live;
    state.boostAvailable=input.live && player.partHealth.boost.hp>0;
    tool.pulse.failed=Boolean(gun) || player.partHealth.weapon.hp===0;
    tool.smoke.failed=player.partHealth.smoke.hp===0;
    tool.guard.failed=player.partHealth.guard.hp===0;
    state.guard=tool.guard.failed?0:Math.max(0,state.guard-dt);
    state.boosting=state.boostAvailable && input.gas && input.boost && !empty && state.fuel>0;
    if(state.boosting){
      state.fuel=Math.max(0,state.fuel-dt*boost.drain);
      recharge=.85;
      empty=state.fuel<=0;
    } else if(state.boostAvailable) {
      recharge=Math.max(0,recharge-dt);
      if(!recharge) state.fuel=Math.min(1,state.fuel+dt*boost.refill);
      if(!input.boost && state.fuel>.12) empty=false;
    }
    for(const item of Object.values(tool)) item.delay=Math.max(0,item.delay-dt);
    for(const name of requests){
      if(name==='gun'){
        if(input.live && player.partHealth.weapon.hp>0) gun?.start();
        continue;
      }
      const item=tool[name];
      if(!input.live || !item || item.failed || !item.left || item.delay>0) continue;
      item.left--;
      item.delay=item.cooldown;
      state.selected=name;
      if(name==='pulse') triggerPulse(player,rivals,time);
      if(name==='smoke') triggerSmoke(player);
      if(name==='guard'){
        state.guard=item.cooldown;
        announce('Guard active');
      }
    }
    requests.clear();
    pulseAge+=dt;
    gun?.step(dt,time,player,rivals,input.live,input.steer);
    smoke.age+=dt;
    if(smoke.age>=life) return;
    for(const rival of rivals){
      if(rival===player || rival.finishTime!==null) continue;
      const p=rival.sim.rigid.translation();
      if(Math.hypot(p.x-smoke.x,p.z-smoke.z)<5.8 && Math.abs(p.y-terrainHeight(smoke.x,smoke.z))<4.6)
        rival.disruptedUntil=Math.max(rival.disruptedUntil,time+.74);
    }
  }

  function draw(view,dt) {
    gun?.draw(dt);
    pulse.visible=pulseAge<.38;
    if(pulse.visible){
      pulse.scale.setScalar(1.5+15*pulseAge/.38);
      pulse.material.opacity=.82*(1-pulseAge/.38);
    }
    const open=clamp(smoke.age/life,0,1);
    sprites.forEach((sprite,i)=>{
      sprite.visible=smoke.age<life;
      if(!sprite.visible) return;
      const a=i*Math.PI*2/sprites.length;
      const span=(i%3+1)*(.73+open*.82);
      const x=smoke.x+Math.cos(a)*span+open*.65;
      const z=smoke.z+Math.sin(a)*span;
      sprite.position.set(x,terrainHeight(x,z)+1.01+open*.75+(i%3)*.23,z);
      const size=(2.8+(i%4)*.32)*(1+open*.44);
      sprite.scale.set(size*1.31,size,1);
      sprite.visible=view.includesSprite(sprite);
      if(sprite.visible) sprite.material.opacity=.69*(1-open)*Math.min(1,.31+smoke.age*4);
    });
  }

  return {state,reset,step,draw,request:name=>requests.add(name)};
}
