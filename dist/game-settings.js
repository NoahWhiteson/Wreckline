import {sprintCourses} from './sprint-records.js';

const key='wreckline-settings';
let settings={map:'basin',mode:'sprint',sound:false};

export function readGameSettings(){
  try {
    const saved=JSON.parse(localStorage.getItem(key));
    if(saved && Object.hasOwn(sprintCourses,saved.map) && ['sprint','endless'].includes(saved.mode)){
      settings={map:saved.map,mode:saved.mode,sound:saved.sound===true};
    }
  } catch {
    // Keep the current settings when storage is unavailable.
  }
  return {...settings};
}

export function saveGameSettings(changes){
  settings={...readGameSettings(),...changes};
  try {
    localStorage.setItem(key,JSON.stringify(settings));
  } catch {
    // The current page can still use the updated settings.
  }
  return {...settings};
}
