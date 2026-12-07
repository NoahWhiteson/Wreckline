import * as THREE from 'three';
import {GLTFLoader} from './vendor/GLTFLoader.js';
import {RectAreaLightUniformsLib} from './vendor/RectAreaLightUniformsLib.js';
import {bindCarParts} from './car-parts.js?v=traits-1';
import {loadCarKits,mountCarKits} from './car-kits.js?v=traits-1';

const materialNoise=`
  float garageHash(vec3 p) {
    p=fract(p*.1031);
    p+=dot(p,p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
  }
  float garageNoise(vec3 p) {
    vec3 cell=floor(p), t=fract(p);
    t=t*t*(3.-2.*t);
    vec2 blend=vec2(
      mix(mix(garageHash(cell),garageHash(cell+vec3(1,0,0)),t.x),
          mix(garageHash(cell+vec3(0,1,0)),garageHash(cell+vec3(1,1,0)),t.x),t.y),
      mix(mix(garageHash(cell+vec3(0,0,1)),garageHash(cell+vec3(1,0,1)),t.x),
          mix(garageHash(cell+vec3(0,1,1)),garageHash(cell+vec3(1,1,1)),t.x),t.y)
    );
    return mix(blend.x,blend.y,t.z);
  }
`;

function textureSurface(material,surface,car,carYaw){
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{
      garageDark:{value:new THREE.Color().setRGB(...surface.dark)},
      garageLight:{value:new THREE.Color().setRGB(...surface.light)},
      garageScale:{value:surface.scale},
      garageRelief:{value:surface.relief},
      garageContact:{value:material.name==='Sealed workshop concrete'?1:0},
      garageCar:{value:new THREE.Vector2(car.position[0],car.position[2])},
      garageYaw:{value:carYaw}
    });
    shader.vertexShader='varying vec3 garagePosition;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\ngaragePosition=(modelMatrix*vec4(transformed,1.)).xyz;');
    shader.fragmentShader=`varying vec3 garagePosition;
      uniform vec3 garageDark,garageLight;
      uniform float garageScale,garageRelief,garageContact;
      uniform vec2 garageCar,garageYaw;
      ${materialNoise}
    `+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 pattern=garagePosition*garageScale;
      float surfaceMix=.59*garageNoise(pattern)+.28*garageNoise(pattern*2.13)+.13*garageNoise(pattern*4.7);
      float height=garageNoise(garagePosition*30.)*.66+garageNoise(garagePosition*61.)*.34;
      diffuseColor.rgb=mix(garageDark,garageLight,smoothstep(.18,.83,surfaceMix))*(.91+height*.19);
    `).replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      vec3 px=dFdx(-vViewPosition),py=dFdy(-vViewPosition);
      vec3 ax=cross(py,normal),ay=cross(normal,px);
      float direction=dot(px,ax);
      float micro=height*.027*garageRelief;
      vec3 relief=sign(direction)*(dFdx(micro)*ax+dFdy(micro)*ay);
      normal=normalize(max(abs(direction),1e-8)*normal-relief);
    `).replace('#include <opaque_fragment>',`
      if(garageContact>0.){
        vec2 delta=garagePosition.xz-garageCar;
        vec2 local=vec2(dot(delta,vec2(garageYaw.x,-garageYaw.y)),dot(delta,garageYaw.yx));
        vec2 tireGap=vec2(min(abs(local.x-1.48),abs(local.x+1.54)),abs(abs(local.y)-.954));
        float tireOcclusion=exp(-dot(tireGap*vec2(5.4,6.6),tireGap*vec2(5.4,6.6)));
        float chassisOcclusion=exp(-dot(local*vec2(.70,1.35),local*vec2(.70,1.35)));
        outgoingLight*=1.-tireOcclusion*.57-chassisOcclusion*.34;
      }
      #include <opaque_fragment>
    `);
  };
  material.customProgramCacheKey=()=> 'garage procedural surface';
}

function createLights(scene,rig){
  RectAreaLightUniformsLib.init();
  scene.add(new THREE.HemisphereLight(0xc2d8e4,0x554034,.52));
  for(const fixture of rig){
    const {name,position,target,color,power,width,height}=fixture;
    const tint=new THREE.Color().setRGB(...color);
    const light=new THREE.RectAreaLight(tint,power*.130/(width*height),width,height);
    light.name=name;
    light.position.fromArray(position);
    light.lookAt(new THREE.Vector3().fromArray(target));
    scene.add(light);
  }
  // Rectangular emitters supply the authored lighting and glossy reflections.
  // A soft shadow pass from the hero fixture grounds the tires on the slab.
  const key=rig.find(fixture=>fixture.name==='Warm hero softbox')??rig[0];
  const shadow=new THREE.SpotLight(new THREE.Color().setRGB(...key.color),54,26,.72,.83,2);
  shadow.position.fromArray(key.position);
  shadow.target.position.set(.05,.2,0);
  shadow.castShadow=true;
  shadow.shadow.mapSize.set(1024,1024);
  shadow.shadow.camera.near=.7;
  shadow.shadow.camera.far=14;
  shadow.shadow.normalBias=.018;
  shadow.shadow.bias=-.0003;
  shadow.shadow.intensity=.82;
  shadow.shadow.radius=3;
  scene.add(shadow,shadow.target);
}

export async function mountGarage(stage){
  const status=stage.querySelector('.garage-stage-status');
  let renderer;
  try {
    renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
    renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure=1.04;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.65));
    renderer.shadowMap.enabled=true;
    renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate=false;
    const scene=new THREE.Scene();
    scene.background=new THREE.Color(0x171d1d);
    const loader=new GLTFLoader();
    const [room,vehicle,settings,kitAsset]=await Promise.all([
      loader.loadAsync('./assets/garage-stage.glb'),
      loader.loadAsync('./assets/arroyo.glb?v=9'),
      fetch('./assets/garage-lighting.json').then(response=>{
        if(!response.ok) throw new Error('Garage light rig could not load');
        return response.json();
      }),
      loadCarKits(loader).catch(error=>{console.warn('Wreckline bolt-on parts:',error);return null;})
    ]);
    const decorated=new Set();
    const carYaw=new THREE.Vector2(Math.cos(settings.car.yaw),Math.sin(settings.car.yaw));
    room.scene.traverse(object=>{
      if(!object.isMesh) return;
      object.receiveShadow=true;
      const surface=settings.materials[object.material.name];
      if(surface && !decorated.has(object.material)){
        textureSurface(object.material,surface,settings.car,carYaw);
        decorated.add(object.material);
      }
    });
    vehicle.scene.traverse(object=>{
      if(!object.isMesh) return;
      object.castShadow=true;
      object.receiveShadow=true;
      if(object.material.name.startsWith('Frosted headlamp')){
        object.material.emissiveIntensity=.035;
      }
    });
    vehicle.scene.position.fromArray(settings.car.position);
    vehicle.scene.rotation.y=settings.car.yaw;
    vehicle.scene.position.y-=new THREE.Box3().setFromObject(vehicle.scene).min.y-.004;
    scene.add(room.scene,vehicle.scene);
    createLights(scene,settings.lights);
    const editable=bindCarParts(vehicle.scene);
    const kits=kitAsset?mountCarKits(vehicle.scene,kitAsset):null;

    const camera=new THREE.PerspectiveCamera(28,1,.13,60);
    const cameraHome=new THREE.Vector3().fromArray(settings.camera.position);
    const focus=new THREE.Vector3().fromArray(settings.camera.target);
    focus.y-=.15;
    const eyeOffset=cameraHome.clone().sub(focus);
    const pointer=new THREE.Vector2(), drift=new THREE.Vector2();
    const allowsMotion=window.matchMedia('(prefers-reduced-motion: no-preference)').matches;
    const garage=stage.closest('main');
    const picker=new THREE.Raycaster();
    const pickPosition=new THREE.Vector2();
    let onPick=()=>{};
    let width=0,height=0,open=false;
    let pose={yaw:settings.car.yaw,zoom:0};
    let transition;
    let pendingFrame=0,lastFrame=0;
    const render=now=>{
      pendingFrame=0;
      if(!width || !height) return;
      const dt=Math.min(.05,(now-lastFrame)/1000);
      lastFrame=now;
      if(transition){
        const t=Math.min((now-transition.start)/transition.duration,1);
        const eased=t*t*(3-2*t);
        pose={yaw:THREE.MathUtils.lerp(transition.from.yaw,transition.to.yaw,eased),
          zoom:THREE.MathUtils.lerp(transition.from.zoom,transition.to.zoom,eased)};
        if(t===1) transition=null;
      }
      if(vehicle.scene.rotation.y!==pose.yaw){
        vehicle.scene.rotation.y=pose.yaw;
        carYaw.set(Math.cos(pose.yaw),Math.sin(pose.yaw));
        renderer.shadowMap.needsUpdate=true;
      }
      drift.lerp(pointer,.18);
      const aspect=width/height;
      const narrowShop=open && window.matchMedia('(max-width: 959px), (max-aspect-ratio: 6/5)').matches;
      const distance=1+THREE.MathUtils.clamp((.87-aspect)*.37,0,.14)+pose.zoom*(narrowShop?.10:.26);
      camera.position.copy(focus).addScaledVector(eyeOffset,distance);
      camera.position.y+=pose.zoom*1.6;
      camera.position.x+=drift.x*.31;
      camera.position.y+=drift.y*.20;
      camera.lookAt(focus);
      const marginY=narrowShop ? Math.min(height*.04,20) :
        Math.min(height*.065,52)+Math.min(height*.045,32)*pose.zoom;
      camera.setViewOffset(width,height,0,marginY,width,height);
      const previewing=kits?.previewing;
      kits?.update(dt,{idle:open && allowsMotion});
      if(previewing) renderer.shadowMap.needsUpdate=true;
      renderer.render(scene,camera);
      if(transition || drift.distanceToSquared(pointer)>.000025 || kits?.previewing ||
          (open && allowsMotion && kits?.hasEngine)) queueRender();
    };
    const queueRender=()=>{
      if(!pendingFrame) pendingFrame=requestAnimationFrame(render);
    };
    const resize=()=>{
      ({width,height}=stage.getBoundingClientRect());
      if(!width || !height) return;
      renderer.setSize(width,height,false);
      camera.aspect=width/height;
      const originalVertical=2*Math.atan((18/settings.camera.lens)/(1680/1016));
      const fittedHorizontal=2*Math.atan(Math.tan(.161)/camera.aspect);
      camera.fov=THREE.MathUtils.radToDeg(Math.max(originalVertical,fittedHorizontal));
      queueRender();
    };
    const canvas=renderer.domElement;
    canvas.setAttribute('aria-hidden','true');
    stage.prepend(canvas);
    renderer.shadowMap.needsUpdate=true;
    new ResizeObserver(resize).observe(stage);
    resize();
    if(allowsMotion){
      garage.addEventListener('pointermove',event=>{
        if(event.pointerType!=='mouse') return;
        const {left,top,width,height}=stage.getBoundingClientRect();
        pointer.set((event.clientX-left)/width*2-1,.5-(event.clientY-top)/height);
        queueRender();
      },{passive:true});
      garage.addEventListener('pointerleave',()=>{
        pointer.set(0,0);
        queueRender();
      });
    }
    garage.addEventListener('click',event=>{
      if(!open || event.target.closest('.shop-tools,.shop-stats,.garage-header,.car-presets,a,dialog')) return;
      const {left,top,width,height}=stage.getBoundingClientRect();
      pickPosition.set((event.clientX-left)/width*2-1,1-(event.clientY-top)/height*2);
      picker.setFromCamera(pickPosition,camera);
      const hit=picker.intersectObject(vehicle.scene,true).find(({object})=>{
        for(let node=object;node;node=node.parent){
          if(!node.visible) return false;
        }
        return true;
      });
      const part=hit && (hit.object.userData.carSlot??editable.partOf(hit.object));
      if(part) onPick(part);
    });
    canvas.addEventListener('webglcontextlost',event=>{
      event.preventDefault();
      status.textContent='Garage graphics interrupted.';
      status.hidden=false;
    });
    canvas.addEventListener('webglcontextrestored',()=>{
      renderer.shadowMap.needsUpdate=true;
      status.hidden=true;
      queueRender();
    });
    status.hidden=true;
    stage.dataset.state='ready';
    return {
      setShop(next,rearView){
        open=next;
        const to={yaw:settings.car.yaw+(next && rearView?Math.PI:0),zoom:next?1:0};
        if(to.yaw===pose.yaw && to.zoom===pose.zoom){
          transition=null;
        }else if(allowsMotion){
          transition={from:pose,to,start:performance.now(),duration:760};
        }else{
          pose=to;
        }
        queueRender();
      },
      setBuild(build,selection){
        editable.update(build,selection);
        kits?.setBuild(build);
        renderer.shadowMap.needsUpdate=true;
        queueRender();
      },
      kitsAvailable:Boolean(kits),
      previewPart(part){
        kits?.preview(part);
        queueRender();
      },
      onPartPick(callback){ onPick=callback; }
    };
  }catch(error){
    renderer?.dispose();
    status.textContent='The 3D garage could not load.';
    console.error('Wreckline garage:',error);
  }
}
