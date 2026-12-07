import * as THREE from 'three';

const DEPTH_LAYER=3;

// Only the nearby sand and car shells enter this low-resolution depth pass.
// Clouds, shadows and transparent effects render once in the main pass.
export function createDustDepth(renderer,camera){
  const target=new THREE.WebGLRenderTarget(1,1,{
    minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,
    depthTexture:new THREE.DepthTexture(1,1,THREE.UnsignedIntType)
  });
  const solid=new THREE.MeshBasicMaterial({colorWrite:false,side:THREE.DoubleSide});
  const viewportPixels=new THREE.Vector2();
  const uniforms={
    dustSceneDepth:{value:target.depthTexture},
    dustScreenSize:{value:viewportPixels},
    dustClip:{value:new THREE.Vector2(camera.near,camera.far)}
  };

  function resize(){
    renderer.getDrawingBufferSize(viewportPixels);
    target.setSize(Math.max(1,Math.ceil(viewportPixels.x*.62)),
      Math.max(1,Math.ceil(viewportPixels.y*.62)));
  }

  function render(scene){
    const mask=camera.layers.mask;
    const override=scene.overrideMaterial;
    const shadowUpdates=renderer.shadowMap.autoUpdate;
    const shadowPending=renderer.shadowMap.needsUpdate;
    const previousTarget=renderer.getRenderTarget();
    camera.layers.set(DEPTH_LAYER);
    scene.overrideMaterial=solid;
    renderer.shadowMap.autoUpdate=false;
    renderer.shadowMap.needsUpdate=false;
    renderer.setRenderTarget(target);
    try {
      renderer.render(scene,camera);
    } finally {
      renderer.setRenderTarget(previousTarget);
      renderer.shadowMap.autoUpdate=shadowUpdates;
      renderer.shadowMap.needsUpdate=shadowPending;
      scene.overrideMaterial=override;
      camera.layers.mask=mask;
    }
  }

  function addTerrain(tile,geometry){
    const proxy=new THREE.Mesh(geometry,solid);
    proxy.layers.set(DEPTH_LAYER);
    tile.add(proxy);
  }

  function addCarMesh(mesh){
    if(!Array.isArray(mesh.material) && !mesh.material.transparent) mesh.layers.enable(DEPTH_LAYER);
  }

  return {uniforms,resize,render,addTerrain,addCarMesh};
}

export function dustTerrainProxy(height,span){
  const segments=100;
  const geometry=new THREE.PlaneGeometry(span,span,segments,segments).rotateX(-Math.PI/2);
  const vertices=geometry.attributes.position;
  for(let i=0;i<vertices.count;i++){
    vertices.setY(i,height(vertices.getX(i),vertices.getZ(i))-.025);
  }
  geometry.computeBoundingSphere();
  return geometry;
}
