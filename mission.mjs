const games = {
  sort: ['Сөздерді сұрыпта', 'const levels =', 0],
  wire: ['Сымды жалға', 'const rounds =', 0],
  span: ['Сөйлем көпірі', 'const levels=', 0],
  catchword: ['Сөз аулаушы', 'const rounds=', 0],
  magnet: ['Сөз құрастыр', 'const stages=', 0],
  room: ['Құпия бөлме', 'const rooms=', 0],
};
function replace(source, before, after) {
  if (!source.includes(before)) throw new Error('Ойын нұсқасын жүктеу мүмкін болмады.');
  return source.replace(before, () => after);
}
function gameSource(key, source, data) {
  const marker = games[key][1];
  const start = source.indexOf(marker);
  const end = source.indexOf('];', start);
  if (start < 0 || end < start) throw new Error('Ойын деректері табылмады.');
  const payload = JSON.stringify(data).replaceAll('<', '\\u003c');
  source = source.slice(0,start) + marker + payload + source.slice(end+1);
  source = source.replace('./art/'+key+'.jpg',new URL('./games/art/'+key+'.jpg',import.meta.url).href);
  if(key==='sort'){
    source=replace(source,'amounts = [0,0];','amounts = Array(levels[level].boxes.length).fill(0);');
    source=replace(source,'const correct = index === card.category;', 'let correct=false;\n if(box){try{correct=await komektapTry(card.why,levels[level].boxes[index]);}catch(e){ghost.remove();card.button.classList.remove("moving");busy=false;say(e.message,"wrong");return;}}');
    source=replace(source,'say("Қайта байқап көр. " + card.why,"wrong");','say("Бұл сөз басқа санатқа жатады.","wrong");');
    source=replace(source,'say("Дұрыс! " + card.why,"right");','say("Дұрыс!","right");');
  }else if(key==='wire'){
    source=replace(source,'right=data.pairs.map(([,word],i)=>terminal(word,i,false));','right=data.options.map((word,i)=>terminal(word,i,false));');
    source=replace(source,'[2,0,3,1].map((_,j)=>right[([2,0,3,1][j]+round)%4])','right');
    source=replace(source,'function connect(i,j,point){\n if(links.has(i)||links.has(j))return;\n if(i!==j){','let checkingMove=false;\n async function connect(i,j,point){\n if(checkingMove||links.has(i))return;\n checkingMove=true;let correct;\n try{correct=await komektapTry(rounds[round].pairs[i][2],rounds[round].options[j]);}catch(e){status(e.message,"bad");return;}finally{checkingMove=false;}\n if(!correct){');
    source=replace(source,'rounds[round].pairs[j][1]','rounds[round].options[j]');
    source=replace(source,'links.set(i,true)','links.set(i,j)');
    source=replace(source,'right[i]),colors[i],true','right[links.get(i)]),colors[i],true');
    source=replace(source,'[left[i],right[i]]','[left[i],right[j]]');
    source=replace(source,'rounds[round].pairs[i].join("» ↔ «")','[rounds[round].pairs[i][0],rounds[round].options[j]].join("» ↔ «")');
    source=source.replace('suppressClick||links.has(i))return;if(selected','suppressClick||[...links.values()].includes(i))return;if(selected').replace('!links.has(Number(b.dataset.pair))','![...links.values()].includes(Number(b.dataset.pair))').replace('checkingMove||links.has(i)','checkingMove||links.has(i)||[...links.values()].includes(j)');
  }else if(key==='span'){
    source=replace(source,'$("check").onclick=()=>{\n if(waiting||board.includes(null))return;\n const first=board.findIndex((id,index)=>id!==index);\n waiting=true;','$("check").onclick=async()=>{\n if(waiting||board.includes(null))return;\n waiting=true;let first;\n try{first=await komektapTry(levels[level].id,board.map(i=>levels[level].words[i]).join(" "))?-1:0;}catch(e){waiting=false;say(e.message,"bad");return;}');
    source=replace(source,'levels[level].words.join(" ");','board.map(i=>levels[level].words[i]).join(" ");');
    source=replace(source,'$("stage").textContent=(level+1)+" / "+levels.length+" КЕЗЕҢ · "+data.title;','$("stage").textContent=(level+1)+" / "+levels.length+" КЕЗЕҢ · "+data.title;\n $("goal").textContent=data.prompt;');
  }else if(key==='magnet'){
    source=replace(source,'$("check").onclick=()=>{','$("check").onclick=async()=>{');
    source=replace(source,'if(!parts.every((part,i)=>part===item.parts[i])){','let matches;try{matches=await komektapTry(item.id,parts.join("+"));}catch(e){locked=false;paint();say(e.message,"bad");return;}\n if(!matches){');
    source=replace(source,'say("Дұрыс! "+answer,"good");','say("Дұрыс! "+attempted,"good");');
  }else if(key==='catchword'){
    source=replace(source,'function finishFall(now){','async function finishFall(now){');
    source=replace(source,'for(let i=0;i<3;i++){','for(let i=0;i<Math.max(...rounds.flatMap(r=>r.items.map(q=>q[1].length)));i++){');
    source=replace(source,'Math.min(2,next)','Math.min(tiles.length-1,next)');
    source=replace(source,'(lane+.5)*100/3','(lane+.5)*100/tiles.length');
    source=replace(source,'((i+.5)*100/3-14)+"%"','(i+.08)*100/item[1].length+"%";chip.style.width=84/item[1].length+"%"');
    source=replace(source,'const round=rounds[level],item=round.items[question];','const round=rounds[level],item=round.items[question];$("lanes").style.gridTemplateColumns="repeat("+item[1].length+",1fr)";[...$("lanes").children].forEach((b,i)=>b.hidden=i>=item[1].length);');
    source=replace(source,'if(caught!==item[2]){','phase="checking";let valid;try{valid=await komektapTry(item[3],caught);}catch(e){say(e.message,"bad");phase="feedback";readyAt=performance.now()+900;return;}phase="feedback";readyAt=performance.now()+840;\n if(!valid){');
  }else{
    source=replace(source,'$("check").onclick=()=>{','$("check").onclick=async()=>{');
    source=replace(source,'if(selected!==answer){','let valid;try{valid=await komektapTry(current()[4],options[selected]);}catch(e){locked=false;$("check").disabled=false;$("left").disabled=false;$("right").disabled=false;say(e.message,"bad");return;}\n if(!valid){');
    source=replace(source,'const slot=((next%4)+4)%4;','const count=current()[1].length;const slot=((next%count)+count)%count;');
    source=replace(source,'selected===null?3:selected-1','selected===null?current()[1].length-1:selected-1');
    source=replace(source,'const [question,options]=current();','const [question,options]=current();$("options").classList.toggle("many",options.length>4);');
    source=replace(source,'</style>','.many{position:absolute;inset:9%;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-content:center;gap:4px}.many .option[data-slot]{position:static;translate:none;min-width:0;max-width:none;min-height:24px;line-height:1.2;padding:2px;overflow-wrap:anywhere}</style>');
  }
  return source.replace('../dashboard.css',new URL('./dashboard.css',import.meta.url).href);
}

const retry='Сөздерді қайта тексеріп көр.';
function dataFor(key, questions, title) {
  const unpack=q=>{
    const [prompt,json]=q.prompt.split('\n◇ ');
    let parts=[];try{parts=JSON.parse(json||'[]');}catch{}
    return {...q,prompt,parts,choices:q.choices||[]};
  };
  const qs=questions.map(unpack);
  if(key==='sort'){
    const stages=[];
    for(const q of qs){
      const signature=JSON.stringify([...q.choices].sort());
      let stage=stages.at(-1);
      if(!stage||stage.signature!==signature){
        stage={name:title,boxes:q.choices,words:[],signature};
        stages.push(stage);
      }
      stage.words.push([q.prompt,0,q.id]);
    }
    return stages;
  }
  if(key==='wire')return [{name:title,task:'Барлық сәйкес жұптарды жалға.',pairs:qs.map(q=>[q.prompt,'',q.id]),options:[...new Set(qs.flatMap(q=>q.choices))].sort(()=>Math.random()-.5)}];
  if(key==='span')return qs.map(q=>({title, id:q.id, prompt:q.prompt,words:q.parts.length?q.parts:q.choices[0].split(/\s+/),order:(q.parts.length?q.parts:q.choices[0].split(/\s+/)).map((_,i)=>i).reverse(),hints:[retry]}));
  if(key==='magnet')return [{name:title,items:qs.map(q=>{
    const parts=q.parts.length?q.parts:q.choices[0].split('+');
    const options=[...parts];for(const o of q.choices.flatMap(c=>c.split('+')))if(!options.includes(o))options.push(o);
    return {id:q.id,root:'',goal:q.prompt,parts,options,hint:retry};
  })}];
  if(key==='catchword')return qs.map(q=>({name:title,items:[[q.prompt,q.choices,'',q.id]]}));
  return [{name:title,puzzles:qs.map(q=>[q.prompt,q.choices,-1,retry,q.id])}];
}

export {gameSource, dataFor};
export function runMission({card,work,id,answers,el,button,rpc,save,route,showError}) {
  const [line,groupLine]=work.rule.split('\n');
  const keys=line.slice('Ойын бағыты · '.length).split(',');
  const tags=groupLine?.startsWith('Ойын топтары · ')?groupLine.slice('Ойын топтары · '.length).split(','):[];
  const groups=[];
  work.questions.slice().sort((a,b)=>Number(a.id)-Number(b.id)).forEach(q=>{
    const index=Number(q.id)-1;
    const key=keys[index];
    if(!games[key])return;
    const tag=tags[index]||String(index);
    const last=groups.at(-1);
    if(last?.key===key&&last.tag===tag)last.questions.push(q);
    else groups.push({key,tag,questions:[q]});
  });
  const stages=groups.flatMap((g,i)=>{
    const size=g.tag.startsWith('v3')?g.questions.length/3:g.questions.length;
    return Array.from({length:g.tag.startsWith('v3')?3:1},(_,j)=>({...g,questions:g.questions.slice(j*size,(j+1)*size),label:(i+1)+'/'+groups.length+' ойын · '+(j+1)+'/'+(g.tag.startsWith('v3')?3:1)+' кезең'}));
  });
  const layer=el('div','','live-game-layer'),bar=el('div','','live-game-bar');
  const frame=el('iframe','','live-game-frame');
  frame.setAttribute('allowfullscreen','');
  const caption=el('strong',work.topic),clock=el('span');
  const deadline=Date.parse(work.closes);
  bar.append(caption);
  if(Number.isFinite(deadline))bar.append(clock);
  bar.append(button('Сақтап шығу',()=>route('assignments'),true));
  layer.append(bar,frame);card.replaceChildren(layer);
  let disposed=false,token=null,active=false;
  const cleanup=()=>{disposed=true;active=false;frame.remove();clearInterval(tick);window.removeEventListener('message',complete);};
  const tick=Number.isFinite(deadline)?setInterval(()=>{
    const seconds=Math.max(0,Math.ceil((Date.parse(work.closes)-Date.now())/1000));
    clock.textContent=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
  },250):undefined;
  let current;
  const templates=new Map();
  const next=async()=>{
    if(disposed)return;
    active=false;
    current=stages.find(g=>g.questions.some(q=>!answers[q.id]));
    if(!current){
      caption.textContent='Ойындар аяқталды';
      await save(true);
      if(!disposed)await route('assignments');

      return;
    }
    const {key,questions}=current;
    const pendingQuestions=questions.filter(q=>!answers[q.id]);
    if(!templates.has(key))templates.set(key,fetch(new URL('./games/'+key+'.html?v=school4',import.meta.url)).then(response=>{if(!response.ok)throw Error('Ойынды жүктеу мүмкін болмады.');return response.text()}));
    let template;
    try{template=await templates.get(key)}catch(error){templates.delete(key);throw error}
    const source=gameSource(key,template,dataFor(key,key==='wire'?pendingQuestions.map(q=>({...q,choices:q.choices.filter(x=>!questions.some(a=>answers[a.id]===x))})):pendingQuestions,work.topic));
    if(disposed)return;
    token=crypto.randomUUID();
    const ids=new Set(pendingQuestions.map(q=>q.id));
    let saving=Promise.resolve();
    const attempt=(qid,value)=>{
      const operation=saving.then(async()=>{
        if(disposed||!active||!ids.has(qid))throw new Error('Ойын қолжетімсіз.');
        if(answers[qid])return answers[qid]===value;
        if(id==='preview'){
          const ok=await rpc('game_move',{p_id:id,p_question:qid,p_move:value});
          if(ok)answers[qid]=value;return ok;
        }
        const result=await rpc('game_attempt',{p_id:id,p_question:qid,p_move:value,p_revision:work.revision});
        work.revision=result.revision;
        if(result.correct)answers[qid]=value;
        return result.correct;
      });
      saving=operation.catch(()=>{});
      return operation;
    };
    const prefix='<script>window.komektapAssignmentContext={ token:'+JSON.stringify(token)+' };window.komektapTry=(id,value)=>parent.komektapGameAttempt('+JSON.stringify(token)+',id,value);<'+ '/script>';
    layer.gameAttempt={token,attempt};
    frame.title=games[key][0];caption.textContent=current.label+' · '+games[key][0];
    frame.onload=()=>{
      const d=frame.contentDocument;if(!d||!current)return;const full=d.getElementById("full")||d.getElementById("fullscreen");if(full)full.onclick=()=> (document.fullscreenElement?document.exitFullscreen():layer.requestFullscreen()).catch(showError);
      const update=()=>{for(const e of d.querySelectorAll('#stage,#round,#level,.eyebrow'))if(!e.children.length&&/1\s*\/\s*1\s*(?:кезең|бөлме)/i.test(e.textContent))e.textContent=current.label+' · '+work.topic};
      if(current.tag.startsWith('v3')){update();new MutationObserver(update).observe(d.body,{childList:true,subtree:true})}
    };
    active=true;frame.srcdoc=source.replace(/<body(?:\s[^>]*)?>/i,m=>m+prefix);
  };
  window.komektapGameAttempt=(incoming,qid,value)=>{
    if(disposed||incoming!==layer.gameAttempt?.token||typeof value!=='string')return Promise.reject(new Error('Ойын қолжетімсіз.'));
    return layer.gameAttempt.attempt(qid,value);
  };
  function complete(event){
    if(!disposed&&event.source===frame.contentWindow&&event.data?.type==='exit-game'){void route('assignments').catch(showError);return}
    if(disposed||!active||event.source!==frame.contentWindow||event.data?.type!=='komektap:first-result'||event.data.token!==token)return;
    if(current.questions.some(q=>!answers[q.id]))return;
    active=false;
    setTimeout(advance,600);
  }
  window.addEventListener('message',complete);
  function advance(){next().catch(error=>{if(disposed)return;caption.textContent=error.message;const retry=button('Қайта жіберу',()=>{retry.remove();advance()});bar.append(retry)})}
  advance();
  return cleanup;
}
