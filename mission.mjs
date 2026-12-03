export function runMission({card,work,id,answers,el,button,rpc,save,route,showError,counter}){
 if(!document.querySelector('#mission-style')){const link=document.createElement('link');link.id='mission-style';link.rel='stylesheet';link.href=new URL('./mission.css',import.meta.url);document.head.append(link);}
 const lines=work.rule.split('\n');
 const keys=lines[0].split(' · ')[1].split(',');
 const groups=lines[1]?.startsWith('Ойын топтары · ')?lines[1].split(' · ')[1].split(','):keys.map((_,i)=>String(i));
 const kinds=['sort','wire','span','catchword','magnet','room'];
 const titles=['Сөздерді сұрыпта','Сымды жалға','Сөйлем көпірі','Сөз аулаушы','Сөз құрастыр','Құпия бөлме'];
 const questions=[...work.questions].sort((a,b)=>Number(a.id)-Number(b.id));
 const board=el('section','','mission');card.replaceChildren(board);
 const bar=el('header'),title=el('strong'),stage=el('b'),scene=el('div','','playfield'),prompt=el('h2'),zone=el('div','','playzone'),status=el('p','','mission-status');
 const clock=el('span');const full=button('⛶ Толық экран',async()=>{if(!document.fullscreenElement)await board.requestFullscreen();else await document.exitFullscreen();},true);
 bar.append(title,stage,clock,full,button('Шығу',route,true));scene.append(prompt,zone,status);board.append(bar,scene);
 status.setAttribute('role','status');let disposed=false,busy=false,tick=()=>{},frame=0,current,kind;
 const interval=setInterval(()=>{const t=Math.max(0,Math.ceil((Date.parse(work.closes)-Date.now())/1000));clock.textContent=Math.floor(t/60)+':'+String(t%60).padStart(2,'0');},250);
 function loop(t){if(disposed)return;tick(t);frame=requestAnimationFrame(loop)}frame=requestAnimationFrame(loop);
 const cleanup=()=>{disposed=true;cancelAnimationFrame(frame);clearInterval(interval);};
 const control=(label,fn,cls)=>{const b=el('button',label,cls);b.type='button';b.onclick=fn;return b;};
 function draggable(node,onDrop){
   node.onpointerdown=e=>{if(busy)return;const x=e.clientX,y=e.clientY;node.setPointerCapture(e.pointerId);node.style.zIndex=8;
    const cable=kind==='wire'?el('div'):null;if(cable){Object.assign(cable.style,{position:'fixed',left:x+'px',top:y+'px',height:'6px',background:'#ceff46',boxShadow:'0 0 12px #b3ff24',transformOrigin:'0 50%',zIndex:7,pointerEvents:'none'});board.append(cable);}
    node.onpointermove=m=>{if(cable){cable.style.width=Math.hypot(m.clientX-x,m.clientY-y)+'px';cable.style.transform='rotate('+Math.atan2(m.clientY-y,m.clientX-x)+'rad)';}node.style.transform='translate('+(m.clientX-x)+'px,'+(m.clientY-y)+'px)';};
    const stop=m=>{cable?.remove();node.style.pointerEvents='none';const target=document.elementFromPoint(m.clientX,m.clientY)?.closest('[data-target]');node.style.pointerEvents='';node.style.transform='';node.style.zIndex='';node.onpointermove=null;node.onpointerup=null;node.onpointercancel=null;if(m.type!=='pointercancel'&&target&&zone.contains(target))onDrop(target);};
    node.onpointerup=stop;node.onpointercancel=stop;
   };
 }
 async function attempt(value,question=current){
   if(busy||disposed)return;busy=true;
   try{
    const ok=await rpc('game_move',{p_id:id,p_question:String(question.id),p_move:value});
    if(disposed)return;
    if(!ok){draw();status.textContent='Қате қорапқа түсті. Карточка орнына қайтты, тағы байқап көр.';scene.animate([{transform:'translateX(-4px)'},{transform:'translateX(4px)'},{transform:'none'}],200);return;}
    answers[question.id]=value;
    try{await save(false);}catch(error){delete answers[question.id];throw error;}
    if(disposed)return;tick=()=>{};
    const next=questions.findIndex(q=>!answers[q.id]);
    if(kind==='sort'&&next>=0&&groups[next]===groups[questions.indexOf(question)]){draw();status.textContent='Дұрыс! Келесі сөзді қорапқа сал.';return;}
    zone.replaceChildren(el('div','✦','gate-open'));status.textContent='Дұрыс! Қақпа ашылды.';
    zone.append(control('Келесі кезеңге өту →',draw,'gate-next'));
   }catch(e){showError(e);status.textContent=e.message||'Байланысты тексеріңіз.';}finally{busy=false;}
 }
 function draw(){
   tick=()=>{};zone.replaceChildren();status.textContent='';const i=questions.findIndex(q=>!answers[q.id]);
   if(i<0){title.textContent='Мәре';stage.textContent=questions.length+' / '+questions.length;prompt.textContent='Барлық деңгейді өттің!';zone.append(button('Жұмысты тапсыру',async()=>{await save(true);await route();}));return;}
   current=questions[i];kind=keys[Number(current.id)-1];const n=kinds.indexOf(kind),choices=current.choices||[];
   title.textContent=titles[n];stage.textContent=(i+1)+' / '+questions.length;board.dataset.scene=n;
   const [clue,pieces]=current.prompt.split('\n◇ ');prompt.textContent=clue;
   if(kind==='sort'){
    const box=el('div','','sort-rack');
    const same=questions.map((q,j)=>({q,j})).filter(({q,j})=>groups[j]===groups[i]&&!answers[q.id]);
    const categories=[...new Set(same.flatMap(({q})=>q.choices||[]))];
    prompt.textContent='Сөздерді тиісті қораптарға орналастыр';
    status.textContent='Сөзді басып, қорапқа апар. Қате болса сөзің орнына қайтады.';
    const containers=el('div','','destinations sort-destinations');
    for(const category of categories){const target=control('📦 '+category,()=>{},'target target-sort');target.dataset.target=category;containers.append(target);}
    for(const {q} of same){
      const chip=control(q.prompt.split('\n◇ ')[0],()=>{chip.classList.toggle('selected');status.textContent='Енді тиісті қорапты бас.';},'drag-token sort-token');
      draggable(chip,t=>attempt(t.dataset.target,q));box.append(chip);
    }
    containers.querySelectorAll('[data-target]').forEach(target=>target.onclick=()=>{
      const selected=box.querySelector('.selected');if(!selected){status.textContent='Алдымен бір сөзді таңда.';return;}
      const q=same[[...box.children].indexOf(selected)]?.q;if(q)attempt(target.dataset.target,q);
    });
    zone.append(box,containers);return;
   }
   if(kind==='span'||kind==='magnet'){
    const parts=JSON.parse(pieces||'[]'),chosen=[],rack=el('div','','tile-rack'),slots=el('div','','tile-slots');slots.dataset.target='slot';
    status.textContent=kind==='span'?'Сөздерді ретімен көпірге орналастыр.':'Бөлшектерді машинаға ретімен сал.';
    const update=()=>{slots.textContent=chosen.map(j=>parts[j]).join(kind==='span'?' ':' + ')||'↓ Осында орналастыр';};
    parts.forEach((part,j)=>{const add=()=>{if(busy||chosen.includes(j))return;chosen.push(j);b.disabled=true;update();};const b=control(part,add,'piece');draggable(b,t=>{if(t===slots)add()});rack.append(b);});
    update();zone.append(rack,slots,control('↶ Қайтару',()=>{if(busy||!chosen.length)return;rack.children[chosen.pop()].disabled=false;update()},'piece'),control('Іске қосу',()=>{if(chosen.length===parts.length)attempt(chosen.map(j=>parts[j]).join(kind==='span'?' ':'+'));else status.textContent='Барлық бөлшекті орналастыр.';},'piece'));return;
   }
   if(kind==='catchword'){
    const sky=el('div','','fall-sky'),basket=el('div','🧺','basket');zone.append(sky);sky.append(basket);let lane=0,fall=0,last=0;
    const words=[...choices].sort(()=>Math.random()-.5);
    words.forEach((w,j)=>{const chip=el('span',w,'fall-word');chip.style.left=((j+.5)/words.length*100)+'%';sky.append(chip);});
    function steer(l){lane=Math.max(0,Math.min(words.length-1,l));basket.style.left=((lane+.5)/words.length*100)+'%';}
    sky.onpointerdown=e=>steer(Math.floor((e.clientX-sky.getBoundingClientRect().left)/sky.clientWidth*words.length));
    zone.append(control('←',()=>steer(lane-1),'piece'),control('→',()=>steer(lane+1),'piece'));steer(0);status.textContent='Себетті қажетті сөздің астына жылжыт.';
    tick=t=>{if(busy){last=t;return;}fall+=last?Math.min(t-last,60)/6500:0;last=t;for(const chip of sky.querySelectorAll('.fall-word'))chip.style.top=(fall*77)+'%';if(fall>=1){fall=0;attempt(words[lane]);}};return;
   }
   const dock=el('div','','destinations');let armed=false;
   const label=kind==='sort'?'📦 '+clue:kind==='wire'?'🔌 Сымның ұшы':'🗝 Кілт';
   const token=control(label,()=>{armed=true;status.textContent='Енді орнын таңда.';},'drag-token');
   draggable(token,t=>attempt(t.dataset.target));
   if(kind==='room'){token.hidden=true;zone.append(control('🔎 Сандықты аш',e=>{e.currentTarget.hidden=true;token.hidden=false;status.textContent='Кілтті тиісті есікке апар.';},'treasure'));}
   zone.append(token,dock);
   for(const choice of choices){const target=control((kind==='sort'?'📥 ':kind==='wire'?'◉ ':'🚪 ')+choice,()=>{if(armed)attempt(choice);else status.textContent='Алдымен '+(kind==='room'?'кілтті':kind==='wire'?'сымды':'карточканы')+' ұста.';},'target target-'+kind);target.dataset.target=choice;dock.append(target);}
   status.textContent=kind==='wire'?'Сымның ұшын сәйкес ұяшыққа жалға.':kind==='room'?'Сандықты зерттеп, кілтпен дұрыс есікті аш.':'Карточканы тиісті қорапқа сүйреп сал.';
 }
 draw();return cleanup;
}