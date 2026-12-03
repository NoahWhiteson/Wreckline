import * as THREE from 'three';
import RAPIER from './vendor/rapier.mjs';

export const STEP = 1 / 120;
const RADIUS = .61;
const WHEEL_INERTIA=16.5;
const TRAVEL = .42;
const REST = .55;
const HARDPOINT = 1.03;
const WHEEL_Z = 1.03;
const GEARS = [3.30,2.15,1.54,1.16,.89];
const FINAL_DRIVE = 5.28;
const IDLE = 990;
const REDLINE = 6550;
const clamp = THREE.MathUtils.clamp;
const damp = THREE.MathUtils.damp;
const pack = (own, collidesWith) => (own << 16) | collidesWith;
const TERRAIN = 1, TRUCK = 2, DEBRIS = 4, TIRE = 8;

export async function createPhysics(duneGeometry,{grip=1,weight=1}={}) {
  await RAPIER.init();
  const world = new RAPIER.World({x:0,y:-9.81,z:0});
  world.timestep = STEP;
  world.numSolverIterations = 8;
  world.maxCcdSubsteps = 4;
  const terrain = new Map();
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
  function shape(desc, body, x,y,z) {
    return world.createCollider(desc.setTranslation(x,y,z).setDensity(0).setFriction(.42)
      .setRestitution(.13).setCollisionGroups(pack(TRUCK,TERRAIN|TRUCK|DEBRIS|TIRE)),body);
  }
  function makeVehicle(x,y,z) {
    const fixedMass=1950;
    const rigid=world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x,y,z).setCanSleep(false).setCcdEnabled(true)
      .setLinearDamping(.025).setAngularDamping(.28)
      .setAdditionalMassProperties(fixedMass,{x:-.10,y:.68,z:0},{x:690,y:2840,z:2570},{x:0,y:0,z:0,w:1}));
    const colliders=[
      shape(RAPIER.ColliderDesc.roundCuboid(2.12,.24,.88,.12),rigid,0,.67,0),
      shape(RAPIER.ColliderDesc.roundCuboid(.66,.28,.72,.12),rigid,-.14,1.48,0),
      shape(RAPIER.ColliderDesc.roundCuboid(.66,.18,.79,.10),rigid,1.50,1.20,0),
      shape(RAPIER.ColliderDesc.roundCuboid(.48,.24,.79,.09),rigid,-1.74,1.13,0)
    ];
    const controller=world.createVehicleController(rigid);
    const tires=[];
    controller.indexUpAxis=1;
    controller.setIndexForwardAxis=0;
    for (let i=0;i<4;i++) {
      const front=i<2;
      const x=front?1.48:-1.54,z=i%2?-WHEEL_Z:WHEEL_Z;
      controller.addWheel({x,y:HARDPOINT,z},{x:0,y:-1,z:0},{x:0,y:0,z:1},REST,RADIUS);
      const tire=world.createCollider(RAPIER.ColliderDesc.roundCylinder(.195,.535,.045)
        .setRotation({x:Math.SQRT1_2,y:0,z:0,w:Math.SQRT1_2})
        .setTranslation(x,HARDPOINT-REST,z).setDensity(0).setFriction(.78)
        .setRestitution(.22).setCollisionGroups(pack(TIRE,TRUCK|TIRE|DEBRIS)),rigid);
      tires.push({collider:tire,x,z,y:HARDPOINT-REST,omega:0});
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
    return {rigid,colliders,controller,tires,hitColliders,handles,loss:[false,false,false,false],
      damage:0,steer:0,speed:0,throttle:0,gear:1,reverse:false,rpm:IDLE,shift:0,
      heading:new THREE.Vector3(),up:new THREE.Vector3(),wheelSpin:[0,0,0,0],
      preVelocity:new THREE.Vector3(),preAngular:new THREE.Vector3(),wheelSlip:[0,0,0,0],contacts:0};
  }
  const rotation = new THREE.Quaternion();
  const velocity = new THREE.Vector3();
  const side = new THREE.Vector3();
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
    const reverse=!park && brake>0 && speed<.36 && gas===0;
    v.reverse=reverse || speed<-.6;
    const demand=park ? 0 : reverse ? -brake*.63 : gas;
    v.throttle=damp(v.throttle,demand,14,STEP);
    v.steer=damp(v.steer,steer,10.5,STEP);
    const turningLimit=.51/(1+(rolling/15.5)**1.32)+.035;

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
    const brakeImpulse=parkingBrake?95:(reverse?0:92*brake)+(gas||brake?0:3.6);
    const aero=-(.41*drag+13.5*weight)*STEP;
    rigid.applyImpulse({x:velocity.x*aero,y:0,z:velocity.z*aero},true);

    // Progressive grip loss on sand allows slides. A small yaw correction helps the
    // driver catch a slide when the front wheels are straight or countersteering.
    const drifting=Math.min(1,Math.abs(slip)*1.85);
    if(rolling>7 && speed>0 && v.contacts>=3 && !hand && (Math.abs(steer)<.22 || steer*slip>0)){
      const yaw=rigid.angvel().y;
      const correction=clamp(-yaw*680-slip*420,-740,740)*drifting*STEP;
      rigid.applyTorqueImpulse({x:0,y:correction,z:0},true);
    }

    for (let i=0;i<4;i++) {
      const front=i<2;
      const driveBias=front?.82:1.18;
      const slipping=hand && !front;
      const traction=(1.36-v.damage*.34-drifting*.19)*grip;
      const sideGrip=((front?1.22:1.10)-drifting*(front?.18:.34))*grip;
      const steerAngle=-v.steer*turningLimit*(1-v.damage*.39);
      controller.setWheelSteering(i,front ? steerAngle*(i%2===Number(steer>0)?1.06:.94) : 0);
      controller.setWheelEngineForce(i,v.loss[i] || v.up.y<-.18 ? 0 : engine*driveBias*(slipping?.10:1));
      controller.setWheelBrake(i,v.loss[i] ? 0 : brakeImpulse*(front?1.22:.78)+(slipping?155:0));
      controller.setWheelSideFrictionStiffness(i,v.loss[i] ? 0 : slipping?.28:sideGrip);
      controller.setWheelFrictionSlip(i,v.loss[i] ? 0 : slipping?.60:traction);
    }
    controller.updateVehicle(STEP,undefined,pack(TERRAIN,TERRAIN));
    v.contacts=0;
    for (let i=0;i<4;i++) {
      if (v.loss[i]) continue;
      const tire=v.tires[i];
      const hasGrip=controller.wheelIsInContact(i);
      if(hasGrip) v.contacts++;
      const y=wheelHeight(v,i);
      if(Math.abs(y-tire.y)>.004){
        tire.collider.setTranslationWrtParent({x:tire.x,y,z:tire.z});
        tire.y=y;
      }
      const wheelSpeed=speed+(i%2===0 ? 1 : -1)*WHEEL_Z*v.preAngular.y;
      const target=wheelSpeed/RADIUS;
      const force=controller.wheelEngineForce(i) ?? 0;
      const drive=force*RADIUS/WHEEL_INERTIA;
      const feed=controller.wheelForwardImpulse(i) ?? 0;
      if(hasGrip){
        tire.omega+=drive*STEP-feed*RADIUS/WHEEL_INERTIA;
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
      v.wheelSlip[i]=hasGrip?Math.abs(tire.omega*RADIUS-wheelSpeed):0;
      v.wheelSpin[i]=(v.wheelSpin[i]+STEP*tire.omega)%(Math.PI*2);
    }
  }
  function wheelHeight(v,i) {
    return HARDPOINT-(v.controller.wheelSuspensionLength(i) ?? REST);
  }
  function loseWheel(v,i) {
    v.loss[i]=true;
    v.controller.setWheelMaxSuspensionForce(i,0);
    v.tires[i].collider.setEnabled(false);
  }
  function addFragment(position,orientation,size,mass,linear,angular) {
    const rigid=world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true)
      .setTranslation(position.x,position.y,position.z).setRotation(orientation)
      .setLinearDamping(.14).setAngularDamping(.2)
      .setLinvel(linear.x,linear.y,linear.z).setAngvel(angular));
    world.createCollider(RAPIER.ColliderDesc.roundCuboid(size.x,size.y,size.z,.045)
      .setMass(mass).setFriction(.72).setRestitution(.34)
      .setCollisionGroups(pack(DEBRIS,TERRAIN|TRUCK|TIRE)),rigid);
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
    let impulse=0,peak=0;
    let point=null,normal=null;
    const collect=(a,b)=>{
      world.contactPair(a,b,(manifold,flipped)=>{
        let sum=0;
        for(let i=0;i<manifold.numContacts();i++) sum+=Math.abs(manifold.contactImpulse(i));
        impulse+=sum;
        if(sum<=peak || !manifold.numSolverContacts()) return;
        peak=sum;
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
    return {impulse,point,normal,normalSpeed,energy:.5*reducedMass*normalSpeed**2};
  }
  function removeFragment(rigid) {
    if (fragments.delete(rigid)) world.removeRigidBody(rigid);
  }
  function removeVehicle(v) {
    world.removeVehicleController(v.controller);
    world.removeRigidBody(v.rigid);
  }
  return {stream,makeVehicle,updateVehicle,wheelHeight,loseWheel,addFragment,addLandmark,impact,
    removeFragment,removeVehicle,removeLandmark:collider=>world.removeCollider(collider,false),step:()=>world.step()};
}
