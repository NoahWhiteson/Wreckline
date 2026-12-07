const competitors=['You','Razor','Slag','Knox'];
const dialLimit=240;
const dialSweep=270;
const svgNamespace='http://www.w3.org/2000/svg';

function text(node,value){
  const label=String(value);
  if(node.textContent!==label) node.textContent=label;
}

function createMessageCascade(display){
  let previous='';
  return message=>{
    if(message===previous) return;
    previous=message;
    display.hidden=!message;
    const line=document.createDocumentFragment();
    let index=0;
    for(const word of message.split(' ')){
      if(!word) continue;
      if(index) line.append(' ');
      const run=document.createElement('span');
      run.className='cascade-word';
      for(const character of word){
        const glyph=document.createElement('span');
        glyph.className='cascade-glyph';
        glyph.style.setProperty('--cascade-index',String(index++));
        glyph.textContent=character;
        run.append(glyph);
      }
      line.append(run);
    }
    display.replaceChildren(line);
  };
}

function createRollingValue(slot,reduceMotion,duration){
  function digit(value){
    const node=document.createElement('span');
    node.className='roll-value';
    node.textContent=value;
    return node;
  }

  let current=digit(slot.textContent),requested=current.textContent;
  let enter=null,exit=null;
  const timing={duration,easing:'cubic-bezier(.33, 0, .2, 1)',fill:'both'};
  slot.replaceChildren(current);

  function stop(){
    enter?.cancel();
    exit?.cancel();
    enter=exit=null;
  }

  function advance(){
    if(enter || current.textContent===requested) return;
    const next=digit(requested);
    if(reduceMotion.matches){
      current=next;
      slot.replaceChildren(current);
      return;
    }
    current.setAttribute('aria-hidden','true');
    slot.append(next);
    exit=current.animate([{transform:'translateY(0)'},{transform:'translateY(100%)'}],timing);
    const incoming=next.animate([{transform:'translateY(-100%)'},{transform:'translateY(0)'}],timing);
    enter=incoming;
    incoming.onfinish=()=>{
      if(enter!==incoming) return;
      current.remove();
      current=next;
      stop();
      advance();
    };
  }

  return (value,instant=false)=>{
    const label=String(value);
    if(!instant && requested===label) return;
    requested=label;
    if(instant || reduceMotion.matches){
      stop();
      current=digit(label);
      slot.replaceChildren(current);
    }else advance();
  };
}

function dialPoint(speed,radius){
  const angle=(45+speed/dialLimit*dialSweep)*Math.PI/180;
  return [120+radius*Math.cos(angle),120+radius*Math.sin(angle)];
}

function addDialElement(dial,type,attributes){
  const element=document.createElementNS(svgNamespace,type);
  for(const [name,value] of Object.entries(attributes)) element.setAttribute(name,value);
  dial.append(element);
  return element;
}

function buildSpeedDial(dial){
  const radius=90;
  const d=`M${dialPoint(0,radius).join(' ')} A${radius} ${radius} 0 1 1 ${dialPoint(dialLimit,radius).join(' ')}`;
  for(let speed=0;speed<=dialLimit;speed+=8){
    const major=speed%40===0;
    const [x1,y1]=dialPoint(speed,major?71:78);
    const [x2,y2]=dialPoint(speed,83);
    addDialElement(dial,'line',{class:major?'speed-tick major':'speed-tick',x1,y1,x2,y2});
    if(major){
      const [x,y]=dialPoint(speed,108);
      text(addDialElement(dial,'text',{class:'speed-number',x,y}),speed);
    }
  }
  return addDialElement(dial,'path',{class:'speed-arc',d,pathLength:100,'stroke-dasharray':'0 100'});
}

function ringUpdater(meter,max){
  const arc=meter.querySelector('.ring-arc');
  const isMeter=meter.getAttribute('role')==='meter';
  let visible=Number(arc.getAttribute('stroke-dashoffset')??0);
  let lastOffset=visible,lastValue=-1;
  return (value,dt)=>{
    const target=100*(1-Math.min(1,Math.max(0,value/max)));
    visible+=(target-visible)*(1-Math.exp(-dt*15));
    if(Math.abs(target-visible)<.08) visible=target;
    const offset=Math.round(visible*10)/10;
    if(offset!==lastOffset){
      arc.setAttribute('stroke-dashoffset',String(offset));
      lastOffset=offset;
    }
    if(isMeter && value!==lastValue){
      meter.setAttribute('aria-valuenow',String(value));
      lastValue=value;
    }
  };
}

function buildPartMeter(part){
  const row=document.createElement('div');
  row.className='part-meter';
  row.setAttribute('role','meter');
  row.setAttribute('aria-label',part.label);
  row.title=part.label;
  row.setAttribute('aria-valuemin','0');
  row.setAttribute('aria-valuemax',String(part.max));
  const name=document.createElement('span');
  name.className='part-meter-name';
  name.textContent=part.label;
  const hp=document.createElement('span');
  hp.className='part-meter-hp';
  const track=document.createElement('span');
  track.className='part-meter-track';
  track.append(document.createElement('span'));
  row.append(name,hp,track);
  return {row,update(){
    hp.textContent=part.status??(Math.ceil(part.hp)+' / '+part.max);
    row.setAttribute('aria-valuenow',String(Math.ceil(part.hp)));
    if(part.status) row.setAttribute('aria-valuetext',part.status);
    row.style.setProperty('--part-health',part.hp/part.max*100+'%');
    row.dataset.condition=part.hp===0?'lost':part.hp<part.max*.34?'critical':part.hp<part.max*.67?'worn':'good';
  }};
}

function mountPartHealth(list,recent,details){
  const meters=new Map();
  let current=null,preview=null,expires=0;
  return {
    reset(parts){
      meters.clear();
      details.open=false;
      const rows=parts.map(part=>{
        const meter=buildPartMeter(part);
        meter.update();
        const entry=document.createElement('li');
        entry.append(meter.row);
        meters.set(part,meter);
        return entry;
      });
      list.replaceChildren(...rows);
      current=null;
      recent.hidden=true;
      recent.replaceChildren();
    },
    damage(part,highlight){
      meters.get(part)?.update();
      if(highlight){
        if(current!==part){
          current=part;
          preview=buildPartMeter(part);
          recent.replaceChildren(preview.row);
        }
        recent.hidden=false;
        expires=performance.now()+4400;
      }
      if(current===part) preview.update();
    },
    refresh(now){
      if(!recent.hidden && now>=expires) recent.hidden=true;
    }
  };
}

export function createRaceHud(endless) {
  const get=id=>document.getElementById(id);
  const board=get('leaderboard');
  const parts=mountPartHealth(get('part-meters'),get('recent-part'),get('parts-health'));
  const rows=competitors.map((name,index)=>{
    const row=document.createElement('li');
    row.className='leader';
    row.innerHTML='<span class="driver-flag" aria-hidden="true"></span><strong></strong><span class="driver-number"></span>';
    row.children[1].textContent=name;
    if(index===0) row.setAttribute('aria-current','true');
    return row;
  });
  board.closest('.race-hud').hidden=endless;
  get('sprint-lap').hidden=endless;
  get('endless-distance').hidden=!endless;

  const speed=get('speed');
  const speedArc=buildSpeedDial(get('speed-dial'));
  const positionTotal=get('position-total'),distance=get('distance');
  const boost=get('boost'),boostValue=get('boost-value');
  const boostFlow=get('boost-flow-spin');
  const reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
  const setPosition=createRollingValue(get('position'),reduceMotion,350);
  const setLap=createRollingValue(get('current-lap'),reduceMotion,390);
  const setHealth=ringUpdater(get('health-meter'),100);
  const setEngine=ringUpdater(get('engine-meter'),6550);
  const setBoost=ringUpdater(boost,100);
  const toolButtons={pulse:get('pulse'),smoke:get('smoke'),guard:get('guard'),gun:get('gun')};
  const equipment=Object.entries(toolButtons).filter(([key])=>key!=='gun').map(([key,button])=>({
    key,button,value:button.querySelector('strong'),status:button.querySelector('small')
  }));
  const gunName=get('gun-name'),gunTimer=get('gun-timer');
  const banner=get('race-message'),bannerLive=get('race-message-live');
  const countdown=get('race-countdown');
  const setCountdown=createRollingValue(countdown,reduceMotion,440);
  const showText=createMessageCascade(get('race-message-copy'));
  const showNotice=createMessageCascade(get('loadout-status'));
  const noticeLive=get('loadout-status-live');
  const leaderboardMoves=new WeakMap();
  let lastOrder='',orderRefresh=0,noticeTime=0,lastSpeed=-1,lastMessage='';

  function showMessage(message){
    if(message===lastMessage) return;
    lastMessage=message;
    text(bannerLive,message);
    const large=/^(GO|[1-3])$/.test(message);
    banner.hidden=!message;
    banner.classList.toggle('large',large);
    showText(large?'':message);
    if(large){
      countdown.hidden=false;
      setCountdown(message);
    }else if(!countdown.hidden){
      countdown.hidden=true;
      setCountdown('',true);
    }
  }

  function announce(message){
    showNotice(message);
    text(noticeLive,message);
    noticeTime=message?performance.now()+1800:0;
  }

  function standings(order,rank,now){
    if(endless || now<orderRefresh) return;
    orderRefresh=now+90;
    setPosition(rank || '–');
    text(positionTotal,`/ ${order.length}`);
    const signature=order.map(driver=>driver.index).join(',');
    if(signature===lastOrder) return;
    lastOrder=signature;
    // Sample the visible positions so another pass can interrupt a slide without jumping.
    const before=new Map();
    if(!reduceMotion.matches){
      for(const row of board.children) before.set(row,row.getBoundingClientRect());
    }
    for(const row of board.children) leaderboardMoves.get(row)?.cancel();
    const nextRows=order.map(driver=>{
      const row=rows[driver.index];
      const color=(driver.color??0x20818e).toString(16).padStart(6,'0');
      row.style.setProperty('--driver-color','#'+color);
      text(row.lastElementChild,driver.number??27);
      return row;
    });
    board.replaceChildren(...nextRows);
    if(!before.size) return;
    const moves=[];
    for(const row of nextRows){
      const previous=before.get(row);
      if(!previous) continue;
      const current=row.getBoundingClientRect();
      const x=previous.left-current.left,y=previous.top-current.top;
      if(Math.hypot(x,y)>.5) moves.push({row,x,y});
    }
    for(const {row,x,y} of moves){
      const lift=y>0.5;
      const zIndex=lift?1:0;
      leaderboardMoves.set(row,row.animate([
        {transform:`translate(${x}px, ${y}px)`,zIndex},
        {transform:`translate(${lift?7:-4}px, ${y*.42}px)`,zIndex,offset:.55},
        {transform:'translate(0, 0)',zIndex}
      ],{duration:290,easing:'cubic-bezier(.22, .7, .3, 1)'}));
    }
  }

  function updateGun(state){
    const button=toolButtons.gun;
    const gun=state.gun;
    button.hidden=!gun;
    if(!gun) return;
    const status=gun.failed?'Lost':gun.active>0?'Firing':gun.reload>0?'Reloading':'Ready';
    const time=gun.failed?0:gun.active>0?gun.active:gun.reload;
    const ratio=gun.failed?0:gun.active>0?gun.active/gun.duration:gun.reload>0?1-gun.reload/gun.reloadTime:1;
    text(gunName,gun.label);
    text(gunTimer,time>0?status+' '+Math.ceil(time)+'s':status);
    const disabled=!state.available || status!=='Ready';
    const level=Math.round(ratio*100)+'%';
    if(button.disabled!==disabled) button.disabled=disabled;
    if(button.dataset.status!==status) button.dataset.status=status;
    if(button.style.getPropertyValue('--gun-level')!==level) button.style.setProperty('--gun-level',level);
  }

  function updateEquipment(state,dt){
    const fuel=Math.round(state.fuel*100);
    setBoost(state.fuel*100,dt);
    text(boostValue,`${fuel}% boost`);
    if(boost.disabled===state.boostAvailable) boost.disabled=!state.boostAvailable;
    const active=String(state.boosting);
    if(boost.dataset.active!==active){
      const wasActive=boost.dataset.active==='true';
      boost.dataset.active=active;
      if(state.boosting){
        if(!reduceMotion.matches) boostFlow.beginElement?.();
      } else if(wasActive){
        boostFlow.endElement?.();
      }
    }
    for(const {key,button,value,status} of equipment){
      const item=state.tool[key];
      const cooling=item.delay>0 && item.left>0;
      const protectedNow=key==='guard' && state.guard>0;
      const disabled=!state.available || item.failed || !item.left || cooling;
      if(button.disabled!==disabled) button.disabled=disabled;
      text(value,item.left);
      text(status,item.failed?'Disabled':protectedNow?Math.ceil(state.guard)+'s active':!item.left?'Empty':cooling?Math.ceil(item.delay)+'s cooldown':'Ready');
    }
  }

  return {
    toolButtons,parts,driverName:index=>competitors[index],
    announce,
    showMessage,
    update(data){
      if(data.speed!==lastSpeed){
        lastSpeed=data.speed;
        speed.value=String(data.speed);
        const progress=Math.min(data.speed/dialLimit,1)*100;
        speedArc.setAttribute('stroke-dasharray',`${progress} 100`);
      }
      setHealth(data.condition,data.dt);
      setEngine(data.engineRpm,data.dt);
      if(endless) text(distance,data.distance);
      else setLap(data.lap);
      standings(data.order,data.rank,data.now);
      updateEquipment(data.loadout,data.dt);
      updateGun(data.loadout);
      parts.refresh(data.now);
      if(noticeTime && data.now>=noticeTime) announce('');
    }
  };
}
