const competitors=['You','Razor','Slag','Knox'];
const MAX_DIAL_SPEED=200;
const splitLabel=time=>{
  const centiseconds=Math.round(time*100);
  const two=n=>String(n).padStart(2,'0');
  return two(Math.floor(centiseconds/6000))+':'+two(Math.floor(centiseconds/100)%60)+'.'+two(centiseconds%100);
};
const text=(node,value)=>{
  const label=String(value);
  if(node.textContent!==label) node.textContent=label;
};

export function createRaceHud(endless) {
  const get=id=>document.getElementById(id);
  const board=get('leaderboard');
  const rows=competitors.map((name,index)=>{
    const row=document.createElement('li');
    row.className=index===0?'leader is-you':'leader';
    row.innerHTML=`<span class="leader-place"></span><strong>${name}</strong><span class="leader-gap"></span>`;
    return {row,rank:row.firstElementChild,gap:row.lastElementChild};
  });
  board.hidden=endless;
  const speed=get('speed'),gear=get('gear'),needle=get('dial-needle');
  const rpm=get('rpm'),damage=get('damage'),damageMeter=get('damage-meter');
  const conditionPips=[...damageMeter.querySelectorAll('b')];
  const sector=get('sector'),sectorTotal=get('sector-total');
  if(endless){
    get('sector-label').textContent='Run';
    sectorTotal.hidden=true;
  }
  const position=get('position'),distance=get('distance'),raceBar=get('race-bar');
  const belt=get('boost-pips'),boost=get('boost'),boostLabel=get('boost-charge');
  const pips=[...belt.querySelectorAll('b')];
  const toolButtons={pulse:get('pulse'),smoke:get('smoke'),guard:get('guard')};
  const equipment=Object.fromEntries(Object.entries(toolButtons).map(([key,button])=>[key,{
    button,value:button.querySelector('strong'),status:button.querySelector('small')
  }]));
  const notice=get('loadout-status');
  let lastOrder='',orderRefresh=0,noticeTime=0;
  let lastFuel=-1;
  let lastSpeed=-1;
  let lastRpm=-1,lastHealth=-1,furthestProgress=0;

  function announce(message) {
    text(notice,message);
    notice.hidden=!message;
    noticeTime=message?performance.now()+1800:0;
  }

  function standings(order,now,phase) {
    if(endless || now<orderRefresh) return;
    orderRefresh=now+90;
    const signature=order.map(driver=>driver.index).join(',');
    if(signature!==lastOrder) {
      order.forEach(driver=>board.append(rows[driver.index].row));
      lastOrder=signature;
    }
    const sharedSplit=Math.min(...order.map(driver=>driver.splits.length))-1;
    for(const [index,driver] of order.entries()){
      const row=rows[driver.index];
      text(row.rank,index+1);
      const elapsed=driver.finishTime ?? driver.splits[sharedSplit];
      text(row.gap,phase==='racing' && elapsed!==undefined?splitLabel(elapsed):'—');
    }
  }

  function fillSegments(segments,percent){
    segments.forEach((segment,index)=>{
      const fill=Math.min(1,Math.max(0,percent/100*segments.length-index));
      segment.style.transform='scaleX('+fill+')';
    });
  }

  function loadout(state) {
    const fuel=Math.round(state.fuel*100);
    if(fuel!==lastFuel){
      lastFuel=fuel;
      text(boostLabel,fuel+'%');
      belt.setAttribute('aria-valuenow',String(fuel));
      fillSegments(pips,fuel);
    }
    boost.dataset.active=String(state.boosting);
    boost.disabled=!state.available;
    for(const [key,{button,value,status}] of Object.entries(equipment)){
      const item=state.tool[key];
      const cooling=item.delay>0 && item.left>0;
      const cooldown=Math.ceil(item.delay);
      button.disabled=!state.available || !item.left || cooling;
      const protectedNow=key==='guard' && state.guard>0;
      button.dataset.state=protectedNow?'active':!item.left?'empty':cooling?'cooling':'ready';
      button.dataset.selected=String(state.selected===key);
      text(value,item.left);
      text(status,protectedNow?Math.ceil(state.guard)+'s':!item.left ? 'Empty' : cooling ? cooldown+'s' : 'Ready');
    }
  }

  return {
    toolButtons,
    announce,
    update(data) {
      if(data.speed!==lastSpeed){
        lastSpeed=data.speed;
        speed.value=String(data.speed).padStart(3,'0');
        const reading=Math.min(data.speed/MAX_DIAL_SPEED,1);
        needle.style.setProperty('--angle',(-132+264*reading)+'deg');
      }
      text(gear,data.gear);
      const revs=Math.round(data.rpm*100);
      if(revs!==lastRpm){
        lastRpm=revs;
        rpm.style.transform='scaleX('+revs/100+')';
      }
      if(data.condition!==lastHealth){
        lastHealth=data.condition;
        text(damage,data.condition+'%');
        damageMeter.setAttribute('aria-valuenow',String(data.condition));
        damageMeter.dataset.severity=data.condition<34?'critical':data.condition<62?'warn':'normal';
        fillSegments(conditionPips,data.condition);
      }
      text(position,endless?'Endless':data.phase==='ready'?'– / 4':data.rank+' / 4');
      text(distance,data.distance);
      if(!endless){
        furthestProgress=data.phase==='ready'?0:Math.max(furthestProgress,data.progress);
        text(sector,Math.min(3,1+Math.floor(furthestProgress*3)));
        raceBar.style.transform='scaleX('+data.progress+')';
      } else text(sector,'Endless');
      standings(data.order,data.now,data.phase);
      loadout(data.loadout);
      if(noticeTime && data.now>=noticeTime) announce('');
    }
  };
}
