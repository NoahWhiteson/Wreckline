import * as THREE from 'three';

// Keep the original vertices, UVs, and normals. Only the distant tile index
// changes. The boundary keeps its full two-meter sampling to prevent seams.
export function createTerrainLod(geometry,span){
  const edge=span/2;
  const width=edge+1;
  const points=geometry.attributes.position;
  const grid=new Uint32Array(width*width);
  for(let i=0;i<points.count;i++){
    const x=Math.round((points.getX(i)+edge)/2);
    const z=Math.round((points.getZ(i)+edge)/2);
    grid[z*width+x]=i;
  }
  const at=(x,z)=>grid[z*width+x];
  const indices=[];
  const step=4;
  for(let z=0;z<edge;z+=step) for(let x=0;x<edge;x+=step){
    const right=x+step,bottom=z+step;
    const a=at(x,z),b=at(right,z),c=at(x,bottom),d=at(right,bottom);
    if(x>0 && z>0 && right<edge && bottom<edge){
      indices.push(a,c,d,a,d,b);
      continue;
    }
    const ring=[a];
    if(x===0) for(let i=z+1;i<bottom;i++) ring.push(at(x,i));
    ring.push(c);
    if(bottom===edge) for(let i=x+1;i<right;i++) ring.push(at(i,bottom));
    ring.push(d);
    if(right===edge) for(let i=bottom-1;i>z;i--) ring.push(at(right,i));
    ring.push(b);
    if(z===0) for(let i=right-1;i>x;i--) ring.push(at(i,z));
    const center=at(x+step/2,z+step/2);
    for(let i=0;i<ring.length;i++) indices.push(center,ring[i],ring[(i+1)%ring.length]);
  }
  const lod=new THREE.BufferGeometry();
  for(const [name,attribute] of Object.entries(geometry.attributes)) lod.setAttribute(name,attribute);
  lod.setIndex(new THREE.Uint32BufferAttribute(indices,1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  lod.boundingBox=geometry.boundingBox.clone();
  lod.boundingSphere=geometry.boundingSphere.clone();
  return lod;
}

export function distanceToTile(position,tile,span){
  const half=span/2;
  return Math.max(0,Math.abs(position.x-tile.x)-half,Math.abs(position.z-tile.z)-half);
}

export function cameraEffectCulling(camera){
  const matrix=new THREE.Matrix4();
  const frustum=new THREE.Frustum();
  const bounds=new THREE.Sphere();
  return {
    update(){
      camera.updateMatrixWorld();
      matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(matrix);
    },
    includes(position,radius){
      bounds.center.copy(position);
      bounds.radius=radius;
      return frustum.intersectsSphere(bounds);
    },
    includesSprite(sprite){
      bounds.center.copy(sprite.position);
      bounds.radius=Math.SQRT1_2*Math.max(sprite.scale.x,sprite.scale.y);
      return frustum.intersectsSphere(bounds);
    },
    includesSweep(start,end,radius){
      let entry=0,exit=1;
      for(const plane of frustum.planes){
        const from=plane.distanceToPoint(start)+radius;
        const to=plane.distanceToPoint(end)+radius;
        if(from<0 && to<0) return false;
        if(from<0) entry=Math.max(entry,from/(from-to));
        else if(to<0) exit=Math.min(exit,from/(from-to));
        if(entry>exit) return false;
      }
      return true;
    }
  };
}
