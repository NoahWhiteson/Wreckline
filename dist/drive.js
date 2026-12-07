import * as THREE from 'three';
import {createNitrousEffect} from './nitrous.js?v=zip-1';
import {vehicleConditions,reduceCondition,contactDamage,frontCrashStrength} from './part-health.js?v=1';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import {createPhysics, STEP, PANELS, RADIUS, vehiclePanel, equippedPanels} from './physics.js?v=mounted-1';
import {course, map, endless, setupCourseControls, createSurfaceHeight, TILE_SPAN} from './courses.js?v=ring-hud-1';
import {dentBody, crashSeverity} from './crash.js?v=critical-blast-1';
import {createGrasslandDressing} from './grasslands.js';
import {createRaceHud} from './race-hud.js?v=mounted-2';
import {createRaceCamera} from './race-camera.js?v=boost-view-1';
import {createLoadout} from './loadout.js?v=mounted-1';
import {createMountedGun} from './mounted-gun.js?v=2';
import {saveSprintTime} from './sprint-records.js';
import {readGameSettings,saveGameSettings} from './game-settings.js';
import {readCarBuild,carPerformance,factoryBoost,factoryCar} from './car-build.js?v=mounted-1';
import {bindCarParts} from './car-parts.js?v=workshop-1';
import {loadCarKits,mountCarKits} from './car-kits.js?v=mounted-1';
import {createVehicleWear} from './vehicle-wear.js?v=durability-1';
import {cameraEffectCulling,createTerrainLod,distanceToTile} from './scenery-lod.js?v=camera-culling-1';
import {createDustDepth,dustTerrainProxy} from './dust-depth.js?v=critical-blast-1';
import {makeWreckFire} from './wreck-fire.js?v=blast-beats-1';
import {createBlastDebris} from './blast-debris.js';
import {createVehicleBlast,isFatalHit} from './vehicle-blast.js?v=blast-beats-1';
import {createSparks} from './sparks.js?v=critical-blast-1';
import {sunDirection, skyDome, updateBasinClouds, reflectedLight, loadAtmosphere, cloudBank, wheelDustMaterial, dustShadows} from './atmosphere.js?v=camera-culling-1';

const viewport = document.querySelector('#viewport');
const status = document.querySelector('#status');
setupCourseControls();
const raceHud=createRaceHud(endless);

const clamp = THREE.MathUtils.clamp;
const damp = THREE.MathUtils.damp;
const TAU = Math.PI * 2;
const rand = (() => {
  let state = 39429;
  return () => ((state = Math.imul(state, 1664525) + 1013904223 | 0) >>> 0) / 4294967296;
})();
const v3 = (x=0,y=0,z=0) => new THREE.Vector3(x,y,z);
const keyMap = {KeyW:'gas', ArrowUp:'gas', KeyS:'brake', ArrowDown:'brake', KeyA:'left', ArrowLeft:'left', KeyD:'right', ArrowRight:'right', Space:'hand', ShiftLeft:'boost', ShiftRight:'boost'};
const held = new Map();
const down = action => Array.from(held.values()).includes(action);
let resetDrive = () => {};
let requestEquipment=()=>{};
let cycleCamera=()=>{};
const equipmentKeys={KeyQ:'pulse',KeyE:'smoke',KeyF:'gun',KeyG:'guard'};
window.addEventListener('keydown', event => {
  if(event.target instanceof HTMLSelectElement) return;
  if(event.code==='KeyV' && !event.altKey && !event.ctrlKey && !event.metaKey){
    if(!event.repeat) cycleCamera();
    return;
  }
  if (event.code === 'KeyR' && !event.repeat) resetDrive();
  if(equipmentKeys[event.code]){
    event.preventDefault();
    if(!event.repeat) requestEquipment(equipmentKeys[event.code]);
    return;
  }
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
  if(button.dataset.input==='boost'){
    const activationKeys=['Space','Enter'];
    button.addEventListener('keydown',event=>{
      if(!activationKeys.includes(event.code)) return;
      event.preventDefault();
      held.set('boost-button','boost');
    });
    button.addEventListener('keyup',event=>{
      if(activationKeys.includes(event.code)) held.delete('boost-button');
    });
    button.addEventListener('blur',()=>held.delete('boost-button'));
  }
}
for(const [name,button] of Object.entries(raceHud.toolButtons))
  button.addEventListener('click',()=>requestEquipment(name));
const settings=document.querySelector('.race-settings');
document.querySelector('#reset').addEventListener('click', () => {
  resetDrive();
  settings.open=false;
});
window.addEventListener('keydown',event=>{
  if(event.code==='Escape' && settings.open) settings.open=false;
});

let audio, engine;
const soundButton = document.querySelector('#sound');
const Audio = window.AudioContext || window.webkitAudioContext;
let soundEnabled=Boolean(Audio) && readGameSettings().sound;
function renderSoundSetting(){
  soundButton.textContent=Audio?(soundEnabled?'Sound on':'Sound off'):'Sound unavailable';
  soundButton.disabled=!Audio;
  soundButton.setAttribute('aria-pressed',String(soundEnabled));
}
renderSoundSetting();

async function startAudio(){
  if(!soundEnabled || audio?.state==='running') return;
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
      engine = {rich, sub, filter, gain};
    }
    await audio.resume();
  } catch {
    // A later user gesture can retry if the browser blocks this one.
  }
}

soundButton.addEventListener('click', () => {
  soundEnabled=!soundEnabled;
  saveGameSettings({sound:soundEnabled});
  renderSoundSetting();
  startAudio();
});
// Browsers require a gesture on the race page before they will play saved audio.
for(const eventName of ['keydown','pointerup']){
  window.addEventListener(eventName,event=>{
    if(event.target!==soundButton) startAudio();
  });
}
let blastNoise;
function playBlastSound(){
  if(!soundEnabled || audio?.state!=='running') return;
  if(!blastNoise){
    blastNoise=audio.createBuffer(1,Math.floor(audio.sampleRate*.55),audio.sampleRate);
    const samples=blastNoise.getChannelData(0);
    for(let i=0;i<samples.length;i++) samples[i]=(Math.random()*2-1)*Math.exp(-i/samples.length*5.6);
  }
  const source=audio.createBufferSource();
  const filter=audio.createBiquadFilter();
  const level=audio.createGain();
  source.buffer=blastNoise;
  filter.type='lowpass';
  filter.frequency.setValueAtTime(1000,audio.currentTime);
  filter.frequency.exponentialRampToValueAtTime(114,audio.currentTime+.43);
  level.gain.value=.31;
  source.connect(filter).connect(level).connect(audio.destination);
  source.start();
}

let shotNoise;
function playWeaponSound(spec){
  if(!soundEnabled || audio?.state!=='running') return;
  if(!shotNoise){
    shotNoise=audio.createBuffer(1,Math.floor(audio.sampleRate*.15),audio.sampleRate);
    const samples=shotNoise.getChannelData(0);
    for(let i=0;i<samples.length;i++) samples[i]=(Math.random()*2-1)*Math.exp(-i/samples.length*5);
  }
  const now=audio.currentTime;
  const source=audio.createBufferSource();
  const filter=audio.createBiquadFilter();
  const volume=audio.createGain();
  source.buffer=shotNoise;
  source.playbackRate.value=spec?.barrels===2?1.23:spec?1.02:.78;
  filter.type='lowpass';
  filter.frequency.setValueAtTime(spec?3250:1480,now);
  filter.frequency.exponentialRampToValueAtTime(spec?530:230,now+.10);
  volume.gain.value=spec?.barrels===2 ? .105 : spec ? .15 : .24;
  source.connect(filter).connect(volume).connect(audio.destination);
  source.start();
}

function updateEngine(revs, throttle, destroyed) {
  if (!engine) return;
  const time = audio.currentTime;
  const hz = 32 + revs * 93;
  engine.rich.frequency.setTargetAtTime(hz, time, .075);
  engine.sub.frequency.setTargetAtTime(hz / 2, time, .075);
  engine.filter.frequency.setTargetAtTime(90 + revs * 460 + throttle * 110, time, .08);
  engine.gain.gain.setTargetAtTime(soundEnabled && !destroyed ? .024 + throttle * .027 : 0, time, .09);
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
        ${map==='basin'?`
          float beds=sin(bp.y*1.62+warp*.58+bp.x*.072+bp.z*.05);
          float fracture=smoothstep(.68,.9,fbm(vec2((bp.x+bp.z*.55)*.77,bp.y*.055)));
          float talus=smoothstep(.3,.76,fbm(bp.xz*.11+vec2(bp.y*.2)));
          patina=clamp(patina+.15*beds+.10*talus-.19*fracture,.05,.93);
        `:''}
        diffuseColor.rgb=mix(vec3(${course.rock[0]}),vec3(${course.rock[1]}),patina);
      ` : `#include <color_fragment>
        vec2 p=basinPosition.xz;
        float iron=fbm(p*vec2(.034,.075));
        float drift=fbm(p*vec2(.27,.14));
        float ripplePhase=(p.x*.41+p.y)*17.+drift*7.2+noise21(p*.092)*21.;
        float ripples=pow(.5+.5*sin(ripplePhase),2.);
        ${map==='basin'?`
          float sheltered=smoothstep(.38,.74,fbm(p*.31));
          float crossing=pow(.5+.5*sin((p.x*.61+p.y*.82)*13.+drift*8.),3.);
          ripples=mix(ripples,crossing,sheltered*.72)*mix(.30,1.,smoothstep(.22,.72,drift));
        `:''}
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
        `:map==='grass'?`
          float swath=16.+6.*sin(p.x*.018);
          float verge=smoothstep(7.,13.,abs(p.y-swath)+fbm(p*.095)*3.4);
          float flecks=noise21(p*18.);
          float strips=.52+.48*sin(p.x*.078+p.y*.3+noise21(p*.065)*.8);
          float traffic=exp(-pow(abs(abs(p.y-swath)-3.1)*1.8,2.));
          vec3 clover=mix(vec3(.089,.39,.012),vec3(.188,.56,.020),fbm(p*vec2(.052,.131)));
          vec3 fairway=mix(vec3(.132,.413,.013),vec3(.245,.647,.018),strips);
          diffuseColor.rgb=mix(fairway,clover,verge);
          float tufts=fbm(p*vec2(.78,2.35));
          diffuseColor.rgb*=.82+.24*tufts+.14*flecks-.15*traffic;
        `:map==='mesa'?`
          float gravel=noise21(p*2.3);
          diffuseColor.rgb*=.79+.33*gravel+.18*fbm(p*.55);
        `:''}

      `
    );
    if(map==='basin') shader.fragmentShader=shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
       float relief=${rock
         ? 'strata*.083 + joints*.10 + ribs*.13 + scuff*.047'
         : '(ripples*.0017+crust*.0007)*distanceFade + (iron+drift*.27)*.032'};
       vec3 dpX=dFdx(-vViewPosition);
       vec3 dpY=dFdy(-vViewPosition);
       vec3 across=cross(dpY,normal);
       vec3 along=cross(normal,dpX);
       float det=dot(dpX,across);
       vec3 gradient=sign(det)*(dFdx(relief)*across+dFdy(relief)*along);
       normal=normalize(max(abs(det),1e-8)*normal-gradient);
      `);
    if(!rock && map==='grass') shader.fragmentShader=shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float shade=1.-smoothstep(.15,.61,length(reflectedLight.directDiffuse)/max(.04,length(diffuseColor.rgb)));
       vec3 violet=vec3(.021,.087,.29)*(.68+.73*length(diffuseColor.rgb));
       outgoingLight=mix(outgoingLight,violet,shade*.92);
       #include <opaque_fragment>`
    );
  };
  material.customProgramCacheKey = () => rock ? 'sandstone' : 'rippled sand';
}

const trackSpan = 1.15;
const showDistance=metres=>metres>=1000 ? (metres/1000).toFixed(2)+' km' : Math.round(metres)+' m';
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(course.fog,course.density);
const camera = new THREE.PerspectiveCamera(40,1,.12,1150);
const grass=map==='grass';
const lightDirection=grass ? v3(-.67,.66,.34).normalize() :
  map==='basin'?v3(-.68,.54,.50).normalize():sunDirection;
const sky = skyDome(course.sky,lightDirection,map==='basin'?13.0:6.2,map==='basin');
// Draw the expensive sky after opaque geometry so covered pixels fail depth early.
sky.renderOrder=10;
scene.add(sky);
scene.add(new THREE.HemisphereLight(course.skyLight,course.bounce,course.skyPower*(grass?.94:.80)));
const sunlight=new THREE.DirectionalLight(course.sunlight,course.sunPower*(map==='basin'?1.16:1.08));
sunlight.castShadow=true;
sunlight.shadow.mapSize.set(2048,2048);
Object.assign(sunlight.shadow.camera, {left:-24,right:24,top:22,bottom:-22,near:.1,far:92});
sunlight.shadow.normalBias=.024;
sunlight.shadow.bias=-.00015;
sunlight.shadow.radius=1.5;
scene.add(sunlight,sunlight.target);
if(grass){
  const skyFill=new THREE.DirectionalLight(0x9bc6ff,.53);
  skyFill.position.set(5,4,8);
  scene.add(skyFill);
}

async function start() {
  const renderer=new THREE.WebGLRenderer({antialias:true, powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.toneMapping=grass ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=grass?.98:1.02;
  const reflections=reflectedLight(renderer,lightDirection,grass);
  scene.environment=reflections.texture;
  scene.environmentIntensity=(grass?.92:map==='basin'?.78:.66)*course.reflection;
  const raceCanvas=renderer.domElement;
  const reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
  const nitrous=createNitrousEffect(document.querySelector('#nitrous'));
  let stretch=1;
  viewport.append(raceCanvas);
  raceCanvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    status.textContent='Graphics interrupted. Reload to continue.';
    status.hidden=false;
  });
  const dustDepth=map==='basin'?createDustDepth(renderer,camera):null;
  function resize() {
    const {clientWidth:w,clientHeight:h}=viewport;
    renderer.setSize(w,h,false);
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
    dustDepth?.resize();
    nitrous.resize(w,h);
  }
  window.addEventListener('resize',resize);
  resize();
  const loader=new GLTFLoader();
  const playerBuild=readCarBuild();
  const wantsKits=Object.values(playerBuild).some(part=>part.id);
  const playerCustomized=Object.values(playerBuild).some(part=>part.upgraded || part.paint);
  const [[vehicle,dunes,landmarks,courseAsset,blastAsset],atmosphere,kitAsset]=await Promise.all([
    Promise.all(['arroyo',course.mesh,grass?'grassland-kit':map==='basin'?'basin-sandstone':'sandstone','course','critical-blast'].map(name=>loader.loadAsync('./assets/'+name+'.glb'+(name==='arroyo'?'?v=9':name==='basin-sandstone'?'?v=2':name==='critical-blast'?'?v=4':'')))),
    loadAtmosphere(),
    wantsKits?loadCarKits(loader).catch(error=>{console.warn('Wreckline bolt-on parts:',error);return null;}):null
  ]);
  const raceBuild=kitAsset?playerBuild:
    Object.fromEntries(Object.entries(playerBuild).map(([part,choice])=>[part,{...choice,id:null}]));
  const playerPerformance=carPerformance(raceBuild,map);
  const updateClouds=cloudBank(scene,atmosphere.clouds,map);
  let dune;
  dunes.scene.traverse(o=>{if(o.isMesh) dune=o;});
  texturedMaterial(dune.material);
  const terrainHeight=createSurfaceHeight(dune.geometry);
  const previewExplosion=new URLSearchParams(location.search).get('preview')==='explosion';
  const raceCamera=createRaceCamera(camera,terrainHeight,map,{preview:previewExplosion});
  const viewButton=document.querySelector('#camera-view');
  viewButton.hidden=previewExplosion;
  if(!previewExplosion){
    cycleCamera=()=>{
      const view=raceCamera.cycle();
      viewButton.textContent=`View: ${view}`;
      raceHud.announce(`${view} view`);
    };
    viewButton.addEventListener('click',cycleCamera);
    viewButton.disabled=false;
  }
  const sparks=createSparks(scene,terrainHeight);
  const blast=createVehicleBlast(scene,blastAsset);
  const hotDebris=createBlastDebris(scene,terrainHeight);
  const cinder=new THREE.MeshStandardMaterial({color:0x25201c,roughness:.93,metalness:.25});
  const wear=createVehicleWear(scene,terrainHeight);
  const depthTerrain=dustDepth?dustTerrainProxy(terrainHeight,TILE_SPAN):null;
  const farTerrain=createTerrainLod(dune.geometry,TILE_SPAN);
  const effectView=cameraEffectCulling(camera);
  const tiles=Array.from({length:9},()=>{
    const tile=dune.clone();
    dustDepth?.addTerrain(tile,depthTerrain);
    tile.receiveShadow=true;
    tile.castShadow=true;
    scene.add(tile);
    return tile;
  });
  const physics=await createPhysics(dune.geometry,course);
  const gun=playerPerformance.weapon
    ? createMountedGun(scene,playerPerformance.weapon,physics.shotContact,gunImpact,playWeaponSound)
    : null;
  const loadout=createLoadout(scene,terrainHeight,atmosphere.dust,raceHud.announce,gun);
  document.querySelector('#pulse').hidden=Boolean(gun);
  document.querySelector('#gun-controls').hidden=!gun;
  requestEquipment=loadout.request;
  const template=vehicle.scene.children[0];
  const carBounds=new THREE.Box3().setFromObject(template).getBoundingSphere(new THREE.Sphere());
  // Include full suspension travel, displaced panels, and the rally mast.
  const carSphere=new THREE.Sphere(v3(),carBounds.radius+1);
  const shadowEnd=v3();
  const outlined=new Set();
  function shadePanel(material,livery=null) {
    material.onBeforeCompile=shader=>{
      if(livery){
        shader.uniforms.liveryColor={value:new THREE.Color(livery.color)};
        shader.uniforms.liveryIvory={value:new THREE.Color(livery.accent)};
        shader.vertexShader='attribute vec3 paintPosition; varying vec3 liveryPosition;\n'+shader.vertexShader.replace(
          '#include <begin_vertex>','#include <begin_vertex>\nliveryPosition=paintPosition;');
        shader.fragmentShader=`uniform vec3 liveryColor, liveryIvory;
          varying vec3 liveryPosition;
        `+shader.fragmentShader.replace('#include <color_fragment>',`
          #include <color_fragment>
          vec3 panel=liveryPosition;
          float dirt=clamp(dot(diffuseColor.rgb,vec3(.2126,.7152,.0722))*3.5+.46,.48,1.1);
          vec3 racingPaint=liveryColor*dirt;
          float side=smoothstep(.68,.9,abs(panel.z));
          float sideLine=abs(panel.y-(.89+panel.x*.071));
          float hoodLine=abs(panel.z-.22+panel.x*.036);
          float band=(1.-smoothstep(.035,.047,sideLine))*side;
          band=max(band,(1.-smoothstep(.071,.085,hoodLine))*smoothstep(1.21,1.30,panel.y)*
            smoothstep(.69,1.03,panel.x));
          diffuseColor.rgb=mix(racingPaint,liveryIvory*(.59+.34*dirt),band*.91);
        `);
      }
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>', `
        float grazing = 1.0-abs(dot(normalize(vViewPosition),normal));
        outgoingLight *= 1.0-.17*smoothstep(.69,.98,grazing);
        ${map==='basin'?'outgoingLight+=reflectedLight.indirectSpecular*.24;':''}
        #include <opaque_fragment>
      `);
    };
    material.customProgramCacheKey=()=>livery?'painted racing livery':'shaded body panel';
  }
  const takesLivery=(node,material)=>/Crowned_pressed_bonnet/.test(node.name) ||
    /Petrol|Salvaged red|gray primer/.test(material.name);
  template.updateMatrixWorld(true);
  const templateInverse=template.matrixWorld.clone().invert();
  const paintVertex=v3();
  template.traverse(node=>{
    if(!node.isMesh || Array.isArray(node.material) || !/enamel|steel|charcoal/i.test(node.material.name)) return;
    if(map==='basin' && takesLivery(node,node.material)){
      const matrix=new THREE.Matrix4().multiplyMatrices(templateInverse,node.matrixWorld);
      node.geometry=node.geometry.clone();
      const positions=node.geometry.attributes.position;
      const local=new Float32Array(positions.count*3);
      for(let i=0;i<positions.count;i++) paintVertex.fromBufferAttribute(positions,i).applyMatrix4(matrix).toArray(local,i*3);
      node.geometry.setAttribute('paintPosition',new THREE.BufferAttribute(local,3));
    }
    if(outlined.has(node.material)) return;
    outlined.add(node.material);
    shadePanel(node.material);
    if(map==='basin' && /enamel/.test(node.material.name)) node.material.roughness*=.79;
  });
  const wheels=['Front Left','Front Right','Rear Left','Rear Right'];
  const [startX,startZ]=course.start;
  const grid=map==='basin' ? [
    {x:startX,z:startZ,color:0x2479ad,accent:0xffce82,pace:51},
    {x:startX+1.7,z:startZ-3.6,color:0xdd325f,accent:0xffe0a4,pace:27.3,number:18},
    {x:startX-3.1,z:startZ+3.65,color:0x504ec8,accent:0xe8dcff,pace:28.5,number:72},
    {x:startX+5.1,z:startZ-7.1,color:0xcd5227,accent:0xffd586,pace:26.1,number:93}
  ] : [
    {x:startX,z:startZ,color:null,pace:51},
    {x:startX+(grass?-7.4:1.6),z:startZ-5.0,color:grass?0xff4f1b:0xdc135c,pace:27.3,number:18},
    {x:startX+(grass?15.0:-6.2),z:startZ+(grass?-14.6:4.95),color:grass?0x923cff:0x3723e8,pace:28.5,number:72},
    {x:startX+(grass?7.6:4.8),z:startZ-9.4,color:grass?0xffce27:0xa6ce27,pace:26.1,number:93}
  ];
  const raceGrid=previewExplosion?grid.slice(0,1):grid;
  const finishX=startX+course.race;
  const finishPlaces=[];
  const drivers=[];
  const fragments=[];
  const deformationQueue=[];
  const locator=(object,name)=>object.getObjectByName(name.replaceAll(' ','_')) || object.getObjectByName(name);
  const impactLocal=v3();
  const mountedOnPanel={hood:'engine',rear:'boost'};
  const impactTransfers={
    front:[['hood',.26],['engine',.28],['guard',.42]],
    hood:[['engine',.68]],roof:[['weapon',.62]],rear:[['boost',.62],['smoke',.60]],
    engine:[['hood',.29]],boost:[['rear',.30],['smoke',.26]],weapon:[['roof',.30]]
  };
  const fireSample=v3();
  let phase='ready', clock=0, accumulator=0, frameIndex=0, impactFlash=0;
  let raceTime=0, distanceDriven=0;
  const forwardAxis=v3(1,0,0);
  const wreckThreshold=1;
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

  function makeRallyFlag(rear,color) {
    const group=new THREE.Group();
    group.position.set(-1.92,1.26,.64);
    rear.add(group);
    const mast=new THREE.Mesh(new THREE.CylinderGeometry(.008,.012,.99,6),
      new THREE.MeshStandardMaterial({color:0xb8b1a2,metalness:.34,roughness:.38}));
    mast.position.y=.495;
    group.add(mast);
    const cloth=new THREE.PlaneGeometry(.36,.16,8,3);
    const positions=cloth.attributes.position;
    const material=new THREE.MeshStandardMaterial({color,side:THREE.DoubleSide,roughness:.76});
    const flag=new THREE.Mesh(cloth,material);
    flag.position.y=.985;
    flag.frustumCulled=false;
    group.add(flag);
    return {
      update(time,speed,index){
        const wind=THREE.MathUtils.clamp(Math.abs(speed)*.006,.04,.26);
        group.rotation.z=wind*.78+Math.sin(time*10+index)*wind*.17;
        for(let i=0;i<positions.count;i++){
          const u=cloth.attributes.uv.getX(i);
          const v=cloth.attributes.uv.getY(i);
          positions.setXYZ(i,-u*.37,(v-1)*.16*(1-u*.94),
            Math.sin(time*16+u*10+index)*u*(.024+wind*.20));
        }
        positions.needsUpdate=true;
        cloth.computeVertexNormals();
      },
      dispose(){mast.geometry.dispose();mast.material.dispose();cloth.dispose();material.dispose();}
    };
  }

  function spawn(spec,index) {
    const root=template.clone(true);
    const profile=index===0?playerPerformance:null;
    const joints=wheels.map(label=>({mount:locator(root,label),roll:locator(root,label+' Roll')}));
    const panels=Object.fromEntries(Object.keys(PANELS).map(key=>{
      const part=vehiclePanel(key,profile);
      return [key,{...part,center:v3(...part.at),shape:v3(...part.size),
        node:locator(root,part.name),detached:false}];
    }));
    const paintCache=new Map();
    root.traverse(o=>{
      if(!o.isMesh) return;
      o.castShadow=true;
      o.receiveShadow=true;
      dustDepth?.addCarMesh(o);
      if(!spec.color) return;
      if(map==='basin' && spec.number && /^(27(?:_001)?|ARROYO_|Hand-painted_number_panel)/.test(o.name)) o.visible=false;
      const recolor=material=>{
        if(map==='basin'?!takesLivery(o,material):!/Petrol/.test(material.name)) return material;
        if(!paintCache.has(material)){
          const paint=material.clone();
          if(map==='basin'){
            paint.roughness=Math.min(.38,paint.roughness);
            paint.metalness=Math.min(.20,paint.metalness);
            shadePanel(paint,spec);
          } else {
            paint.color.setHex(spec.color);
            shadePanel(paint);
          }
          paintCache.set(material,paint);
        }
        return paintCache.get(material);
      };
      o.material=Array.isArray(o.material) ? o.material.map(recolor) : recolor(o.material);
    });
    const customParts=index===0 && playerCustomized?bindCarParts(root):null;
    customParts?.update(playerBuild);
    const kits=index===0 && kitAsset?mountCarKits(root,kitAsset):null;
    kits?.setBuild(raceBuild);
    for(const [key,part] of equippedPanels(profile)){
      panels[key]={...part,center:v3(...part.at),shape:v3(...part.size),node:kits.fittedNode(key),detached:false};
    }
    if(kits) root.traverse(o=>{
      if(o.isMesh && o.userData.carSlot && o.castShadow) dustDepth?.addCarMesh(o);
    });
    if(spec.number){
      const roof=numberDecal(spec);
      roof.position.set(-.25,1.953,0);
      roof.rotation.x=-Math.PI/2;
      roof.scale.set(.76,1.145,1);
      root.add(roof);
      if(map==='basin'){
        for(const side of [-1,1]){
          const number=numberDecal(spec);
          number.position.set(.10,1.012,side*.972);
          number.rotation.y=side<0?Math.PI:0;
          number.scale.set(.86,.86,1);
          panels[side>0?'left':'right'].node.add(number);
        }
      }
    }
    const rallyFlag=map==='basin' ? makeRallyFlag(panels.rear.node,spec.accent) : null;
    const headlights=[];
    if(index===0){
      for(const side of [-1,1]){
        const light=new THREE.SpotLight(0xffedcf,map==='basin'?108:230,34,.265,.74,2);
        light.position.set(2.28,1.137,side*.72);
        light.target.position.set(15.3,-.24,side*.91);
        panels.front.node.add(light,light.target);
        headlights.push(light);
      }
    }
    const sim=physics.makeVehicle(spec.x,terrainHeight(spec.x,spec.z)+.12,spec.z,profile);
    const direction=spec.direction??1;
    if(direction<0) sim.rigid.setRotation({x:0,y:1,z:0,w:0},true);
    scene.add(root);
    const driver={...spec,direction,index,root,joints,panels,partHealth:vehicleConditions(index===0?raceBuild:null),paintCache,customParts,kits,headlights,rallyFlag,sim,wear:wear.attach(root),position:v3(),rotation:new THREE.Quaternion(),
      lastTrack:[null,null,null,null],groundedTime:0,impactTime:-10,finishTime:null,input:{},uniqueMeshes:new Set(),yawDamage:0,disruptedUntil:0,sparkTime:-10,glassTime:-10};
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
      const squash=driver.sim.tires[i].radius/RADIUS;
      roll.scale.set(squash,squash,1);
    }
    driver.root.updateMatrixWorld(true);
  }
  function sever(driver,node,center,dimensions,mass,ejection,strength,wheelIndex=-1,blastSpeed=0) {
    const pivot=new THREE.Group();
    pivot.position.copy(driver.root.localToWorld(center.clone()));
    pivot.quaternion.copy(driver.rotation);
    if(wheelIndex>=0) pivot.rotateY(driver.sim.controller.wheelSteering(wheelIndex)??0);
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
    const release=ejection.clone().multiplyScalar(.65+strength*3.1+blastSpeed);
    release.y+=strength*.7+blastSpeed*.33;
    if(blastSpeed) angular.add(v3((rand()-.5)*5,(rand()-.5)*7,(rand()-.5)*6));
    linear.add(release);
    driver.sim.rigid.applyImpulseAtPoint(release.clone().multiplyScalar(-mass),pivot.position,true);
    if(wheelIndex>=0){
      const steer=driver.sim.controller.wheelSteering(wheelIndex)??0;
      const spinAxis=v3(Math.sin(steer),0,Math.cos(steer)).applyQuaternion(driver.rotation);
      angular.addScaledVector(spinAxis,-driver.sim.tires[wheelIndex].omega);
    }
    const rigid=physics.addFragment(pivot.position,pivot.quaternion,dimensions,mass,linear,angular,wheelIndex>=0);
    const rallyFlag=node===driver.panels.rear.node?driver.rallyFlag:null;
    if(rallyFlag) driver.rallyFlag=null;
    fragments.push({pivot,rigid,owned,rallyFlag,age:0});
  }
  function reportCondition(driver,key,highlight=false){
    if(driver.index===0) raceHud.parts.damage(driver.partHealth[key],highlight);
  }
  function breakPanel(driver,key,ejection,strength,blastSpeed=0) {
    const part=driver.panels[key];
    if(!part || part.detached) return;
    part.detached=true;
    driver.partHealth[key].hp=0;
    reportCondition(driver,key);
    if(key==='front'){
      for(const light of driver.headlights){
        // Keep the light count stable so Three does not rebuild scene shaders
        // just because the headlamps broke off.
        light.intensity=0;
        driver.root.attach(light);
        driver.root.attach(light.target);
      }
    }
    let mass=part.mass;
    const attached=mountedOnPanel[key];
    if(attached){
      const kit=driver.panels[attached];
      if(kit && !kit.detached){
        kit.detached=true;
        driver.partHealth[attached].hp=0;
        reportCondition(driver,attached);
        physics.losePanel(driver.sim,attached);
        mass+=kit.mass;
      }
    }
    physics.losePanel(driver.sim,key);
    sever(driver,part.node,part.center,part.shape,mass,ejection,strength,-1,blastSpeed);
  }
  function breakWheel(driver,index,ejection,strength,blastSpeed=0){
    if(driver.sim.loss[index]) return;
    const key='wheel'+index;
    const mount=driver.joints[index].mount;
    driver.partHealth[key].hp=0;
    driver.partHealth[key].status='Detached';
    reportCondition(driver,key);
    physics.loseWheel(driver.sim,index);
    sever(driver,mount,mount.position.clone(),v3(RADIUS,RADIUS,.145),driver.sim.wheelMass,
      ejection,strength,index,blastSpeed);
    driver.yawDamage=clamp(driver.yawDamage+(index%2===0?.12:-.12),-.24,.24);
  }
  function damageComponent(driver,key,damage,ejection,strength,highlight=false){
    const part=driver.partHealth[key];
    if(part.hp<=0){
      if(part.status==='Flat'){
        const index=Number(key.at(-1));
        const tire=driver.sim.tires[index];
        tire.rimHealth-=damage;
        if(tire.rimHealth<=0) breakWheel(driver,index,ejection,strength);
      }
      return;
    }
    if(damage<=0) return;
    if(reduceCondition(part,damage)){
      if(driver.panels[key]) breakPanel(driver,key,ejection,strength);
      else if(key.startsWith('wheel')) breakWheel(driver,Number(key.at(-1)),ejection,strength);
    }
    reportCondition(driver,key,highlight);
  }
  function impactZone(point){
    if(point.y>1.72) return 'roof';
    if(point.x>.62 && point.y>1.24) return 'hood';
    if(Math.abs(point.z)>.75*Math.abs(point.x)) return point.z>=0?'left':'right';
    return point.x>=0?'front':'rear';
  }
  function gunImpact(rival,part,point,normal,spec){
    const outward=v3().copy(normal);
    sparks.burst({point,tangent:v3(),normal:outward},rival?9:5,4);
    if(!rival || rival.exploded || rival.finishTime!==null) return;
    const key=part??impactZone(rival.root.worldToLocal(impactLocal.copy(point)));
    if(key.startsWith('wheel')){
      const tire=rival.partHealth[key];
      if(reduceCondition(tire,spec.tireDamage) && physics.punctureWheel(rival.sim,Number(key.at(-1)))){
        tire.status='Flat';
        sparks.burst({point,tangent:v3().copy(rival.sim.rigid.linvel()).multiplyScalar(.25),normal:outward},26,7);
        const velocity=rival.sim.rigid.linvel();
        for(let i=0;i<6;i++){
          puff(point.x+(rand()-.5)*.54,point.z+(rand()-.5)*.54,.62+rand()*.33,
            velocity.x,velocity.z,rand()*.09,point.y-.23);
        }
        playWeaponSound();
        raceHud.announce(raceHud.driverName(rival.index)+' · '+tire.label.toLowerCase()+' popped');
      }
      reportCondition(rival,key,true);
      return;
    }
    damageComponent(rival,key,spec.damage*560,outward,.19);
    rival.sim.damage=clamp(rival.sim.damage+spec.damage,0,1);
  }
  function* scratchAt(driver,point,tangent,outward,radius){
    if(drivers.includes(driver)) wear.mark(driver.wear,driver.root.localToWorld(point),tangent,outward,radius);
  }
  function queueScratch(driver,hit,outward,radius){
    if(deformationQueue.length>=12) return;
    deformationQueue.push(scratchAt(driver,driver.root.worldToLocal(hit.point.clone()),
      hit.tangent.clone(),outward.clone(),radius));
  }
  function damageGlass(driver,hit,strength) {
    if(raceTime-driver.glassTime<.38 || strength<.06) return;
    const outward=hit.point.clone().sub(driver.sim.rigid.worldCom()).normalize();
    const part=wear.glassImpact(driver.wear,hit.point,outward,strength,v3().copy(driver.sim.rigid.linvel()));
    if(part){
      driver.glassTime=raceTime;
      if(driver.index===0) raceHud.parts.damage(part,true);
    }
  }
  function explode(driver){
    if(driver.exploded) return;
    driver.exploded=true;
    driver.sim.damage=1;
    driver.smokeTime=0;
    driver.smokeLeft=9;
    driver.fires=[
      makeWreckFire(driver.root,v3(1.05,.76,.20),1.10),
      makeWreckFire(driver.root,v3(.42,.82,-.21),.88)
    ];
    const center=driver.root.localToWorld(v3(.62,1.04,0));
    const velocity=v3().copy(driver.sim.rigid.linvel());
    const ground=terrainHeight(center.x,center.z);
    center.y=Math.max(ground+.48,center.y);
    blast.ignite(center);
    hotDebris.burst(center,velocity);
    wear.shatterAll(driver.wear,center,velocity);
    if(driver.index===0){
      for(const pane of driver.wear.panes) raceHud.parts.damage(pane.health,false);
    }
    sparks.burst({point:center,tangent:velocity.clone().multiplyScalar(.28),normal:v3(0,1,0)},52,12);
    for(const [key,part] of Object.entries(driver.panels)){
      const outward=driver.root.localToWorld(part.center.clone()).sub(center);
      outward.y+=key==='hood'?1.15:.38;
      breakPanel(driver,key,outward.normalize(),1,key==='hood'?5:2.6);
    }
    // Retain the rolling chassis and most wheels. One lost wheel keeps an
    // already damaged car from jumping unrealistically as all supports vanish.
    const wheelIndex=driver.sim.loss.findIndex(lost=>!lost);
    if(wheelIndex>=0){
      const mount=driver.joints[wheelIndex].mount;
      const away=driver.root.localToWorld(mount.position.clone()).sub(center);
      away.y+=.75;
      breakWheel(driver,wheelIndex,away.normalize(),.72,2.1);
    }
    for(const key of ['engine','boost','weapon','smoke','guard']) {
      driver.partHealth[key].hp=0;
      reportCondition(driver,key);
    }
    for(const surface of driver.wear.surfaces)
      if(driver.root.getObjectById(surface.id)) surface.material=cinder;
    for(let i=0;i<9;i++){
      const angle=rand()*TAU;
      const radius=.4+rand()*2;
      puff(center.x+Math.cos(angle)*radius,center.z+Math.sin(angle)*radius,
        1.02+rand()*1.3,velocity.x*.42,velocity.z*.42,rand()*.17,ground,i<6);
    }
    if(driver.index===0) impactFlash=1.55;
    playBlastSound();
  }

  function damageTruck(driver,hit,strength,ground,contactPart=hit.part) {
    if(driver.exploded || raceTime-driver.impactTime<.16) return;
    if(driver.index===0 && loadout.state.guard>0) strength*=.47;
    if(strength<.025) return;
    driver.impactTime=raceTime;
    const sim=driver.sim;
    const point=driver.root.worldToLocal(hit.point.clone());
    const side=point.z>=0?1:-1;
    const end=point.x>=0?'front':'rear';
    const zone=contactPart ?? impactZone(point);
    const wearAmount=contactDamage(strength,ground);
    const chassisStrength=zone==='front' && !ground ?
      frontCrashStrength(strength,driver.partHealth.front,wearAmount,driver.index===0?(playerPerformance.front?.protection??0):0) : strength;
    sim.damage=clamp(sim.damage+chassisStrength*(ground?.43:.72),0,1);
    if(isFatalHit(sim.damage,hit,chassisStrength,ground)){explode(driver);return;}

    const ejection=hit.normal.clone().normalize();
    const radial=hit.point.clone().sub(sim.rigid.worldCom());
    if(ejection.dot(radial)<0) ejection.negate();
    const inward=ejection.clone().negate().applyQuaternion(driver.rotation.clone().invert());
    if(hit.tangent.lengthSq()>2) queueScratch(driver,hit,ejection,.26+strength*.48);
    if(strength>=.085 && deformationQueue.length<12)
      deformationQueue.push(dentBody(driver,point,inward,strength));

    for(const [part,fraction] of impactTransfers[zone]??[]){
      damageComponent(driver,part,wearAmount*fraction,ejection,strength);
    }
    if((zone==='left' || zone==='right') && point.y<.90 && Math.abs(point.x)>.75){
      const index=(end==='front'?0:2)+(side<0?1:0);
      damageComponent(driver,'wheel'+index,wearAmount*.52,ejection,strength);
    }
    damageComponent(driver,zone,wearAmount,ejection,strength,true);
    const part=driver.panels[zone];
    if(Object.hasOwn(PANELS,zone) && !part.detached){
      const fatigue=1-driver.partHealth[zone].hp/driver.partHealth[zone].max;
      part.node.rotation.z+=strength*(point.x>=0?-.18:.16)*(.42+fatigue*.58);
      part.node.position.addScaledVector(inward,strength*.13);
      if(part.node.position.length()>.26) part.node.position.setLength(.26);
      physics.deformPanel(sim,zone,part.center.clone().add(part.node.position));
      const attached=mountedOnPanel[zone];
      const kit=driver.panels[attached];
      if(kit && !kit.detached) physics.deformPanel(sim,attached,kit.center.clone().add(part.node.position));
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
    part.rallyFlag?.dispose();
  }

  const dressGrass=grass ? createGrasslandDressing(scene,landmarks.scene,terrainHeight,physics) : null;
  const buttes=[];
  const rockLods=new Map();
  if(!grass){
    landmarks.scene.traverse(o=>{
      if(!o.isMesh) return;
      const match=o.name.match(/^(.*?)_LOD_(middle|far)$/);
      if(!match){buttes.push(o);return;}
      if(!rockLods.has(match[1])) rockLods.set(match[1],{});
      rockLods.get(match[1])[match[2]]=o.geometry;
    });
    texturedMaterial(buttes[0].material,true);
  }
  const scenery = [];
  for (let i=0;i<(grass?0:33);i++) {
    const item=buttes[i%buttes.length].clone();
    const row=Math.floor(i/11);
    const offset=i%11;
    const x=(offset-5)*88 + rand()*43;
    const [widthGain,heightGain,depthGain]=course.landform;
    const z=(row===2 ? 218+rand()*82 : -(row===0?151:257)-rand()*80)*depthGain;
    const width=.54+rand()*.73;
    item.rotation.y=rand()*TAU;
    const rise=(.44+rand()*.79)*heightGain;
    item.scale.set(width*widthGain,map==='basin' && i%5===0?rise*1.14:rise,width);
    item.receiveShadow=true;
    item.castShadow=true;
    scene.add(item);
    const detail=item.geometry;
    detail.computeBoundingSphere();
    scenery.push({item,x,z,detail,lods:rockLods.get(item.name),level:0,
      radius:width*51*widthGain,collider:null,key:null});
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
  for(let i=1;i<=(grass?0:3);i++){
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
    if(grass) return;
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
  const dust=Array.from({length:atmosphere.dust.length?(map==='basin'?252:184):0},(_,i)=>{
    const sprite=new THREE.Sprite(wheelDustMaterial(atmosphere.dust[i%atmosphere.dust.length],course.dustColor,dustDepth?.uniforms));
    sprite.visible=false;
    scene.add(sprite);
    return {sprite,age:0,life:0,dx:0,dz:0,dy:0,size:0,spin:0,curl:0};
  });
  const drawDustShadows=dust.length ? dustShadows(scene,dust.length) : ()=>{};
  let dustCursor=0;
  function puff(x,z,amount,velocityX,velocityZ,age=0,ground=terrainHeight(x,z),soot=false) {
    if(!dust.length) return;
    const p=dust[dustCursor++%dust.length];
    p.age=age;
    if(soot) p.sprite.material.color.setRGB(.26,.22,.20);
    else p.sprite.material.color.setRGB(...course.dustColor);
    p.life=1.65+rand()*1.95+(map==='basin'?.28:0);
    p.sprite.position.set(x,ground+.36+age*.64,z);
    p.dx=velocityX*.094+(rand()-.47)*1.8;
    p.dz=velocityZ*.12+(rand()-.45)*1.4;
    p.dy=map==='basin'?.25+rand()*.65:.36+rand()*.80;
    p.size=(.59+rand()*.71)*amount;
    p.spin=(rand()-.5)*.23;
    p.curl=map==='basin'?rand()*TAU:0;
    p.sprite.material.rotation=(rand()-.5)*.40;
    if(soot){p.life+=.7;p.dy+=.52;}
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
    wear.dispose(driver.wear);
    for(const fire of driver.fires??[]) fire.dispose();
    driver.rallyFlag?.dispose();
    driver.customParts?.dispose();
    driver.kits?.dispose();
    for(const paint of driver.paintCache.values()) paint.dispose();
    for(const geometry of driver.uniqueMeshes) geometry.dispose();
  }
  resetDrive=()=>{
    for(const driver of drivers) disposeDriver(driver);
    for(const part of fragments) removeDebris(part);
    fragments.length=0;
    deformationQueue.length=0;
    drivers.length=0;
    finishPlaces.length=0;
    held.clear();
    loadout.reset();
    sparks.reset();
    blast.reset();
    hotDebris.reset();
    wear.reset();
    raceCamera.reset();
    phase='ready';
    clock=0;
    raceTime=0;
    distanceDriven=0;
    accumulator=0;
    impactFlash=0;
    marks.count=nextMark=0;
    for(const p of dust){
      p.life=0;
      p.sprite.visible=false;
    }
    physics.stream(raceGrid);
    for(let i=0;i<raceGrid.length;i++) drivers.push(spawn(raceGrid[i],i));
    const player=drivers[0];
    raceHud.parts.reset([...Object.values(player.partHealth),...player.wear.panes.map(pane=>pane.health)]);
    for(let i=0;i<72;i++){
      for(const driver of drivers) physics.updateVehicle(driver.sim,{park:true});
      physics.step();
    }
    for(const driver of drivers) sync(driver);
  };
  resetDrive();
  const restoreMaterials=drivers.map(driver=>wear.stageMaterials(driver.wear));
  blast.ignite(drivers[0].position);
  hotDebris.burst(drivers[0].position,v3());
  hotDebris.update(1/120);
  try {
    await renderer.compileAsync(scene,camera);
  } finally {
    for(const restore of restoreMaterials) restore();
    blast.reset();
    hotDebris.reset();
  }
  if(previewExplosion){
    document.body.classList.add('is-explosion-preview');
    const replay=document.createElement('button');
    replay.className='explosion-preview';
    replay.textContent='Show explosion';
    replay.addEventListener('click',()=>{
      if(drivers[0].exploded) resetDrive();
      explode(drivers[0]);
      replay.textContent='Replay explosion';
    });
    viewport.append(replay);
  }

  const botForward=v3();
  function botInput(driver) {
    const sim=driver.sim;
    const p=sim.rigid.translation();
    const v=sim.rigid.linvel();
    const stride=14+Math.max(0,sim.speed)*1.12;
    const opening=map==='basin' && !endless ? 1-THREE.MathUtils.smoothstep(raceTime,4,10) : 0;
    let lane=driver.z+Math.sin(p.x/79+driver.index)*2.3*(1-opening*.73);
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
    const disrupted=raceTime<driver.disruptedUntil;
    const openingPace=opening*3.3;
    const target=(driver.pace+openingPace+Math.sin(raceTime*.47+driver.index)*2.1-Math.min(5.5,Math.abs(dune)*1.4))*(disrupted?.65:1);
    const steering=clamp(error*2.5 - direction*v.z*.018,-1,1);
    return {gas:clamp((target-sim.speed)*.104,.06,1),power: disrupted?.52:.76+opening*.18,
      brake:sim.speed>target+3?.36:0,steer:steering,maxSpeed:driver.pace+1.25+openingPace,park:driver.finishTime!==null};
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
    for(let i=map==='basin'?0:2;i<4;i++){
      if(driver.sim.loss[i] || !controller.wheelIsInContact(i)) continue;
      const p=controller.wheelContactPoint(i);
      if(!p) continue;
      const rear=i>=2;
      if(emit && driver.sim.tires[i].flat && speed>9 && rand()<.16){
        sparks.burst({point:p,tangent:v,normal:v3(0,1,0)},4,2.3);
      }
      if(rear){
        const previous=driver.lastTrack[i];
        if(!previous || Math.hypot(p.x-previous.x,p.z-previous.z)>.53){
          stamp(p.x,p.y,p.z,heading);
          driver.lastTrack[i]={x:p.x,z:p.z};
        }
      }
      const frontScrub=speed>9 && (lateral>1.4 || Math.abs(driver.input.steer??0)>.23);
      if(emit && (rear || frontScrub) && (speed>2.3 || driver.input.gas)){
        const amount=(.87+Math.min(2.6,speed*.060+slip*.093))*course.dust*(rear?1:.47);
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
      item.collider=active ? physics.addLandmark(item.detail,item.item.position,item.item.quaternion,item.item.scale) : null;
      item.key=key;
    }
  }
  function updateSceneLods(){
    for(const tile of tiles){
      const distance=distanceToTile(camera.position,tile.position,TILE_SPAN);
      const far=distance>(tile.geometry===farTerrain?177:200);
      tile.geometry=far?farTerrain:dune.geometry;
    }
    for(const rock of scenery){
      if(!rock.lods) continue;
      const size=rock.detail.boundingSphere.radius*Math.max(rock.item.scale.x,rock.item.scale.y,rock.item.scale.z);
      const distance=camera.position.distanceTo(rock.item.position)-size;
      const middleLimit=rock.level>0?133:155;
      const farLimit=rock.level>1?253:280;
      rock.level=distance>farLimit?2:distance>middleLimit?1:0;
      rock.item.geometry=(rock.level===2?rock.lods.far:rock.level===1?rock.lods.middle:null)??rock.detail;
    }
  }
  function cullCars(){
    sunlight.updateMatrixWorld();
    sunlight.target.updateMatrixWorld();
    sunlight.shadow.updateMatrices(sunlight);
    const shadowFrustum=sunlight.shadow.getFrustum();
    const {center,radius}=carSphere;
    for(const driver of drivers){
      // The player's headlamps can light the track even in hood view.
      if(driver.index===0) continue;
      center.copy(carBounds.center).applyQuaternion(driver.rotation).add(driver.position);
      let visible=effectView.includes(center,radius);
      if(!visible && shadowFrustum.intersectsSphere(carSphere)){
        // Retain an off-camera car if its shadow can still reach the frame.
        const floorDistance=(center.y+radius-dune.geometry.boundingBox.min.y)/lightDirection.y;
        const lightDepth=shadowEnd.subVectors(sunlight.position,center).dot(lightDirection);
        const shadowDistance=Math.max(0,Math.min(floorDistance,sunlight.shadow.camera.far-lightDepth+radius));
        shadowEnd.copy(center).addScaledVector(lightDirection,-shadowDistance);
        visible=effectView.includesSweep(center,shadowEnd,radius);
      }
      // Only the render tree changes. Rapier and damage still use this driver.
      if(visible && !driver.root.parent) scene.add(driver.root);
      else if(!visible && driver.root.parent) driver.root.removeFromParent();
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
    const player=drivers[0];
    const lastPos=player.sim.rigid.translation();
    const live=active && player.finishTime===null && player.sim.damage<wreckThreshold && lastPos.y> -25 && player.sim.up.y>-.15;
    const boost=playerPerformance.boost??factoryBoost;
    const engine=player.partHealth.engine.hp>0?playerPerformance.engine:null;
    const enginePower=player.partHealth.engine.hp>0?(engine?.power??1):.57;
    const speedLimit=player.partHealth.engine.hp>0?factoryCar.top:29;
    const steer=Number(down('right'))-Number(down('left'));
    loadout.step(STEP,raceTime,player,drivers,{live,gas:down('gas'),boost:down('boost'),steer},boost);
    for(const driver of drivers){
      driver.input=driver.index===0 ? {
        gas:Number(down('gas')), brake:Number(down('brake')), hand:Number(down('hand')),
        steer:clamp(steer+driver.yawDamage,-1,1),
        maxSpeed:(loadout.state.boosting?boost.top:speedLimit)+(engine?.top??0),
        power:(loadout.state.boosting?boost.force:1)*enginePower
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
        if(!endless && p.x>=finishX && driver.finishTime===null && !driver.exploded){
          driver.finishTime=raceTime;
          finishPlaces.push(driver);
          if(driver.index===0) saveSprintTime(map,raceTime,finishPlaces.length);
        }
      }
      for(let i=0;i<drivers.length;i++) for(let j=i+1;j<drivers.length;j++){
        const a=drivers[i],b=drivers[j];
        const ap=a.sim.rigid.translation(),bp=b.sim.rigid.translation();
        if(Math.abs(ap.x-bp.x)>5.7 || Math.abs(ap.z-bp.z)>4.25 || Math.abs(ap.y-bp.y)>3.8) continue;
        const hit=physics.impact(a.sim,b.sim);
        if(!hit) continue;
        const strength=crashSeverity(hit,false);
        const sliding=hit.frictionImpulse>48 && hit.tangent.lengthSq()>9;
        const hardHit=hit.normalSpeed>4.2 && hit.impulse>1150;
        const showSparks=(sliding || hardHit) && raceTime-a.sparkTime>.10;
        const glassStrength=Math.max(strength,Math.min(.29,hit.impulse/19000)*
          THREE.MathUtils.smoothstep(hit.normalSpeed,2.0,7.5));
        if(!showSparks && strength<.026 && glassStrength<.06) continue;
        sync(a);
        sync(b);
        if(showSparks){
          sparks.burst(hit,Math.min(31,9+Math.floor(hit.frictionImpulse/110+strength*16)),4+strength*9);
          if(sliding && strength<.026){
            const outward=hit.point.clone().sub(a.sim.rigid.worldCom()).normalize();
            queueScratch(a,hit,outward,.34);
            queueScratch(b,hit,outward.negate(),.34);
          }
          a.sparkTime=raceTime;
        }
        damageGlass(a,hit,glassStrength);
        damageGlass(b,hit,glassStrength);
        let rivalStrength=strength;
        if(a===player && playerPerformance.front && !a.panels.front.detached &&
            a.root.worldToLocal(impactLocal.copy(hit.point)).x>1.65 && strength>.026){
          rivalStrength=clamp(strength*playerPerformance.front.impact,0,1);
          a.kits?.trigger('front');
        }
        damageTruck(a,hit,strength,false);
        damageTruck(b,hit,rivalStrength,false,hit.otherPart??null);
      }
      for(const driver of drivers){
        if(driver.sim.preVelocity.lengthSq()<22) continue;
        const hit=physics.impact(driver.sim);
        if(!hit) continue;
        if((hit.frictionImpulse>26 && hit.tangent.lengthSq()>21 || driver.sim.up.y<.63 && hit.impulse>350) && raceTime-driver.sparkTime>.055){
          sparks.burst(hit,Math.min(16,3+Math.floor(hit.frictionImpulse/55)),3.2);
          sync(driver);
          queueScratch(driver,hit,v3(0,-1,0),.38);
          driver.sparkTime=raceTime;
        }
        if(raceTime-driver.impactTime<.16) continue;
        const strength=crashSeverity(hit,true);
        if(strength<.055) continue;
        sync(driver);
        damageGlass(driver,hit,strength);
        damageTruck(driver,hit,strength,true);
      }
    }
  }

  let last=performance.now();
  renderer.setAnimationLoop(now=>{
    const slowPreview=previewExplosion && drivers[0].exploded && drivers[0].smokeLeft>7.35;
    const dt=clamp((now-last)/1000,0,.067)*(slowPreview?.52:1);
    last=now;
    if(phase==='ready' && down('gas')){phase=endless?'racing':'countdown';clock=2.65;}
    const sceneryTick=frameIndex++%12===0;
    if(sceneryTick){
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
    dressGrass?.(pos,now/1000,sceneryTick);
    for(const driver of drivers){
      sync(driver);
      if(driver.sim.damage>=wreckThreshold && !driver.exploded) explode(driver);
      if(driver.smokeLeft>0){
        driver.smokeLeft-=dt;
        for(const fire of driver.fires??[]) fire.update(9-driver.smokeLeft);
        driver.smokeTime-=dt;
        if(driver.smokeTime<=0){
          driver.smokeTime=.13+(9-driver.smokeLeft)*.046;
          const source=driver.root.localToWorld(v3(.75,.88,0));
          const velocity=driver.sim.rigid.linvel();
          puff(source.x,source.z,1.1+rand()*.8,velocity.x,velocity.z,0,source.y-.36,true);
        }
      }
      if(!driver.exploded) groundEffects(driver,dt);
    }
    wear.update(dt);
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
      if(p.age>=p.life) continue;
      p.age+=dt;
      if(p.age>=p.life) continue;
      const growth=p.age/p.life;
      p.sprite.position.x+=(p.dx*Math.exp(-p.age*.7)-.49)*dt;
      const eddy=map==='basin'?Math.sin(p.curl+p.age*1.9)*.72:0;
      p.sprite.position.z+=(p.dz*Math.exp(-p.age*.48)+eddy)*dt;
      p.sprite.position.y=Math.max(terrainHeight(p.sprite.position.x,p.sprite.position.z)+.08,p.sprite.position.y+p.dy*dt);
      const size=p.size*(.58+(map==='basin'?3.38:3.12)*Math.pow(growth,.72));
      p.sprite.scale.set(size*(map==='basin'?1.86:1.56),size*1.06,1);
      p.sprite.material.rotation+=p.spin*dt;
    }

    sparks.draw(dt);
    hotDebris.update(dt);
    const burning=drivers.find(driver=>driver.smokeLeft>0);
    const firePosition=burning?.root.localToWorld(fireSample.set(.87,1.15,0));
    blast.update(dt,firePosition,burning?.smokeLeft??0,now/1000);
    if(deformationQueue.length && deformationQueue[0].next().done) deformationQueue.shift();
    const tileX=Math.round(pos.x/TILE_SPAN)*TILE_SPAN, tileZ=Math.round(pos.z/TILE_SPAN)*TILE_SPAN;
    for(let i=0;i<tiles.length;i++) tiles[i].position.set(tileX+(i%3-1)*TILE_SPAN,0,tileZ+(Math.floor(i/3)-1)*TILE_SPAN);

    const velocity=Math.abs(player.sim.speed);
    impactFlash=Math.max(0,impactFlash-dt*2.5);
    const ground=terrainHeight(pos.x,pos.z);
    const boosting=loadout.state.boosting;
    const boostAmount=raceCamera.update(player,{ground,speed:velocity,shake:impactFlash*.35,now,dt,
      boosting:boosting && !reduceMotion.matches});
    const widthScale=1+boostAmount*.035;
    if(stretch!==widthScale){
      stretch=widthScale;
      raceCanvas.style.scale=stretch===1?'':stretch+' 1';
    }
    nitrous.draw(dt,boosting,reduceMotion.matches);
    effectView.update();
    if(sceneryTick || frameIndex===1) updateSceneLods();
    sky.position.copy(camera.position);
    if(map==='basin') updateBasinClouds(sky,camera.position,now/1000);
    else updateClouds(pos.x,pos.z,now/1000);
    sunlight.target.position.set(pos.x,ground,pos.z);
    sunlight.position.copy(sunlight.target.position).addScaledVector(lightDirection,56);
    cullCars();
    for(const driver of drivers){
      if(driver.root.parent) driver.rallyFlag?.update(now/1000,driver.sim.speed,driver.index);
    }
    player.kits?.update(dt,{rpm:player.sim.rpm,throttle:player.input.gas,idle:player.partHealth.engine.hp>0 && !player.exploded,
      boosting:loadout.state.boosting && player.partHealth.boost.hp>0});
    loadout.draw(effectView,dt);
    let visibleDust=false;
    for(const p of dust){
      p.sprite.visible=p.age<p.life && effectView.includesSprite(p.sprite);
      if(!p.sprite.visible) continue;
      p.sprite.material.opacity=Math.min(.97,course.dust)*Math.min(1,.32+p.age*4)*Math.pow(1-p.age/p.life,1.47);
      visibleDust=true;
    }

    const kph=Math.round(velocity*3.6);
    const throttle=player.input.gas??0;
    const revs=clamp(player.sim.rpm/6550,0,1);
    const order=finishPlaces.concat(drivers.filter(d=>d.finishTime===null).sort((a,b)=>b.position.x-a.position.x));
    const rank=order.indexOf(player)+1;
    if(endless && phase==='racing' && player.sim.damage<wreckThreshold && player.sim.up.y>.18){
      const v=player.sim.rigid.linvel();
      distanceDriven+=dt*Math.hypot(v.x,v.z);
    }
    const condition=Math.round((1-player.sim.damage)*100);
    raceHud.update({now,dt,order,rank,lap:phase==='racing'?1:'–',speed:kph,engineRpm:Math.round(player.sim.rpm),condition,distance:endless?showDistance(distanceDriven):'',
      loadout:loadout.state});
    const wrecked=player.sim.damage>=wreckThreshold || pos.y<-25;
    const overturned=player.sim.up.y<-.15 && velocity<2.0;
    const raceText=previewExplosion?'':phase==='ready' ? (endless?'Hold W or Gas to drive':'Hold W or Gas to race') : phase==='countdown' ? String(Math.ceil(clock)) :
      player.finishTime!==null ? ['','1st place','2nd place','3rd place','4th place'][rank] :
      wrecked ? 'Car destroyed · press R to restart' :
      overturned ? 'Truck overturned · press R to restart' : raceTime<1 ? 'GO' : '';
    raceHud.showMessage(raceText);
    updateEngine(revs,throttle,player.exploded);
    drawDustShadows(dust,terrainHeight,effectView);
    if(dustDepth && visibleDust) dustDepth.render(scene);
    renderer.render(scene,camera);
  });
  status.hidden=true;
}
start().catch(error=>{
  console.error(error);
  status.textContent='The driving scene could not load. Reload in a browser with WebGL 2 enabled.';
});
