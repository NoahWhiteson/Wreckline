import * as THREE from 'three';

export function createSparks(scene,height) {
  const pool=Array.from({length:384},()=>({age:0,life:0,x:0,y:0,z:0,vx:0,vy:0,vz:0,bounced:false}));
  const positions=new Float32Array(pool.length*6);
  const colors=new Float32Array(pool.length*6);
  const geometry=new THREE.BufferGeometry();
  const position=new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage);
  const color=new THREE.BufferAttribute(colors,3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position',position);
  geometry.setAttribute('color',color);
  const lines=new THREE.LineSegments(geometry,new THREE.LineBasicMaterial({
    vertexColors:true,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false
  }));
  lines.frustumCulled=false;
  geometry.setDrawRange(0,0);
  scene.add(lines);
  const emberGeometry=new THREE.BufferGeometry();
  const emberCenters=new THREE.BufferAttribute(new Float32Array(pool.length*3),3).setUsage(THREE.DynamicDrawUsage);
  const emberHeat=new THREE.BufferAttribute(new Float32Array(pool.length),1).setUsage(THREE.DynamicDrawUsage);
  emberGeometry.setAttribute('position',emberCenters);
  emberGeometry.setAttribute('heat',emberHeat);
  emberGeometry.setDrawRange(0,0);
  const embers=new THREE.Points(emberGeometry,new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`attribute float heat; varying float warmth;
      void main(){
        warmth=heat;
        vec4 view=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*view;
        gl_PointSize=clamp((44.+heat*36.)/-view.z,2.,7.);
      }`,
    fragmentShader:`varying float warmth;
      void main(){
        float radius=length(gl_PointCoord-.5)*2.;
        float alpha=(1.-smoothstep(.30,1.,radius))*warmth;
        vec3 glow=mix(vec3(1.,.23,.018),vec3(1.,.97,.63),1.-smoothstep(.0,.47,radius));
        gl_FragColor=vec4(glow,alpha);
      }`
  }));
  embers.frustumCulled=false;
  lines.renderOrder=4;
  embers.renderOrder=5;
  scene.add(embers);
  let cursor=0;

  function burst(hit,count,power){
    const drag=hit.tangent;
    const normal=hit.normal;
    for(let i=0;i<count;i++){
      const spark=pool[cursor++%pool.length];
      spark.age=0;
      spark.life=.13+Math.random()*.44;
      spark.x=hit.point.x;
      spark.y=hit.point.y+.12;
      spark.z=hit.point.z;
      const scatter=(.55+Math.random())*power;
      spark.vx=drag.x*.60+(Math.random()-.5)*scatter*2.5-normal.x*scatter*.31;
      spark.vy=2.0+Math.random()*scatter*.89;
      spark.vz=drag.z*.60+(Math.random()-.5)*scatter*2.5-normal.z*scatter*.31;
      spark.bounced=false;
    }
  }

  function draw(dt){
    let offset=0;
    for(const spark of pool){
      if(spark.age>=spark.life) continue;
      spark.age+=dt;
      spark.vy-=18*dt;
      spark.x+=spark.vx*dt;
      spark.y+=spark.vy*dt;
      spark.z+=spark.vz*dt;
      const floor=height(spark.x,spark.z)+.035;
      if(spark.y<floor){
        if(spark.bounced){spark.age=spark.life;continue;}
        spark.bounced=true;
        spark.y=floor;
        spark.vy=Math.abs(spark.vy)*.28;
        spark.vx*=.58;
        spark.vz*=.58;
      }
      const remaining=1-spark.age/spark.life;
      const trail=.025+.024*remaining;
      position.setXYZ(offset/3,spark.x,spark.y,spark.z);
      position.setXYZ(offset/3+1,spark.x-spark.vx*trail,spark.y-spark.vy*trail,spark.z-spark.vz*trail);
      const heat=Math.max(0,remaining);
      color.setXYZ(offset/3,heat*1.8,heat*(.22+heat*.83),heat*.19);
      color.setXYZ(offset/3+1,heat*.45,heat*.043,0);
      emberCenters.setXYZ(offset/6,spark.x,spark.y,spark.z);
      emberHeat.setX(offset/6,heat);
      offset+=6;
    }
    position.needsUpdate=true;
    color.needsUpdate=true;
    geometry.setDrawRange(0,offset/3);
    emberGeometry.setDrawRange(0,offset/6);
    emberCenters.needsUpdate=emberHeat.needsUpdate=true;
  }

  return {burst,draw,reset:()=>{for(const spark of pool) spark.life=0;}};
}
