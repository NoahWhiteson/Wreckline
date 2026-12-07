import * as THREE from 'three';

const SECTORS=48;
const CHIP_LIMIT=128;

export function createBlastDebris(scene,height){
  const chips=Array.from({length:CHIP_LIMIT},()=>({
    position:new THREE.Vector3(),velocity:new THREE.Vector3(),
    spin:new THREE.Vector3(),angle:new THREE.Vector3(),age:0,life:0,size:0,impacts:0
  }));
  const steps=Array.from({length:SECTORS+1},(_,i)=>{
    const a=i/SECTORS*Math.PI*2;
    return [Math.cos(a),Math.sin(a)];
  });
  const waves=[];
  const ringMaterial=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,
    uniforms:{fade:{value:0}},
    vertexShader:`varying vec2 waveUV;
      void main(){
        waveUV=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`uniform float fade; varying vec2 waveUV;
      void main(){
        float spray=sin(waveUV.x*62.83185+cos(waveUV.x*157.0796)*.7);
        float width=smoothstep(.02,.32,waveUV.y)*(1.-smoothstep(.53,1.,waveUV.y));
        float breaks=.6+.21*spray+.12*sin(waveUV.x*226.1947);
        vec3 color=mix(vec3(.29,.093,.031),vec3(.94,.54,.21),smoothstep(.37,.8,waveUV.y));
        gl_FragColor=vec4(color,fade*width*breaks*.70);
        #include <colorspace_fragment>
      }`
  });
  const batch=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),
    new THREE.MeshBasicMaterial({color:0xffffff}),CHIP_LIMIT);
  batch.count=0;
  batch.frustumCulled=false;
  batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  batch.setColorAt(0,new THREE.Color(0xffffff));
  batch.instanceColor.setUsage(THREE.DynamicDrawUsage);
  scene.add(batch);
  const transform=new THREE.Object3D(), tint=new THREE.Color();
  let cursor=0;

  function acquireWave(){
    const idle=waves.find(wave=>!wave.mesh.visible);
    if(idle) return idle;
    if(waves.length>=4) return waves.reduce((a,b)=>a.age>b.age?a:b);
    const geometry=new THREE.BufferGeometry();
    const vertices=new THREE.BufferAttribute(new Float32Array(steps.length*6),3).setUsage(THREE.DynamicDrawUsage);
    const uv=[],indices=[];
    for(let i=0;i<steps.length;i++){
      uv.push(i/SECTORS,0,i/SECTORS,1);
      if(i<SECTORS){
        const n=i*2;
        indices.push(n,n+2,n+1,n+2,n+3,n+1);
      }
    }
    geometry.setAttribute('position',vertices);
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    geometry.setIndex(indices);
    const mesh=new THREE.Mesh(geometry,ringMaterial.clone());
    mesh.frustumCulled=false;
    scene.add(mesh);
    const wave={mesh,vertices,center:new THREE.Vector3(),age:0};
    waves.push(wave);
    return wave;
  }

  function burst(origin,inherited){
    if(origin.y-height(origin.x,origin.z)<3.3){
      const wave=acquireWave();
      wave.center.copy(origin);
      wave.age=0;
      wave.mesh.visible=true;
    }
    for(let i=0;i<37;i++){
      const chip=chips[cursor++%CHIP_LIMIT];
      const angle=Math.random()*Math.PI*2;
      const speed=2.8+Math.random()**.62*12.7;
      chip.position.copy(origin);
      chip.position.x+=Math.cos(angle)*.21;
      chip.position.z+=Math.sin(angle)*.21;
      chip.velocity.copy(inherited).multiplyScalar(.52);
      chip.velocity.x+=Math.cos(angle)*speed;
      chip.velocity.z+=Math.sin(angle)*speed;
      chip.velocity.y+=2.6+Math.random()*10.4;
      chip.spin.set((Math.random()-.5)*29,(Math.random()-.5)*34,(Math.random()-.5)*28);
      chip.angle.set(0,angle,0);
      chip.age=0;
      chip.life=1.25+Math.random()*2.55;
      chip.size=.019+Math.random()**2*.092;
      chip.impacts=0;
    }
  }

  function update(dt){
    for(const wave of waves){
      if(!wave.mesh.visible) continue;
      wave.age+=dt;
      if(wave.age>.66){wave.mesh.visible=false;continue;}
      const radius=.4+(1-Math.exp(-wave.age*4.8))*7.4;
      for(let i=0;i<steps.length;i++){
        const [x,z]=steps[i];
        const waviness=1+Math.sin(i/SECTORS*Math.PI*12)*.041;
        for(let edge=0;edge<2;edge++){
          const r=(radius+edge*(.34+wave.age*1.25))*waviness;
          const sx=wave.center.x+x*r, sz=wave.center.z+z*r;
          wave.vertices.setXYZ(i*2+edge,sx,height(sx,sz)+.032,sz);
        }
      }
      wave.vertices.needsUpdate=true;
      wave.mesh.material.uniforms.fade.value=Math.sin(Math.min(1,wave.age*11)*Math.PI*.5)*
        (1-THREE.MathUtils.smoothstep(wave.age,.19,.66));
    }
    let count=0;
    for(const chip of chips){
      if(chip.age>=chip.life) continue;
      chip.age+=dt;
      chip.velocity.y-=9.81*dt;
      chip.position.addScaledVector(chip.velocity,dt);
      const floor=height(chip.position.x,chip.position.z)+chip.size*.58;
      if(chip.position.y<floor){
        chip.position.y=floor;
        chip.velocity.y=Math.abs(chip.velocity.y)*.29;
        chip.velocity.x*=.58;
        chip.velocity.z*=.58;
        chip.spin.multiplyScalar(.55);
        if(++chip.impacts>4) chip.velocity.set(0,0,0);
      }
      chip.angle.addScaledVector(chip.spin,dt);
      transform.position.copy(chip.position);
      transform.rotation.set(chip.angle.x,chip.angle.y,chip.angle.z);
      const size=chip.size*(1-THREE.MathUtils.smoothstep(chip.age,chip.life-.22,chip.life));
      transform.scale.set(size*1.7,size*.67,size);
      transform.updateMatrix();
      batch.setMatrixAt(count,transform.matrix);
      const heat=Math.exp(-chip.age*(1.9+chip.impacts*.28));
      tint.setRGB(.027+heat*2.5,.018+heat*heat*.94,.015+heat**3*.22);
      batch.setColorAt(count++,tint);
    }
    if(count || batch.count){
      batch.count=count;
      batch.instanceMatrix.needsUpdate=true;
      batch.instanceColor.needsUpdate=true;
    }
  }

  function reset(){
    for(const chip of chips) chip.life=0;
    for(const wave of waves) wave.mesh.visible=false;
    batch.count=0;
  }
  return {burst,update,reset};
}
