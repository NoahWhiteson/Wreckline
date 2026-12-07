import * as THREE from 'three';

export const sunDirection = new THREE.Vector3(-.76,.53,.37).normalize();

const cumulusField=`
  uniform vec3 cloudOrigin;
  uniform vec3 cloudCenters[4];
  uniform vec3 cloudSizes[4];

  float cloudHash(vec3 p){
    p=fract(p*.3183099+.143);
    p*=17.;
    return fract(p.x*p.y*p.z*(p.x+p.y+p.z));
  }
  float cloudNoise(vec3 p){
    vec3 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(
      mix(mix(cloudHash(i),cloudHash(i+vec3(1,0,0)),f.x),
          mix(cloudHash(i+vec3(0,1,0)),cloudHash(i+vec3(1,1,0)),f.x),f.y),
      mix(mix(cloudHash(i+vec3(0,0,1)),cloudHash(i+vec3(1,0,1)),f.x),
          mix(cloudHash(i+vec3(0,1,1)),cloudHash(i+vec3(1,1,1)),f.x),f.y),f.z);
  }
  float cloudShape(vec3 p){
    float shelf=length((p-vec3(.02,-.28,0.))*vec3(1.24,2.42,1.28))-.96;
    float column=length((p-vec3(.23,.10,-.04))*vec3(1.96,1.32,1.58))-.89;
    float peak=length((p-vec3(.32,.43,-.03))*vec3(2.51,1.84,1.9))-.68;
    float shoulder=length((p+vec3(.44,.12,.01))*vec3(1.98,2.08,1.57))-.72;
    return min(min(shelf,column),min(peak,shoulder));
  }
  float cloudDensity(vec3 p, float seed){
    float envelope=cloudShape(p);
    if(envelope>.27) return 0.;
    vec3 detail=p*5.8+vec3(seed*5.,seed*1.7,-seed*3.);
    float turbulence=cloudNoise(detail)*.60+cloudNoise(detail*2.14)*.27+
                     cloudNoise(detail*4.28)*.13;
    return smoothstep(.02,.32,-envelope+(turbulence-.56)*.85)
      *smoothstep(-.74,-.44,p.y);
  }
  vec4 traceCloud(vec3 ray, vec3 center, vec3 size, float seed, float jitter){
    vec3 origin=(cloudOrigin-center)/size;
    vec3 direction=ray/size;
    float quadratic=dot(direction,direction);
    float halfB=dot(origin,direction);
    float disc=halfB*halfB-quadratic*(dot(origin,origin)-1.73);
    if(disc<=0.) return vec4(0.);
    float root=sqrt(disc);
    float entry=max(0.,(-halfB-root)/quadratic), exit=(-halfB+root)/quadratic;
    if(exit<=entry) return vec4(0.);
    float stride=(exit-entry)/20.;
    vec3 localSun=normalize(sun/size);
    vec3 rgb=vec3(0.);
    float visibility=1.;
    for(int i=0;i<20;i++){
      float distance=entry+(float(i)+.3+jitter*.55)*stride;
      vec3 p=origin+direction*distance;
      float density=cloudDensity(p,seed);
      if(density>.006){
        float occlusion=cloudDensity(p+localSun*.18,seed)*.59+
                        cloudDensity(p+localSun*.37,seed)*.41;
        float light=exp(-occlusion*2.40);
        float rim=pow(max(0.,dot(ray,sun)),4.)*.23;
        vec3 cloudColor=mix(vec3(.30,.34,.43),vec3(1.12,.96,.76),
          clamp(light*.87+rim+smoothstep(-.35,.64,p.y)*.21,0.,1.));
        float alpha=1.-exp(-density*stride*.078);
        rgb+=visibility*alpha*cloudColor;
        visibility*=1.-alpha;
        if(visibility<.015) break;
      }
    }
    float haze=1.-exp(-entry*.00044);
    rgb=mix(rgb,vec3(.56,.45,.40)*(1.-visibility),haze*.42);
    return vec4(rgb,1.-visibility);
  }
`;

export function updateBasinClouds(sky,position,time){
  const uniforms=sky.material.uniforms;
  uniforms.cloudOrigin.value.copy(position);
  const formations=[
    [255,130,-665,105,79,70],
    [117,145,-515,111,112,88],
    [444,137,-432,98,86,71],
    [-72,79,-350,79,58,58]
  ];
  for(let i=0;i<formations.length;i++){
    const [x,y,z,width,height,depth]=formations[i];
    const drift=x+time*.77;
    uniforms.cloudCenters.value[i].set(
      drift+Math.round((position.x-drift)/670)*670,
      y,
      z+Math.round((position.z-z-442)/960)*960
    );
    uniforms.cloudSizes.value[i].set(width,height,depth);
  }
}

export function skyDome([horizon,periwinkle,zenith],direction=sunDirection, horizonFalloff=6.2, volume=false) {
  return new THREE.Mesh(new THREE.SphereGeometry(1040,32,24),new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,fog:false,toneMapped:false,
    uniforms:{sun:{value:direction},
      ...(volume?{
        cloudOrigin:{value:new THREE.Vector3()},
        cloudCenters:{value:Array.from({length:4},()=>new THREE.Vector3())},
        cloudSizes:{value:Array.from({length:4},()=>new THREE.Vector3(1,1,1))}
      }:{})},
    vertexShader:`varying vec3 ray;
      void main(){
        ray=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`varying vec3 ray;
      uniform vec3 sun;
      ${volume?cumulusField:''}
      void main(){
        vec3 direction=normalize(ray);
        float h=max(0.,direction.y);
        vec3 horizon=vec3(${horizon});
        vec3 periwinkle=vec3(${periwinkle});
        vec3 zenith=vec3(${zenith});
        vec3 color=mix(horizon,periwinkle,1.-exp(-h*${horizonFalloff.toFixed(2)}));
        color=mix(color,zenith,smoothstep(.28,.87,h));
        float glow=pow(max(0.,dot(direction,sun)),7.);
        color+=glow*vec3(.22,.11,.035);
        float dither=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.54);
        ${volume?`
          if(direction.y>.003){
            for(int i=0;i<4;i++){
              vec4 cloud=traceCloud(direction,cloudCenters[i],cloudSizes[i],float(i)+1.,dither);
              color=color*(1.-cloud.a)+cloud.rgb;
            }
          }
        `:''}
        gl_FragColor=vec4(color+(dither-.5)*.0019,1.);
        #include <colorspace_fragment>
      }`
  }));
}

export function reflectedLight(renderer,direction=sunDirection,grass=false) {
  const width=256,height=128;
  const data=new Float32Array(width*height*4);
  const dir=new THREE.Vector3();
  for(let row=0;row<height;row++){
    const theta=(row+.5)*Math.PI/height;
    for(let column=0;column<width;column++){
      const phi=(column+.5)*Math.PI*2/width;
      dir.set(-Math.cos(phi)*Math.sin(theta),Math.cos(theta),Math.sin(phi)*Math.sin(theta));
      const t=THREE.MathUtils.clamp(dir.y*1.6+.29,0,1);
      const band=Math.exp(-Math.abs(dir.y)*6.3);
      const bright=Math.max(0,dir.dot(direction));
      const sun=5.8*bright**380+1.45*bright**40;
      const j=(row*width+column)*4;
      data[j]=THREE.MathUtils.lerp(grass?.058:.26,grass?.11:.14,t)+band*(grass?.16:.29)+sun;
      data[j+1]=THREE.MathUtils.lerp(grass?.14:.071,grass?.36:.20,t)+band*(grass?.27:.16)+sun*.83;
      data[j+2]=THREE.MathUtils.lerp(grass?.054:.041,grass?.61:.42,t)+band*(grass?.35:.13)+sun*.65;
      data[j+3]=1;
    }
  }
  const source=new THREE.DataTexture(data,width,height,THREE.RGBAFormat,THREE.FloatType);
  source.mapping=THREE.EquirectangularReflectionMapping;
  source.colorSpace=THREE.LinearSRGBColorSpace;
  source.needsUpdate=true;
  const pmrem=new THREE.PMREMGenerator(renderer);
  const environment=pmrem.fromEquirectangular(source);
  source.dispose();
  pmrem.dispose();
  return environment;
}

export async function loadAtmosphere() {
  const loader=new THREE.TextureLoader();
  async function loadBatch(names) {
    const results=await Promise.allSettled(names.map(async name=>{
      const texture=await loader.loadAsync('./assets/'+name+'.png');
      texture.colorSpace=THREE.SRGBColorSpace;
      texture.anisotropy=4;
      return texture;
    }));
    return results.flatMap(result=>result.status==='fulfilled'?[result.value]:[]);
  }
  const [clouds,dust]=await Promise.all([
    loadBatch(['cloud-1','cloud-2']),loadBatch(['dust-1','dust-2','dust-3'])
  ]);
  return {clouds,dust};
}

export function cloudBank(scene,maps,map) {
  if(!maps.length || map==='basin') return ()=>{};
  const formations=[
    {offset:-79,z:-259,y:59,width:163,h:141},
    {offset:141,z:-338,y:53,width:178,h:150},
    {offset:311,z:-394,y:59,width:233,h:174},
    {offset:535,z:-298,y:47,width:165,h:132}
  ];
  const clouds=formations.map((c,i)=>{
    const sprite=new THREE.Sprite(new THREE.SpriteMaterial({
      map:maps[i%maps.length],color:new THREE.Color().setRGB(...(map==='salt'?[1.45,1.63,1.85]:map==='mesa'?[1.73,1.07,1.0]:map==='grass'?[1.84,1.96,2.17]:[1.83,1.64,1.47])),
      fog:false,toneMapped:false,transparent:true,opacity:map==='grass'?.74:i===1?.99:.94,depthWrite:false
    }));
    sprite.renderOrder=-2;
    sprite.scale.set(c.width,c.h,1);
    scene.add(sprite);
    return {...c,sprite};
  });
  return (x,z,time)=>{
    for(const c of clouds){
      const drift=c.offset+time*.26;
      const cx=drift+Math.round((x-drift)/835)*835;
      const cz=c.z+Math.round((z-c.z)/950)*950;
      c.sprite.position.set(cx,c.y,cz);
    }
  };
}

export function wheelDustMaterial(map,tint,softDepth=null) {
  const material=new THREE.SpriteMaterial({
    map,color:new THREE.Color().setRGB(...tint),transparent:true,opacity:0,depthWrite:false,fog:true,toneMapped:false
  });
  material.onBeforeCompile=shader=>{
    if(softDepth){
      Object.assign(shader.uniforms,softDepth);
      shader.fragmentShader=`uniform sampler2D dustSceneDepth;
        uniform vec2 dustScreenSize, dustClip;
        float dustDistance(float depth){
          return dustClip.x*dustClip.y/(dustClip.y-depth*(dustClip.y-dustClip.x));
        }
      `+shader.fragmentShader;
    }
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      float canopy=smoothstep(.25,.85,vMapUv.y+.19*(.5-vMapUv.x));
      vec3 light=mix(vec3(.86,.65,.49),vec3(2.30,1.98,1.45),canopy);
      ${softDepth ? `
        // Sample a compact volume through the billboard. Each depth slice uses
        // the source puff as a density field, with narrower lobes at the tips.
        vec2 centered=vMapUv-.5;
        float transmittance=1.;
        vec3 scattered=vec3(0.);
        for(int i=0;i<6;i++){
          float depth=(float(i)+.5)/6.;
          float taper=sqrt(max(.12,1.-pow(depth*2.-1.,2.)));
          vec2 sampleUv=centered/taper+vec2(.5)+vec2(.11,-.054)*(depth-.5);
          float inside=step(0.,sampleUv.x)*step(sampleUv.x,1.)*step(0.,sampleUv.y)*step(sampleUv.y,1.);
          vec4 density=texture2D(map,sampleUv);
          float absorb=1.-exp(-density.a*.63*inside);
          float shadow=texture2D(map,sampleUv+vec2(-.065,.085)).a;
          vec3 lit=mix(vec3(.83,.64,.47),vec3(2.15,1.89,1.45),
                      clamp(canopy*.64+.77-shadow*.54,0.,1.));
          scattered+=transmittance*absorb*density.rgb*lit;
          transmittance*=1.-absorb;
        }
        float coverage=1.-transmittance;
        float depth=texture2D(dustSceneDepth,gl_FragCoord.xy/dustScreenSize).x;
        float gap=dustDistance(depth)-dustDistance(gl_FragCoord.z);
        float contact=smoothstep(-.06,.85,gap);
        diffuseColor=vec4(diffuse*scattered/max(.002,coverage),opacity*coverage*contact);
      ` : 'diffuseColor.rgb*=light;'}
    `);
  };
  material.customProgramCacheKey=()=>softDepth?'layered depth-aware dust':'soft dust';
  return material;
}

export function dustShadows(scene,capacity) {
  const geo=new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2);
  const alpha=new THREE.InstancedBufferAttribute(new Float32Array(capacity),1);
  alpha.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('shadowAlpha',alpha);
  const material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,
    uniforms:{tint:{value:new THREE.Color(0x682819)}},
    vertexShader:`attribute float shadowAlpha;
      varying vec2 vUv;
      varying float vAlpha;
      void main(){
        vUv=uv;
        vAlpha=shadowAlpha;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:`uniform vec3 tint;
      varying vec2 vUv;
      varying float vAlpha;
      void main(){
        float r=length((vUv-.5)*2.);
        float edge=pow(max(0.,1.-r),1.5);
        gl_FragColor=vec4(tint,edge*vAlpha);
        #include <colorspace_fragment>
      }`
  });
  const batch=new THREE.InstancedMesh(geo,material,capacity);
  batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  batch.frustumCulled=false;
  batch.count=0;
  batch.renderOrder=-1;
  scene.add(batch);
  const transform=new THREE.Object3D();
  const bounds=new THREE.Vector3();
  return (particles,height,view)=>{
    let count=0;
    for(const {sprite,age,life} of particles){
      if(age>=life || age<.07) continue;
      const {x,y,z}=sprite.position;
      const floor=height(x,z);
      const lift=Math.max(0,y-floor);
      const px=x+lift*1.08,pz=z-lift*.47;
      const py=height(px,pz);
      bounds.set(px,py+.066,pz);
      const width=sprite.scale.x*1.45, length=sprite.scale.y*1.27;
      if(view && !view.includes(bounds,Math.hypot(width,length)*.5)) continue;
      transform.position.copy(bounds);
      const riseX=(height(px+.6,pz)-height(px-.6,pz))/1.2;
      const riseZ=(height(px,pz+.6)-height(px,pz-.6))/1.2;
      transform.rotation.set(-Math.atan(riseZ),0,Math.atan(riseX));
      transform.scale.set(width,1,length);
      transform.updateMatrix();
      batch.setMatrixAt(count,transform.matrix);
      alpha.setX(count,.29*Math.pow(1-age/life,1.0));
      if(++count>=capacity) break;
    }
    batch.count=count;
    if(!count) return;
    alpha.needsUpdate=true;
    batch.instanceMatrix.needsUpdate=true;
  };
}
