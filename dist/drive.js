import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';

const viewport = document.querySelector('#viewport');
const status = document.querySelector('#status');
const speedLabel = document.querySelector('#speed');
const gearLabel = document.querySelector('#gear');
const rpmLabel = document.querySelector('#rpm');

const clamp = THREE.MathUtils.clamp;
const damp = THREE.MathUtils.damp;
const TAU = Math.PI * 2;
const rand = (() => {
  let state = 39429;
  return () => ((state = Math.imul(state, 1664525) + 1013904223 | 0) >>> 0) / 4294967296;
})();
const v3 = (x=0,y=0,z=0) => new THREE.Vector3(x,y,z);
const keyMap = {KeyW:'gas', ArrowUp:'gas', KeyS:'brake', ArrowDown:'brake', KeyA:'left', ArrowLeft:'left', KeyD:'right', ArrowRight:'right', Space:'hand'};
const held = new Map();
const down = action => [...held.values()].includes(action);
let resetDrive = () => {};
window.addEventListener('keydown', event => {
  if (event.code === 'KeyR' && !event.repeat) resetDrive();
  if (!keyMap[event.code] || (event.code === 'Space' && event.target instanceof HTMLButtonElement)) return;
  event.preventDefault();
  held.set(event.code, keyMap[event.code]);
});
window.addEventListener('keyup', event => held.delete(event.code));
window.addEventListener('blur', () => held.clear());
for (const button of document.querySelectorAll('[data-input]')) {
  button.addEventListener('pointerdown', e => {
    e.preventDefault();
    button.setPointerCapture(e.pointerId);
    held.set(e.pointerId, button.dataset.input);
  });
  for (const event of ['pointerup','pointercancel','lostpointercapture']) {
    button.addEventListener(event, e => held.delete(e.pointerId));
  }
}
document.querySelector('#reset').addEventListener('click', () => resetDrive());

let audio, engine;
const soundButton = document.querySelector('#sound');
soundButton.addEventListener('click', async () => {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) {
    soundButton.textContent = 'Sound unavailable';
    return;
  }
  try {
    if (!audio) {
      audio = new Audio();
      const rich = audio.createOscillator();
      const sub = audio.createOscillator();
      const filter = audio.createBiquadFilter();
      const gain = audio.createGain();
      rich.type = 'sawtooth';
      sub.type = 'triangle';
      filter.type = 'lowpass';
      filter.Q.value = 1.6;
      gain.gain.value = 0;
      rich.connect(filter);
      sub.connect(filter);
      filter.connect(gain).connect(audio.destination);
      rich.start();
      sub.start();
      engine = {rich, sub, filter, gain, enabled:false};
    }
    await audio.resume();
    engine.enabled = !engine.enabled;
    soundButton.textContent = engine.enabled ? 'Sound on' : 'Sound off';
    soundButton.setAttribute('aria-pressed', String(engine.enabled));
  } catch {
    soundButton.textContent = 'Sound unavailable';
  }
});
function updateEngine(revs, throttle) {
  if (!engine) return;
  const time = audio.currentTime;
  const hz = 32 + revs * 93;
  engine.rich.frequency.setTargetAtTime(hz, time, .075);
  engine.sub.frequency.setTargetAtTime(hz / 2, time, .075);
  engine.filter.frequency.setTargetAtTime(90 + revs * 460 + throttle * 110, time, .08);
  engine.gain.gain.setTargetAtTime(engine.enabled ? .024 + throttle * .027 : 0, time, .09);
}

const noiseGLSL = `
float hash21(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123); }
float noise21(vec2 p){
  vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+1.),f.x),f.y);
}
float fbm(vec2 p){
  float value=0., gain=.52;
  mat2 rot=mat2(.8,.6,-.6,.8);
  for(int i=0;i<5;i++){value+=gain*noise21(p);p=rot*p*2.05;gain*=.48;}
  return value;
}
`;

function makeSky() {
  return new THREE.Mesh(new THREE.SphereGeometry(1040, 32, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 ray;
      void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec3 ray;
      ${noiseGLSL}
      void main(){
        vec3 d=normalize(ray);
        float h=max(d.y,0.);
        vec3 low=vec3(.83,.53,.38), high=vec3(.10,.17,.353);
        vec3 color=mix(low,high,pow(smoothstep(0.,.46,h),.53));
        float angle=atan(d.x,-d.z);
        float sun=pow(max(dot(d,normalize(vec3(-.53,.34,-.41))),0.),16.);
        color+=sun*vec3(.33,.20,.087);
        vec2 q=vec2(angle*9.3,h*23.);
        float shape=fbm(q+vec2(1.7,4.));
        float rolling=sin(q.x*.64)*.27+cos(q.x*.30+.9)*.21;
        float band=smoothstep(.025,.11,h)*(1.-smoothstep(.48+rolling*.19,.72,h));
        float field=shape+rolling*.20+noise21(q*.21)*.15;
        float c=smoothstep(.49,.65,field)*band;
        float relief=shape-fbm(q+vec2(-.34,.35)+vec2(1.7,4.));
        float lit=clamp(.47+relief*2.65+h*.7,0.,1.);
        vec3 cloud=mix(vec3(.41,.32,.34),vec3(1.32,1.10,.85),lit);
        color=mix(color,cloud,c*.94);
        gl_FragColor=vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
}

function texturedMaterial(material, rock=false) {
  material.roughness = .94;
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 basinPosition;\n' + shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      '#include <worldpos_vertex>\nbasinPosition=(modelMatrix*vec4(transformed,1.)).xyz;'
    );
    shader.fragmentShader = `varying vec3 basinPosition;\n${noiseGLSL}\n` + shader.fragmentShader.replace(
      '#include <color_fragment>',
      rock ? `#include <color_fragment>
        vec3 bp=basinPosition;
        float strata=.55+.23*sin(bp.y*1.53+noise21(bp.xz*.11)*1.8)+.13*sin(bp.y*5.8);
        float fractures=fbm(vec2(bp.x*.30+bp.z*.27,bp.y*.045));
        diffuseColor.rgb=mix(vec3(.23,.057,.037),vec3(.61,.203,.105),clamp(strata*.48+fractures*.7,0.,1.));
      ` : `#include <color_fragment>
        vec2 p=basinPosition.xz;
        float iron=fbm(p*.046);
        float ripplePhase=(p.x*.45+p.y)*13.+fbm(p*.38)*9.+noise21(p*.10)*37.;
        float ripples=pow(.5+.5*sin(ripplePhase),2.);
        float fineFade=1.-smoothstep(1.,5.,fwidth(ripplePhase));
        float grain=(noise21(p*96.)-.5)*(1.-smoothstep(.4,3.,length(fwidth(p*96.))));
        float dust=fbm(p*.68);
        float crust=smoothstep(.65,.82,noise21(p*12.))*smoothstep(.53,.74,dust);
        diffuseColor.rgb=mix(vec3(.40,.077,.031),vec3(.72,.184,.061),smoothstep(.1,.91,iron+(.5-dust)*.18));
        diffuseColor.rgb*=.91+ripples*fineFade*.16+grain*.13-crust*.31;
      `
    );
  };
  material.customProgramCacheKey = () => rock ? 'sandstone' : 'rippled sand';
}

function makeDustTexture() {
  const size = 128;
  const canvas = Object.assign(document.createElement('canvas'), {width:size,height:size});
  const ctx = canvas.getContext('2d');
  const buf = ctx.createImageData(size,size);
  const grid = Array.from({length:4096},rand);
  const cubic = n => n*n*(3-2*n);
  const sample = (x,y) => {
    const ix=Math.floor(x), iy=Math.floor(y);
    const ax=cubic(x-ix), ay=cubic(y-iy);
    const get=(i,j)=>grid[(i&63)+(j&63)*64];
    return THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(get(ix,iy),get(ix+1,iy),ax),
      THREE.MathUtils.lerp(get(ix,iy+1),get(ix+1,iy+1),ax),ay
    );
  };
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    const u=x/size,v=y/size;
    const n=sample(u*7,v*7)*.57+sample(u*15,v*15)*.27+sample(u*38,v*38)*.16;
    const r=Math.hypot((u-.5)*2,(v-.5)*2);
    const edge=clamp((.87-r+(n-.5)*.66)*2.7,0,1);
    const relief=clamp(.53+(n-sample(u*7+.43,v*7-.48))*1.1+(0.5-v)*.55,0,1);
    const i=(y*size+x)*4;
    buf.data[i]=181+relief*74;
    buf.data[i+1]=105+relief*104;
    buf.data[i+2]=53+relief*104;
    buf.data[i+3]=Math.round(edge*(.50+n*.49)*255);
  }
  ctx.putImageData(buf,0,0);
  const tex=new THREE.CanvasTexture(canvas);
  tex.colorSpace=THREE.SRGBColorSpace;
  return tex;
}

function terrainHeight(x,z) {
  const p=Math.PI;
  return 4.8*Math.sin(x*p/120+z*p/120)+3.1*Math.sin(z*p/48-x*p/120)
    +1.2*Math.sin(x*p/48+z*p/80)+.38*Math.sin(x*p/20-z*p/24);
}

const tireDistance = 1.03;
const trackSpan = 1.15;
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xdeaa84, .0052);
const camera = new THREE.PerspectiveCamera(40,1,.12,1150);
const sky = makeSky();
scene.add(sky);
scene.add(new THREE.HemisphereLight(0xffeee5,0xca6549,1.7));
const sunlight=new THREE.DirectionalLight(0xffd4ac,2.85);
sunlight.castShadow=true;
sunlight.shadow.mapSize.set(1536,1536);
Object.assign(sunlight.shadow.camera, {left:-15,right:15,top:15,bottom:-15,near:.1,far:59});
sunlight.shadow.normalBias=.035;
sunlight.shadow.bias=-.00015;
sunlight.shadow.radius=3;
scene.add(sunlight,sunlight.target);

async function start() {
  const renderer=new THREE.WebGLRenderer({antialias:true, powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.07;
  viewport.append(renderer.domElement);
  renderer.domElement.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    status.textContent='Graphics interrupted. Reload to continue.';
    status.hidden=false;
  });
  function resize() {
    const {clientWidth:w,clientHeight:h}=viewport;
    renderer.setSize(w,h,false);
    camera.aspect=w/h;
    camera.fov=w/h<1.05 ? 47 : 38;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize',resize);
  resize();
  const loader=new GLTFLoader();
  const [vehicle,dunes,landmarks]=await Promise.all(
    ['truck','dunes','sandstone'].map(name=>loader.loadAsync('./assets/'+name+'.glb'))
  );
  let dune;
  dunes.scene.traverse(o=>{if(o.isMesh) dune=o;});
  texturedMaterial(dune.material);
  const tiles=Array.from({length:9},()=>{
    const tile=dune.clone();
    tile.receiveShadow=true;
    tile.castShadow=true;
    scene.add(tile);
    return tile;
  });
  const truck = vehicle.scene.getObjectByName('Red_Basin_truck') || vehicle.scene.children[0];
  scene.add(truck);
  truck.traverse(o=>{
    if(o.isMesh){
      o.castShadow=true;
      o.receiveShadow=true;
      o.material.envMapIntensity=.65;
    }
  });
  const locate=name=>truck.getObjectByName(name.replaceAll(' ','_')) || truck.getObjectByName(name);
  const body=locate('Sprung chassis');
  const joints=['Front Left','Front Right','Rear Left','Rear Right'].map(label=>({mount:locate(label),roll:locate(label+' Roll')}));
  const mix=new THREE.AnimationMixer(truck);
  for (const clip of vehicle.animations) mix.clipAction(clip).play();

  const buttes=[];
  landmarks.scene.traverse(o=>{if(o.isMesh) buttes.push(o);});
  texturedMaterial(buttes[0].material,true);
  const scenery = [];
  for (let i=0;i<33;i++) {
    const item=buttes[i%buttes.length].clone();
    const row=i<22 ? 1 : 2;
    const offset=i%11;
    const x=(offset-5)*78 + rand()*29;
    const z=row===2 ? 192+rand()*80 : -(i<11?104:207)-rand()*46;
    const width=.43+rand()*.66;
    item.rotation.y=rand()*TAU;
    item.scale.set(width,.36+rand()*.59,width);
    item.receiveShadow=true;
    scene.add(item);
    scenery.push({item,x,z,radius:width*24});
  }

  const dustTexture=makeDustTexture();
  const dust=Array.from({length:96},()=>{
    const sprite=new THREE.Sprite(new THREE.SpriteMaterial({
      map:dustTexture, transparent:true, opacity:0, depthWrite:false, color:0xffecce, fog:true
    }));
    sprite.visible=false;
    scene.add(sprite);
    return {sprite,age:0,life:0,dx:0,dz:0,dy:0,size:0,spin:0};
  });
  let dustCursor=0, dustBudget=0;
  function puff(x,z,amount,velocityX,velocityZ,age=0) {
    const p=dust[dustCursor++%dust.length];
    p.age=age;
    p.life=1.37+rand()*1.35;
    p.sprite.position.set(x,terrainHeight(x,z)+.42+age*.56,z);
    p.dx=velocityX*.10+(rand()-.4)*1.7;
    p.dz=velocityZ*.12+(rand()-.45)*1.4;
    p.dy=.38+rand()*.58;
    p.size=(.37+rand()*.55)*amount;
    p.spin=rand()-.5;
    p.sprite.material.rotation=rand()*TAU;
    p.sprite.visible=true;
  }
  const stampTexture = (() => {
    const canvas=Object.assign(document.createElement('canvas'),{width:32,height:64});
    const ctx=canvas.getContext('2d');
    const fade=ctx.createRadialGradient(16,32,1,16,32,31);
    fade.addColorStop(0,'#70422a');
    fade.addColorStop(.45,'#6e3525b3');
    fade.addColorStop(1,'#6e352500');
    ctx.fillStyle=fade;
    ctx.fillRect(0,0,32,64);
    ctx.fillStyle='#bf714965';
    for(let i=0;i<8;i++) ctx.fillRect(5,6+i*7,22,2);
    const texture=new THREE.CanvasTexture(canvas);
    texture.colorSpace=THREE.SRGBColorSpace;
    return texture;
  })();
  const marks=new THREE.InstancedMesh(new THREE.PlaneGeometry(.48,trackSpan),
    new THREE.MeshBasicMaterial({map:stampTexture,transparent:true,opacity:.36,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-3}), 360);
  marks.frustumCulled=false;
  const markTransform=new THREE.Object3D();
  markTransform.rotation.order='YXZ';
  markTransform.rotation.x=-Math.PI/2;
  marks.count=0;
  scene.add(marks);
  let nextMark=0;
  function stamp(x,z,heading) {
    markTransform.position.set(x,terrainHeight(x,z)+.035,z);
    markTransform.rotation.y=heading+Math.PI/2;
    markTransform.updateMatrix();
    marks.setMatrixAt(nextMark,markTransform.matrix);
    nextMark=(nextMark+1)%marks.instanceMatrix.count;
    marks.count=Math.min(marks.count+1,marks.instanceMatrix.count);
    marks.instanceMatrix.needsUpdate=true;
  }

  const cameraTarget=v3(), focus=v3();
  const spawn={x:10,z:30};
  const state={...spawn,heading:0,vx:0,vz:0,steer:0,spin:0,roll:0,track:0};
  let cameraInitialized=false;
  resetDrive=()=>{
    Object.assign(state,{...spawn,heading:0,vx:0,vz:0,steer:0,spin:0,roll:0,track:0});
    held.clear();
    cameraInitialized=false;
    marks.count=nextMark=0;
    for(const p of dust) p.sprite.visible=false;
    for(let i=0;i<12;i++) {
      const x=spawn.x-2.9-i*.45;
      puff(x,spawn.z+(rand()-.5)*2.2,1.4,-2,.5,.3+i*.085);
    }
  };
  resetDrive();

  let last=performance.now();
  renderer.setAnimationLoop(now=>{
    const dt=clamp((now-last)/1000,0,.04);
    last=now;
    const throttle=Number(down('gas'));
    const brake=Number(down('brake'));
    const hand=Number(down('hand'));
    const turning=Number(down('right'))-Number(down('left'));
    state.steer=damp(state.steer,turning,6.5,dt);
    let c=Math.cos(state.heading),s=Math.sin(state.heading);
    let forward=state.vx*c+state.vz*s;
    let lateral=-state.vx*s+state.vz*c;
    const pitchGradient=(terrainHeight(state.x+c,state.z+s)-terrainHeight(state.x-c,state.z-s))*.5;
    const acceleration=throttle*(6.6-.056*Math.max(forward,0))-brake*(forward>.75?13.1:4.2)-pitchGradient*Math.min(3.5,Math.abs(forward));
    forward=(forward+acceleration*dt)*Math.exp(-dt*(.087+hand*1.65));
    if (!throttle && brake && forward< -7.2) forward=-7.2;
    const steerGain=hand ? 1.3 : 1;
    state.heading+=state.steer*steerGain*clamp(forward*.091,-.71,1.05)/(1+Math.abs(forward)*.018)*dt;
    c=Math.cos(state.heading); s=Math.sin(state.heading);
    lateral=(-state.vx*s+state.vz*c)*Math.exp(-dt*(hand?1.1:4.15));
    state.vx=c*forward-s*lateral;
    state.vz=s*forward+c*lateral;
    state.x+=state.vx*dt;
    state.z+=state.vz*dt;
    for(const {x,z,radius} of scenery) {
      const dx=state.x-x-Math.round((state.x-x)/858)*858;
      const dz=state.z-z-Math.round((state.z-z)/595)*595;
      const distance=Math.hypot(dx,dz);
      if(distance>=radius || distance<.001) continue;
      const nx=dx/distance, nz=dz/distance;
      state.x+=nx*(radius-distance);
      state.z+=nz*(radius-distance);
      const inward=Math.min(0,state.vx*nx+state.vz*nz);
      state.vx-=inward*1.14*nx;
      state.vz-=inward*1.14*nz;
    }
    forward=state.vx*c+state.vz*s;
    const velocity=Math.hypot(state.vx,state.vz);
    const y=terrainHeight(state.x,state.z);
    const flank=(terrainHeight(state.x-s,state.z+c)-terrainHeight(state.x+s,state.z-c))*.5;
    const nose=(terrainHeight(state.x+1.54*c,state.z+1.54*s)-terrainHeight(state.x-1.54*c,state.z-1.54*s))/3.08;
    truck.position.set(state.x,y+.035,state.z);
    truck.rotation.set(-Math.atan(flank),-state.heading,Math.atan(nose),'YXZ');
    state.roll=damp(state.roll,-state.steer*velocity*.0039,6,dt);
    body.rotation.x=state.roll + Math.sin(now*.018)*Math.min(.011,velocity*.0011);
    body.rotation.z=damp(body.rotation.z,(throttle*.021-brake*.033)*Math.min(1,velocity*.14),5,dt);
    body.position.y=Math.sin(now*.025)*Math.min(.027,velocity*.002);
    state.spin=(state.spin+forward*dt/.595)%TAU;
    for(let i=0;i<joints.length;i++){
      joints[i].mount.rotation.y=i<2 ? -state.steer*.41 : 0;
      joints[i].roll.rotation.z=-state.spin;
    }
    mix.update(dt*(.57+velocity*.035));

    const rearX=state.x-1.65*c;
    const rearZ=state.z-1.65*s;
    if (velocity>1) dustBudget+=dt*Math.min(41,velocity*1.2+Math.abs(lateral)*2.9+hand*5+(throttle ? 8:0));
    while(dustBudget>=1){
      dustBudget--;
      const side=(dustCursor%2?1:-1)*tireDistance;
      puff(rearX-s*side+(rand()-.5)*.7,rearZ+c*side+(rand()-.5)*.5,
        1+Math.min(1.8,velocity*.049+Math.abs(lateral)*.09),state.vx,state.vz);
    }
    for(const p of dust){
      if(!p.sprite.visible) continue;
      p.age+=dt;
      if(p.age>=p.life){p.sprite.visible=false;continue;}
      const growth=p.age/p.life;
      p.sprite.position.x+=(p.dx*Math.exp(-p.age*.7)-.30)*dt;
      p.sprite.position.z+=p.dz*Math.exp(-p.age*.45)*dt;
      p.sprite.position.y=Math.max(terrainHeight(p.sprite.position.x,p.sprite.position.z)+.13,p.sprite.position.y+p.dy*dt);
      const size=p.size*(.71+3.9*Math.sqrt(growth));
      p.sprite.scale.set(size*1.46,size*.8,1);
      p.sprite.material.opacity=.74*Math.min(1,.42+p.age*5)*Math.pow(1-growth,1.6);
      p.sprite.material.rotation+=p.spin*dt;
    }
    state.track+=velocity*dt;
    if(state.track>trackSpan*.64){
      state.track%=trackSpan*.64;
      stamp(rearX+s*tireDistance,rearZ-c*tireDistance,-state.heading);
      stamp(rearX-s*tireDistance,rearZ+c*tireDistance,-state.heading);
    }

    const tileX=Math.round(state.x/480)*480, tileZ=Math.round(state.z/480)*480;
    for(let i=0;i<tiles.length;i++) tiles[i].position.set(tileX+(i%3-1)*480,0,tileZ+(Math.floor(i/3)-1)*480);
    for(const {item,x,z} of scenery) {
      const wx=x+Math.round((state.x-x)/858)*858;
      const wz=z+Math.round((state.z-z)/595)*595;
      item.position.set(wx,terrainHeight(wx,wz)-3.7,wz);
    }

    // The camera tracks from a fixed side of the basin so steering stays visible.
    const portrait=camera.aspect<1.05;
    const distance=(portrait?14.5:13.3)+Math.min(2.6,velocity*.055);
    cameraTarget.set(state.x-3.45,y+(portrait?4.25:4.45),state.z+distance);
    cameraTarget.y=Math.max(cameraTarget.y,terrainHeight(cameraTarget.x,cameraTarget.z)+2.15);
    focus.set(state.x+(portrait?.02:1.9),y+1.84,state.z-.45);
    if(!cameraInitialized){
      camera.position.copy(cameraTarget);
      cameraInitialized=true;
    } else {
      camera.position.lerp(cameraTarget,1-Math.exp(-dt*5.2));
    }
    camera.lookAt(focus);
    sky.position.copy(camera.position);
    sunlight.position.set(state.x-17,y+18,state.z-13);
    sunlight.target.position.set(state.x,y,state.z);

    const kph=Math.round(Math.abs(forward)*3.6);
    const gear=forward<-.5?'R':kph<1?'N':String(1+Math.min(4,Math.floor(kph/34)));
    const revs=clamp(kph<1?.12+throttle*.19 : .26+(kph%34)/44+throttle*.14,0,1);
    speedLabel.value=String(kph).padStart(3,'0');
    gearLabel.textContent=gear;
    rpmLabel.style.transform='scaleX('+revs+')';
    updateEngine(revs,throttle);
    renderer.render(scene,camera);
  });
  status.hidden=true;
}
start().catch(error=>{
  console.error(error);
  status.textContent='The driving scene could not load. Reload in a browser with WebGL 2 enabled.';
});
