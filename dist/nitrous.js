const streakCount=64;
const colors=['#91e7ff','#49b7fb','#b7c4ff','#e1faff'];

export function createNitrousEffect(canvas){
  const context=canvas.getContext('2d');
  const streaks=Array.from({length:streakCount},(_,i)=>{
    const angle=(i+.42*Math.sin(i*1.79))*Math.PI*2/streakCount;
    return {
      x:Math.cos(angle),y:Math.sin(angle),
      phase:(i*.61803398875)%1,
      speed:1.9+(i%7)*.20,
      length:.060+(i%6)*.017,
      width:.55+(i%5)*.28,
      color:colors[i%colors.length]
    };
  });
  let width=1,height=1,amount=0,time=0,hasStreaks=false;

  function resize(w,h){
    const ratio=Math.min(1,960/Math.max(w,h,1));
    width=Math.max(1,Math.round(w*ratio));
    height=Math.max(1,Math.round(h*ratio));
    canvas.width=width;
    canvas.height=height;
    hasStreaks=false;
  }

  function draw(dt,boosting,reducedMotion){
    const target=boosting?(reducedMotion?.64:1):0;
    if(!target && !amount) return;

    amount+=(target-amount)*(1-Math.exp(-dt*(boosting?19:9)));
    if(amount<.008) amount=0;
    canvas.style.opacity=String(amount);

    if(!context) return;
    if(hasStreaks) context.clearRect(0,0,width,height);
    hasStreaks=false;
    if(!amount || reducedMotion) return;

    time+=dt;
    const centerX=width*.5,centerY=height*.48;
    context.lineCap='round';
    for(const streak of streaks){
      const progress=(streak.phase+time*streak.speed)%1;
      const head=.65+progress*.47;
      const tail=head-streak.length*(.55+progress);
      const edge=Math.min(centerX/Math.abs(streak.x),(streak.y<0?centerY:height-centerY)/Math.abs(streak.y));
      const flare=Math.min(1,progress*7,(1-progress)*5);
      context.globalAlpha=flare*(.29+progress*.51);
      context.strokeStyle=streak.color;
      context.lineWidth=streak.width;
      context.beginPath();
      context.moveTo(centerX+streak.x*edge*tail,centerY+streak.y*edge*tail);
      context.lineTo(centerX+streak.x*edge*head,centerY+streak.y*edge*head);
      context.stroke();
    }
    hasStreaks=true;
  }

  return {resize,draw};
}
