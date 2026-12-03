import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import {createPhysics, STEP} from './physics.js';
import {course, map, endless, setupCourseControls, createSurfaceHeight, TILE_SPAN} from './courses.js';
import {dentBody, crashSeverity} from './crash.js';
import {sunDirection, skyDome, reflectedLight, loadAtmosphere, cloudBank, wheelDustMaterial, dustShadows} from './atmosphere.js';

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
setupCourseControls();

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
  if(event.target instanceof HTMLSelectElement) return;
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
float saltVeins(vec2 p){
  vec2 grid=floor(p),uv=fract(p);
  float closest=10.,next=10.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 cell=vec2(float(x),float(y));
    vec2 jitter=vec2(hash21(grid+cell),hash21(grid+cell+8.14))*.72+.14;
    vec2 delta=cell+jitter-uv;
    float d=dot(delta,delta);
    if(d<closest){next=closest;closest=d;} else next=min(next,d);
  }
  return 1.-smoothstep(.012,.043,next-closest);
}
`;

function texturedMaterial(material, rock=false) {
  material.roughness = !rock && map==='salt'?.82:.94;
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 basinPosition;\n' + shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      '#include <worldpos_vertex>\nbasinPosition=(modelMatrix*vec4(transformed,1.)).xyz;'
    );
    shader.fragmentShader = `varying vec3 basinPosition;\n${noiseGLSL}\n` + shader.fragmentShader.replace(
      '#include <color_fragment>',
      rock ? `#include <color_fragment>
        vec3 bp=basinPosition;
        float warp=noise21(bp.xz*.19)*1.7+noise21(bp.xz*.058)*3.2;
        float strata=.47+.17*sin(bp.y*1.63+warp)+.12*sin(bp.y*5.8+warp*.61);
        float joints=fbm(vec2(bp.x*.49+bp.z*.35,bp.y*.081));
        float ribs=smoothstep(.50,.74,fbm(vec2(bp.x+bp.z*.52,bp.y*.074)));
        float scuff=fbm(bp.xy*.7+bp.z*vec2(.59,.17));
        float patina=clamp(strata*.52+joints*.54+scuff*.33-ribs*.23,0.,1.);
        diffuseColor.rgb=mix(vec3(${course.rock[0]}),vec3(${course.rock[1]}),patina);
      ` : `#include <color_fragment>
        vec2 p=basinPosition.xz;
        float iron=fbm(p*vec2(.034,.075));
        float drift=fbm(p*vec2(.27,.14));
        float ripplePhase=(p.x*.41+p.y)*17.+drift*7.2+noise21(p*.092)*21.;
        float ripples=pow(.5+.5*sin(ripplePhase),2.);
        float distanceFade=1.-smoothstep(1.2,4.,fwidth(ripplePhase));
        float grain=(noise21(p*100.)-.5)*(1.-smoothstep(.5,3.,length(fwidth(p*100.))));
        float dry=fbm(p*.94);
        float crust=smoothstep(.69,.86,noise21(p*8.))*smoothstep(.59,.77,dry);
        diffuseColor.rgb=mix(vec3(${course.terrain[0]}),vec3(${course.terrain[1]}),smoothstep(.09,.92,iron));
        diffuseColor.rgb*=.95+ripples*distanceFade*(.056+drift*.061)+grain*.22-crust*.26;
        ${map==='salt'?`
          vec2 plates=p*.89+vec2(noise21(p*.36),noise21(p*.38+1.4))*.15;
          float seams=saltVeins(plates)*(1.-smoothstep(.16,.42,length(fwidth(plates))));
          float pan=smoothstep(.20,.75,fbm(p*.057));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.73,.69,.57),.42*pan);
          diffuseColor.rgb*=1.-.31*seams*(.61+pan*.39);
        `:map==='mesa'?`
          float gravel=noise21(p*2.3);
          diffuseColor.rgb*=.79+.33*gravel+.18*fbm(p*.55);
        `:''}

      `
    );
  };
  material.customProgramCacheKey = () => rock ? 'sandstone' : 'rippled sand';
}

const trackSpan = 1.15;
const showDistance=metres=>metres>=1000 ? (metres/1000).toFixed(2)+' km' : Math.round(metres)+' m';
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(course.fog,course.density);
const camera = new THREE.PerspectiveCamera(40,1,.12,1150);
const sky = skyDome(course.sky);
scene.add(sky);
scene.add(new THREE.HemisphereLight(course.skyLight,course.bounce,course.skyPower));
const sunlight=new THREE.DirectionalLight(course.sunlight,course.sunPower);
sunlight.castShadow=true;
sunlight.shadow.mapSize.set(2048,2048);
Object.assign(sunlight.shadow.camera, {left:-24,right:24,top:22,bottom:-22,near:.1,far:92});
sunlight.shadow.normalBias=.024;
sunlight.shadow.bias=-.00015;
sunlight.shadow.radius=1.5;
scene.add(sunlight,sunlight.target);

async function start() {
  const renderer=new THREE.WebGLRenderer({antialias:true, powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=.99;
  const reflections=reflectedLight(renderer);
  scene.environment=reflections.texture;
  scene.environmentIntensity=.74*course.reflection;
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
    camera.fov=w/h<1.05 ? 46 : 36;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize',resize);
  resize();
  const loader=new GLTFLoader();
  const [[vehicle,dunes,landmarks,courseAsset],atmosphere]=await Promise.all([
    Promise.all(['truck',course.mesh,'sandstone','course'].map(name=>loader.loadAsync('./assets/'+name+'.glb'))),
    loadAtmosphere()
  ]);
  const updateClouds=cloudBank(scene,atmosphere.clouds,map);
  let dune;
  dunes.scene.traverse(o=>{if(o.isMesh) dune=o;});
  texturedMaterial(dune.material);
  const terrainHeight=createSurfaceHeight(dune.geometry);
  const tiles=Array.from({length:9},()=>{
    const tile=dune.clone();
    tile.receiveShadow=true;
    tile.castShadow=true;
    scene.add(tile);
    return tile;
  });
  const physics=await createPhysics(dune.geometry,course);
  const template=vehicle.scene.children[0];
  const wheels=['Front Left','Front Right','Rear Left','Rear Right'];
  const [startX,startZ]=course.start;
  const grid=[
    {x:startX,z:startZ,color:null,pace:51},
    {x:startX+1.6,z:startZ-5.0,color:0xdc135c,pace:27.3,number:18},
    {x:startX-6.2,z:startZ+4.95,color:0x3723e8,pace:28.5,number:72},
    {x:startX+4.8,z:startZ-9.4,color:0xa6ce27,pace:26.1,number:93}
  ];
  const finishX=startX+course.race;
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
  let raceTime=0, distanceDriven=0;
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
    const direction=spec.direction??1;
    if(direction<0) sim.rigid.setRotation({x:0,y:1,z:0,w:0},true);
    const mixer=new THREE.AnimationMixer(root);
    for(const clip of vehicle.animations) mixer.clipAction(clip).play();
    scene.add(root);
    const driver={...spec,direction,index,root,joints,panels,paintCache,sim,mixer,position:v3(),rotation:new THREE.Quaternion(),
      lastTrack:[null,null,null,null],groundedTime:0,impactTime:-10,finishTime:null,input:{},uniqueMeshes:new Set(),yawDamage:0};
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
  function sever(driver,node,center,dimensions,mass,ejection,strength) {
    const pivot=new THREE.Group();
    pivot.position.copy(driver.root.localToWorld(center.clone()));
    pivot.quaternion.copy(driver.rotation);
    scene.add(pivot);
    pivot.updateMatrixWorld(true);
    pivot.attach(node);
    const owned=new Set();
    pivot.traverse(mesh=>{
      if(mesh.isMesh && driver.uniqueMeshes.delete(mesh.geometry)) owned.add(mesh.geometry);
    });
    const radius=pivot.position.clone().sub(driver.sim.rigid.worldCom());
    const angular=v3().copy(driver.sim.rigid.angvel());
    const linear=angular.clone().cross(radius).add(driver.sim.rigid.linvel());
    linear.addScaledVector(ejection,1.9+strength*6.4);
    linear.y+=.75+strength*1.9;
    angular.add(v3((rand()-.5)*5,(rand()-.5)*5,(rand()-.5)*5));
    const rigid=physics.addFragment(pivot.position,pivot.quaternion,dimensions,mass,linear,angular);
    fragments.push({pivot,rigid,owned,age:0});
  }
  function breakPanel(driver,key,ejection,strength) {
    const part=driver.panels[key];
    if(!part || part.detached) return;
    part.detached=true;
    sever(driver,part.node,part.center,part.shape,part.mass,ejection,strength);
  }
  function damageTruck(driver,hit,strength,ground) {
    if(raceTime-driver.impactTime<.16) return;
    driver.impactTime=raceTime;
    const sim=driver.sim;
    sim.damage=clamp(sim.damage+strength*(ground?.43:.72),0,1);
    const point=driver.root.worldToLocal(hit.point.clone());
    const ejection=hit.normal.clone().normalize();
    const radial=hit.point.clone().sub(sim.rigid.worldCom());
    if(ejection.dot(radial)<0) ejection.negate();
    const inward=ejection.clone().negate().applyQuaternion(driver.rotation.clone().invert());
    dentBody(driver,point,inward,strength);
    const side=point.z>=0?1:-1;
    const end=point.x>=0?'front':'rear';
    const zone=Math.abs(point.z)>.75*Math.abs(point.x)?(side>0?'left':'right'):end;
    const part=driver.panels[zone];
    part.stress+=strength;
    if(part.stress>(ground?.59:.44)) breakPanel(driver,zone,ejection,strength);
    else if(!part.detached) {
      part.node.rotation.z+=strength*(point.x>=0?-.23:.21);
      part.node.position.addScaledVector(inward,strength*.21);
    }
    if(end==='front' && (strength>.65 || (sim.damage>.60 && !ground))) {
      breakPanel(driver,'hood',ejection.clone().add(v3(0,.65,0)).normalize(),strength);
    }
    if(strength>.81 || (sim.damage>.66 && Math.abs(point.z)>.63)){
      const index=(end==='front'?0:2)+(side<0?1:0);
      if(!sim.loss[index]){
        const mount=driver.joints[index].mount;
        sever(driver,mount,mount.position.clone(),v3(.58,.58,.25),51,ejection,strength);
        physics.loseWheel(sim,index);
        driver.yawDamage=clamp(driver.yawDamage+side*.12,-.24,.24);
      }
    }
    if(driver.index===0) impactFlash=Math.min(1,strength*1.75);
    const velocity=sim.rigid.linvel();
    for(let i=0;i<5+strength*11;i++){
      puff(hit.point.x+(rand()-.5)*2.8,hit.point.z+(rand()-.5)*2.4,1.2+strength,
        velocity.x*.6,velocity.z*.6,rand()*.24);
    }
  }
  function removeDebris(part) {
    scene.remove(part.pivot);
    physics.removeFragment(part.rigid);
    for(const geometry of part.owned) geometry.dispose();
  }

  const buttes=[];
  landmarks.scene.traverse(o=>{if(o.isMesh) buttes.push(o);});
  texturedMaterial(buttes[0].material,true);
  const scenery = [];
  for (let i=0;i<33;i++) {
    const item=buttes[i%buttes.length].clone();
    const row=Math.floor(i/11);
    const offset=i%11;
    const x=(offset-5)*88 + rand()*43;
    const [widthGain,heightGain,depthGain]=course.landform;
    const z=(row===2 ? 218+rand()*82 : -(row===0?151:257)-rand()*80)*depthGain;
    const width=.54+rand()*.73;
    item.rotation.y=rand()*TAU;
    item.scale.set(width*widthGain,(.44+rand()*.79)*heightGain,width);
    item.receiveShadow=true;
    item.castShadow=true;
    scene.add(item);
    scenery.push({item,x,z,radius:width*51*widthGain,collider:null,key:null});
  }

  const kit=courseAsset.scene.children[0];
  const finishMarker=locator(kit,'Finish marker');
  for(const z of endless ? [] : [startZ-24,startZ+23]){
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
  const dust=Array.from({length:atmosphere.dust.length?184:0},(_,i)=>{
    const sprite=new THREE.Sprite(wheelDustMaterial(atmosphere.dust[i%atmosphere.dust.length],course.dustColor));
    sprite.visible=false;
    scene.add(sprite);
    return {sprite,age:0,life:0,dx:0,dz:0,dy:0,size:0,spin:0};
  });
  const drawDustShadows=dust.length ? dustShadows(scene,dust.length) : ()=>{};
  let dustCursor=0;
  function puff(x,z,amount,velocityX,velocityZ,age=0,ground=terrainHeight(x,z)) {
    if(!dust.length) return;
    const p=dust[dustCursor++%dust.length];
    p.age=age;
    p.life=1.65+rand()*1.95;
    p.sprite.position.set(x,ground+.36+age*.64,z);
    p.dx=velocityX*.094+(rand()-.47)*1.8;
    p.dz=velocityZ*.12+(rand()-.45)*1.4;
    p.dy=.36+rand()*.80;
    p.size=(.59+rand()*.71)*amount;
    p.spin=(rand()-.5)*.23;
    p.sprite.material.rotation=(rand()-.5)*.40;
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

  function disposeDriver(driver) {
    physics.removeVehicle(driver.sim);
    scene.remove(driver.root);
    for(const paint of driver.paintCache.values()) paint.dispose();
    for(const geometry of driver.uniqueMeshes) geometry.dispose();
  }
  resetDrive=()=>{
    for(const driver of drivers) disposeDriver(driver);
    for(const part of fragments) removeDebris(part);
    fragments.length=0;
    drivers.length=0;
    finishPlaces.length=0;
    held.clear();
    cameraInitialized=false;
    phase='ready';
    clock=0;
    raceTime=0;
    distanceDriven=0;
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
    const direction=driver.direction;
    for(const other of drivers){
      if(other===driver) continue;
      const pos=other.sim.rigid.translation();
      const gap=(pos.x-p.x)*direction;
      const side=pos.z-p.z;
      if(gap>0 && gap<17 && Math.abs(side)<3.0) lane-=(side>0?1:-1)*(1-gap/18)*4.8;
    }
    botForward.copy(sim.heading);
    if(botForward.lengthSq()<.2) botForward.copy(forwardAxis);
    const targetAngle=Math.atan2(lane-p.z,stride*direction);
    const facing=Math.atan2(botForward.z,botForward.x);
    const error=Math.atan2(Math.sin(targetAngle-facing),Math.cos(targetAngle-facing));
    const dune=terrainHeight(p.x+12*direction,p.z)-terrainHeight(p.x,p.z);
    const target=driver.pace+Math.sin(raceTime*.47+driver.index)*2.1-Math.min(5.5,Math.abs(dune)*1.4);
    const steering=clamp(error*2.5 - direction*v.z*.018,-1,1);
    return {gas:clamp((target-sim.speed)*.104,.06,1),power: .76,
      brake:sim.speed>target+3?.36:0,steer:steering,maxSpeed:driver.pace+1.25,park:driver.finishTime!==null};
  }
  function groundEffects(driver,dt) {
    if(!driver.sim.contacts) return;
    const {rigid,controller}=driver.sim;
    const v=rigid.linvel();
    const speed=Math.hypot(v.x,v.z);
    if(speed<1.15) return;
    const lateral=Math.abs(v.x*driver.sim.heading.z-v.z*driver.sim.heading.x);
    const slip=lateral+Math.max(driver.sim.wheelSlip[2],driver.sim.wheelSlip[3])*.39;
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
        const amount=(.87+Math.min(2.6,speed*.060+slip*.093))*course.dust;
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
  function refreshEndlessRivals() {
    const player=drivers[0];
    const pos=player.position;
    const direction=player.sim.heading.x<-.35?-1:1;
    for(let i=1;i<drivers.length;i++){
      const rival=drivers[i];
      const gap=rival.position.x-pos.x;
      if(Math.abs(gap)<215 && Math.abs(rival.position.z-pos.z)<96) continue;
      disposeDriver(rival);
      const x=pos.x-direction*(58+i*21);
      const z=pos.z+[0,-6.4,6.1,-11.6][i];
      const car=spawn({...grid[i],x,z,direction},i);
      car.sim.rigid.setLinvel({x:direction*14,y:0,z:0},true);
      drivers[i]=car;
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
        steer:clamp(Number(down('right'))-Number(down('left'))+driver.yawDamage,-1,1),maxSpeed:51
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
        if(!endless && p.x>=finishX && driver.finishTime===null){
          driver.finishTime=raceTime;
          finishPlaces.push(driver);
        }
      }
      for(let i=0;i<drivers.length;i++) for(let j=i+1;j<drivers.length;j++){
        const a=drivers[i],b=drivers[j];
        const ap=a.sim.rigid.translation(),bp=b.sim.rigid.translation();
        if(Math.abs(ap.x-bp.x)>5.7 || Math.abs(ap.z-bp.z)>4.25 || Math.abs(ap.y-bp.y)>3.8) continue;
        const hit=physics.impact(a.sim,b.sim);
        if(!hit) continue;
        const strength=crashSeverity(hit,false);
        if(strength<.026) continue;
        sync(a);
        sync(b);
        damageTruck(a,hit,strength,false);
        damageTruck(b,hit,strength,false);
      }
      for(const driver of drivers){
        if(raceTime-driver.impactTime<.16 || driver.sim.preVelocity.lengthSq()<22) continue;
        const hit=physics.impact(driver.sim);
        if(!hit) continue;
        const strength=crashSeverity(hit,true);
        if(strength<.055) continue;
        sync(driver);
        damageTruck(driver,hit,strength,true);
      }
    }
  }

  let last=performance.now();
  renderer.setAnimationLoop(now=>{
    const dt=clamp((now-last)/1000,0,.067);
    last=now;
    if(phase==='ready' && down('gas')){phase=endless?'racing':'countdown';clock=2.65;}
    if(frameIndex++%12===0){
      if(endless && phase==='racing') refreshEndlessRivals();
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
      const size=p.size*(.58+3.12*Math.pow(growth,.72));
      p.sprite.scale.set(size*1.56,size*1.06,1);
      p.sprite.material.opacity=Math.min(.97,course.dust)*Math.min(1,.32+p.age*4)*Math.pow(1-growth,1.47);
      p.sprite.material.rotation+=p.spin*dt;
    }
    drawDustShadows(dust,terrainHeight);
    const tileX=Math.round(pos.x/TILE_SPAN)*TILE_SPAN, tileZ=Math.round(pos.z/TILE_SPAN)*TILE_SPAN;
    for(let i=0;i<tiles.length;i++) tiles[i].position.set(tileX+(i%3-1)*TILE_SPAN,0,tileZ+(Math.floor(i/3)-1)*TILE_SPAN);

    const portrait=camera.aspect<1.05;
    const velocity=Math.abs(player.sim.speed);
    const distance=(portrait?15.0:14.15)+Math.min(2.8,velocity*.056);
    impactFlash=Math.max(0,impactFlash-dt*2.5);
    const rockAmount=impactFlash*.35;
    const ground=terrainHeight(pos.x,pos.z);
    cameraTarget.set(pos.x-2.38+Math.sin(now*.089)*rockAmount,
      Math.max(ground+4.28,pos.y+3.20)+rockAmount*Math.cos(now*.13),pos.z+distance);
    cameraTarget.y=Math.max(cameraTarget.y,terrainHeight(cameraTarget.x,cameraTarget.z)+1.65);
    focus.set(pos.x+(portrait?.19:1.51)+Math.min(.75,velocity*.024),Math.max(ground+.84,pos.y+1.11),pos.z-.8);
    if(!cameraInitialized){
      camera.position.copy(cameraTarget);
      cameraInitialized=true;
    } else camera.position.lerp(cameraTarget,1-Math.exp(-dt*6.8));
    camera.lookAt(focus);
    sky.position.copy(camera.position);
    updateClouds(pos.x,pos.z,now/1000);
    sunlight.target.position.set(pos.x,ground,pos.z);
    sunlight.position.copy(sunlight.target.position).addScaledVector(sunDirection,56);

    const kph=Math.round(velocity*3.6);
    const throttle=player.input.gas??0;
    const revs=clamp(player.sim.rpm/6550,0,1);
    speedLabel.value=String(kph).padStart(3,'0');
    gearLabel.textContent=player.sim.reverse?'R':kph<1 && !throttle?'N':String(player.sim.gear);
    rpmLabel.style.transform='scaleX('+revs+')';
    const order=finishPlaces.concat(drivers.filter(d=>d.finishTime===null).sort((a,b)=>b.position.x-a.position.x));
    const rank=order.indexOf(player)+1;
    if(endless){
      if(phase==='racing' && player.sim.damage<wreckThreshold && player.sim.up.y>.18){
        const v=player.sim.rigid.linvel();
        distanceDriven+=dt*Math.hypot(v.x,v.z);
      }
      distanceLabel.textContent=showDistance(distanceDriven);
    } else {
      positionLabel.textContent=phase==='ready'?'– / 4':rank+' / 4';
      distanceLabel.textContent=showDistance(Math.max(0,finishX-pos.x));
      raceBar.style.transform='scaleX('+clamp((pos.x-player.x)/(finishX-player.x),0,1)+')';
    }
    const condition=Math.round((1-player.sim.damage)*100);
    damageLabel.textContent=condition+'%';
    damageBar.style.transform='scaleX('+(condition/100)+')';
    damageBar.classList.toggle('critical',condition<35);
    const wrecked=player.sim.damage>=wreckThreshold || pos.y<-25;
    const overturned=player.sim.up.y<-.15 && velocity<2.0;
    const raceText=phase==='ready' ? (endless?'Hold W or Gas to drive':'Hold W or Gas to race') : phase==='countdown' ? String(Math.ceil(clock)) :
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
