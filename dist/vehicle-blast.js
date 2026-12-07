import * as THREE from 'three';
import {makeBlastVolume} from './blast-fire.js?v=blast-beats-1';

export function isFatalHit(damage,hit,strength,ground){
  return damage>=1 || (!ground && strength>=.90 && hit.normalSpeed>=13);
}

export function createVehicleBlast(scene,asset){
  const active=[], idle=[];
  let flashPower=0;
  const flash=new THREE.PointLight(0xff8b35,0,14,2);
  scene.add(flash);

  function ignite(position){
    let effect=idle.pop();
    if(!effect){
      const flame=asset.scene.clone(true);
      const materials=new Set();
      let seed=0;
      flame.traverse(node=>{
        if(!node.isMesh) return;
        if(node.name.startsWith('Expanding')){
          node.visible=false; // Ground wave uses a terrain-conforming mesh in the game.
          return;
        }
        node.material=makeBlastVolume(node,++seed);
        materials.add(node.material);
      });
      const mixer=new THREE.AnimationMixer(flame);
      const actions=asset.animations.map(clip=>mixer.clipAction(clip).setLoop(THREE.LoopOnce,1));
      const life=Math.max(...asset.animations.map(clip=>clip.duration));
      effect={flame,mixer,materials,actions,life,age:0};
    }
    effect.age=0;
    effect.flame.position.copy(position);
    for(const material of effect.materials) material.uniforms.age.value=0;
    scene.add(effect.flame);
    for(const action of effect.actions){action.reset().play();action.clampWhenFinished=true;}
    effect.mixer.setTime(0);
    active.push(effect);
    flash.position.copy(position);
    flashPower=345;
    flash.intensity=flashPower;
  }

  function recycle(blast){
    blast.mixer.stopAllAction();
    scene.remove(blast.flame);
    if(idle.length<4) idle.push(blast);
    else for(const material of blast.materials) material.dispose();
  }

  function update(dt,firePosition,burnLeft,time){
    flashPower*=Math.exp(-dt*11);
    flash.intensity=flashPower;
    if(flashPower<8 && firePosition){
      const fuel=THREE.MathUtils.smoothstep(burnLeft,0,2);
      flash.position.copy(firePosition);
      flash.intensity=(12+5*Math.sin(time*23)+4*Math.sin(time*37.1))*fuel;
    }
    for(let i=active.length-1;i>=0;i--){
      const blast=active[i];
      blast.age+=dt;
      if(blast.age>=blast.life){
        recycle(blast);
        active.splice(i,1);
        continue;
      }
      blast.mixer.update(dt);
      for(const material of blast.materials) material.uniforms.age.value=blast.age;
    }
  }

  function reset(){
    for(const blast of active)recycle(blast);
    active.length=0;
    flashPower=0;
    flash.intensity=0;
  }

  return {ignite,update,reset};
}
