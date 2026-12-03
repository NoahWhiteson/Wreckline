import * as THREE from 'three';
import RAPIER from './vendor/rapier.mjs';

export const STEP = 1 / 120;
export const RADIUS = .61;
const TRAVEL = .42;
const REST = .55;
const HARDPOINT = 1.03;
const WHEEL_Z = 1.03;
const pack = (own, collidesWith) => (own << 16) | collidesWith;
const TERRAIN = 1, TRUCK = 2, DEBRIS = 4;

export async function createPhysics(duneGeometry) {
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
  const vehicles = [];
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
      .setRestitution(.13).setCollisionGroups(pack(TRUCK,TERRAIN|TRUCK|DEBRIS)),body);
  }
  function makeVehicle(x,y,z) {
    const fixedMass=1820;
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
    controller.indexUpAxis=1;
    controller.setIndexForwardAxis=0;
    for (let i=0;i<4;i++) {
      const front=i<2;
      controller.addWheel({x:front?1.48:-1.54,y:HARDPOINT,z:i%2?-WHEEL_Z:WHEEL_Z},
        {x:0,y:-1,z:0},{x:0,y:0,z:1},REST,RADIUS);
      controller.setWheelMaxSuspensionTravel(i,TRAVEL);
      controller.setWheelMaxSuspensionForce(i,12500);
      controller.setWheelSuspensionStiffness(i,25.5);
      controller.setWheelSuspensionCompression(i,4.7);
      controller.setWheelSuspensionRelaxation(i,5.6);
      controller.setWheelSideFrictionStiffness(i,1.05);
      controller.setWheelFrictionSlip(i,1.34);
    }
    const vehicle={rigid,colliders,controller,loss:[false,false,false,false],
      damage:0,steer:0,speed:0,heading:new THREE.Vector3(),up:new THREE.Vector3(),
      wheelSpin:[0,0,0,0],contacts:0};
    vehicles.push(vehicle);
    return vehicle;
  }
  const rotation = new THREE.Quaternion();
  const velocity = new THREE.Vector3();
  function updateVehicle(v,{gas=0,brake=0,steer=0,hand=0,park=false,maxSpeed=45}) {
    const {rigid,controller}=v;
    rotation.copy(rigid.rotation());
    velocity.copy(rigid.linvel());
    v.heading.set(1,0,0).applyQuaternion(rotation);
    v.up.set(0,1,0).applyQuaternion(rotation);
    const speed=velocity.dot(v.heading);
    v.speed=speed;
    v.steer=THREE.MathUtils.damp(v.steer,steer,8.5,STEP);
    const turningLimit=.56/(1+(Math.abs(speed)/17)**1.39)+.028;
    const reverse=!park && brake>0 && speed<.55 && gas===0;
    const demand=reverse ? -brake*.52 : gas;
    const drag=velocity.length();
    const baseForce=3700*(1-.77*THREE.MathUtils.clamp(Math.abs(speed)/(reverse?11:maxSpeed),0,1)**1.7);
    const engine=Math.abs(speed)<(reverse?10.5:maxSpeed) ? baseForce*demand*(1-v.damage*.72) : 0;
    const parkingBrake=park || (!gas && !brake && drag<.9);
    const brakeImpulse=parkingBrake?72:(reverse?0:128*brake)+(gas||brake?0:3.6);
    const aero = -(.26*drag+13) * STEP;
    rigid.applyImpulse({x:velocity.x*aero,y:0,z:velocity.z*aero},true);
    for (let i=0;i<4;i++) {
      const front=i<2;
      const driveBias=front?.77:1.23;
      const slipping=hand && !front;
      controller.setWheelSteering(i,front ? -v.steer*turningLimit*(1-v.damage*.38) : 0);
      controller.setWheelEngineForce(i,v.loss[i] || v.up.y<-.2 ? 0 : engine*driveBias*(slipping?.14:1));
      controller.setWheelBrake(i,v.loss[i] ? 0 : brakeImpulse*(front?1.10:.9)+(slipping?154:0));
      controller.setWheelSideFrictionStiffness(i,v.loss[i] ? 0 : (slipping ? .32 : front?1.14:1.04));
      controller.setWheelFrictionSlip(i,v.loss[i] ? 0 : (slipping ? .64 : 1.45-v.damage*.35));
    }
    controller.updateVehicle(STEP,undefined,pack(TERRAIN,TERRAIN));
    v.contacts=0;
    for (let i=0;i<4;i++) {
      if (v.loss[i]) continue;
      const hasGrip=controller.wheelIsInContact(i);
      if(hasGrip) v.contacts++;
      const rotating=hasGrip ? speed/RADIUS*(hand && i>1?.25:1) : speed/RADIUS+gas*13;
      v.wheelSpin[i]=(v.wheelSpin[i]+STEP*rotating)%(Math.PI*2);
    }
  }
  function wheelHeight(v,i) {
    return HARDPOINT-(v.controller.wheelSuspensionLength(i) ?? REST);
  }
  function loseWheel(v,i) {
    v.loss[i]=true;
    v.controller.setWheelMaxSuspensionForce(i,0);
  }
  function addFragment(position,orientation,size,mass,linear,angular) {
    const rigid=world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true)
      .setTranslation(position.x,position.y,position.z).setRotation(orientation)
      .setLinearDamping(.14).setAngularDamping(.2)
      .setLinvel(linear.x,linear.y,linear.z).setAngvel(angular));
    world.createCollider(RAPIER.ColliderDesc.roundCuboid(size.x,size.y,size.z,.045)
      .setMass(mass).setFriction(.72).setRestitution(.34)
      .setCollisionGroups(pack(DEBRIS,TERRAIN|TRUCK)),rigid);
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
  function hitImpulse(a,b) {
    let impulse=0;
    for (const c of a.colliders) for (const other of b.colliders) {
      world.contactPair(c,other,manifold=>{
        for(let i=0;i<manifold.numContacts();i++) impulse+=Math.abs(manifold.contactImpulse(i));
      });
    }
    return impulse;
  }
  function removeFragment(rigid) {
    if (fragments.delete(rigid)) world.removeRigidBody(rigid);
  }
  function removeVehicle(v) {
    world.removeVehicleController(v.controller);
    world.removeRigidBody(v.rigid);
    vehicles.splice(vehicles.indexOf(v),1);
  }
  return {stream,makeVehicle,updateVehicle,wheelHeight,loseWheel,addFragment,addLandmark,hitImpulse,
    removeFragment,removeVehicle,removeLandmark:collider=>world.removeCollider(collider,false),step:()=>world.step()};
}
