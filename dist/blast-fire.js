import * as THREE from 'three';

// The animated Blender meshes provide the timing, size and movement. Their
// surfaces bound a turbulent volume instead of drawing as solid shells.
export function makeBlastVolume(node,seed){
  const smoke=node.name.startsWith('Smoke');
  const core=node.name.startsWith('Core');
  const uniforms={
    localEye:{value:new THREE.Vector3()},
    age:{value:0},
    seed:{value:seed},
    smoke:{value:smoke?1:0},
    core:{value:core?1:0}
  };
  const material=new THREE.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,side:THREE.FrontSide,
    vertexShader:`varying vec3 volumePoint;
      void main(){
        volumePoint=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 volumePoint;
      uniform vec3 localEye;
      uniform float age,seed,smoke,core;

      float hash(vec3 p){
        p=fract(p*.3183099+.143)*17.;
        return fract(p.x*p.y*p.z*(p.x+p.y+p.z));
      }
      float noise(vec3 p){
        vec3 i=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(
          mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),
              mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
          mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),
              mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
      }
      void main(){
        vec3 ray=normalize(volumePoint-localEye);
        float closest=dot(localEye,ray);
        float beam=closest*closest-dot(localEye,localEye)+1.24;
        if(beam<=0.) discard;
        float halfLength=sqrt(beam);
        float stride=halfLength*2./16.;
        vec3 entry=localEye+ray*(-closest-halfLength);
        float transmission=1.;
        vec3 result=vec3(0.);
        vec3 shift=vec3(seed*7.17,-age*2.4,seed*3.11+age*.52);
        for(int i=0;i<16;i++){
          vec3 p=entry+ray*(float(i)+.52)*stride;
          vec3 q=p*3.96+shift;
          float turbulence=noise(q)*.58+noise(q*2.13)*.28+noise(q*4.31)*.14;
          float shell=length(p*vec3(1.,.96,1.));
          float density=smoothstep(.025,.30,1.-shell+(turbulence-.57)*.88);
          if(density<.008) continue;
          vec3 litPoint=p+vec3(-.19,.20,.09);
          float shadow=smoothstep(.10,.56,1.-length(litPoint)+(noise(q+vec3(-.75,.8,.36))-.54)*.78);
          float light=exp(-shadow*2.3);
          float folds=smoothstep(.33,.81,turbulence*.85+density*.28);
          float ignition=(1.-smoothstep(.18,1.02,age))*mix(1.,.44,smoke);
          float seams=smoothstep(.30,.76,folds+light*.18);
          vec3 charcoal=mix(vec3(.023,.018,.021),vec3(.15,.137,.15),light*.77+max(0.,p.y)*.18);
          vec3 ember=mix(vec3(.44,.035,.007),vec3(1.53,.115,.006),seams);
          vec3 color=mix(charcoal,ember,seams*ignition*.82);
          float center=1.-smoothstep(.06,.79,shell);
          float whiteHot=pow(max(0.,folds*center),.82)*(1.-smoothstep(.04,.24,age));
          color=mix(color,vec3(2.8,1.09,.15),whiteHot*(.64+core*.36)*(1.-smoke));
          float alive=1.-smoothstep(.56+smoke*.63,.99+smoke*.94,age);
          float alpha=1.-exp(-density*stride*mix(3.35,2.55,smoke)*alive);
          result+=transmission*alpha*color;
          transmission*=1.-alpha;
          if(transmission<.023) break;
        }
        float alpha=1.-transmission;
        gl_FragColor=vec4(result/max(alpha,.001),alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const inverse=new THREE.Matrix4();
  node.onBeforeRender=(_renderer,_scene,camera)=>{
    inverse.copy(node.matrixWorld).invert();
    uniforms.localEye.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse);
  };
  return material;
}
