import * as THREE from 'three';

export const sunDirection = new THREE.Vector3(-.76,.53,.37).normalize();

export function skyDome([horizon,periwinkle,zenith]) {
  return new THREE.Mesh(new THREE.SphereGeometry(1040,32,24),new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,fog:false,toneMapped:false,
    uniforms:{sun:{value:sunDirection}},
    vertexShader:`varying vec3 ray;
      void main(){
        ray=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`varying vec3 ray;
      uniform vec3 sun;
      void main(){
        vec3 direction=normalize(ray);
        float h=max(0.,direction.y);
        vec3 horizon=vec3(${horizon});
        vec3 periwinkle=vec3(${periwinkle});
        vec3 zenith=vec3(${zenith});
        vec3 color=mix(horizon,periwinkle,1.-exp(-h*6.2));
        color=mix(color,zenith,smoothstep(.28,.87,h));
        float glow=pow(max(0.,dot(direction,sun)),7.);
        color+=glow*vec3(.22,.11,.035);
        float dither=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.54);
        gl_FragColor=vec4(color+(dither-.5)*.0019,1.);
        #include <colorspace_fragment>
      }`
  }));
}

export function reflectedLight(renderer) {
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
      const bright=Math.max(0,dir.dot(sunDirection));
      const sun=5.8*bright**380+1.45*bright**40;
      const j=(row*width+column)*4;
      data[j]=THREE.MathUtils.lerp(.26,.14,t)+band*.29+sun;
      data[j+1]=THREE.MathUtils.lerp(.071,.20,t)+band*.16+sun*.83;
      data[j+2]=THREE.MathUtils.lerp(.041,.42,t)+band*.13+sun*.65;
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
  if(!maps.length) return ()=>{};
  const clouds=[
    {offset:-79,z:-259,y:59,width:163,h:141},
    {offset:141,z:-338,y:53,width:178,h:150},
    {offset:311,z:-394,y:59,width:233,h:174},
    {offset:535,z:-298,y:47,width:165,h:132}
  ].map((c,i)=>{
    const sprite=new THREE.Sprite(new THREE.SpriteMaterial({
      map:maps[i%maps.length],color:new THREE.Color().setRGB(...(map==='salt'?[1.45,1.63,1.85]:map==='mesa'?[1.73,1.07,1.0]:[1.83,1.64,1.47])),
      fog:false,toneMapped:false,transparent:true,opacity:i===1?.99:.94,depthWrite:false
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

export function wheelDustMaterial(map,tint) {
  const material=new THREE.SpriteMaterial({
    map,color:new THREE.Color().setRGB(...tint),transparent:true,opacity:0,depthWrite:false,fog:true,toneMapped:false
  });
  material.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      float canopy=smoothstep(.30,.78,vMapUv.y+.15*(.5-vMapUv.x));
      vec3 light=mix(vec3(1.07,.86,.68),vec3(2.35,2.07,1.58),canopy);
      diffuseColor.rgb*=light;
    `);
  };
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
  return (particles,height)=>{
    let count=0;
    for(const {sprite,age,life} of particles){
      if(!sprite.visible || age<.07) continue;
      const {x,y,z}=sprite.position;
      const floor=height(x,z);
      const lift=Math.max(0,y-floor);
      const px=x+lift*1.08,pz=z-lift*.47;
      const py=height(px,pz);
      transform.position.set(px,py+.066,pz);
      const riseX=(height(px+.6,pz)-height(px-.6,pz))/1.2;
      const riseZ=(height(px,pz+.6)-height(px,pz-.6))/1.2;
      transform.rotation.set(-Math.atan(riseZ),0,Math.atan(riseX));
      transform.scale.set(sprite.scale.x*1.45,1,sprite.scale.y*1.27);
      transform.updateMatrix();
      batch.setMatrixAt(count,transform.matrix);
      alpha.setX(count,.29*Math.pow(1-age/life,1.0));
      if(++count>=capacity) break;
    }
    batch.count=count;
    alpha.needsUpdate=true;
    batch.instanceMatrix.needsUpdate=true;
  };
}
