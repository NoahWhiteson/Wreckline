import * as THREE from 'three';

export function makeWreckFire(root,offset,scale){
  const time={value:0};
  const fade={value:1};
  const material=new THREE.SpriteMaterial({
    transparent:true,depthWrite:false,toneMapped:false
  });
  material.onBeforeCompile=shader=>{
    shader.uniforms.fireTime=time;
    shader.uniforms.fireFade=fade;
    shader.vertexShader='varying vec2 fireUV;\n'+shader.vertexShader.replace(
      '#include <uv_vertex>','#include <uv_vertex>\nfireUV=uv;');
    shader.fragmentShader=`varying vec2 fireUV;
      uniform float fireTime,fireFade;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float grain(vec2 p){
        vec2 i=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                   mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
      }
    `+shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      float y=fireUV.y;
      float shape=1.-smoothstep(.15,1.,y);
      float x=fireUV.x-.5;
      vec2 flow=vec2(x*6.,y*3.-fireTime*2.65);
      float curl=grain(flow*.72+vec2(3.1,-fireTime*.72))-.5;
      flow.x+=curl*1.7*y;
      float rolls=grain(flow)*.55+grain(flow*2.67)*.32+grain(flow*5.8)*.13;
      float drift=sin(y*8.+fireTime*4.)*.075*y;
      float width=shape*(.32+rolls*.31)+.065;
      float tongue=(sin(fireUV.x*32.+fireTime*5.+curl*7.)*.5+.5)*y*.135;
      float power=(width-abs(x+drift))*2.+(rolls-.62)*.84-y*.37+tongue;
      float flame=smoothstep(-.13,.13,power)*smoothstep(.035,.16,y)*(1.-smoothstep(.72,.99,y));
      float heat=smoothstep(-.04,.48,power)*(1.-y*.73);
      vec3 flameColor=mix(vec3(.78,.038,.003),vec3(1.,.39,.028),smoothstep(.01,.42,heat));
      flameColor=mix(flameColor,vec3(1.,.94,.50),smoothstep(.49,.86,heat));
      diffuseColor=vec4(flameColor,flame*fireFade);
    `);
  };
  const sprite=new THREE.Sprite(material);
  sprite.position.copy(offset);
  sprite.center.set(.5,0);
  sprite.scale.set(1.22*scale,1.78*scale,1);
  sprite.renderOrder=2;
  root.add(sprite);
  return {
    update(age){
      time.value=age+offset.x;
      fade.value=THREE.MathUtils.smoothstep(age,.27,.59)*(1-THREE.MathUtils.smoothstep(age,7,9));
      sprite.scale.y=1.78*scale*(.9+.1*Math.sin(age*14+offset.x*7)+.08*Math.sin(age*23));
      sprite.visible=fade.value>.006;
    },
    dispose(){sprite.removeFromParent();material.dispose();}
  };
}
