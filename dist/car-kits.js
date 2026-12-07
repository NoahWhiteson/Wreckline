import * as THREE from 'three';

const assetUrl='./assets/arroyo-workshop.glb?v=3';
const wheelNames=['Front Left','Front Right','Rear Left','Rear Right'];
const mounts={
  engine:{parent:'Hood assembly',point:[1.48,1.36,0]},
  boost:{parent:'Rear fascia assembly',point:[-2.18,.78,0]},
  front:{parent:'Front bumper assembly',point:[2.20,.88,0]},
  weapon:{parent:'Sprung chassis',point:[-.39,1.94,0]}
};

export const loadCarKits=loader=>loader.loadAsync(assetUrl);
const child=(root,name)=>root.getObjectByName(name.replaceAll(' ','_'))??root.getObjectByName(name);

function plumeMaterial(mesh,clock,intensity){
  mesh.geometry.computeBoundingBox();
  const {min,max}=mesh.geometry.boundingBox;
  return new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    uniforms:{
      clock,intensity,
      hue:{value:mesh.material.emissive.clone()},
      span:{value:new THREE.Vector2(min.y,max.y-min.y)}
    },
    vertexShader:`varying vec3 plumePosition;
      uniform float clock,intensity;
      uniform vec2 span;
      void main(){
        plumePosition=position;
        float t=clamp((position.y-span.x)/span.y,0.,1.);
        vec3 displaced=position;
        displaced.x+=sin(clock*25.-t*9.)*t*t*.053;
        displaced.z+=cos(clock*19.-t*7.)*t*t*.046;
        displaced.y=span.x+(position.y-span.x)*(.48+intensity*.52);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(displaced,1.);
      }`,
    fragmentShader:`varying vec3 plumePosition;
      uniform float clock,intensity;
      uniform vec3 hue;
      uniform vec2 span;
      void main(){
        float t=clamp((plumePosition.y-span.x)/span.y,0.,1.);
        float a=atan(plumePosition.z,plumePosition.x+.00001);
        float bands=sin(t*33.-clock*72.+sin(a*3.+t*20.+clock*11.)*1.5);
        float shear=sin(a*6.-t*42.+clock*45.);
        float filament=.68+bands*.17+shear*.15;
        float breakUp=.84+sin(a*7.+clock*29.+t*22.)*.095;
        float fade=(1.-smoothstep(.24,breakUp,t))*(.62+.38*smoothstep(0.,.08,t));
        vec3 tint=mix(hue,vec3(1.,.88,.71),(1.-t)*filament*.65);
        gl_FragColor=vec4(tint,fade*filament*intensity*.87);
        #include <colorspace_fragment>
      }`
  });
}

export function mountCarKits(root,asset){
  const rolls=wheelNames.map(name=>child(root,name+' Roll'));
  const stock=rolls.map(roll=>roll.children.map(mesh=>[mesh,mesh.visible]));
  const equipped=new Map();
  let previewSlot=null,previewLeft=0,previewDuration=0,steerBeforeTest=null;

  function fit(slot,id){
    const model=asset.scene.getObjectByName(id);
    const clips=asset.animations.filter(animation=>animation.name.startsWith(id+' '));
    const clock={value:0},intensity={value:0};
    const effects=[];
    const parents=slot==='tires'?rolls:[child(root,mounts[slot].parent)];
    const models=parents.map(parent=>{
      const kit=model.clone(true);
      kit.position.set(...(mounts[slot]?.point??[0,0,0]));
      if(slot==='tires'){
        kit.rotation.x=Math.PI/2;
        kit.scale.y=.90;
      }
      kit.traverse(node=>{
        if(!node.isMesh) return;
        let plume=false;
        for(let parent=node;parent!==kit;parent=parent.parent){
          if(parent.name.startsWith(id+'_flame') || parent.name.startsWith(id+'_flash')){
            plume=true;
            break;
          }
        }
        node.castShadow=!plume;
        node.receiveShadow=!plume;
        node.userData.carSlot=slot;
        if(plume){
          node.material=plumeMaterial(node,clock,intensity);
          effects.push(node.material);
        }
      });
      parent.add(kit);
      return kit;
    });
    const mixer=clips.length?new THREE.AnimationMixer(models[0]):null;
    const actions=clips.map(clip=>mixer.clipAction(clip));
    const pose=actions.find(action=>/ (throttle|spool) motion$/.test(action.getClip().name));
    const motion=actions.filter(action=>action!==pose);
    if(pose){
      pose.play();
      pose.paused=true;
    }
    const jets=models[0].getObjectByName(id+'_jets');
    const flash=models[0].getObjectByName(id+'_flash');
    const muzzle=models[0].getObjectByName(id+'_muzzle');
    const carriage=muzzle?.parent;
    const swivel=carriage ? new THREE.Group() : null;
    if(swivel){
      carriage.parent.add(swivel);
      swivel.add(carriage);
      swivel.rotation.order='YXZ';
    }
    if(jets) jets.visible=false;
    if(flash) flash.visible=false;
    for(const action of motion){
      if(slot==='engine' || slot==='boost') action.play();
      else action.setLoop(THREE.LoopOnce,1);
    }
    return {id,models,mixer,motion,pose,jets,flash,muzzle,swivel,clock,intensity,effects,flashLeft:0,travel:0};
  }

  function endTireTest(){
    if(!steerBeforeTest) return;
    for(let i=0;i<2;i++) rolls[i].parent.rotation.y=steerBeforeTest[i];
    steerBeforeTest=null;
  }

  function remove(slot,entry){
    if(slot==='tires') endTireTest();
    entry.mixer?.stopAllAction();
    for(const material of entry.effects) material.dispose();
    for(const model of entry.models) model.removeFromParent();
    equipped.delete(slot);
  }

  function setBuild(build){
    for(const slot of ['tires',...Object.keys(mounts)]){
      const id=build[slot].id;
      const entry=equipped.get(slot);
      if(entry?.id===id || !entry && !id) continue;
      if(entry) remove(slot,entry);
      if(id) equipped.set(slot,fit(slot,id));
      if(slot==='tires'){
        for(const meshes of stock){
          for(const [mesh,visible] of meshes) mesh.visible=visible && !id;
        }
      }
    }
  }

  function trigger(slot){
    const entry=equipped.get(slot);
    if(!entry) return;
    for(const action of entry.motion) action.reset().play();
    if(entry.flash) entry.flashLeft=slot==='weapon'?.093:.15;
  }

  function preview(slot){
    if(!equipped.has(slot)) return;
    endTireTest();
    if(slot==='tires') steerBeforeTest=rolls.slice(0,2).map(roll=>roll.parent.rotation.y);
    previewSlot=slot;
    previewDuration=previewLeft={boost:2.05,tires:1.9,engine:2.25,weapon:.72,front:.75}[slot];
    if(slot==='weapon' || slot==='front') trigger(slot);
  }

  function update(dt,{rpm=1600,throttle=0,boosting=false,idle=true}={}){
    const elapsed=previewDuration-previewLeft;
    if(steerBeforeTest){
      const turn=Math.sin(elapsed*3.8)*Math.sin(Math.PI*elapsed/previewDuration)*.23;
      for(let i=0;i<2;i++) rolls[i].parent.rotation.y=steerBeforeTest[i]+turn;
      const spin=Math.sin(Math.PI*elapsed/previewDuration)*8.1;
      for(const roll of rolls) roll.rotation.z-=dt*spin;
    }
    for(const [slot,entry] of equipped){
      entry.clock.value+=dt;
      const testing=previewSlot===slot && previewLeft>0;
      let rate=1;
      if(slot==='engine'){
        const rev=testing?THREE.MathUtils.smoothstep(elapsed,.08,.67)*(1-THREE.MathUtils.smoothstep(elapsed,1.22,1.94)):throttle;
        entry.travel=THREE.MathUtils.damp(entry.travel,idle || testing?rev:0,8,dt);
        rate=idle || testing ? .30+(testing?rev*1.85:rpm/4750) : 0;
      }
      if(slot==='boost'){
        // Keep the extension and exhaust fading after the driver lets go of boost.
        const active=boosting || testing && elapsed<1.54;
        entry.travel=THREE.MathUtils.damp(entry.travel,Number(active),active?8:9,dt);
        entry.intensity.value=entry.travel;
        if(entry.jets) entry.jets.visible=entry.travel>.025;
      }
      if(entry.pose) entry.pose.time=entry.pose.getClip().duration*Math.min(.9999,entry.travel);
      if(entry.flash){
        entry.flashLeft=Math.max(0,entry.flashLeft-dt);
        entry.flash.visible=entry.flashLeft>0;
        entry.intensity.value=THREE.MathUtils.smoothstep(entry.flashLeft,0,.15);
      }
      entry.mixer?.update(dt*rate);
    }
    previewLeft=Math.max(0,previewLeft-dt);
    if(!previewLeft){
      previewSlot=null;
      endTireTest();
    }
  }

  return {
    setBuild, update, preview, trigger,
    get previewing(){return previewLeft>0;},
    get hasEngine(){return equipped.has('engine');},
    fittedNode(slot){return equipped.get(slot)?.models[0];},
    aimWeapon(yaw,pitch){
      const swivel=equipped.get('weapon')?.swivel;
      if(swivel) swivel.rotation.set(0,-yaw,pitch,'YXZ');
    },
    muzzle(target){return equipped.get('weapon')?.muzzle?.getWorldPosition(target);},
    dispose(){for(const [slot,entry] of equipped) remove(slot,entry);}
  };
}
