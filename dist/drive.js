import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import {createPhysics, STEP} from './physics.js';

const viewport = document.querySelector('#viewport');
const status = document.querySelector('#status');
const speedLabel = document.querySelector('#speed');
const gearLabel = document.querySelector('#gear');
const rpmLabel = document.querySelector('#rpm');
const raceMessage = document.querySelector('#race-message');
const positionLabel = document.querySelector('#position');
const distanceLabel = document.querySelector('#distance');
const damageLabel = document.querySelector('#damage');
const damageBar = document.querySelector('#damage-bar');
const raceBar = document.querySelector('#race-bar');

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
const down = action => Array.from(held.values()).includes(action);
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
        color=mix(color,cloud,c*.90);
        float loft=exp(-pow((angle+.36)*3.8,2.)-pow((h-.207)*6.5,2.));
        float bank=fbm(vec2(angle*15.,h*24.)+vec2(3.2,-.7));
        float tops=smoothstep(.72,.94,loft*.69+bank*.58);
        color=mix(color,mix(vec3(.56,.43,.39),vec3(1.39,1.18,.91),clamp(.2+h*2.5+bank*.4,0.,1.)),tops*.96);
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
    const n=sample(u*6.1,v*6.1)*.58+sample(u*13,v*13)*.29+sample(u*35,v*35)*.13;
    const r=Math.hypot((u-.5)*2,(v-.49)*1.96);
    const edge=clamp((.82-r+(n-.47)*.85)*3.6,0,1);
    const relief=clamp(.56+(n-sample(u*6.1+.61,v*6.1-.51))*1.45+(0.5-v)*.95,0,1);
    const i=(y*size+x)*4;
    buf.data[i]=153+relief*102;
    buf.data[i+1]=86+relief*131;
    buf.data[i+2]=53+relief*119;
    buf.data[i+3]=Math.round(edge*(.58+n*.42)*255);
  }
  ctx.putImageData(buf,0,0);
  const tex=new THREE.CanvasTexture(canvas);
  tex.colorSpace=THREE.SRGBColorSpace;
  return tex;
}

function terrainHeight(x,z) {
  const p=Math.PI;
  return 4.8*Math.sin(x*p/120+z*p/120)+3.1*Math.sin(z*p/48-x*p/120)
    +1.2*Math.sin(x*p/48+z*p/80)+.38*Math.sin(x*p/20-z*p/24)
    +1.48*((.5+.5*Math.sin(x*p/80-z*p/30+.4))**4-.2734375);
}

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
  const [vehicle,dunes,landmarks,course]=await Promise.all(
    ['truck','dunes','sandstone','course'].map(name=>loader.loadAsync('./assets/'+name+'.glb'))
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
  const physics=await createPhysics(dune.geometry);
  const template=vehicle.scene.children[0];
  const wheels=['Front Left','Front Right','Rear Left','Rear Right'];
  const grid=[
    {x:10,z:30,color:null,pace:47},
    {x:13.75,z:25.0,color:0xb73034,pace:37,number:18},
    {x:2.9,z:34.60,color:0x354ac5,pace:39,number:72},
    {x:16.65,z:20.8,color:0xa49b25,pace:35,number:93}
  ];
  const finishX=610;
  const finishPlaces=[];
  const drivers=[];
  const fragments=[];
  const locator=(object,name)=>object.getObjectByName(name.replaceAll(' ','_')) || object.getObjectByName(name);
  const panelSpecs={
    front:{name:'Front bumper assembly',center:v3(2.27,1.05,0),shape:v3(.23,.29,.96),mass:36},
    hood:{name:'Hood assembly',center:v3(1.7,1.27,0),shape:v3(.7,.12,.73),mass:28},
    rear:{name:'Rear fascia assembly',center:v3(-2.22,.84,0),shape:v3(.16,.17,.91),mass:31},
    left:{name:'Left door assembly',center:v3(-.13,1.07,1.0),shape:v3(.67,.245,.08),mass:22},
    right:{name:'Right door assembly',center:v3(-.13,1.07,-1.0),shape:v3(.67,.245,.08),mass:22}
  };
  const cameraTarget=v3(), focus=v3();
  let cameraInitialized=false, phase='ready', clock=0, accumulator=0, frameIndex=0, impactFlash=0;
  let raceTime=0;
  const forwardAxis=v3(1,0,0);
  const wreckThreshold=.93;
  const decalGeometry=new THREE.PlaneGeometry(.75,.31);
  const numbers=new Map();
  function numberDecal(spec) {
    if(!numbers.has(spec.number)) {
      const canvas=Object.assign(document.createElement('canvas'),{width:256,height:112});
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#e9d7ab';
      ctx.fillRect(0,0,256,112);
      ctx.fillStyle='#182223';
      ctx.font='italic 950 101px system-ui';
      ctx.textAlign='center';
      ctx.textBaseline='middle';
      ctx.fillText(String(spec.number),122,55);
      ctx.fillStyle='#c45b32';
      ctx.fillRect(225,7,12,98);
      const map=new THREE.CanvasTexture(canvas);
      map.colorSpace=THREE.SRGBColorSpace;
      map.anisotropy=8;
      numbers.set(spec.number,new THREE.MeshStandardMaterial({map,roughness:.52}));
    }
    return new THREE.Mesh(decalGeometry,numbers.get(spec.number));
  }

  function spawn(spec,index) {
    const root=template.clone(true);
    const joints=wheels.map(label=>({mount:locator(root,label),roll:locator(root,label+' Roll')}));
    const panels=Object.fromEntries(Object.entries(panelSpecs).map(([key,part])=>[key,{
      ...part,node:locator(root,part.name),stress:0,detached:false
    }]));
    const paintCache=new Map();
    root.traverse(o=>{
      if(!o.isMesh) return;
      o.castShadow=true;
      o.receiveShadow=true;
      if(!spec.color) return;
      const recolor=material=>{
        if(!/Petrol/.test(material.name)) return material;
        if(!paintCache.has(material)){
          const paint=material.clone();
          paint.color.setHex(spec.color);
          paintCache.set(material,paint);
        }
        return paintCache.get(material);
      };
      o.material=Array.isArray(o.material) ? o.material.map(recolor) : recolor(o.material);
    });
    if(spec.number){
      for(const side of [1,-1]){
        const decal=numberDecal(spec);
        decal.position.set(-.13,1.071,side*.973);
        decal.rotation.y=side>0?0:Math.PI;
        panels[side>0?'left':'right'].node.add(decal);
      }
      const roof=numberDecal(spec);
      roof.position.set(-.28,1.960,0);
      roof.rotation.x=-Math.PI/2;
      roof.scale.set(.76,1.145,1);
      root.add(roof);
    }
    const sim=physics.makeVehicle(spec.x,terrainHeight(spec.x,spec.z)+.12,spec.z);
    const mixer=new THREE.AnimationMixer(root);
    for(const clip of vehicle.animations) mixer.clipAction(clip).play();
    scene.add(root);
    const driver={...spec,index,root,joints,panels,paintCache,sim,mixer,position:v3(),rotation:new THREE.Quaternion(),
      lastTrack:[null,null,null,null],groundedTime:0,impactTime:-10,finishTime:null,input:{}};
    sync(driver);
    return driver;
  }
  function sync(driver) {
    driver.position.copy(driver.sim.rigid.translation());
    driver.rotation.copy(driver.sim.rigid.rotation());
    driver.root.position.copy(driver.position);
    driver.root.quaternion.copy(driver.rotation);
    for(let i=0;i<4;i++){
      if(driver.sim.loss[i]) continue;
      const {mount,roll}=driver.joints[i];
      mount.position.y=physics.wheelHeight(driver.sim,i);
      mount.rotation.y=driver.sim.controller.wheelSteering(i) ?? 0;
      roll.rotation.z=-driver.sim.wheelSpin[i];
    }
    driver.root.updateMatrixWorld(true);
  }
  function sever(driver,node,center,dimensions,mass,side) {
    const pivot=new THREE.Group();
    pivot.position.copy(driver.root.localToWorld(center.clone()));
    pivot.quaternion.copy(driver.rotation);
    scene.add(pivot);
    pivot.updateMatrixWorld(true);
    pivot.attach(node);
    const linear=v3().copy(driver.sim.rigid.linvel());
    linear.x+=(rand()-.5)*7;
    linear.y+=1.9+rand()*3.4;
    linear.z+=side*(3.1+rand()*2.4);
    const angular=v3((rand()-.5)*14,(rand()-.5)*14,(rand()-.5)*12);
    const rigid=physics.addFragment(pivot.position,pivot.quaternion,dimensions,mass,linear,angular);
    fragments.push({pivot,rigid,age:0});
  }
  function breakPanel(driver,key,side) {
    const part=driver.panels[key];
    if(!part || part.detached) return;
    part.detached=true;
    sever(driver,part.node,part.center,part.shape,part.mass,side);
  }
  const impactDelta=v3();
  function damageTruck(driver,other,force) {
    if(raceTime-driver.impactTime<.20) return;
    driver.impactTime=raceTime;
    const severity=clamp((force-1300)/29000,0,.91);
    driver.sim.damage=clamp(driver.sim.damage+severity*.78,0,1);
    impactDelta.copy(other.sim.rigid.translation()).sub(driver.sim.rigid.translation()).applyQuaternion(driver.rotation.clone().invert());
    const side=impactDelta.z>=0?1:-1;
    const end=impactDelta.x>=0?'front':'rear';
    const sidePanel=side>0?'left':'right';
    const primary=Math.abs(impactDelta.z)>.77*Math.abs(impactDelta.x)?sidePanel:end;
    const part=driver.panels[primary];
    part.stress+=severity;
    if(part.stress>.39) breakPanel(driver,primary,-side);
    else if(!part.detached) {
      part.node.rotation.z+=severity*(end==='front'?-.42:.38);
      part.node.position.x+=severity*(end==='front'?-.24:.19);
      part.node.position.z-=severity*side*.10;
    }
    if(severity>.52 || (driver.sim.damage>.58 && end==='front')) breakPanel(driver,'hood',-side);
    if(severity>.68 || driver.sim.damage>.81) {
      const index=(end==='front'?0:2)+(side<0?1:0);
      if(!driver.sim.loss[index]){
        const mount=driver.joints[index].mount;
        sever(driver,mount,mount.position.clone(),v3(.58,.58,.25),51,-side);
        physics.loseWheel(driver.sim,index);
      }
    }
    if(driver.index===0) impactFlash=Math.min(1,severity*2);
    const pos=driver.sim.rigid.translation();
    for(let i=0;i<5+severity*11;i++) puff(pos.x+(rand()-.5)*3,pos.z+(rand()-.5)*2,1.1+severity*1.5,0,0,rand()*.23);
  }
  function removeDebris(part) {
    scene.remove(part.pivot);
    physics.removeFragment(part.rigid);
  }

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
    const width=.45+rand()*.82;
    item.rotation.y=rand()*TAU;
    item.scale.set(width,.45+rand()*.61,width);
    item.receiveShadow=true;
    scene.add(item);
    scenery.push({item,x,z,radius:width*51,collider:null,key:null});
  }

  const kit=course.scene.children[0];
  const finishMarker=locator(kit,'Finish marker');
  for(const z of [6,53]){
    const marker=finishMarker.clone(true);
    marker.position.set(finishX,terrainHeight(finishX,z),z);
    marker.rotation.y=.62;
    marker.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});
    scene.add(marker);
  }
  const scatterMatrix=new THREE.Object3D();
  const scatterMeshes=[];
  for(let i=1;i<=3;i++){
    const prop=locator(kit,'Ironstone scatter '+i);
    const stone=prop.children.find(o=>o.isMesh);
    stone.updateMatrix();
    const geology=stone.geometry.clone().applyMatrix4(stone.matrix);
    const batch=new THREE.InstancedMesh(geology,stone.material,84);
    batch.receiveShadow=true;
    batch.frustumCulled=false;
    scene.add(batch);
    scatterMeshes.push(batch);
  }
  let scatterCell='';
  function updateScatter(pos) {
    const i=Math.floor(pos.x/36), j=Math.floor(pos.z/36);
    const cell=i+','+j;
    if(cell===scatterCell) return;
    scatterCell=cell;
    const counts=[0,0,0];
    for(let z=j-3;z<=j+3;z++) for(let x=i-3;x<=i+3;x++){
      let k=(Math.imul(x,83492791)^Math.imul(z,961748941))|0;
      const random=()=>((k=Math.imul(k,1664525)+1013904223|0)>>>0)/4294967296;
      for(let n=0;n<4;n++){
        const px=(x+random())*36;
        const pz=(z+random())*36;
        const type=Math.floor(random()*3);
        if(counts[type]>=scatterMeshes[type].instanceMatrix.count) continue;
        const size=.39+random()*1.03;
        scatterMatrix.position.set(px,terrainHeight(px,pz)-.012,pz);
        scatterMatrix.scale.setScalar(size);
        scatterMatrix.rotation.y=random()*TAU;
        scatterMatrix.updateMatrix();
        scatterMeshes[type].setMatrixAt(counts[type]++,scatterMatrix.matrix);
      }
    }
    for(let i=0;i<3;i++){
      scatterMeshes[i].count=counts[i];
      scatterMeshes[i].instanceMatrix.needsUpdate=true;
    }
  }
  const dustTexture=makeDustTexture();
  const dust=Array.from({length:172},()=>{
    const sprite=new THREE.Sprite(new THREE.SpriteMaterial({
      map:dustTexture, transparent:true, opacity:0, depthWrite:false, color:0xffecce, fog:true
    }));
    sprite.visible=false;
    scene.add(sprite);
    return {sprite,age:0,life:0,dx:0,dz:0,dy:0,size:0,spin:0};
  });
  let dustCursor=0;
  function puff(x,z,amount,velocityX,velocityZ,age=0,ground=terrainHeight(x,z)) {
    const p=dust[dustCursor++%dust.length];
    p.age=age;
    p.life=1.48+rand()*1.55;
    p.sprite.position.set(x,ground+.29+age*.63,z);
    p.dx=velocityX*.068+(rand()-.4)*1.7;
    p.dz=velocityZ*.12+(rand()-.45)*1.4;
    p.dy=.38+rand()*.58;
    p.size=(.41+rand()*.71)*amount;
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
    new THREE.MeshBasicMaterial({map:stampTexture,transparent:true,opacity:.28,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-3}), 700);
  marks.frustumCulled=false;
  const markTransform=new THREE.Object3D();
  markTransform.rotation.order='YXZ';
  markTransform.rotation.x=-Math.PI/2;
  marks.count=0;
  scene.add(marks);
  let nextMark=0;
  function stamp(x,y,z,heading) {
    markTransform.position.set(x,y+.027,z);
    markTransform.rotation.y=heading+Math.PI/2;
    markTransform.updateMatrix();
    marks.setMatrixAt(nextMark,markTransform.matrix);
    nextMark=(nextMark+1)%marks.instanceMatrix.count;
    marks.count=Math.min(marks.count+1,marks.instanceMatrix.count);
    marks.instanceMatrix.needsUpdate=true;
  }

  resetDrive=()=>{
    for(const driver of drivers){
      physics.removeVehicle(driver.sim);
      scene.remove(driver.root);
      for(const paint of driver.paintCache.values()) paint.dispose();
    }
    for(const part of fragments) removeDebris(part);
    fragments.length=0;
    drivers.length=0;
    finishPlaces.length=0;
    held.clear();
    cameraInitialized=false;
    phase='ready';
    clock=0;
    raceTime=0;
    accumulator=0;
    impactFlash=0;
    marks.count=nextMark=0;
    for(const p of dust) p.sprite.visible=false;
    physics.stream(grid);
    for(let i=0;i<grid.length;i++) drivers.push(spawn(grid[i],i));
    for(let i=0;i<72;i++){
      for(const driver of drivers) physics.updateVehicle(driver.sim,{park:true});
      physics.step();
    }
    for(const driver of drivers) sync(driver);
  };
  resetDrive();

  const botForward=v3();
  function botInput(driver) {
    const sim=driver.sim;
    const p=sim.rigid.translation();
    const v=sim.rigid.linvel();
    const stride=14+Math.max(0,sim.speed)*1.12;
    let lane=driver.z+Math.sin(p.x/79+driver.index)*2.3;
    for(const other of drivers){
      if(other===driver) continue;
      const pos=other.sim.rigid.translation();
      const gap=pos.x-p.x;
      const side=pos.z-p.z;
      if(gap>0 && gap<17 && Math.abs(side)<3.0) lane-=(side>0?1:-1)*(1-gap/18)*4.8;
    }
    botForward.copy(sim.heading);
    if(botForward.lengthSq()<.2) botForward.copy(forwardAxis);
    const targetAngle=Math.atan2(lane-p.z,stride);
    const facing=Math.atan2(botForward.z,botForward.x);
    const error=Math.atan2(Math.sin(targetAngle-facing),Math.cos(targetAngle-facing));
    const dune=terrainHeight(p.x+12,p.z)-terrainHeight(p.x,p.z);
    const target=driver.pace+Math.sin(raceTime*.47+driver.index)*2.9-Math.min(4,Math.abs(dune));
    const steering=clamp(error*2.5 - v.z*.018,-1,1);
    return {gas:clamp((target-sim.speed)*.105,.09,1),
      brake:sim.speed>target+5?.32:0,steer:steering,maxSpeed:driver.pace+4,park:driver.finishTime!==null};
  }
  function groundEffects(driver,dt) {
    if(!driver.sim.contacts) return;
    const {rigid,controller}=driver.sim;
    const v=rigid.linvel();
    const speed=Math.hypot(v.x,v.z);
    if(speed<1.15) return;
    const slip=Math.abs(v.x*driver.sim.heading.z-v.z*driver.sim.heading.x);
    const heading=-Math.atan2(v.z,v.x);
    driver.groundedTime+=dt*(5+Math.min(39,speed*.76+slip*2.9+(driver.input.hand?8:0)));
    const emit=driver.groundedTime>=1;
    if(emit) driver.groundedTime-=1;
    for(let i=2;i<4;i++){
      if(driver.sim.loss[i] || !controller.wheelIsInContact(i)) continue;
      const p=controller.wheelContactPoint(i);
      if(!p) continue;
      const previous=driver.lastTrack[i];
      if(!previous || Math.hypot(p.x-previous.x,p.z-previous.z)>.53){
        stamp(p.x,p.y,p.z,heading);
        driver.lastTrack[i]={x:p.x,z:p.z};
      }
      if(emit && (speed>2.3 || driver.input.gas)){
        const amount=.88+Math.min(2.75,speed*.058+slip*.105);
        puff(p.x+(rand()-.5)*.63,p.z+(rand()-.5)*.5,amount,v.x,v.z,0,p.y);
      }
    }
  }
  function updateScenery(pos) {
    for(const item of scenery) {
      const wx=item.x+Math.round((pos.x-item.x)/858)*858;
      const wz=item.z+Math.round((pos.z-item.z)/595)*595;
      item.item.position.set(wx,terrainHeight(wx,wz)-3.7,wz);
      const active=drivers.some(d=>Math.hypot(d.position.x-wx,d.position.z-wz)<item.radius+36);
      const key=active ? wx+','+wz : null;
      if(key===item.key) continue;
      if(item.collider) physics.removeLandmark(item.collider);
      item.collider=active ? physics.addLandmark(item.item.geometry,item.item.position,item.item.quaternion,item.item.scale) : null;
      item.key=key;
    }
  }
  function sprintStep() {
    if(phase==='countdown'){
      clock-=STEP;
      if(clock<=0){phase='racing';clock=0;}
    }
    if(phase==='racing') raceTime+=STEP;
    const active=phase==='racing';
    for(const driver of drivers){
      driver.input=driver.index===0 ? {
        gas:Number(down('gas')), brake:Number(down('brake')), hand:Number(down('hand')),
        steer:Number(down('right'))-Number(down('left')),maxSpeed:51
      } : botInput(driver);
      if(!active || driver.sim.damage>=wreckThreshold || driver.finishTime!==null) {
        driver.input.gas=0;
        driver.input.brake=0;
        driver.input.park=true;
      }
      physics.updateVehicle(driver.sim,driver.input);
    }
    physics.step();
    if(active) {
      for(const driver of drivers){
        const p=driver.sim.rigid.translation();
        if(p.x>=finishX && driver.finishTime===null){
          driver.finishTime=raceTime;
          finishPlaces.push(driver);
        }
      }
      for(let i=0;i<drivers.length;i++) for(let j=i+1;j<drivers.length;j++){
        const a=drivers[i],b=drivers[j];
        const ap=a.sim.rigid.translation(),bp=b.sim.rigid.translation();
        if(Math.abs(ap.x-bp.x)>5.1 || Math.abs(ap.z-bp.z)>3.25 || Math.abs(ap.y-bp.y)>3.6) continue;
        const hit=physics.hitImpulse(a.sim,b.sim);
        if(hit<2350) continue;
        sync(a);
        sync(b);
        damageTruck(a,b,hit);
        damageTruck(b,a,hit);
      }
    }
  }

  let last=performance.now();
  renderer.setAnimationLoop(now=>{
    const dt=clamp((now-last)/1000,0,.067);
    last=now;
    if(phase==='ready' && down('gas')){phase='countdown';clock=2.65;}
    if(frameIndex++%12===0){
      physics.stream(drivers.map(d=>d.position));
      updateScenery(drivers[0].position);
      updateScatter(drivers[0].position);
    }
    accumulator+=dt;
    while(accumulator>=STEP){
      sprintStep();
      accumulator-=STEP;
    }
    const player=drivers[0];
    const pos=player.position;
    for(const driver of drivers){
      sync(driver);
      driver.mixer.update(dt*(.74+Math.abs(driver.sim.speed)*.048));
      groundEffects(driver,dt);
    }
    for(let i=fragments.length-1;i>=0;i--){
      const part=fragments[i];
      part.age+=dt;
      part.pivot.position.copy(part.rigid.translation());
      part.pivot.quaternion.copy(part.rigid.rotation());
      if(part.age>22 || Math.abs(part.pivot.position.x-pos.x)>133 || part.pivot.position.y< -25){
        removeDebris(part);
        fragments.splice(i,1);
      }
    }
    for(const p of dust){
      if(!p.sprite.visible) continue;
      p.age+=dt;
      if(p.age>=p.life){p.sprite.visible=false;continue;}
      const growth=p.age/p.life;
      p.sprite.position.x+=(p.dx*Math.exp(-p.age*.7)-.49)*dt;
      p.sprite.position.z+=p.dz*Math.exp(-p.age*.48)*dt;
      p.sprite.position.y=Math.max(terrainHeight(p.sprite.position.x,p.sprite.position.z)+.08,p.sprite.position.y+p.dy*dt);
      const size=p.size*(.67+3.14*Math.pow(growth,.61));
      p.sprite.scale.set(size*1.28,size*.91,1);
      p.sprite.material.opacity=.82*Math.min(1,.48+p.age*5)*Math.pow(1-growth,1.7);
      p.sprite.material.rotation+=p.spin*dt;
    }
    const tileX=Math.round(pos.x/480)*480, tileZ=Math.round(pos.z/480)*480;
    for(let i=0;i<tiles.length;i++) tiles[i].position.set(tileX+(i%3-1)*480,0,tileZ+(Math.floor(i/3)-1)*480);

    const portrait=camera.aspect<1.05;
    const velocity=Math.abs(player.sim.speed);
    const distance=(portrait?14.7:14.05)+Math.min(3.1,velocity*.062);
    impactFlash=Math.max(0,impactFlash-dt*2.5);
    const rockAmount=impactFlash*.35;
    const ground=terrainHeight(pos.x,pos.z);
    cameraTarget.set(pos.x-2.8+Math.sin(now*.089)*rockAmount,
      Math.max(ground+3.8,pos.y+3.2)+rockAmount*Math.cos(now*.13),pos.z+distance);
    cameraTarget.y=Math.max(cameraTarget.y,terrainHeight(cameraTarget.x,cameraTarget.z)+1.65);
    focus.set(pos.x+(portrait?.12:1.62)+Math.min(1.1,velocity*.027),Math.max(ground+.91,pos.y+1.39),pos.z-.8);
    if(!cameraInitialized){
      camera.position.copy(cameraTarget);
      cameraInitialized=true;
    } else camera.position.lerp(cameraTarget,1-Math.exp(-dt*6.8));
    camera.lookAt(focus);
    sky.position.copy(camera.position);
    sunlight.position.set(pos.x-17,ground+18,pos.z-13);
    sunlight.target.position.set(pos.x,ground,pos.z);

    const kph=Math.round(velocity*3.6);
    const throttle=player.input.gas??0;
    const revs=clamp(kph<1?.12+throttle*.19:.26+(kph%34)/44+throttle*.14,0,1);
    speedLabel.value=String(kph).padStart(3,'0');
    gearLabel.textContent=player.sim.speed<-.5?'R':kph<1?'N':String(1+Math.min(4,Math.floor(kph/34)));
    rpmLabel.style.transform='scaleX('+revs+')';
    const order=finishPlaces.concat(drivers.filter(d=>d.finishTime===null).sort((a,b)=>b.position.x-a.position.x));
    const rank=order.indexOf(player)+1;
    positionLabel.textContent=phase==='ready'?'– / 4':rank+' / 4';
    distanceLabel.textContent=Math.max(0,Math.round(finishX-pos.x))+' m';
    raceBar.style.transform='scaleX('+clamp((pos.x-player.x)/(finishX-player.x),0,1)+')';
    const condition=Math.round((1-player.sim.damage)*100);
    damageLabel.textContent=condition+'%';
    damageBar.style.transform='scaleX('+(condition/100)+')';
    damageBar.classList.toggle('critical',condition<35);
    const wrecked=player.sim.damage>=wreckThreshold || pos.y<-25;
    const overturned=player.sim.up.y<-.15 && velocity<2.0;
    const raceText=phase==='ready' ? 'Hold W or Gas to race' : phase==='countdown' ? String(Math.ceil(clock)) :
      player.finishTime!==null ? ['','1st place','2nd place','3rd place','4th place'][rank] :
      wrecked ? 'Truck wrecked · press R to restart' :
      overturned ? 'Truck overturned · press R to restart' : raceTime<1 ? 'GO' : '';
    if(raceMessage.textContent!==raceText) raceMessage.textContent=raceText;
    raceMessage.classList.toggle('large',/^(GO|[1-3])$/.test(raceText));
    raceMessage.hidden=!raceText;
    updateEngine(revs,throttle);
    renderer.render(scene,camera);
  });
  status.hidden=true;
}
start().catch(error=>{
  console.error(error);
  status.textContent='The driving scene could not load. Reload in a browser with WebGL 2 enabled.';
});
