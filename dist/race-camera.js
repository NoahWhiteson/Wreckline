import * as THREE from 'three';

const views=['Side','Chase','Hood'];
const {clamp,lerp}=THREE.MathUtils;
const followDelayMs=160;
const boostRise=10;
const boostRelease=6;
const maxFollowLag=3;

export function createRaceCamera(camera,terrainHeight,map,{preview=false}={}){
  const eye=new THREE.Vector3();
  const focus=new THREE.Vector3();
  const facing=new THREE.Vector3();
  const followPosition=new THREE.Vector3();
  const history=[];
  let selected=0,previousView=-1,yaw=0,boostAmount=0;

  function sampleFollowPosition(position,now){
    history.push({time:now,x:position.x,y:position.y,z:position.z});
    const target=now-followDelayMs;
    while(history.length>1 && history[1].time<=target) history.shift();
    const [earlier,later]=history;
    if(later && target>earlier.time){
      const t=(target-earlier.time)/(later.time-earlier.time);
      followPosition.set(lerp(earlier.x,later.x,t),lerp(earlier.y,later.y,t),lerp(earlier.z,later.z,t));
    }else{
      followPosition.set(earlier.x,earlier.y,earlier.z);
    }
    return followPosition.sub(position).clampLength(0,maxFollowLag).add(position);
  }

  function sideView(pos,anchor,ground,speed,shake,now,portrait){
    const grass=map==='grass';
    const basin=map==='basin';
    const distance=grass?(portrait?14.2:11.5):basin?(portrait?15.1:13.7):(portrait?15:14.15);
    const anchorGround=terrainHeight(anchor.x,anchor.z);
    eye.set(anchor.x-(grass?.86:2.38)+Math.sin(now*.089)*shake,
      Math.max(anchorGround+(grass?2.70:basin?3.05:4.28),anchor.y+(grass?2.6:3.2))+shake*Math.cos(now*.13),
      anchor.z+distance+Math.min(grass?1.34:2.8,speed*.056)+boostAmount*.58);
    eye.y=Math.max(eye.y,terrainHeight(eye.x,eye.z)+(grass?1.08:1.65));
    focus.set(pos.x+(portrait?.19:grass?.30:1.51)+Math.min(.75,speed*.024),
      Math.max(ground+(basin?1.46:.84),pos.y+(grass?1.23:1.11)),pos.z-.8);
    if(preview){
      eye.set(pos.x+5.8+shake*.5,ground+3.35+shake*.61,pos.z+10.1);
      focus.set(pos.x+.15,ground+1.63,pos.z);
    }
    return portrait?46:36;
  }

  function chaseView(pos,anchor,speed,portrait){
    const x=Math.cos(yaw),z=Math.sin(yaw);
    const distance=(portrait?7.7:6.8)+Math.min(1.9,speed*.037)+boostAmount*.78;
    const lagDistance=Math.hypot(pos.x-anchor.x,pos.z-anchor.z);
    // Keep the higher-speed chase angle above the car's dust trail.
    const height=3.08+lagDistance*.85;
    eye.set(anchor.x-x*distance-z*.28,Math.max(anchor.y,terrainHeight(anchor.x,anchor.z))+height,
      anchor.z-z*distance+x*.28);
    focus.set(pos.x+x*4.7,pos.y+1.24,pos.z+z*4.7);
    focus.y=Math.max(focus.y,terrainHeight(focus.x,focus.z)+.42);
    // Lift the camera enough to clear any dune between it and the car.
    for(const fraction of [.35,.65,1]){
      const height=terrainHeight(lerp(focus.x,eye.x,fraction),lerp(focus.z,eye.z,fraction))+.65;
      eye.y=Math.max(eye.y,focus.y+(height-focus.y)/fraction);
    }
    return portrait?56:48;
  }

  function hoodView(player,portrait){
    // Mount just above the windshield cowl so the nose stays in frame.
    eye.set(.91-boostAmount*.13,1.72+boostAmount*.035,0).applyQuaternion(player.rotation).add(player.position);
    eye.y=Math.max(eye.y,terrainHeight(eye.x,eye.z)+.34);
    focus.set(eye.x+Math.cos(yaw)*23,eye.y+(clamp(facing.y,-.22,.24)*.53-.055)*23,
      eye.z+Math.sin(yaw)*23);
    return portrait?65:53;
  }

  return {
    cycle(){
      selected=(selected+1)%views.length;
      previousView=-1;
      return views[selected];
    },
    reset(){
      previousView=-1;
      history.length=0;
      boostAmount=0;
    },
    update(player,{ground,speed,shake,now,dt,boosting=false}){
      const boostTarget=Number(boosting && !preview);
      const rate=boostTarget>boostAmount?boostRise:boostRelease;
      boostAmount=THREE.MathUtils.damp(boostAmount,boostTarget,rate,dt);
      if(boostAmount<.001) boostAmount=0;
      const portrait=camera.aspect<1.05;
      // Delay the follow point while aiming at the current car position.
      const anchor=preview?player.position:sampleFollowPosition(player.position,now);
      // A hood mount can end up inside the car during a rollover or wreck.
      const view=selected===2 && (player.exploded || player.sim.up.y<.38)?1:selected;
      const cut=previousView!==view;
      let fov;
      if(view===0){
        fov=sideView(player.position,anchor,ground,speed,shake,now,portrait);
      }else{
        facing.set(1,0,0).applyQuaternion(player.rotation);
        if(Math.hypot(facing.x,facing.z)>.16){
          const heading=Math.atan2(facing.z,facing.x);
          const change=Math.atan2(Math.sin(heading-yaw),Math.cos(heading-yaw));
          yaw=cut?heading:yaw+change*(1-Math.exp(-dt*(view===2?20:9)));
        }
        fov=view===2?hoodView(player,portrait):chaseView(player.position,anchor,speed,portrait);
      }
      if(preview && !cut) camera.position.lerp(eye,1-Math.exp(-dt*6.8));
      else camera.position.copy(eye);
      camera.lookAt(focus);
      if(camera.fov!==fov){
        camera.fov=fov;
        camera.updateProjectionMatrix();
      }
      previousView=view;
      return boostAmount;
    }
  };
}
