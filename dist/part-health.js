import {carParts,partHealthCapacity} from './car-build.js?v=durability-1';

export function condition(label,max){
  return {label,max,hp:max};
}

export function vehicleConditions(build){
  const pick=(slot,label)=>condition(label??carParts[slot].kits?.[build?.[slot]?.id]?.label??
    (build?.[slot]?.upgraded?carParts[slot].upgrade:carParts[slot].stock),partHealthCapacity(slot,build?.[slot]));
  return {
    front:pick('front'),hood:pick('hood'),roof:pick('roof'),rear:pick('trunk'),
    left:condition('Left door',98),right:condition('Right door',98),
    wheel0:pick('tires','Front left tire'),wheel1:pick('tires','Front right tire'),
    wheel2:pick('tires','Rear left tire'),wheel3:pick('tires','Rear right tire'),
    engine:pick('engine'),boost:pick('boost'),weapon:pick('weapon'),
    smoke:condition('Smoke system',84),guard:condition('Guard system',96)
  };
}

export function reduceCondition(part,damage){
  if(part.hp<=0 || damage<=0) return false;
  part.hp=Math.max(0,part.hp-damage);
  return part.hp===0;
}

export function contactDamage(strength,ground){
  return (ground?112:137)*strength**1.19;
}

export function frontCrashStrength(strength,part,wear,protection){
  const absorption=Math.min(1,part.hp/Math.max(1,wear));
  return strength*(1-absorption*(.36+protection*.85));
}
