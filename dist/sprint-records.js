const RECORD_KEY='wreckline.sprint-bests.v1';

export const sprintCourses=Object.freeze({
  basin:'Red Basin',
  salt:'Silver Salt Flats',
  mesa:'Black Mesa',
  grass:'Highfield Grasslands'
});

export function readSprintRecords(){
  try{
    const entries=JSON.parse(localStorage.getItem(RECORD_KEY)??'null');
    if(!entries || typeof entries!=='object') return {};
    const records={};
    for(const key of Object.keys(sprintCourses)){
      const entry=entries[key];
      if(Number.isFinite(entry?.seconds) && entry.seconds>0 &&
        Number.isInteger(entry.place) && entry.place>=1 && entry.place<=4) records[key]=entry;
    }
    return records;
  }catch{
    return {};
  }
}

export function saveSprintTime(course,seconds,place){
  if(!Object.hasOwn(sprintCourses,course) || !Number.isFinite(seconds) || seconds<=0 ||
    !Number.isInteger(place) || place<1 || place>4) return;
  const entries=readSprintRecords();
  const last=entries[course];
  if(last && (last.seconds<seconds || (last.seconds===seconds && last.place<=place))) return;
  try{
    localStorage.setItem(RECORD_KEY,JSON.stringify({...entries,[course]:{seconds,place}}));
  }catch{
    // A storage-restricted browser can still finish the race.
  }
}

export function formatSprintTime(seconds){
  const centiseconds=Math.round(seconds*100);
  const minutes=Math.floor(centiseconds/6000);
  const remainder=Math.floor(centiseconds/100)%60;
  return String(minutes).padStart(2,'0')+':'+String(remainder).padStart(2,'0')+
    '.'+String(centiseconds%100).padStart(2,'0');
}
