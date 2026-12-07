import * as THREE from 'three';
import RAPIER from './vendor/rapier.mjs';
import {factoryCar} from './car-build.js?v=mounted-1';

export const STEP = 1 / 120;
export const RADIUS = .424;
const FLAT_RADIUS=.348;
const WHEEL_INERTIA=7.1;
export const WHEEL_MASS=factoryCar.wheelMass;
const TRAVEL = .16;
const REST = .42;
const HARDPOINT = 1.03;
const WHEEL_Z = .954;
const GEARS = [3.30,2.15,1.54,1.16,.89];
const FINAL_DRIVE = 3.64;
const IDLE = 990;
const REDLINE = 6550;
const clamp = THREE.MathUtils.clamp;
const damp = THREE.MathUtils.damp;
const pack = (own, collidesWith) => (own << 16) | collidesWith;
const TERRAIN = 1, TRUCK = 2, DEBRIS = 4, TIRE = 8;
export const PANELS={
  front:{name:'Front bumper assembly',at:[2.16,.97,0],size:[.13,.18,.94],mass:36},
  hood:{name:'Hood assembly',at:[1.53,1.37,0],size:[.62,.047,.75],mass:28},
  roof:{name:'Crowned pressed roof',at:[-.47,1.88,0],size:[.53,.035,.68],mass:22},
  rear:{name:'Rear fascia assembly',at:[-2.20,1.00,0],size:[.095,.21,.95],mass:31},
  left:{name:'Left door assembly',at:[.02,.88,.91],size:[.65,.30,.06],mass:22},
  right:{name:'Right door assembly',at:[.02,.88,-.91],size:[.65,.30,.06],mass:22}
};

const kitPanels={
  engine:{at:[1.48,1.53,0],size:[.33,.13,.34]},
  boost:{at:[-2.36,.84,0],size:[.245,.14,.52]},
  weapon:{at:[-.38,2.14,0],size:[.39,.16,.34]}
};

export function vehiclePanel(key,profile){
  const panel=PANELS[key];
  const extension=key==='front'?(profile?.front?.reach??0)/2:0;
  const mountedMass=key==='hood'?profile?.engine?.mass:key==='rear'?profile?.boost?.mass:0;
  return {...panel,at:[panel.at[0]+extension,panel.at[1],panel.at[2]],
    size:[panel.size[0]+extension,panel.size[1],panel.size[2]],
    mass:panel.mass-(profile?.panelSavings?.[key]??0)-(mountedMass??0)-(key==='roof'?(profile?.roofSaving??0):0)};
}

export function equippedPanels(profile){
  return Object.entries(kitPanels).filter(([key])=>profile?.[key])
    .map(([key,part])=>[key,{...part,mass:profile[key].mass}]);
}

export async function createPhysics(duneGeometry,{grip=1,weight=1}={}) {
  await RAPIER.init();
  const world = new RAPIER.World({x:0,y:-9.81,z:0});
  world.timestep = STEP;
  world.numSolverIterations = 8;
  world.maxCcdSubsteps = 6;
  const terrain = new Map();
  const contactEvents=new RAPIER.EventQueue(true);
  const contactForces=[];
  const verts = new Float32Array(duneGeometry.attributes.position.array);
  const indices = duneGeometry.index
    ? new Uint32Array(duneGeometry.index.array)
    : Uint32Array.from({length:verts.length/3},(_,i)=>i);
  const fragments = new Set();

  function stream(positions) {
    const needed = new Set();
    for (const pos of positions) {
      const mx = Math.round(pos.x / 480);
      const mz = Math.round(pos.z / 480);
      const columns = [mx];
      const rows = [mz];
      const localX = pos.x - mx*480;
      const localZ = pos.z - mz*480;
      if (Math.abs(localX)>180) columns.push(mx+Math.sign(localX));
      if (Math.abs(localZ)>180) rows.push(mz+Math.sign(localZ));
      for (const x of columns) for (const z of rows) {
        const key = x+','+z;
        needed.add(key);
        if (!terrain.has(key)) {
          const collider = world.createCollider(RAPIER.ColliderDesc.trimesh(verts, indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
            .setTranslation(x*480,0,z*480).setFriction(.85)
            .setCollisionGroups(pack(TERRAIN, TERRAIN|TRUCK|DEBRIS)));
          terrain.set(key,collider);
        }
      }
    }
    for (const [key,collider] of terrain) {
      if (needed.has(key)) continue;
      world.removeCollider(collider,false);
      terrain.delete(key);
    }
  }
  function shape(desc, body, x,y,z,mass=0) {
    return world.createCollider(desc.setTranslation(x,y,z).setMass(mass).setFriction(.48)
      .setRestitution(.065).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(1800).setCollisionGroups(pack(TRUCK,TERRAIN|TRUCK|DEBRIS|TIRE)),body);
  }
  function makeVehicle(x,y,z,profile=null) {
    const fixedMass=factoryCar.mass-4*WHEEL_MASS-Object.values(PANELS).reduce((sum,panel)=>sum+panel.mass,0);
    const centerY=.62-(PANELS.roof.at[1]-.62)*PANELS.roof.mass/fixedMass;
    const rigid=world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x,y,z).setCanSleep(false).setCcdEnabled(true)
      .setLinearDamping(.010).setAngularDamping(.21)
      .setAdditionalMassProperties(fixedMass,{x:-.10,y:centerY,z:0},{x:465,y:1730,z:1610},{x:0,y:0,z:0,w:1}));
    const colliders=[
      shape(RAPIER.ColliderDesc.roundCuboid(1.92,.12,.68,.065),rigid,0,.55,0),
      shape(RAPIER.ColliderDesc.roundCuboid(.66,.285,.67,.07),rigid,-.40,1.55,0),
      shape(RAPIER.ColliderDesc.roundCuboid(.46,.14,.64,.07),rigid,-1.57,1.08,0)
    ];
    const panels=new Map(),partHandles=new Map();
    const bodyPanels=Object.keys(PANELS).map(key=>[key,vehiclePanel(key,profile)]);
    for(const [key,panel] of [...bodyPanels,...equippedPanels(profile)]){
      const collider=shape(RAPIER.ColliderDesc.roundCuboid(...panel.size,.031),rigid,...panel.at,panel.mass);
      colliders.push(collider);
      panels.set(key,collider);
      partHandles.set(collider.handle,key);
    }
    const controller=world.createVehicleController(rigid);
    const tires=[];
    const wheelMass=profile?.wheelMass??WHEEL_MASS;
    const wheelInertia=WHEEL_INERTIA*wheelMass/WHEEL_MASS;
    controller.indexUpAxis=1;
    controller.setIndexForwardAxis=0;
    for (let i=0;i<4;i++) {
      const front=i<2;
      const x=front?1.48:-1.54,z=i%2?-WHEEL_Z:WHEEL_Z;
      controller.addWheel({x,y:HARDPOINT,z},{x:0,y:-1,z:0},{x:0,y:0,z:1},REST,RADIUS);
      const tire=world.createCollider(RAPIER.ColliderDesc.roundCylinder(.105,.384,.04)
        .setRotation({x:Math.SQRT1_2,y:0,z:0,w:Math.SQRT1_2})
        .setTranslation(x,HARDPOINT-REST,z).setMass(wheelMass).setFriction(.78)
        .setRestitution(.22).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(1800).setCollisionGroups(pack(TIRE,TRUCK|TIRE|DEBRIS)),rigid);
      partHandles.set(tire.handle,'wheel'+i);
      tires.push({collider:tire,x,z,y:HARDPOINT-REST,omega:0,angle:0,radius:RADIUS,flat:false,rimHealth:48});
      controller.setWheelMaxSuspensionTravel(i,TRAVEL);
      controller.setWheelMaxSuspensionForce(i,12500);
      controller.setWheelSuspensionStiffness(i,front?24.9:27.0);
      controller.setWheelSuspensionCompression(i,front?4.4:4.9);
      controller.setWheelSuspensionRelaxation(i,front?5.5:5.9);
      controller.setWheelSideFrictionStiffness(i,1.05);
      controller.setWheelFrictionSlip(i,1.34);
    }
    const hitColliders=[...colliders,...tires.map(t=>t.collider)];
    const handles=new Set(hitColliders.map(c=>c.handle));
    return {rigid,colliders,panels,controller,tires,hitColliders,handles,partHandles,wheelMass,wheelInertia,brakeBite:profile?.brakeBite??1,tireGrip:profile?.tireGrip??1,loss:[false,false,false,false],
      damage:0,steer:0,speed:0,throttle:0,gear:1,reverse:false,rpm:IDLE,shift:0,
      heading:new THREE.Vector3(),up:new THREE.Vector3(),wheelSpin:[0,0,0,0],
      preVelocity:new THREE.Vector3(),preAngular:new THREE.Vector3(),straightHeading:null,wheelSlip:[0,0,0,0],contacts:0,airTime:0,landingTime:0};
  }
  const rotation = new THREE.Quaternion();
  const velocity = new THREE.Vector3();
  const side = new THREE.Vector3();
  const airPoint=new THREE.Vector3();
  const airForce=new THREE.Vector3();
  const axleRotation=new THREE.Quaternion();
  const steeringRotation=new THREE.Quaternion();
  const axleBase=new THREE.Quaternion(Math.SQRT1_2,0,0,Math.SQRT1_2);
  const upAxis=new THREE.Vector3(0,1,0);
  const groundNormal=new THREE.Vector3(), scrubForce=new THREE.Vector3();
  const rollImpulse=new THREE.Vector3();
  const landingCorrection=new THREE.Vector3();
  function updateVehicle(v,{gas=0,brake=0,steer=0,hand=0,park=false,maxSpeed=45,power=1}) {
    const {rigid,controller}=v;
    rotation.copy(rigid.rotation());
    velocity.copy(rigid.linvel());
    v.preVelocity.copy(velocity);
    v.preAngular.copy(rigid.angvel());
    v.heading.set(1,0,0).applyQuaternion(rotation);
    v.up.set(0,1,0).applyQuaternion(rotation);
    const speed=velocity.dot(v.heading);
    v.speed=speed;
    const rolling=Math.abs(speed);
    const drag=velocity.length();
    const lateral=velocity.dot(side.set(0,0,1).applyQuaternion(rotation));
    const slip=Math.atan2(lateral,Math.max(3,rolling));
    if(v.contacts===0){
      v.airTime+=STEP;
      v.landingTime=0;
    } else {
      if(v.airTime>=.075) v.landingTime=.34;
      v.airTime=0;
      v.landingTime=Math.max(0,v.landingTime-STEP);
    }
    // Unload the usual steering and tire-bite reaction while landing. The
    // collision solver still handles a roof hit or a severe sideways landing.
    const wheelsDown=v.up.y>.69 && Math.abs(lateral)<8.7;
    const landing=wheelsDown && (v.landingTime>0 || (v.airTime>.075 && velocity.y<-.6));
    const settling=landing?(v.contacts?THREE.MathUtils.smoothstep(v.landingTime,0,.34):1):0;
    const reverse=!park && brake>0 && speed<.36 && gas===0;
    v.reverse=reverse || speed<-.6;
    const demand=park ? 0 : reverse ? -brake*.63 : gas;
    v.throttle=damp(v.throttle,demand,14,STEP);
    v.steer=damp(v.steer,steer,15.5,STEP);
    const turningLimit=.51/(1+(rolling/21.0)**1.32)+.035;

    // The drivetrain follows wheel speed through the final drive and gearbox.
    const wheelRpm=rolling*60/(Math.PI*2*RADIUS);
    const ratio=()=>reverse?2.72:GEARS[v.gear-1];
    const shaftRpm=()=>wheelRpm*ratio()*FINAL_DRIVE;
    v.shift=Math.max(0,v.shift-STEP);
    if(!reverse && v.shift===0){
      if(shaftRpm()>6050 && v.gear<GEARS.length){v.gear++;v.shift=.125;}
      else if(shaftRpm()<2380 && v.gear>1 && wheelRpm*GEARS[v.gear-2]*FINAL_DRIVE<5260){
        v.gear--;v.shift=.105;
      }
    }
    const converter=1+.56*Math.max(0,1-rolling/9);
    const engineRpm=clamp(shaftRpm()+(converter-1)*Math.abs(v.throttle)*3600,IDLE,REDLINE);
    v.rpm=damp(v.rpm,engineRpm,13.5,STEP);
    const torque=510+202*Math.exp(-(((v.rpm-4210)/2190)**2));
    const output=torque*ratio()*FINAL_DRIVE*.88*converter/RADIUS/4;
    const governor=1-THREE.MathUtils.smoothstep(rolling,(reverse?8.2:maxSpeed-3.4),reverse?11.0:maxSpeed+.65);
    const shiftPower=v.shift>0?.34:1;
    const engine=output*v.throttle*governor*shiftPower*power*(1-v.damage*.73);
    const parkingBrake=park || (!gas && !brake && drag<.72);
    const brakeImpulse=parkingBrake?95:(reverse?0:92*brake*v.brakeBite)+(gas||brake?0:3.6);
    const movingPoints=v.contacts;
    // Quadratic drag and yaw-sensitive side force act at the body pressure center,
    // rather than damping the rigid body's velocity directly.
    airForce.copy(velocity).multiplyScalar(-.66*drag*STEP);
    airForce.addScaledVector(side,-lateral*Math.abs(lateral)*1.35*STEP);
    airForce.addScaledVector(v.up,-.16*speed*speed*STEP);
    airPoint.set(-.28,1.13,0).applyQuaternion(rotation).add(rigid.translation());
    rigid.applyImpulseAtPoint(airForce,airPoint,true);
    if(movingPoints>0) rigid.applyImpulse({
      x:-v.heading.x*15.8*weight*speed*STEP,y:0,z:-v.heading.z*15.8*weight*speed*STEP
    },true);

    // Progressive grip loss on sand allows slides. A small yaw correction helps the
    // driver catch a slide when the front wheels are straight or countersteering.
    const drifting=Math.min(1,Math.abs(slip)*1.85);
    const heading=Math.atan2(v.heading.z,v.heading.x);
    if(v.straightHeading===null || Math.abs(steer)>.08 || hand || park || speed<0)
      v.straightHeading=heading;
    if(settling<.25 && speed>5 && v.contacts>=3 && v.up.y>.55 && Math.abs(steer)<.08 && !hand){
      const difference=heading-v.straightHeading;
      const error=Math.atan2(Math.sin(difference),Math.cos(difference));
      const align=clamp(error*14100-rigid.angvel().y*2900,-6200,6200);
      rigid.applyTorqueImpulse({x:0,y:align*STEP,z:0},true);
    }
    if(rolling>6 && speed>0 && v.contacts>=2 && !hand && (Math.abs(steer)<.22 || steer*slip>0)){
      const yaw=rigid.angvel().y;
      const correction=clamp(-yaw*1050-slip*850,-1620,1620)*drifting*STEP;
      rigid.applyTorqueImpulse({x:0,y:correction,z:0},true);
    }

    // A heavily loaded outside tire can dig into sand during a fast sideways
    // slide. Apply the reaction at ground level so the chassis can trip over it.
    if(settling<.20 && !park && rolling>16 && Math.abs(lateral)>4.6 && v.contacts>=2 && v.up.y>.27){
      const outside=lateral>0?0:1;
      const frontLoad=controller.wheelSuspensionForce(outside)??0;
      const rearLoad=controller.wheelSuspensionForce(outside+2)??0;
      const index=frontLoad>=rearLoad?outside:outside+2;
      const contact=controller.wheelContactPoint(index);
      const surface=controller.wheelContactNormal(index);
      if(contact && surface && controller.wheelIsInContact(index) && !v.loss[index] && !v.tires[index].flat){
        groundNormal.copy(surface);
        const bank=Math.max(0,groundNormal.dot(side)*-Math.sign(lateral));
        const loading=THREE.MathUtils.smoothstep(frontLoad+rearLoad,rigid.mass()*3.2,rigid.mass()*7.1);
        const slide=THREE.MathUtils.smoothstep(Math.abs(lateral),4.6,13);
        const steering=THREE.MathUtils.smoothstep(Math.abs(v.steer),.47,.92);
        const gripBite=Math.max(steering*.86,Math.min(1,bank*3.2));
        scrubForce.copy(side).addScaledVector(groundNormal,-side.dot(groundNormal)).normalize();
        scrubForce.multiplyScalar(-Math.sign(lateral)*rigid.mass()*17.0*loading*slide*gripBite*STEP);
        rigid.applyImpulseAtPoint(scrubForce,contact,true);
      }
    }
    for (let i=0;i<4;i++) {
      const front=i<2;
      const driveBias=front?.63:1.37;
      const slipping=hand && !front;
      const tire=v.tires[i];
      const normalLoad=(controller.wheelSuspensionForce(i) || 4780)/4780;
      const loadFactor=clamp(Math.pow(Math.max(.35,normalLoad),-.14),.80,1.16);
      const traction=(1.36-v.damage*.34-drifting*.19)*grip*loadFactor*v.tireGrip;
      const sideGrip=((front?1.22:1.10)-drifting*(front?.18:.34))*grip*loadFactor*v.tireGrip;
      const steerAngle=-v.steer*turningLimit*(1-v.damage*.39)*(1-settling*.42);
      const turnRadius=3.02/Math.max(.0001,Math.tan(Math.abs(steerAngle)));
      const inner=i%2===Number(steerAngle>0);
      const angle=front ? Math.sign(steerAngle)*Math.atan(3.02/(turnRadius+(inner?-WHEEL_Z:WHEEL_Z))) : 0;
      controller.setWheelSteering(i,angle);
      if(front && !v.loss[i] && Math.abs(angle-tire.angle)>.003){
        axleRotation.copy(steeringRotation.setFromAxisAngle(upAxis,angle)).multiply(axleBase);
        tire.collider.setRotationWrtParent(axleRotation);
        tire.angle=angle;
      }
      controller.setWheelEngineForce(i,v.loss[i] || v.up.y<-.18 ? 0 : engine*driveBias*(slipping?.10:tire.flat?.25:1));
      controller.setWheelBrake(i,v.loss[i] ? 0 : brakeImpulse*(front?1.22:.78)+(slipping?155:0));
      controller.setWheelSideFrictionStiffness(i,v.loss[i] ? 0 : slipping?.42:sideGrip*(tire.flat?.39:1.13)*(1-settling*.43));
      controller.setWheelFrictionSlip(i,v.loss[i] ? 0 : slipping?.60:traction*(tire.flat?.42:1));
    }
    controller.updateVehicle(STEP,undefined,pack(TERRAIN,TERRAIN));
    v.contacts=0;
    let rollMoment=0;
    const centerY=rigid.worldCom().y;
    for (let i=0;i<4;i++) {
      if (v.loss[i]) continue;
      const tire=v.tires[i];
      const hasGrip=controller.wheelIsInContact(i);
      if(hasGrip){
        v.contacts++;
        const contact=controller.wheelContactPoint(i);
        const lever=contact?clamp(centerY-contact.y,.25,1.13):.83;
        rollMoment-=lever*(controller.wheelSideImpulse(i)??0)*.91;
      }
      const y=wheelHeight(v,i);
      if(Math.abs(y-tire.y)>.004){
        tire.collider.setTranslationWrtParent({x:tire.x,y,z:tire.z});
        tire.y=y;
      }
      const wheelSpeed=speed+(i%2===0 ? 1 : -1)*WHEEL_Z*v.preAngular.y;
      const target=wheelSpeed/tire.radius;
      const force=controller.wheelEngineForce(i) ?? 0;
      const drive=force*tire.radius/v.wheelInertia;
      const feed=controller.wheelForwardImpulse(i) ?? 0;
      if(hasGrip){
        tire.omega+=drive*STEP-feed*tire.radius/v.wheelInertia;
        tire.omega=damp(tire.omega,target,16,STEP);
        if(brake || hand || parkingBrake){
          const lock=hand&&i>1?22:parkingBrake?40:brake*4.5;
          tire.omega=damp(tire.omega,0,lock,STEP);
        }
        tire.omega=clamp(tire.omega,target-30,target+33);
      } else {
        tire.omega=damp(tire.omega,0,brake?4:.34,STEP)+drive*STEP;
        tire.omega=clamp(tire.omega,-130,130);
      }
      v.wheelSlip[i]=hasGrip?Math.abs(tire.omega*tire.radius-wheelSpeed):0;
      v.wheelSpin[i]=(v.wheelSpin[i]+STEP*tire.omega)%(Math.PI*2);
    }
    // Restore the contact-height component of tire forces for chassis roll.
    if(rolling>2 && v.up.y>.12){
      rigid.applyTorqueImpulse(rollImpulse.copy(v.heading).multiplyScalar(rollMoment*(1-settling*.82)),true);
    }
    if(settling>0 && v.contacts>0){
      const angular=rigid.angvel();
      const roll=landingCorrection.copy(angular).dot(v.heading);
      const pitch=landingCorrection.dot(side);
      // Damp the suspension's initial rebound about roll/pitch, independently
      // of yaw, and only while an upright car has a loaded wheel.
      landingCorrection.copy(v.heading).multiplyScalar(-roll*2100)
        .addScaledVector(side,-pitch*1650).multiplyScalar(STEP*settling);
      rigid.applyTorqueImpulse(landingCorrection,true);
    }
  }
  function wheelHeight(v,i) {
    const length=v.controller.wheelSuspensionLength(i) ?? REST;
    return HARDPOINT-clamp(length,REST-TRAVEL,REST+TRAVEL);
  }
  function punctureWheel(v,i){
    const tire=v.tires[i];
    if(v.loss[i] || tire.flat) return false;
    tire.flat=true;
    tire.radius=FLAT_RADIUS;
    v.controller.setWheelRadius(i,tire.radius);
    tire.collider.setShape(RAPIER.ColliderDesc.roundCylinder(.105,tire.radius-.04,.04).shape);
    tire.collider.setFriction(.36);
    return true;
  }
  function shotContact(origin,direction,range,shooter){
    return world.castRayAndGetNormal(new RAPIER.Ray(origin,direction),range,true,
      undefined,undefined,undefined,shooter.rigid);
  }
  function loseWheel(v,i) {
    v.loss[i]=true;
    v.controller.setWheelMaxSuspensionForce(i,0);
    const collider=v.tires[i].collider;
    v.handles.delete(collider.handle);
    v.partHandles.delete(collider.handle);
    v.hitColliders.splice(v.hitColliders.indexOf(collider),1);
    collider.setMass(0);
    collider.setEnabled(false);
    v.rigid.recomputeMassPropertiesFromColliders();
  }
  function deformPanel(v,key,translation){
    const panel=v.panels.get(key);
    if(panel) panel.setTranslationWrtParent(translation);
  }
  function losePanel(v,key){
    const collider=v.panels.get(key);
    if(!collider) return;
    v.panels.delete(key);
    v.handles.delete(collider.handle);
    v.partHandles.delete(collider.handle);
    v.colliders.splice(v.colliders.indexOf(collider),1);
    v.hitColliders.splice(v.hitColliders.indexOf(collider),1);
    world.removeCollider(collider,true);
    v.rigid.recomputeMassPropertiesFromColliders();
  }
  function addFragment(position,orientation,size,mass,linear,angular,wheel=false) {
    const rigid=world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true)
      .setTranslation(position.x,position.y,position.z).setRotation(orientation)
      .setLinearDamping(.14).setAngularDamping(.2)
      .setLinvel(linear.x,linear.y,linear.z).setAngvel(angular));
    const collider=wheel ? RAPIER.ColliderDesc.roundCylinder(.105,.384,.04).setRotation(axleBase)
      : RAPIER.ColliderDesc.roundCuboid(size.x,size.y,size.z,.025);
    world.createCollider(collider
      .setMass(mass).setFriction(wheel?.83:.69).setRestitution(wheel?.31:.14)
      .setCollisionGroups(pack(DEBRIS,TERRAIN|TRUCK|TIRE|DEBRIS)),rigid);
    fragments.add(rigid);
    return rigid;
  }
  function addLandmark(geometry, position, quaternion, scale) {
    const m=new THREE.Matrix4().compose(position,quaternion,scale);
    const coord=new THREE.Vector3();
    const {position: attr}=geometry.attributes;
    const points=new Float32Array(attr.count*3);
    for(let i=0;i<attr.count;i++) coord.fromBufferAttribute(attr,i).applyMatrix4(m).toArray(points,i*3);
    const order=geometry.index ? new Uint32Array(geometry.index.array) : Uint32Array.from({length:attr.count},(_,i)=>i);
    return world.createCollider(RAPIER.ColliderDesc.trimesh(points,order,RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
      .setFriction(.90).setCollisionGroups(pack(TERRAIN,TERRAIN|TRUCK|DEBRIS)));
  }
  function impact(v,other=null) {
    let impulse=0,peak=0,frictionImpulse=0;
    let point=null,normal=null,part=null,otherPart=null;
    const collect=(a,b)=>{
      world.contactPair(a,b,(manifold,flipped)=>{
        let sum=0;
        for(let i=0;i<manifold.numContacts();i++){
          sum+=Math.abs(manifold.contactImpulse(i));
          frictionImpulse+=Math.hypot(manifold.contactTangentImpulseX(i),manifold.contactTangentImpulseY(i));
        }
        impulse+=sum;
        if(sum<=peak || !manifold.numSolverContacts()) return;
        peak=sum;
        part=v.partHandles.get(a.handle);
        otherPart=other?.partHandles.get(b.handle);
        point=new THREE.Vector3().copy(manifold.solverContactPoint(0));
        normal=new THREE.Vector3().copy(manifold.normal()).multiplyScalar(flipped?-1:1);
      });
    };
    if(other){
      for(const a of v.hitColliders) world.contactPairsWith(a,b=>{
        if(other.handles.has(b.handle)) collect(a,b);
      });
    } else {
      for(const a of v.colliders) world.contactPairsWith(a,b=>{
        if((b.collisionGroups()>>>16)===TERRAIN) collect(a,b);
      });
    }
    // CCD can resolve a collision and separate the shapes before the final
    // contact manifold is available. Retain force events from that step.
    let eventImpulse=0, strongest=0;
    for(const event of contactForces){
      const first=v.handles.has(event.a);
      if(!first && !v.handles.has(event.b)) continue;
      const a=world.getCollider(first?event.a:event.b);
      const b=world.getCollider(first?event.b:event.a);
      if(!a || !b || (other ? !other.handles.has(b.handle) : (b.collisionGroups()>>>16)!==TERRAIN)) continue;
      eventImpulse+=event.impulse;
      if(event.impulse<=strongest || event.impulse<=peak) continue;
      strongest=event.impulse;
      part=v.partHandles.get(a.handle);
      otherPart=other?.partHandles.get(b.handle);
      const surface=b.projectPoint(a.translation(),false)?.point ?? b.translation();
      const contact=a.projectPoint(surface,false)?.point ?? a.translation();
      point=new THREE.Vector3().copy(contact).lerp(surface,.5);
      normal=event.normal.clone();
    }
    impulse=Math.max(impulse,eventImpulse);
    if(!point || !normal) return null;
    const center=new THREE.Vector3().copy(v.rigid.worldCom());
    const atPoint=v.preAngular.clone().cross(point.clone().sub(center)).add(v.preVelocity);
    if(other){
      const otherCenter=other.rigid.worldCom();
      atPoint.sub(other.preAngular.clone().cross(point.clone().sub(otherCenter)).add(other.preVelocity));
    }
    const normalSpeed=Math.abs(atPoint.dot(normal));
    const mass=v.rigid.mass();
    const reducedMass=other ? mass*other.rigid.mass()/(mass+other.rigid.mass()) : mass;
    const tangent=atPoint.clone().addScaledVector(normal,-atPoint.dot(normal));
    return {impulse,point,normal,tangent,part,otherPart,frictionImpulse,normalSpeed,energy:.5*reducedMass*normalSpeed**2};
  }
  function removeFragment(rigid) {
    if (fragments.delete(rigid)) world.removeRigidBody(rigid);
  }
  function removeVehicle(v) {
    world.removeVehicleController(v.controller);
    world.removeRigidBody(v.rigid);
  }
  function step() {
    contactForces.length=0;
    world.step(contactEvents);
    contactEvents.drainContactForceEvents(event=>{
      contactForces.push({
        a:event.collider1(),b:event.collider2(),
        impulse:event.totalForceMagnitude()*STEP,
        normal:new THREE.Vector3().copy(event.maxForceDirection())
      });
    });
  }
  return {stream,makeVehicle,updateVehicle,wheelHeight,loseWheel,punctureWheel,shotContact,losePanel,deformPanel,addFragment,addLandmark,impact,
    removeFragment,removeVehicle,removeLandmark:collider=>world.removeCollider(collider,false),step};
}
