import * as THREE from 'three';

const {clamp}=THREE.MathUtils;

export function crashSeverity({impulse,normalSpeed,energy},ground) {
  const minSpeed=ground?4.4:2.6;
  const minImpulse=ground?5600:2500;
  if(normalSpeed<minSpeed || impulse<minImpulse) return 0;
  const crush=Math.sqrt(Math.max(0,energy-(ground?17500:4500))/310000);
  const deltaV=Math.max(0,impulse-minImpulse)/(ground?45000:31000);
  return clamp((crush*.7+deltaV*.37)*(ground?.72:1),0,1);
}

const transform=new THREE.Matrix4();
const inverseRoot=new THREE.Matrix4();
const inverseMesh=new THREE.Matrix4();
const sample=new THREE.Vector3();
const box=new THREE.Box3();
const crushZone=new THREE.Sphere();

export function dentBody(driver,point,inward,strength) {
  if(strength<.085) return;
  const body=driver.root.getObjectByName('Sprung_chassis') || driver.root.getObjectByName('Sprung chassis');
  if(!body) return;
  inverseRoot.copy(driver.root.matrixWorld).invert();
  const radius=.52+strength*1.37;
  const compression=.065+strength*.54;
  crushZone.set(point,radius);
  body.traverse(mesh=>{
    if(!mesh.isMesh) return;
    const geometry=mesh.geometry;
    if(!geometry.boundingBox) geometry.computeBoundingBox();
    transform.multiplyMatrices(inverseRoot,mesh.matrixWorld);
    box.copy(geometry.boundingBox).applyMatrix4(transform);
    if(!box.intersectsSphere(crushZone)) return;
    if(!driver.uniqueMeshes.has(geometry)){
      mesh.geometry=geometry.clone();
      driver.uniqueMeshes.add(mesh.geometry);
    }
    inverseMesh.copy(transform).invert();
    const attr=mesh.geometry.attributes.position;
    for(let i=0;i<attr.count;i++){
      sample.fromBufferAttribute(attr,i).applyMatrix4(transform);
      const d=sample.distanceTo(point)/radius;
      if(d>=1) continue;
      const influence=(1-d)**1.7;
      const buckle=Math.sin((sample.x*.74+sample.z*.68)*16+sample.y*21)*.036*influence*strength;
      sample.addScaledVector(inward,influence*compression);
      sample.y+=buckle;
      sample.applyMatrix4(inverseMesh);
      attr.setXYZ(i,sample.x,sample.y,sample.z);
    }
    attr.needsUpdate=true;
    mesh.geometry.computeVertexNormals();
    mesh.geometry.computeBoundingBox();
    mesh.geometry.computeBoundingSphere();
  });
}
