import {formatSprintTime,readSprintRecords,sprintCourses} from './sprint-records.js';
import {readGameSettings,saveGameSettings} from './game-settings.js';
import {mountShop} from './garage-shop.js?v=durability-1';

const raceLink=document.querySelector('.garage-action-race');
const mapChoice=document.querySelector('#garage-map');
const modeChoice=document.querySelector('#garage-mode');
const soundChoice=document.querySelector('#garage-sound');
for(const [id,name] of Object.entries(sprintCourses)) mapChoice.add(new Option(name,id));

function renderSettings(){
  const {map,mode,sound}=readGameSettings();
  mapChoice.value=map;
  modeChoice.value=mode;
  soundChoice.checked=sound;
  raceLink.search=new URLSearchParams({map,mode});
  raceLink.title=`${sprintCourses[map]} · ${modeChoice.selectedOptions[0].text}`;
}

for(const control of [mapChoice,modeChoice,soundChoice]){
  control.addEventListener('change',()=>{
    saveGameSettings({map:mapChoice.value,mode:modeChoice.value,sound:soundChoice.checked});
    renderSettings();
  });
}
renderSettings();
window.addEventListener('pageshow',renderSettings);
window.addEventListener('storage',renderSettings);

function renderLeaderboard(){
  const records=readSprintRecords();
  const rows=Object.entries(sprintCourses).map(([id,course])=>{
    const row=document.createElement('tr');
    const heading=document.createElement('th');
    heading.scope='row';
    heading.textContent=course;
    row.append(heading);
    const result=records[id];
    for(const text of result?[formatSprintTime(result.seconds),String(result.place)+' / 4']:['—','—']){
      const cell=document.createElement('td');
      cell.textContent=text;
      row.append(cell);
    }
    return row;
  });
  document.querySelector('#lap-results').replaceChildren(...rows);
  document.querySelector('#garage-empty').hidden=Object.keys(records).length>0;
}

for(const trigger of document.querySelectorAll('[data-panel]')){
  const panel=document.getElementById(trigger.dataset.panel);
  trigger.addEventListener('click',()=>{
    if(panel.id==='leaderboard') renderLeaderboard();
    panel.showModal();
  });
  panel.addEventListener('click',event=>{
    if(event.target!==panel) return;
    const {left,right,top,bottom}=panel.getBoundingClientRect();
    if(event.clientX<left || event.clientX>right || event.clientY<top || event.clientY>bottom) panel.close();
  });
}

const menuActions=[...document.querySelectorAll('.garage-action')];
const garage=document.querySelector('.garage');
const shop=mountShop(garage);
document.addEventListener('keydown',event=>{
  if(event.altKey || event.ctrlKey || event.metaKey || garage.dataset.view==='shop' || document.querySelector('dialog[open]')) return;
  const current=menuActions.indexOf(document.activeElement);
  if(current<0 && document.activeElement!==document.body) return;
  const {key}=event;
  if(key==='Enter' && current<0){
    event.preventDefault();
    menuActions[0].click();
    return;
  }
  const direction={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[key];
  if(!direction && key!=='Home' && key!=='End') return;
  event.preventDefault();
  const next=key==='Home'?0:key==='End'?menuActions.length-1:
    current<0?(direction>0?0:menuActions.length-1):
      (current+direction+menuActions.length)%menuActions.length;
  menuActions[next].focus();
});

const stage=document.querySelector('.garage-stage');
import('./garage-scene.js?v=traits-1').then(({mountGarage})=>mountGarage(stage)).then(scene=>{
  if(scene) shop.connect(scene);
}).catch(error=>{
  stage.querySelector('.garage-stage-status').textContent='The 3D garage could not load.';
  console.error('Wreckline garage:',error);
});
