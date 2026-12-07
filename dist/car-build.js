export const carParts=Object.freeze({
  tires:{label:'Tires',stock:'Rally tires',stockHealth:126,kits:{
    dune:{health:151,label:'Dune Paddles',detail:'+14% sand grip',sandGrip:1.14,tireGrip:1.03,sandBrake:1.12,brake:.99,wheelMass:2.4},
    gravel:{health:141,label:'Gravel Grip',detail:'+8% grip',tireGrip:1.08,brake:1.09,wheelMass:1},
    slick:{health:109,label:'Salt Slicks',detail:'+15% on salt',saltGrip:1.15,tireGrip:.98,saltBrake:1.16,brake:.96,wheelMass:-1.5}
  }},
  engine:{label:'Engine',stock:'Factory intake',stockHealth:130,view:'front',kits:{
    blower:{health:112,label:'Roots Blower',detail:'+8% pull',power:1.08,top:0,mass:12},
    twin:{health:99,label:'Twin Turbo',detail:'+13% pull',power:1.13,top:1,mass:19},
    ram:{health:136,label:'Ram Intake',detail:'+18% pull',power:1.18,top:2,mass:28}
  }},
  boost:{label:'Boost',stock:'Factory boost',stockHealth:115,view:'rear',kits:{
    overdrive:{health:104,label:'Afterburner',detail:'Stronger thrust',force:1.68,drain:.49,refill:.13,top:67,mass:12},
    reserve:{health:138,label:'Longshot',detail:'Longer burn',force:1.41,drain:.25,refill:.11,top:60,mass:17},
    snap:{health:94,label:'Snap Jet',detail:'Quicker recharge',force:1.57,drain:.42,refill:.23,top:64,mass:14}
  }},
  front:{label:'Bumper',stock:'Factory bumper',stockHealth:112,view:'front',kits:{
    bull:{health:176,label:'Bull Bar',detail:'Light ramming guard',impact:1.14,protection:.16,reach:.24,mass:13},
    spike:{health:154,label:'Scrap Teeth',detail:'Hardest head-on hits',impact:1.31,protection:.09,reach:.43,mass:19},
    wedge:{health:204,label:'Plow Wedge',detail:'Wide, heavy ram',impact:1.22,protection:.24,reach:.29,mass:29}
  }},
  weapon:{label:'Weapon',stock:'Pulse field',stockHealth:103,view:'front',kits:{
    rivet:{health:124,label:'Rivet Cannon',detail:'4 × focused shots',color:0xffb654,range:39,cone:.982,impulse:.23,damage:.15,disable:1.05,charges:4,cooldown:1.15,mass:22},
    twinshot:{health:106,label:'Twin Pulse',detail:'6 × spread shots',color:0x64e9ff,range:30,cone:.947,impulse:.16,damage:.095,disable:.72,charges:6,cooldown:.69,mass:25},
    arc:{health:94,label:'Arc Driver',detail:'3 × long stuns',color:0xd19aff,range:35,cone:.967,impulse:.09,damage:.07,disable:2.25,charges:3,cooldown:1.80,mass:28}
  }},
  hood:{label:'Hood',stock:'Steel hood',stockHealth:106,view:'front',paint:true,upgrade:'Alloy hood',health:90,detail:'−10 kg',saving:10,finish:'#99928a'},
  roof:{label:'Roof',stock:'Steel roof',stockHealth:122,paint:true,upgrade:'Alloy roof',health:105,detail:'−9 kg',saving:9,finish:'#979fa8'},
  trunk:{label:'Rear trunk',stock:'Steel trunk',stockHealth:102,view:'rear',paint:true,upgrade:'Alloy trunk',health:86,detail:'−7 kg',saving:7,finish:'#969293'}
});

export const paintColors=Object.freeze({
  '#be4130':'Oxide red', '#2b8b87':'Petrol teal', '#dda12d':'Rally yellow',
  '#e5dbca':'Bone white', '#333b4a':'Graphite'
});

const storageKey='wreckline.car-build.v1';
export const factoryCar=Object.freeze({mass:1520,top:51,wheelMass:34});
export const factoryBoost=Object.freeze({force:1.48,drain:.37,refill:.13,top:62});
export const factoryPulse=Object.freeze({charges:3,cooldown:2.8,range:16,minSlow:.13,maxSlow:.40,disable:1.45});

export function readCarBuild(){
  let saved;
  try { saved=JSON.parse(localStorage.getItem(storageKey)); } catch { /* Use factory parts. */ }
  return Object.fromEntries(Object.entries(carParts).map(([part,spec])=>{
    const choice=saved?.[part];
    if(spec.kits){
      const previous=part==='tires' && choice?.upgraded===true ? 'gravel' : null;
      return [part,{id:Object.hasOwn(spec.kits,choice?.id)?choice.id:previous}];
    }
    return [part,{upgraded:choice?.upgraded===true,
      paint:Object.hasOwn(paintColors,choice?.paint)?choice.paint:null}];
  }));
}

export function saveCarBuild(build){
  try { localStorage.setItem(storageKey,JSON.stringify(build)); } catch { /* Keep this session's build. */ }
}

function installedKit(build,slot){
  return carParts[slot].kits[build[slot].id];
}

export function partHealthCapacity(slot,choice){
  const spec=carParts[slot];
  return (spec.kits ? spec.kits[choice?.id]?.health : choice?.upgraded ? spec.health : null)??spec.stockHealth;
}

export function carPerformance(build,map){
  const tires=installedKit(build,'tires');
  const engine=installedKit(build,'engine');
  const boost=installedKit(build,'boost');
  const front=installedKit(build,'front');
  const weapon=installedKit(build,'weapon');
  return {
    tireGrip:(map==='basin'?tires?.sandGrip:map==='salt'?tires?.saltGrip:null)??tires?.tireGrip??1,
    brakeBite:(map==='basin'?tires?.sandBrake:map==='salt'?tires?.saltBrake:null)??tires?.brake??1,
    wheelMass:factoryCar.wheelMass+(tires?.wheelMass??0),
    roofSaving:build.roof.upgraded?carParts.roof.saving:0,
    roofMass:weapon?.mass??0,
    panelSavings:{
      hood:(build.hood.upgraded?carParts.hood.saving:0)-(engine?.mass??0),
      rear:(build.trunk.upgraded?carParts.trunk.saving:0)-(boost?.mass??0),
      front:-(front?.mass??0)
    },
    engine,boost,front,weapon
  };
}

export function garageTraits(build,map){
  const setup=carPerformance(build,map);
  const boost=setup.boost??factoryBoost;
  const weapon=setup.weapon;
  const front=setup.front;
  const weight=factoryCar.mass+4*(setup.wheelMass-factoryCar.wheelMass)+setup.roofMass-setup.roofSaving-
    Object.values(setup.panelSavings).reduce((total,saving)=>total+saving,0);
  // Offense combines total charge capacity, damage, slowing and disruption.
  const pulseScore=factoryPulse.charges*((factoryPulse.minSlow+factoryPulse.maxSlow)*.19+factoryPulse.disable*.055);
  const weaponScore=weapon?weapon.charges*(weapon.damage+weapon.impulse*.38+weapon.disable*.055)/pulseScore:1;
  const boostScore=.54*(boost.force-1)/(factoryBoost.force-1)+.30*factoryBoost.drain/boost.drain+
    .16*boost.refill/factoryBoost.refill;
  return {
    weight:Math.round(weight),
    brakes:Math.round(100*setup.brakeBite*factoryCar.mass/weight),
    engine:Math.round(100*(setup.engine?.power??1)),
    defense:Math.round(100/(1-(front?.protection??0))),
    offense:Math.round(100*(weaponScore*.56+(front?.impact??1)*.44)),
    boost:Math.round(100*boostScore),
    speed:Math.round(3.6*(boost.top+(setup.engine?.top??0)))
  };
}
