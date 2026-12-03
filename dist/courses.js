import * as THREE from 'three';

export const TILE_SPAN=480;
const GRID=241;
const EDGE=GRID-1;
const HALF=TILE_SPAN/2;
const STEP=TILE_SPAN/EDGE;

const courses={
  basin:{
    name:'Red Basin',mesh:'dunes',race:600,start:[10,30],grip:1,weight:1,
    dust:1.0,dustColor:[1,1,1],terrain:['.56,.126,.031','.73,.206,.054'],
    rock:['.222,.039,.029','.60,.184,.092'],fog:0xc99587,density:.0036,
    sunlight:0xffdfbd,skyLight:0xd8d6fb,bounce:0xaf452c,sunPower:3.6,skyPower:.95,
    sky:['.67,.413,.337','.137,.151,.315','.071,.102,.241'],reflection:1,landform:[1,1,1]
  },
  salt:{
    name:'Silver Salt Flats',mesh:'salt-flat',race:700,start:[10,31],grip:1.24,weight:.70,
    dust:.57,dustColor:[1.13,1.27,1.58],terrain:['.43,.40,.33','.86,.82,.70'],
    rock:['.105,.112,.153','.43,.38,.33'],fog:0xa9b7c5,density:.0024,
    sunlight:0xffefdb,skyLight:0xc8e2ff,bounce:0xe1d2ae,sunPower:2.8,skyPower:1.2,
    sky:['.63,.68,.73','.23,.42,.64','.086,.23,.49'],reflection:.9,landform:[1.6,.47,1.30]
  },
  mesa:{
    name:'Black Mesa',mesh:'black-mesa',race:525,start:[10,20],grip:.87,weight:1.27,
    dust:.81,dustColor:[.88,.69,.82],terrain:['.043,.032,.049','.175,.097,.076'],
    rock:['.037,.031,.056','.224,.119,.104'],fog:0x8d7380,density:.0039,
    sunlight:0xffad6d,skyLight:0xaaa3f2,bounce:0x653940,sunPower:3.45,skyPower:1.39,
    sky:['.79,.35,.28','.16,.13,.34','.058,.063,.18'],reflection:.76,landform:[1.14,1.45,1.10]
  }
};

const parameters=new URLSearchParams(location.search);
export const map=Object.hasOwn(courses,parameters.get('map')) ? parameters.get('map') : 'basin';
export const course=courses[map];
export const endless=parameters.get('mode')==='endless';
export const mode=endless?'endless':'sprint';

export function setupCourseControls() {
  const mapChoice=document.querySelector('#map');
  const modeChoice=document.querySelector('#mode');
  mapChoice.value=map;
  modeChoice.value=mode;
  const switchCourse=()=>{
    const url=new URL(location.href);
    url.searchParams.set('map',mapChoice.value);
    url.searchParams.set('mode',modeChoice.value);
    location.assign(url);
  };
  mapChoice.addEventListener('change',switchCourse);
  modeChoice.addEventListener('change',switchCourse);
  const label=endless?'Endless':'Sprint';
  document.querySelector('#course-name').textContent=course.name+' · '+label;
  document.title='Red Basin | '+course.name+' '+label;
  if(endless){
    document.querySelector('#position-caption').textContent='MODE';
    document.querySelector('#distance-caption').textContent='DISTANCE';
    document.querySelector('#position').textContent='Endless';
    document.querySelector('#distance').textContent='0 m';
    document.querySelector('.race-progress').hidden=true;
  }
}

export function createSurfaceHeight(geometry) {
  const points=geometry.attributes.position;
  const heights=new Float32Array(GRID*GRID);
  for(let i=0;i<points.count;i++){
    const x=Math.round((points.getX(i)+HALF)/STEP);
    const z=Math.round((points.getZ(i)+HALF)/STEP);
    heights[z*GRID+x]=points.getY(i);
  }
  return (x,z)=>{
    const xx=THREE.MathUtils.euclideanModulo(x+HALF,TILE_SPAN)/STEP;
    const zz=THREE.MathUtils.euclideanModulo(z+HALF,TILE_SPAN)/STEP;
    const i=Math.floor(xx),j=Math.floor(zz),u=xx-i,v=zz-j;
    const k=j*GRID+i,a=heights[k],b=heights[k+1],c=heights[k+GRID],d=heights[k+GRID+1];
    // Every Blender quad is split along its low-x, low-z to high-x, high-z diagonal.
    return v>u ? a+(c-a)*v+(d-c)*u : a+(b-a)*u+(d-b)*v;
  };
}
