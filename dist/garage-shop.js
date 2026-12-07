import {readGameSettings} from './game-settings.js';
import {sprintCourses} from './sprint-records.js';
import {carParts,garageTraits,paintColors,partHealthCapacity,readCarBuild,saveCarBuild} from './car-build.js?v=durability-1';

const traits={
  weight:{label:'Weight',min:1450,max:1700,unit:'kg',help:'Total fitted mass'},
  brakes:{label:'Brakes',min:0,max:140,help:'Braking bite per unit weight on this course'},
  engine:{label:'Engine',min:0,max:135,help:'Available engine pull'},
  defense:{label:'Defense',min:0,max:155,help:'Protection against front impacts'},
  offense:{label:'Offense',min:0,max:240,help:'Weapon and ramming strength'},
  boost:{label:'Boost',min:0,max:150,help:'Thrust, burn time and recharge'},
  speed:{label:'Speed',min:0,max:275,unit:'km/h',help:'Top speed under boost'}
};
const factory=Object.fromEntries(Object.entries(carParts).map(([part,spec])=>[part,spec.kits?{id:null}:{upgraded:false}]));
const formatter=new Intl.NumberFormat(undefined,{maximumFractionDigits:0});

function mountTraits(panel){
  const course=panel.querySelector('#shop-course');
  const list=panel.querySelector('#shop-stat-list');
  const rows=Object.entries(traits).map(([key,spec])=>{
    const row=document.createElement('div');
    row.className='shop-trait';
    row.title=spec.help;
    const label=document.createElement('dt');
    label.id='trait-'+key;
    label.textContent=spec.label;
    const value=document.createElement('dd');
    value.className='shop-trait-value';
    value.setAttribute('aria-hidden','true');
    const meter=document.createElement('dd');
    meter.className='shop-trait-meter';
    meter.setAttribute('role','meter');
    meter.setAttribute('aria-labelledby',label.id);
    meter.setAttribute('aria-valuemin',spec.min);
    meter.setAttribute('aria-valuemax',spec.max);
    const fill=document.createElement('span');
    fill.className='shop-trait-fill';
    const reference=document.createElement('span');
    reference.className='shop-trait-reference';
    meter.append(fill,reference);
    row.append(label,value,meter);
    list.append(row);
    return {key,spec,value,meter};
  });

  return build=>{
    const {map}=readGameSettings();
    const current=garageTraits(build,map);
    const baseline=garageTraits(factory,map);
    course.textContent=sprintCourses[map];
    for(const {key,spec,value,meter} of rows){
      const fraction=n=>Math.max(0,Math.min(1,(n-spec.min)/(spec.max-spec.min)));
      const total=current[key];
      const text=formatter.format(total)+(spec.unit?' '+spec.unit:'');
      value.textContent=text;
      meter.setAttribute('aria-valuenow',Math.min(spec.max,Math.max(spec.min,total)));
      meter.setAttribute('aria-valuetext',spec.unit?text:text+' rating');
      meter.style.setProperty('--trait-level',fraction(total)*100+'%');
      meter.style.setProperty('--trait-reference',fraction(baseline[key])*100+'%');
    }
  };
}

export function mountShop(garage){
  const openShop=garage.querySelector('#open-shop');
  const closeShop=garage.querySelector('#close-shop');
  const menu=garage.querySelector('.garage-actions');
  const tools=garage.querySelector('#shop-tools');
  const presets=garage.querySelector('#car-presets');
  const stats=garage.querySelector('#shop-stats');
  const updateTraits=mountTraits(stats);
  const parts=garage.querySelector('#shop-parts');
  const options=garage.querySelector('#shop-options');
  const paintButton=garage.querySelector('#paint-car');
  const paints=garage.querySelector('#shop-paints');
  const testButton=garage.querySelector('#test-part');
  const build=readCarBuild();
  let scene,selected=null,open=false,paintOpen=false,rearView=true;
  let listed=null,choices=[];

  function choiceButton(label){
    const button=document.createElement('button');
    button.type='button';
    button.textContent=label;
    button.setAttribute('aria-pressed','false');
    return button;
  }

  function selectPart(key){
    if(selected!==key){
      const direction=carParts[key].view;
      if(direction){
        rearView=direction==='rear';
        scene?.setShop(open,rearView);
      }
    }
    selected=key;
    if(!carParts[key].paint) paintOpen=false;
    render();
  }

  const partButtons=Object.entries(carParts).map(([key,part])=>{
    const button=choiceButton(part.label);
    button.addEventListener('click',()=>selectPart(key));
    parts.append(button);
    return [key,button];
  });

  const swatches=[[null,'Factory'],...Object.entries(paintColors)].map(([color,label])=>{
    const button=choiceButton(color?'':label);
    if(color){
      button.style.setProperty('--paint-color',color);
      button.setAttribute('aria-label',label);
      button.title=label;
    }
    button.addEventListener('click',()=>{
      build[selected].paint=color;
      saveCarBuild(build);
      render();
    });
    paints.append(button);
    return [color,button];
  });

  function listChoices(key){
    listed=key;
    const part=carParts[key];
    const upgrades=part.kits?Object.entries(part.kits):[[true,{label:part.upgrade,detail:part.detail}]];
    const entries=[[part.kits?null:false,{label:part.stock}],...upgrades];
    choices=entries.map(([value,item])=>{
      const button=choiceButton(item.label);
      const detail=document.createElement('small');
      const selection=part.kits?{id:value}:{upgraded:value};
      detail.textContent=(item.detail?item.detail+' · ':'')+partHealthCapacity(key,selection)+' HP';
      button.append(detail);
      button.addEventListener('click',()=>{
        const choice=build[key];
        if(part.kits) choice.id=value;
        else choice.upgraded=value;
        saveCarBuild(build);
        render();
      });
      return [value,button];
    });
    options.replaceChildren(...choices.map(([,button])=>button));
  }

  function render(){
    const part=carParts[selected];
    const choice=build[selected];
    for(const [key,button] of partButtons) button.setAttribute('aria-pressed',String(selected===key));
    options.hidden=!part || paintOpen;
    testButton.hidden=!choice?.id || paintOpen;
    testButton.disabled=!scene || !scene.kitsAvailable;
    paints.hidden=!paintOpen;
    paintButton.setAttribute('aria-expanded',String(paintOpen));
    if(part){
      if(listed!==selected) listChoices(selected);
      for(const [value,button] of choices){
        button.disabled=Boolean(value && part.kits && !scene?.kitsAvailable);
        button.setAttribute('aria-pressed',String((part.kits?choice.id:choice.upgraded)===value));
      }
      for(const [color,button] of swatches) button.setAttribute('aria-pressed',String(choice.paint===color));
    }
    scene?.setBuild(build,{highlight:open,selected,painting:paintOpen});
    if(open) updateTraits(build);
  }

  function setOpen(next){
    open=next;
    selected=null;
    paintOpen=false;
    rearView=true;
    garage.dataset.view=open?'shop':'menu';
    menu.hidden=open;
    tools.hidden=!open;
    presets.hidden=!open;
    stats.hidden=!open;
    scene?.setShop(open,rearView);
    render();
    (open?closeShop:openShop).focus();
  }

  openShop.addEventListener('click',()=>setOpen(true));
  closeShop.addEventListener('click',()=>setOpen(false));
  garage.querySelector('#turn-car').addEventListener('click',()=>{
    rearView=!rearView;
    scene?.setShop(open,rearView);
  });
  paintButton.addEventListener('click',()=>{
    if(!paintOpen && !carParts[selected]?.paint) selectPart('hood');
    paintOpen=!paintOpen;
    render();
  });
  testButton.addEventListener('click',()=>scene?.previewPart(selected));
  window.addEventListener('storage',()=>{if(open) updateTraits(build);});
  garage.addEventListener('keydown',event=>{
    if(open && event.key==='Escape') setOpen(false);
  });

  return {
    connect(garageScene){
      scene=garageScene;
      scene.setShop(open,rearView);
      scene.onPartPick(selectPart);
      render();
    }
  };
}
