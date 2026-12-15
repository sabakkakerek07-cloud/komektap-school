import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { supabaseUrl, supabasePublishableKey } from './auth-config.mjs';
import { materialTypes, readMaterial, relevantMaterial } from './materials.mjs';

const client = createClient(supabaseUrl, supabasePublishableKey, { auth: { flowType: 'pkce' } });
const area = document.querySelector('#workspace');
const message = document.querySelector('#message');
const account = document.querySelector('#account');
const title = document.querySelector('#page-title');
const redirectTo = new URL('./', location.href).href;
const stamp = new Intl.DateTimeFormat('kk-KZ', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Qyzylorda' });
const roles = { teacher: 'Мұғалім', student: 'Оқушы', guardian: 'Ата-ана' };
const formats = { test: 'Тест', match: 'Сәйкестендіру', fill: 'Бос орынды толтыру', example: 'Мысал жазу', survey: 'Сауалнама' };
const writingFormats = ['Қысқа жауап', 'Эссе', 'Мәтін талдау', 'Тілдік талдау', 'Сөйлем құрастыру', 'Қатені түзету',
  'Ретімен орналастыру', 'Топтастыру', 'Салыстыру', 'Дәлелді жауап', 'Мазмұндама', 'Мәтінді жалғастыру',
  'Мәтінді ықшамдау', 'Тақырып пен негізгі ойды анықтау', 'Мәтінге жоспар құру', 'Періфраз жасау',
  'Сөз құрамын талдау', 'Морфологиялық талдау', 'Синтаксистік талдау', 'Тыныс белгілерін қою',
  'Редакциялау', 'Ресми хат жазу', 'Пікір жазу', 'Кестені мәтінмен толтыру'];
const taskKinds = { ...formats, boolean: 'Дұрыс немесе бұрыс', select: 'Берілген сөзді не ережені таңдау',
  ...Object.fromEntries(writingFormats.map((name, index) => ['writing-' + index, name])) };
const missions = {
 sort:['Сөздерді сұрыпта','Берілген сөзді тиісті санатқа жікте','Қорап'],
 wire:['Сымды жалға','Берілген сөзге сәйкес жұпты тап','Тізбек'],
 span:['Сөйлем көпірі','Сөздерден сөйлем құра. Дұрыс жауап 3–7 сөзді толық сөйлем болсын','Көпір'],
 catchword:['Сөз аулаушы','Сипаттамаға сәйкес бір сөзді тап. Нұсқалар бір сөзден тұрсын','Себет'],
 magnet:['Сөз құрастыр','Түбір мен қосымшаларды құрастыр. Дұрыс жауап бөліктерге + арқылы бөлінсін, мысалы бала+лар+ға','Шеберхана'],
 room:['Құпия бөлме','Сөз жұмбағын шеш. Нұсқалар қысқа сөздер болсын','Бөлме']
};
const baseFormat = kind => missions[kind] ? 'test' : kind.startsWith('writing-') || kind === 'fill' ? 'example' :
  ['boolean', 'select'].includes(kind) ? 'test' : kind;
const statuses = { scheduled: 'Жоспарланған', open: 'Орындауға ашық', submitted: 'Тапсырылды',
  closed: 'Бағалау күтілуде', graded: 'Бағаланды', missed: 'Орындалмады' };
const sidebar = document.querySelector('#workspace-nav');
const welcome = document.querySelector('.welcome-scene');
const wide = matchMedia('(min-width: 851px)');
const mainLinks = el('nav');
const sectionLinks = el('nav', '', 'nav-context');
const menu = el('details');
menu.open = wide.matches;
wide.addEventListener('change', () => { menu.open = wide.matches; });
menu.append(el('summary', 'Бөлімдер'), mainLinks, sectionLinks);
sidebar.append(el('div', 'Komektap', 'brand'), menu);
let view = 'home';
let navigationRevision = 0;

function markView(next) {
  view = next;
  if (!sidebar.hidden) title.textContent=mainLinks.querySelector('[data-view="'+next+'"]')?.textContent || 'Жеке кабинет';
  welcome.hidden = next !== 'home';
  for (const link of mainLinks.children)
    link.setAttribute('aria-current', link.dataset.view === next ? 'page' : 'false');
  if (!wide.matches) menu.open = false;
}

function navigation(role) {
  sidebar.hidden = !role;
  area.closest('main').classList.toggle('is-dashboard', Boolean(role));
  mainLinks.replaceChildren();
  sectionLinks.replaceChildren();
  if (!role) return;
  for (const [key, label] of [['home','Басты бет'],['classes',role === 'guardian' ? 'Балалар' : 'Сыныптар'],['assignments','Тапсырмалар'],...(role==='teacher'?[['learners','Оқушыларым'],['parents','Ата-аналар']]:role==='guardian'?[['family','Баламды қосу']]:[]),['chat','Хабарлар'],['results','Нәтижелер'],['notifications','Хабарламалар'],['profile','Профиль']]) {
    const link = button(label, () => {
      if (view === key && area.children.length) { if (!wide.matches) menu.open=false; return; }
      if (key === 'profile') return settings();
      const tab={learners:2,parents:3,assignments:0}[key];
      const tabs=area.querySelector('.portal-tabs');
      if(tab!=null&&tabs&&!area.loading){tabs.children[tab].click();return;}
      return route(key);
    }, true);
    link.dataset.view = key;
    mainLinks.append(link);
  }
  const games = el('a', 'Ойындар');
  games.href = './games/';
  mainLinks.append(games);
  games.prepend(icon('game'));
  mainLinks.append(account.lastElementChild);
}

let session;
let workCleanup = () => {};
let resultsRefresh;
let noticeSchedule = [];
let noticeRole = 'student';
let chosenRole = sessionStorage.getItem('komektap-signup-role') || 'teacher';

function el(tag, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}


const monthNames=['қаңтар','ақпан','наурыз','сәуір','мамыр','маусым','шілде','тамыз','қыркүйек','қазан','қараша','желтоқсан'];
const iconPaths={
 home:'M3 11l9-8 9 8M5 10v11h5v-7h4v7h5V10', folder:'M3 5h7l2 2h9v13H3z',chart:'M4 3v17h17M9 16v-5m5 5V6m5 10V9',exit:'M11 4H4v16h7m-1-8h11m-5-5 5 5-5 5',game:'M6 6h12l4 12-2 2-5-4H9l-5 4-2-2zM6 11h4m-2-2v4m7-2h1m2-2h1',
 plus:'M12 5v14M5 12h14',search:'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
 chat:'M3 4h18v13H9l-5 4v-4H3zM7 9h10',
 calendar:'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16',
 spark:'M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z',
 save:'M5 3h12l4 4v14H3V3zM7 3v6h10V3M7 21v-8h10v8',
 edit:'M14 5l5 5M4 20l4-1L21 6l-4-4L4 15z',
 arrow:'M5 12h14m-6-6 6 6-6 6',back:'M19 12H5m6-6-6 6 6 6',
 user:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2a8 8 0 0 1 16 0v2',
 trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
 bell:'M5 17h14l-2-4V8a5 5 0 0 0-10 0v5zM10 21h4',
 check:'M4 12l5 5L20 6',book:'M12 5v16M12 5C8 2 4 3 2 4v16c4-2 7-1 10 1 3-2 6-3 10-1V4c-4-2-7-1-10 1',
 lock:'M5 10h14v11H5zM8 10V6a4 4 0 0 1 8 0v4',
 lab:'M9 3h6m-5 0v7L4 20h16l-6-10V3M7 15h10',
 bridge:'M3 20V8m18 12V8M3 13c5-10 13-10 18 0M3 17h18M8 9v8m8-8v8'
};
function icon(name){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 for(const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',class:'ui-icon'}))svg.setAttribute(k,v);
 const p=document.createElementNS(svg.namespaceURI,'path');p.setAttribute('d',iconPaths[name]||iconPaths.arrow);svg.append(p);return svg;
}
function buttonIcon(label){
 const mapped={'Баламды қосу':'user','Оқушыларым':'user','Хабарлар':'chat','Басты бет':'home','Сыныптар':'folder','Балалар':'user','Тапсырмалар':'book','Нәтижелер':'chart','Шығу':'exit','Жаңа тапсырма':'plus','Оқу материалдары':'book'};
 if(mapped[label])return mapped[label];
 return /іздеу/.test(label)?'search':/Жою|тастау/.test(label)?'trash':/өзгер|өңдеу|Өңдеу/.test(label)?'edit':/оралу|Алдыңғы/.test(label)?'back':/Генера|генера/.test(label)?'spark':/Сақтау|сақтау/.test(label)?'save':/қосу|ашу/.test(label)?'plus':/Профиль|Оқушы|Ата-ана/.test(label)?'user':/күн|Күн|Бүгін|Ертең|Уақыт/.test(label)?'calendar':/Хабар/.test(label)?'bell':null;
}
function calendarInput(parent,label,initial=''){
 const section=el('fieldset','','date-control');section.append(el('legend',label));parent.append(section);
 const row=el('div','','date-control-row'),popover=el('div','','calendar-popover');popover.hidden=true;
 const day=field(row,'Күн',{type:'text'});day.readOnly=true;day.placeholder='Күнтізбеден таңдаңыз';
 const clock=field(row,'Уақыт',{type:'time'});clock.step=60;
 let selected='',month=new Date(Date.now()+5*3600000);month=new Date(Date.UTC(month.getUTCFullYear(),month.getUTCMonth(),1));
 function choose(iso){selected=iso;day.value=Number(iso.slice(8))+' '+monthNames[Number(iso.slice(5,7))-1];day.setCustomValidity('');popover.hidden=true;day.dispatchEvent(new Event('input',{bubbles:true}));}
 function render(){
  popover.replaceChildren();
  const header=el('div','','calendar-header');
  header.append(button('‹',()=>{month.setUTCMonth(month.getUTCMonth()-1);render()},true),el('strong',monthNames[month.getUTCMonth()]+' '+month.getUTCFullYear()),button('›',()=>{month.setUTCMonth(month.getUTCMonth()+1);render()},true));popover.append(header);
  const grid=el('div','','calendar-grid');for(const d of ['Дс','Сс','Ср','Бс','Жм','Сб','Жс'])grid.append(el('span',d,'weekday'));
  for(let n=0;n<(month.getUTCDay()+6)%7;n++)grid.append(el('span'));
  const days=new Date(Date.UTC(month.getUTCFullYear(),month.getUTCMonth()+1,0)).getUTCDate();
  for(let n=1;n<=days;n++){const iso=new Date(Date.UTC(month.getUTCFullYear(),month.getUTCMonth(),n)).toISOString().slice(0,10);const b=button(String(n),()=>choose(iso),true);b.setAttribute('aria-pressed',String(iso===selected));b.setAttribute('aria-label',iso);grid.append(b);}
  popover.append(grid);
 }
 day.onclick=()=>{popover.hidden=!popover.hidden;render();};
 day.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();day.click();}};
 const shortcuts=el('div','','date-shortcuts');
 for(const [offset,text] of ['Бүгін','Ертең'].entries())shortcuts.append(button(text,()=>{choose(new Date(Date.now()+5*3600000+offset*86400000).toISOString().slice(0,10));clock.focus();},true));
 section.append(row,shortcuts,popover);
 const api={day,clock,section,get value(){return selected&&clock.value?selected+'T'+clock.value:''},set value(v){if(!v)return;const [d,t]=v.split('T');choose(d);clock.value=t.slice(0,5);month=new Date(d.slice(0,7)+'-01T00:00:00Z');},clear(){selected='';day.value='';clock.value='';day.setCustomValidity('');popover.hidden=true;},valid(){if(!selected){day.setCustomValidity('Күнді таңдаңыз.');day.reportValidity();return false;}return clock.reportValidity();}};
 if(initial)api.value=initial;
 return api;
}
function schoolSelection(parent,school,role,initial=''){
 const wrap=el('div','','school-selection');parent.append(wrap);
 const grade=field(wrap,'Сыныбыңыз',{options:{'':'Сыныпты таңдаңыз',...Object.fromEntries(Array.from({length:11},(_,i)=>[i+1,(i+1)+'-сынып']))}});
 const teacher=field(wrap,'Мұғаліміңіз',{options:{'':'Алдымен мектепті енгізіңіз'}});
 const note=el('p','Мұғалімді таңдау сыныпқа автоматты түрде қоспайды. Мұғалім тіркелген поштаңызды қосады.','field-hint');wrap.append(note);
 let generation=0;
 async function refresh(){const token=++generation;teacher.replaceChildren(new Option('Ізделуде…',''));try{const rows=await rpc('teacher_directory',{p_school:school.value});if(token!==generation||!teacher.isConnected)return;teacher.replaceChildren(new Option('Мұғалімді таңдаңыз',''));for(const row of rows)teacher.add(new Option(row.name,row.name));if(!rows.length)teacher.add(new Option('Мұғалім әлі тіркелмеген','pending'));const previous=initial.split(' · ').slice(1).join(' · ');if(rows.some(r=>r.name===previous))teacher.value=previous;}catch(e){if(token!==generation||!teacher.isConnected)return;showError(e);teacher.replaceChildren(new Option('Тізімді қайта жүктеңіз',''));}}
 school.addEventListener('change',refresh);
 const free=field(parent,'Қосымша мәлімет');
 function update(){const student=role()==='student';wrap.hidden=!student;grade.required=teacher.required=student;free.parentElement.hidden=role()!== "teacher";free.required=role()==="teacher";free.parentElement.firstChild.textContent=role()==='guardian'?'Балаңыздың толық аты-жөні':'Сабақ беретін сыныптар';}
 free.value=initial;const match=initial.match(/^(\d+)-сынып/);if(match)grade.value=match[1];
 update();if(school.value)refresh();
 return {get value(){return role()==='student'?grade.value+'-сынып · '+(teacher.value==='pending'?'Мұғалім кейін қосады':teacher.value):role()==='guardian'?'Отбасылық байланыс':free.value},update,refresh};
}

function panel(heading, target = area) {
  const section = el('section', '', 'card portal-panel');
  section.append(el('h2', heading));
  target.append(section);
  return section;
}

function showError(error) {
  message.setAttribute('role','alert');
  message.textContent = error.message || 'Сұрауды орындау мүмкін болмады.';
}

function button(label, handler, secondary = false) {
  const control = el('button', label, secondary ? 'secondary' : '');
  control.type = 'button';
  if (buttonIcon(label) && label && !/^[0-9✓‹›]/.test(label)) control.prepend(icon(buttonIcon(label)));
  control.onclick = async () => {
    control.disabled = true;
    message.textContent = '';
    control._error?.remove(); control.setAttribute('aria-busy','true');
    try { await handler(); }
    catch(error){if(!control.isConnected) showError(error); else { const note=el('span',error.message||'Қайта байқап көріңіз.','inline-error');note.setAttribute('role','alert');control._error=note;control.after(note);note.scrollIntoView({block:'nearest'}); }}
    finally { control.removeAttribute('aria-busy'); if (control.isConnected) control.disabled = false; }
  };
  return control;
}

function field(parent, caption, { type = 'text', options, required = true, maxlength = 240, autocomplete } = {}) {
  const label = el('label', caption);
  const control = el(options ? 'select' : type === 'textarea' ? 'textarea' : 'input');
  if (options) for (const [value, name] of Object.entries(options)) control.add(new Option(name, value));
  if (control.tagName === 'INPUT') control.type = type;
  if (!options) control.maxLength = maxlength;
  if (autocomplete) control.autocomplete = autocomplete;
  if (type === 'number') { control.step = '1'; control.inputMode = 'numeric'; }
  if (type === 'tel') { control.pattern = '[+0-9\\(\\) \\-]{7,25}'; control.title = 'Телефон нөмірін цифрмен енгізіңіз.'; }
  control.required = required;
  label.append(control);
  parent.append(label);
  return control;
}


function personName(parent, initial = '') {
  const parts = initial.trim().split(/\s+/).filter(Boolean);
  const last = field(parent, 'Тегі', { autocomplete: 'family-name', maxlength: 59 });
  const first = field(parent, 'Аты', { autocomplete: 'given-name', maxlength: 59 });
  if (parts.length > 1) { last.value = parts.shift(); first.value = parts.join(' '); }
  else first.value = parts[0] || '';
  for (const input of [first, last]) {
    const validate = () => input.setCustomValidity(
      /^[\p{L}][\p{L}\p{M} ’'-]*$/u.test(input.value.trim()) ? '' : 'Әріптермен толтырыңыз. Цифр енгізуге болмайды.');
    input.addEventListener('input', validate);
    input.addEventListener('change', validate);
  }
  return { get value() { return last.value.trim() + ' ' + first.value.trim(); } };
}

function formIn(parent, label, handler) {
  const form = el('form');
  const submit = el('button', label);
  submit.type = 'submit';
  submit.prepend(icon('check'));
  form.onsubmit = async event => {
    event.preventDefault();
    submit.disabled = true;
    message.textContent = '';
    submit._error?.remove(); submit.setAttribute('aria-busy','true');
    try { await handler(); }
    catch(error){if(!submit.isConnected) showError(error); else { const note=el('span',error.message||'Қайта байқап көріңіз.','inline-error');note.setAttribute('role','alert');submit._error=note;submit.after(note);note.scrollIntoView({block:'nearest'}); }}
    finally { submit.removeAttribute('aria-busy'); if (submit.isConnected) submit.disabled = false; }
  };
  parent.append(form);
  return { form, submit };
}

function reveal(parent, label, heading = label) {
  const drawer = el('details', '', 'portal-drawer');
  drawer.append(el('summary', label));
  const body = el('div', '', 'portal-drawer-body');
  if (heading !== label) body.append(el('h3', heading));
  drawer.append(body);
  parent.append(drawer);
  return body;
}

function tabs(items, preferred) {
  const tabKey='komektap-tab:'+session?.user.id+':'+(sessionStorage.getItem('komektap-class:'+session?.user.id)||'home')+':'+items.map(i=>i[0]).join('|');
  const bar = el('nav', '', 'portal-tabs');
  sectionLinks.replaceChildren();
  const sections = items.map(([label, card]) => {
    const tab = button(label, () => activate(card), true);
    tab.setAttribute('aria-pressed', 'false');
    bar.append(tab);
    return {tab,card,label};
  });
  function activate(selected) {
    sessionStorage.setItem(tabKey,String(sections.findIndex(s=>s.card===selected)));
    for (const { tab, card, shortcut } of sections) {
      const active = card === selected;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-pressed', String(active));

      card.hidden = !active;
    }
    const name=sections.find(t=>t.card===selected).label;
    markView(name==='Оқушылар'?'learners':name==='Ата-аналар'?'parents':'assignments');
  }
  if (sections.length) activate(sections.find(s=>s.label===preferred)?.card ?? sections[Number(sessionStorage.getItem(tabKey))]?.card ?? sections[0].card);
  return bar;
}

async function rpc(name, args) {
  const { data, error } = await client.rpc('komektap_' + name, args);
  if (error) throw error;
  return data;
}

async function generateDraft(payload) {
  const { session: activeSession } = await authCall(client.auth.getSession());
  if (!activeSession) throw new Error('Аккаунтқа қайта кіріңіз.');
  const response = await fetch(supabaseUrl + '/functions/v1/generate-homework', {
    method: 'POST', headers: { Authorization: 'Bearer ' + activeSession.access_token,
      apikey: supabasePublishableKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Генерация қызметі жауап бермеді.');
  return result;
}

function materialFiles(card, group) {
  const bucket = client.storage.from('class-materials');
  const folder = group.id;
  const kind = field(card, 'Файлдың түрі', { options: { ktp: 'Күнтізбелік-тақырыптық жоспар (КТЖ)', book: 'Оқулық' } });
  const input = field(card, 'Файл қосу', { type: 'file', required: false });
  input.accept = materialTypes;
  const listing = el('div');
  const cache = new Map();
  const get = async result => {
    const { data, error } = await result;
    if (error) throw error;
    return data;
  };
  const files = () => get(bucket.list(folder, { limit: 30, sortBy: { column: 'name', order: 'asc' } }));
  const filename = name => name.split('!').slice(2).join('!');
  async function refresh() {
    const rows = await files();
    listing.replaceChildren();
    for (const row of rows) {
      if (!row.id) continue;
      const line = el('p', (row.name.startsWith('ktp!') ? 'КТЖ · ' : 'Оқулық · ') + decode(row.name) + ' ');
      line.append(button('Алып тастау', async () => {
        await get(bucket.remove([folder + '/' + row.name]));
        cache.delete(row.name);
        await refresh();
      }, true));
      listing.append(line);
    }
  }
  card.append(button('Файлды жүктеу', async () => {
    const file = input.files[0];
    if (!file) throw new Error('Алдымен файл таңдаңыз.');
    if ((await files()).length >= 30) throw new Error('Сыныпқа 30 файлға дейін жүктеуге болады.');
    const parts = await readMaterial(file, file.name, (page, total) => {
      message.textContent = 'Скан-PDF оқылып жатыр · ' + page + ' / ' + total + ' бет';
    });
    const name = file.name.replace(/[^\p{L}\p{N}_. -]/gu, '_').slice(-60);
    const key = kind.value + '!' + crypto.randomUUID() + '!' + encodeURIComponent(name).replaceAll('%','@');
    await get(bucket.upload(folder + '/' + key,file));
    cache.set(key,parts);
    input.value = '';
    await refresh();
    message.textContent = 'Файл жүктелді. Мәтіні тапсырма құрастыруға дайын.';
  }), listing);
  refresh().catch(() => listing.replaceChildren(el('p','Файл қоймасына қосылу мүмкін болмады.')));
  function decode(key) {
    const name=filename(key)||key;
    try{return decodeURIComponent(name.replaceAll('@','%'))}
    catch{return name}
  }
  return async topic => {
    const documents = [];
    for (const row of await files()) {
      if (!row.id) continue;
      const name = decode(row.name);
      if (!cache.has(row.name)) {
        const file = await get(bucket.download(folder + '/' + row.name));
        cache.set(row.name, await readMaterial(file, name, (page, total) => {
          message.textContent = name + ' · мәтін тану · ' + page + ' / ' + total + ' бет';
        }));
      }
      documents.push({ name, kind: row.name.split('!')[0], parts: cache.get(row.name) });
    }
    return relevantMaterial(documents,topic);
  };
}

async function authCall(result) {
  const { data, error } = await result;
  if (error) throw error;
  return data;
}

function signIn(mode = 'login') {
  account.replaceChildren();
  area.replaceChildren();
  title.textContent = 'Қазақ тілінен үй тапсырмасы';
  const card = panel(mode === 'register' ? 'Аккаунт ашу' : mode === 'reset' ? 'Құпиясөзді қалпына келтіру' : 'Жеке кабинетке кіру');
  if (mode === 'register') {
    const selector = field(card, 'Рөл', { options: roles });
    selector.value = chosenRole;
    selector.onchange = () => {
      chosenRole = selector.value;
      sessionStorage.setItem('komektap-signup-role', chosenRole);
    };
  }
  if (mode !== 'reset') card.append(button('Google арқылы кіру', () => authCall(client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } }))));
  const label = { login: 'Кіру', register: 'Аккаунт ашу', reset: 'Қалпына келтіру хатын жіберу' };
  const { form, submit } = formIn(card, label[mode], async () => {
    if (mode === 'login') {
      session = (await authCall(client.auth.signInWithPassword({ email: email.value, password: password.value }))).session;
      await route();
    } else if (mode === 'register') {
      const value = Array.from(crypto.getRandomValues(new Uint8Array(18)), byte => byte.toString(16).padStart(2, '0')).join('') + 'Kk1!';
      const data = await authCall(client.auth.signUp({ email: email.value, password: value, options: { emailRedirectTo: redirectTo } }));
      if (!data.user?.identities?.length && !data.session) {
        message.textContent = 'Егер бұл пошта бұрын тіркелсе, кіру немесе қалпына келтіру бетіне өтіңіз.';
        return;
      }
      form.replaceChildren(el('p', data.session ? 'Аккаунт ашылды. Бастапқы құпиясөзіңізді сақтаңыз.' : 'Поштаңызға келген сілтемені осы браузерде ашыңыз. Бастапқы құпиясөзіңізді сақтаңыз. Логин — пошта мекенжайыңыз.'));
      const output = field(form, 'Бастапқы құпиясөз');
      output.readOnly = true;
      output.value = value;
      if (data.session) form.append(button('Жалғастыру', async () => { session = data.session; await route(); }));
    } else {
      await authCall(client.auth.resetPasswordForEmail(email.value, { redirectTo }));
      message.textContent = 'Аккаунт бар болса, поштаңызға қалпына келтіру сілтемесі жіберіледі.';
    }
  });
  const email = field(form, 'Электрондық пошта', { type: 'email', autocomplete: 'email', maxlength: 254 });
  const password = mode === 'login' && field(form, 'Құпиясөз', { type: 'password', autocomplete: 'current-password' });
  form.append(submit);
  const navigation = el('div', '', 'toolbar auth-links');
  if (mode !== 'login') navigation.append(button('Кіру бетіне', () => signIn(), true));
  if (mode !== 'register') navigation.append(button('Тіркелу', () => authCall(client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })), true));
  if (mode === 'login') navigation.append(button('Құпиясөзді ұмыттыңыз ба?', () => signIn('reset'), true));
  card.append(navigation);
}

async function settings(recovery = false) {
  const revision = ++navigationRevision;area.loading=null;area.classList.remove('loading');
  workCleanup();
  sectionLinks.replaceChildren();
  markView('profile');
  clearInterval(resultsRefresh);
  const notices = document.querySelector('#notice-center');
  area.replaceChildren();
  const card = panel(recovery ? 'Жаңа құпиясөз' : 'Менің профилім');
  if (!recovery) {
    const profile = await rpc('profile');
    if (revision !== navigationRevision) return;
    if (profile) {
      card.append(el('p', roles[profile.role] + ' · ' + (session.user.email || '')));
      const summary = el('p', profile.full_name + ' · ' + profile.school + ' · ' + profile.region, 'profile-summary');
      card.append(summary);
      const edit = formIn(reveal(card, 'Профильді өңдеу'), 'Өзгерістерді сақтау', async () => {
        await rpc('update_profile', { p_name: name.value, p_age: Number(age.value), p_phone: phone.value,
          p_region: region.value, p_school: school.value, p_details: details.value });
        message.textContent = 'Профиль жаңартылды.';
        summary.textContent = name.value + ' · ' + school.value + ' · ' + region.value;
      });
      const name = personName(edit.form, profile.full_name);
      const age = field(edit.form, 'Жасы', { type: 'number' }); age.min = 5; age.max = 120; age.value = profile.age;
      const phone = field(edit.form, 'Телефон', { type: 'tel' }); phone.value = profile.phone;
      const region = field(edit.form, 'Облыс немесе қала'); region.value = profile.region;
      const school = field(edit.form, 'Мектеп'); school.value = profile.school;
      const details = schoolSelection(edit.form,school,()=>profile.role,profile.details);
      edit.form.append(edit.submit);
      card.append(el('p', 'Сыныпқа мүшелік мұғалім тіркеген пошта арқылы анықталады.'));
    }
  }
  const security = recovery ? card : reveal(card, 'Кіру және қауіпсіздік');
  const { form, submit } = formIn(security, 'Құпиясөзді сақтау', async () => {
    await authCall(client.auth.updateUser({ password: password.value }));
    password.value = '';
    if (recovery) { recovering = false; await route('home'); }
    message.textContent = 'Құпиясөз сақталды.';
  });
  const password = field(form, 'Жаңа құпиясөз', { type: 'password', autocomplete: 'new-password' });
  password.minLength = 12;
  form.append(submit);
  if (recovery) return;
  const emailForm = formIn(security, 'Логин поштасын өзгерту', async () => {
    await authCall(client.auth.updateUser({ email: email.value }, { emailRedirectTo: redirectTo }));
    message.textContent = 'Поштаңызға келген растау сілтемелерін ашыңыз.';
  });
  const email = field(emailForm.form, 'Жаңа пошта', { type: 'email', autocomplete: 'email' });
  emailForm.form.append(emailForm.submit);
  const danger = reveal(card, 'Аккаунтты өшіру');
  danger.append(el('p', 'Профиль, кіру деректері және өзіңіз тапсырған жауаптар жойылады. Мұғалімнің сыныптары мұрағатталып, оқушылардың жұмыстары сақталады. Осы поштамен қайта кірсеңіз, жаңа тіркелу ашылады.'));
  const erase = formIn(danger, 'Аккаунтты біржола өшіру', async () => {
    if (confirmation.value.trim() !== 'ӨШІРУ') throw new Error('Растау үшін ӨШІРУ деп жазыңыз.');
    const uid = session.user.id;
    await rpc('delete_my_account',{p_confirmation:confirmation.value.trim()});
    await client.auth.signOut({scope:'local'});
    for (const store of [localStorage,sessionStorage]) {
      for (const key of Object.keys(store)) {
        if (['komektap-','answers:','dm:'].some(prefix=>key.startsWith(prefix)) && key.includes(uid)) store.removeItem(key);
      }
    }
    session = null;routeProfile=null;
    await route('home');
    message.textContent = 'Аккаунт өшірілді.';
  });
  const confirmation = field(erase.form, 'Растау үшін ӨШІРУ деп жазыңыз');
  erase.submit.classList.add('danger-action');
  erase.form.append(erase.submit);
  card.append(button('Кабинетке оралу', () => route('home'), true));
}

function profileForm() {
  const card = panel('Тіркелуді аяқтау');
  card.append(el('p', session.user.email));
  const { form, submit } = formIn(card, 'Тіркелу', async () => {
    await rpc('register', { p_role: role.value, p_name: name.value, p_age: Number(age.value),
      p_phone: phone.value, p_region: region.value, p_school: school.value, p_details: details.value });
    await route();
  });
  const role = field(form, 'Рөл', { options: roles });
  role.value = chosenRole;
  const name = personName(form);
  const age = field(form, 'Жасы', { type: 'number' });
  age.min = 5;
  age.max = 120;
  const phone = field(form, 'Телефон нөмірі', { type: 'tel', autocomplete: 'tel' });
  const region = field(form, 'Облыс немесе қала');
  const school = field(form, 'Мектеп');
  const details = schoolSelection(form,school,()=>role.value);
  role.onchange=()=>details.update();
  form.append(submit);
}

function dates(row) {
  return stamp.format(new Date(row.opens)) + (row.closes==='infinity' ? ' · Уақыт шектеусіз' : ' – ' + stamp.format(new Date(row.closes)));
}

function showCalendar(card, rows, student, onArchive, onEdit) {
  if (!rows.length) card.append(el('p', 'Тапсырма әзірше жарияланбаған.'));
  for (const row of rows) {
    const item = el('article', '', 'task portal-task');
    item.append(el('h3', row.topic), el('p', dates(row)));
    if (student) {
      item.append(el('span', statuses[row.status], 'task-status'));
      if (row.status === 'open') item.append(button('Орындау / жалғастыру', () => openWork(row.id)));
    }
    if (row.student_count != null) {
      item.append(el('p', 'Жауап бергені: ' + row.answered_count + ' / ' + row.student_count +
        ' · Бағаланғаны: ' + row.graded_count + ' / ' + row.student_count));
    }
    if (onArchive && row.id) {
      item.append(button('Өңдеу / уақытын өзгерту',()=>editSchedule(row,onEdit),true));
      if(row.closes!=='infinity')item.append(button('Мазмұнын өңдеу',()=>editContent(row,onEdit),true));
      item.append(button('Жою', () => onArchive(row), true));
    }
    card.append(item);
  }
}

async function editContent(row,refresh){
 const src=await rpc('edit_source',{p_id:row.id});
 if(!src)throw Error('Тапсырма қолжетімсіз.');
 if(src.rule.startsWith('Ойын бағыты'))throw Error('Ойын мазмұнын өзгерту үшін «Жаңа тапсырма» бөлімінде ойынды қайта жасаңыз.');
 const d=el('dialog','','schedule-dialog');
 d.append(el('h2','Өңделген көшірме'),el('p','Жаңа нұсқа бірден ашылады. Бастапқы тапсырма мен бағалар сақталады. Қажет болса, ескі тапсырманы архивке жіберіңіз.'));
 const {form,submit}=formIn(d,'Көшірмені жариялау',async()=>{
  await rpc('assign_now',{p_class:src.class,p_topic:topic.value,p_rule:rule.value,p_minutes:Number(minutes.value),p_format:src.format,p_questions:editors.map(read=>read())});
  d.close();await refresh();message.textContent='Көшірме жарияланды.';
 });
 const input=(parent,label,value,maxlength=2000)=>{const c=field(parent,label,{type:'textarea',maxlength});c.value=value;return c};
 const topic=field(form,'Тақырып');topic.value=row.topic;
 const rule=input(form,'Ереже',src.rule,12000);
 const minutes=field(form,'Ұзақтығы (минут)',{type:'number'});minutes.min=1;minutes.value=60;
 const editors=src.questions.map((q,i)=>{
  const box=el('fieldset');box.append(el('legend',(i+1)+'-сұрақ'));form.append(box);
  const prompt=input(box,'Тапсырма',q.prompt),key=src.key[q.id];
  const choices=q.choices?input(box,'Нұсқалар (әр жолға біреу)',q.choices.join('\n'),3100):null;
  const answer=src.format==='survey'?null:input(box,'Дұрыс жауап',key.answer);
  const explanation=input(box,'Түсіндірме',key.explanation);
  return ()=>({prompt:prompt.value,choices:choices?.value.split('\n').map(x=>x.trim()).filter(Boolean)||[],answer:answer?.value||'Қатысу',explanation:explanation.value});
 });
 form.append(submit,button('Бас тарту',()=>d.close(),true));
 d.onclose=()=>d.remove();document.body.append(d);d.showModal();
}

async function editSchedule(row, refresh){
 const dialog=el('dialog','','schedule-dialog');document.body.append(dialog);
 const untimed=row.closes==='infinity';
 const closed=Date.parse(row.closes)<=Date.now();
 const started=!closed && Date.parse(row.opens)<=Date.now();
 dialog.append(el('h2',closed?'Тапсырманы қайта беру':'Тапсырманы өңдеу'));
 dialog.append(el('p',closed?'Мерзімі өткен жұмыстың жауаптары ашылған. Бұрынғы баға сақталады; жаңа уақытпен бөлек көшірме жасалады.':'Орындалып жатқан жұмыстың аяқталуын ұзартуға болады.','field-hint'));
 const local=value=>new Date(Date.parse(value)+5*3600000).toISOString().slice(0,16);
 const {form,submit}=formIn(dialog,closed?'Көшірмені жариялау':'Сақтау',async()=>{
  if((!started&&!opens.valid())||!closes.valid())return;
  const result=await rpc('reschedule',{p_id:row.id,p_topic:topic.value,p_opens:started?row.opens:new Date(opens.value+'+05:00').toISOString(),p_closes:new Date(closes.value+'+05:00').toISOString()});
  dialog.close();dialog.remove();await refresh();message.textContent=result.copied?'Тапсырма жаңа уақытпен қайта берілді. Бұрынғы нәтижелер сақталды.':'Тапсырманың уақыты жаңартылды.';
 });
 const topic=field(form,'Тақырып');topic.value=row.topic;
 const opens=calendarInput(form,'Ашылуы',closed?'':local(row.opens));
 const closes=calendarInput(form,'Аяқталуы',closed||untimed?'':local(row.closes));
 if(started)for(const c of opens.section.querySelectorAll('input,button'))c.disabled=true;
 form.append(submit,button('Бас тарту',()=>{dialog.close();dialog.remove()},true));
 dialog.addEventListener('cancel',()=>dialog.remove());dialog.showModal();
}

async function showResults(preloaded, existingCard) {
  const rows = preloaded ?? await rpc('report');
  const card = existingCard || panel('Нәтижелер мен қатемен жұмыс');
  const filtersBefore = [...card.querySelectorAll('select')].map(select => select.value);
  const openBefore = new Set([...card.querySelectorAll('details[open]')].map(item => item.dataset.result));
  if (existingCard) card.replaceChildren(el('h2', 'Нәтижелер мен қатемен жұмыс'));
  card.classList.add('results-panel');
  if (!rows.length) {card.append(el('p','Әзірше нәтиже жоқ. Бағаланған тапсырмалар осы жерде көрінеді.'));return card;}
  const filters=el('div','','dashboard-filters');card.append(filters);
  const stamp=r=>new Date(r.opens).toLocaleString('kk-KZ',{timeZone:'Asia/Qyzylorda'});
  const keys=['class_id','homework_id','student'];
  const pick=keys.map((k,i)=>field(filters,['Сынып','Тапсырма','Оқушы'][i],{options:{'':'Барлығы'}}));
  function populate(from){
   for(let i=from;i<3;i++){
    pick[i].replaceChildren(new Option('Барлығы',''));
    const entries=new Map(rows.filter(r=>pick.slice(0,i).every((p,j)=>!p.value||r[keys[j]]===p.value)).map(r=>[r[keys[i]],[r.class_name,r.topic+' · '+stamp(r),r.student_name][i]]));
    for(const [id,title] of entries)pick[i].add(new Option(title,id));
   }
  }
  populate(0);
  for (const [index, select] of pick.entries()) {
    if ([...select.options].some(option => option.value === filtersBefore[index])) {
      select.value = filtersBefore[index];
      populate(index + 1);
    }
  }
  pick.forEach((p,i)=>p.onchange=()=>{populate(i+1);filter.onchange()});
  const filter = field(card, 'Нәтижелерді көрсету', {options:{all:'Барлық жұмыс',pending:'Растау күтілуде',confirmed:'Расталған'}});
  if ([...filter.options].some(option => option.value === filtersBefore[3])) filter.value=filtersBefore[3];
  filter.onchange = () => {
    let count = 0;
    for (const entry of card.querySelectorAll('.portal-result')) {
      entry.hidden = pick.some((p,j)=>p.value&&entry.record[keys[j]]!==p.value)|| filter.value !== 'all' && filter.value !== entry.dataset.state;
      if (!entry.hidden) count++;
    }
    empty.hidden = Boolean(count) || !rows.length;
  };
  const empty = el('p','Бұл сүзгі бойынша жұмыс жоқ.');
  empty.hidden = true;
  card.append(empty);
  for (const row of rows) {
    const item = el('details', '', 'portal-result');
    item.dataset.state = row.confirmed ? 'confirmed' : 'pending';
    item.record=row;
    item.dataset.result=JSON.stringify([row.homework_id,row.student]);
    item.open=openBefore.has(item.dataset.result);
    const head = el('summary');
    head.append(el('strong',row.topic),el('span',[row.class_name,stamp(row),row.student_name,row.attempted === false ? 'Орындалмады' : ''].filter(Boolean).join(' · ')),el('b',row.score + ' / 10'));
    item.append(head,el('p',row.confirmed ? 'Мұғалім растады' : 'Растау күтілуде'));
    row.games?.forEach((g,i)=>item.append(el('p',(i+1)+'. '+missions[g.kind]?.[0]+' · '+g.pct+'% · Қате: '+g.errors)));
    if (Array.isArray(row.feedback)) {
      for (const [index,answer] of row.feedback.entries()) {
        const part = el('article','','feedback-question');
        const status = !answer.response ? 'Жауап берілмеген' : typeof answer.score === 'number' ? (answer.score === 10 ? 'Дұрыс' : answer.score > 0 ? 'Жартылай дұрыс' : 'Қате') : answer.correct ? 'Дұрыс' : 'Қате';
        part.append(el('small',(index+1)+'-сұрақ · '+status+(typeof answer.score === 'number' ? ' · '+answer.score+' / 10' : '')),el('h3',answer.question));
        for(const [label,value] of [['Оқушы жауабы',answer.response || '—'],['Дұрыс жауап',answer.correction || answer.answer],['Қате кеткен жер',answer.mistake],['Түсіндірме',answer.explanation]]) {
          if(value) {const line=el('div');line.append(el('strong',label),el('p',value));part.append(line);}
        }
        item.append(part);
      }
    } else if (typeof row.feedback === 'string') item.append(el('p',row.feedback));
    if (row.can_confirm && !row.confirmed) item.append(button('Растаймын', async () => {
      await rpc('confirm', { p_id: row.homework_id, p_student: row.student });
      await showResults(await rpc('report'), card);
      message.textContent = 'Баға расталды.';
    }));
    card.append(item);
  }
  filter.onchange();
  return card;
}

function watchResults(card, initialRows, refreshCalendar) {
  let last = JSON.stringify(initialRows);
  let refreshing = false;
  const revision = navigationRevision;
  clearInterval(resultsRefresh);
  resultsRefresh = setInterval(async () => {
    if (document.hidden || refreshing || !card.isConnected) return;
    refreshing = true;
    try {
      const rows = await rpc('report');
      if (!card.isConnected || revision !== navigationRevision) return;
      const next = JSON.stringify(rows);
      if (next !== last) {
        last = next;
        await showResults(rows, card);
        noticeCenter(noticeSchedule, rows, noticeRole);
      }
      if (refreshCalendar) await refreshCalendar();
    } catch (error) { if (revision === navigationRevision) showError(error); }
    finally { refreshing = false; }
  }, 10000);
}

function noticeCenter(schedule, results, role) {
  noticeSchedule = schedule;
  noticeRole = role;
  const now = Date.now();
  const notices = [];
  for (const row of schedule) {
    const key = row.id || JSON.stringify([row.student,row.topic,row.opens,row.closes]);
    notices.push({ key: key + ':assigned', when: Date.parse(row.opens) - 86400000,
      label: 'Тапсырма жарияланды', text: row.topic + ' · ' + dates(row) });
    if (Date.parse(row.opens) <= now) notices.push({ key: key + ':open', when: Date.parse(row.opens),
      label: 'Тапсырма ашылды', text: row.topic });
    if (Date.parse(row.closes) <= now) notices.push({ key: key + ':closed', when: Date.parse(row.closes),
      label: 'Тапсырма жабылды', text: row.topic + (role === 'student' ? ' · Нәтижелерді қараңыз' : '') });
  }
  for (const row of results) {
    const key = (row.homework_id || row.topic) + ':' + row.student;
    notices.push({ key: key + ':result', when: Date.parse(row.closes),
      label: role === 'teacher' ? 'Оқушының жұмысы бағаланды' : 'Нәтиже дайын',
      text: [row.student_name, row.topic, row.score + ' / 10'].filter(Boolean).join(' · ') });
    if (row.confirmed) notices.push({ key: key + ':confirmed', when: Date.parse(row.closes) + 1,
      label: 'Мұғалім бағаны растады', text: [row.student_name,row.topic].filter(Boolean).join(' · ') });
  }
  notices.sort((a,b) => (b.when || 0) - (a.when || 0));
  const storageKey = 'komektap-read:' + session.user.id;
  let seen;
  try { seen = new Set(JSON.parse(localStorage.getItem(storageKey) || '[]')); } catch { seen = new Set(); }
  const unread = notices.filter(item => !seen.has(item.key)).length;
  const existing = document.querySelector('#notice-center');
  if (existing) existing.remove();
  const card = el('section', '', 'card portal-panel portal-notices');
  card.id = 'notice-center';
  card.append(el('h2', 'Хабарламалар'));
  if (!notices.length) card.append(el('p', 'Жаңа хабарлама жоқ.'));
  for (const item of notices.slice(0,30)) {
    const line = el('div', '', seen.has(item.key) ? 'portal-notice' : 'portal-notice unread');
    line.append(el('strong', item.label), el('span', item.text));
    card.append(line);
  }
  const link=mainLinks.querySelector('[data-view="notifications"]');
  if(link)link.replaceChildren(icon('bell'),'Хабарламалар'+(unread && view!=='notifications'?' · '+unread:''));
  if(view==='notifications'){
    try {
      for (const notice of notices.slice(0,30)) seen.add(notice.key);
      localStorage.setItem(storageKey,JSON.stringify([...seen].slice(-500)));
    } catch { /* The notice list remains readable without local storage. */ }
    area.prepend(card);
  }
}

async function teacher(next, revision) {
  const groups = await rpc('classes');
  if (revision !== navigationRevision) return;
  const previous=groups.find(g=>g.id===sessionStorage.getItem('komektap-class:'+session.user.id));
  if(['assignments','learners','parents'].includes(next)&&groups.length)return classroom(previous||groups[0],next,groups);
  const card = panel('Сыныптар');
  card.append(el('p', 'Сыныпты таңдаңыз. Қосымша әрекеттер қажет болғанда ғана ашылады.'));
  const classList = el('div', '', 'portal-class-list');
  card.append(classList);
  const create = reveal(card, '+ Сынып ашу');
  const { form, submit } = formIn(create, 'Сынып ашу', async () => {
    await rpc('create_class', { p_name: name.value, p_grade: Number(grade.value) });
    form.reset();
    await refreshClasses();
    message.textContent = 'Сынып ашылды.';
  });
  const grades = {'':'Сыныпты таңдаңыз', ...Object.fromEntries(Array.from({ length: 7 }, (_, i) => [i + 5, i + 5 + '-сынып']))};
  const name = field(form, 'Сынып атауы');
  const grade = field(form, 'Сынып деңгейі', { options: grades });
  form.append(submit);
  const archive=reveal(card,'Тапсырмалар архиві');
  async function restore(kind, id) {
    await rpc('archive', {p_kind:kind, p_id:id, p_restore:true});
    await refreshClasses();
    message.textContent = 'Қалпына келтірілді.';
  }
  async function refreshClasses(active) {
    const [rows, archived] = await Promise.all([active ?? rpc('classes'), rpc('archived')]);
    classList.replaceChildren();
    archive.replaceChildren();
    for (const group of rows) {
      const item = el('article', '', 'portal-class-item');
      const actions = reveal(item, 'Әрекеттер');
      const edit = formIn(actions, 'Өзгерісті сақтау', async () => {
        await rpc('update_class', {p_class:group.id,p_name:editName.value,p_grade:Number(editGrade.value)});
        await refreshClasses();
        message.textContent = 'Сынып жаңартылды.';
      });
      const editName = field(edit.form,'Сынып атауы'); editName.value = group.name;
      const editGrade = field(edit.form,'Сынып деңгейі',{options:grades}); editGrade.value = group.grade;
      edit.form.append(edit.submit);
      item.prepend(button(group.name + ' · ' + group.grade + '-сынып', () => classroom(group), true));
      actions.append(button('Сыныпты өшіру', async () => {
        const label=await rpc('remove_class',{c:group.id});
        if(prompt(label+' · Сынып, материалдар, хаттар және бағалар біржола өшеді. Растау үшін ӨШІРУ деп жазыңыз.')!=='ӨШІРУ')return;
        const bucket=client.storage.from('class-materials');
        for(;;){const {data,error}=await bucket.list(group.id);if(error)throw error;if(!data.length)break;
          const removed=await bucket.remove(data.map(x=>group.id+'/'+x.name));if(removed.error||!removed.data?.length)throw removed.error||Error('Файл өшірілмеді.');}
        await rpc('remove_class',{c:group.id,confirmation:label});
        await refreshClasses();
        message.textContent='Сынып өшірілді.';
      }, true));
      classList.append(item);
    }
    if (!rows.length) classList.append(el('p','Әзірше сынып ашылған жоқ.'));
    for (const [kind, entries] of [['homework',archived.homework || []]]) {
      for (const row of entries) {
        const line = el('div','','portal-archive-row');
        line.append(el('span', kind==='class' ? row.name+' · '+row.grade+'-сынып' : row.class_name+' · '+row.topic),
          button('Қалпына келтіру',()=>restore(kind,row.id),true));
        archive.append(line);
      }
    }
    if (!archive.childElementCount) archive.append(el('p','Жойылған сынып немесе тапсырма жоқ.'));
  }
  await refreshClasses(groups);
  if (revision !== navigationRevision) return;
  const service = reveal(card, 'Қосымша: жазбаша жұмыстарды қайта тексеру');
  service.append(el('p', 'Әдетте бағалау автоматты түрде жүреді. Тек нәтиже кідірсе қолданыңыз.'));
  service.append(button('Қазір қайта тексеру', async () => {
    const { session: activeSession } = await authCall(client.auth.getSession());
    const response = await fetch(supabaseUrl + '/functions/v1/grade-examples', {
      method: 'POST', headers: { Authorization: 'Bearer ' + activeSession.access_token,
        apikey: supabasePublishableKey, 'Content-Type': 'application/json' }, body: '{}' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Бағалау іске аспады');
    await rpc('report');
    message.textContent = result.graded ? 'Бір оқушының жұмысы бағаланды. «Қатемен жұмыс» бөлімінен нәтижені қарап, растаңыз.' : result.message;
  }, true));
  card.hidden=next==='notifications';
  const refreshNotices=async()=>{
    const [results,schedules]=await Promise.all([
      rpc('report'),
      Promise.all(groups.map(group=>rpc('teacher_homework',{p_class:group.id}))),
    ]);
    if(revision===navigationRevision)noticeCenter(schedules.flat(),results,'teacher');
  };
  if(next==='notifications')await refreshNotices();
  else void refreshNotices().catch(error=>{if(revision===navigationRevision)showError(error)});
}

function personLookup(form, group, role) {
  const guardian = role === 'guardian';
  const email = field(form,guardian ? 'Ата-ана болып тіркелген пошта' : 'Оқушының тіркелген поштасы',{type:'email'});
  const result = el('div');
  result.setAttribute('aria-live','polite');
  let selection = '', revision = 0;
  const reset = () => { revision++; selection=''; result.replaceChildren(); result.className=''; };
  email.addEventListener('input',reset);
  form.append(button('@gmail.com',()=>{
    if (!email.value.trim()) return email.focus();
    email.value=email.value.trim().split('@')[0]+'@gmail.com';
    reset(); email.focus();
  },true),button(guardian ? 'Ата-ананы іздеу' : 'Оқушыны іздеу',async()=>{
    reset();
    if (!email.reportValidity()) return;
    const query=email.value.trim().toLowerCase(), current=revision;
    const rows = await rpc(guardian ? 'find_guardian' : 'find_student',{p_class:group.id,p_email:query});
    if (current!==revision) return;
    if (!rows.length) {
      result.textContent=guardian ? 'Бұл пошта ата-ана ретінде тіркелмеген. Алдымен ата-ана болып тіркелу керек.' : 'Осы поштада расталған оқушы аккаунты табылмады.';
      return;
    }
    const person=rows[0];
    result.append(button(person.full_name+' · '+person.email,()=>{
      selection=query;
      result.replaceChildren(icon('check'),el('strong',person.full_name),el('p',person.email));
      result.className='selected-student';
    },true));
  },true),result);
  return {
    selected() {
      if (!selection || selection!==email.value.trim().toLowerCase())
        throw new Error(guardian ? 'Іздеу нәтижесінен ата-ананы таңдаңыз.' : 'Іздеу нәтижесінен оқушыны таңдаңыз.');
      return selection;
    },
    clear() { email.value=''; reset(); },
  };
}

async function classroom(group,next='assignments',groups=null) {
  const revision = ++navigationRevision;
  markView(next);area.replaceChildren(el('p','Жүктелуде…'));groups??=await rpc('classes');if(revision!==navigationRevision)return;
  sessionStorage.setItem('komektap-class:'+session.user.id,group.id);
  clearInterval(resultsRefresh);
  const [roster, materials, assignments] = await Promise.all([
    rpc('roster', { p_class: group.id }), rpc('materials', { p_class: group.id }), rpc('teacher_homework', { p_class: group.id }),
  ]);
  if (revision !== navigationRevision) return;
  area.replaceChildren(button('Сыныптарға оралу', ()=>{sessionStorage.removeItem('komektap-class:'+session.user.id);return route('classes');}, true));
  const choose=field(area,'Сынып',{options:Object.fromEntries(groups.map(g=>[g.id,g.name+' · '+g.grade+'-сынып']))});choose.value=group.id;
  choose.onchange=()=>classroom(groups.find(g=>g.id===choose.value),view,groups).catch(showError);
  const card = panel(group.name + ' · ' + group.grade + '-сынып');
  const rosterCard = panel('Оқушылар', card);
  const learnerRows = el('div');
  rosterCard.append(learnerRows);
  const parents = panel('Ата-аналар', card);
  const guardianRows = el('div');
  parents.append(guardianRows);
  const add = formIn(reveal(rosterCard,'+ Оқушы қосу'),'Сыныпқа қосу',async()=>{
    await rpc('add_registered',{p_class:group.id,p_email:learner.selected(),p_parent:guardian.selected()});
    learner.clear();
    guardian.clear();
    await refreshRoster();
    message.textContent = 'Оқушы сыныпқа қосылды.';
  });
  const learner = personLookup(add.form,group,'student');
  const guardian = personLookup(add.form,group,'guardian');
  add.form.append(add.submit);
  async function refreshRoster(rows) {
    rows ??= await rpc('roster',{p_class:group.id});
    learnerRows.replaceChildren();
    guardianRows.replaceChildren();
    if (!rows.length) {
      learnerRows.append(el('p','Оқушы тізімі бос.'));
      guardianRows.append(el('p','Ата-ананы оқушыны сыныпқа қосқанда таңдаңыз.'));
    }
    for (const row of rows) {
      const learnerItem = el('article','','task portal-task');
      learnerItem.append(el('h3',row.learner_name),el('p',row.learner_email));
      learnerItem.append(button('Сыныптан шығару',async()=>{
        if (!confirm(row.learner_name + ' сыныптан шығарылады. Бұрынғы жұмыстары сақталады. Жалғастырасыз ба?')) return;
        await rpc('change_roster',{p_roster:row.id,p_action:'remove_student'});
        await refreshRoster();
        message.textContent = 'Оқушы сыныптан шығарылды.';
        const replacement=el('div');
        let parentLookup;
        const restore=button(row.learner_name+' · Сыныпқа қайтару',async()=>{
          try {
            await rpc('add_registered',{p_class:group.id,p_email:row.learner_email,p_parent:parentLookup?parentLookup.selected():row.guardian_email||null});
          } catch(error) {
            if (!parentLookup && /ата-ана/i.test(error.message)) {
              restore.before(replacement);
              parentLookup=personLookup(replacement,group,'guardian');
            }
            throw error;
          }
          replacement.remove();
          restore.remove();await refreshRoster();message.textContent='Оқушы қайтарылды. Ата-ананың байланысын тексеріңіз.';
        },true);
        learnerRows.before(restore);
      },true));
      learnerRows.append(learnerItem);
      const parentItem = el('article','','card');
      parentItem.append(el('h3',row.guardian_name||'Ата-ана таңдалмаған'),el('p','Баласы — '+row.learner_name+' · '+group.name+' · '+group.grade+'-сынып'),el('p',row.guardian_email||''));
      if(row.student)learnerItem.append(button('Хат жазу',()=>startChat(group.id,row.student),true));
      if(row.guardian_approved)parentItem.append(button('Хат жазу',()=>startChat(group.id,row.guardian_request),true));
      if (row.guardian_approved) parentItem.append(el('p','Сыныпқа қосылған'));
      const edit = formIn(reveal(parentItem,row.guardian_email ? 'Ата-ананы өзгерту' : 'Ата-ана қосу'),'Сақтау',async()=>{
        await rpc('change_roster',{p_roster:row.id,p_action:'set_guardian',p_parent:lookup.selected()});
        await refreshRoster();
        message.textContent = 'Ата-ана жаңартылды.';
      });
      const lookup = personLookup(edit.form,group,'guardian');
      edit.form.append(edit.submit);
      if (row.guardian_email) parentItem.append(button('Байланысты ажырату',async()=>{
        if (!confirm('Бұл ата-ананың оқушы нәтижелеріне қолжетімділігі алынады. Жалғастырасыз ба?')) return;
        await rpc('change_roster',{p_roster:row.id,p_action:'clear_guardian'});
        await refreshRoster();
        message.textContent = 'Ата-ана байланысы ажыратылды.';
      },true));
      guardianRows.append(parentItem);
    }
  }
  await refreshRoster(roster);
  if (revision !== navigationRevision) return;
  const resources = panel('КТЖ, оқулықтар және грамматикалық тақырыптар', card);
  const edit = formIn(resources, 'Сақтау', async () => {
    await rpc('materials', { p_class: group.id, p_text: text.value });
    message.textContent = 'Оқу материалдары сақталды.';
  });
  const text = field(edit.form, 'Оқу материалдарына қысқаша ескертпе', { type: 'textarea', required: false, maxlength: 20000 });
  text.value = materials || '';
  edit.form.append(edit.submit);
  const loadMaterials = materialFiles(resources, group);
  const assignmentCard = panel('Жарияланған тапсырмалар', card);
  const filters = el('div','','dashboard-filters');
  const search = field(filters,'Тақырыпты іздеу',{type:'search',required:false});
  const status = field(filters,'Күйі',{required:false, options:{'':'Барлығы',scheduled:'Жоспарланған',open:'Ашық',closed:'Жабылған'}});
  const assignmentRows = el('div');
  assignmentCard.append(filters, assignmentRows);
  let currentAssignments = assignments;
  const assignmentStatus = (row, now) => Date.parse(row.opens)>now ? 'scheduled' : Date.parse(row.closes)<=now ? 'closed' : 'open';
  const calendarSignature = rows => {
    const now=Date.now();
    return JSON.stringify(rows.map(row=>[row,assignmentStatus(row,now)]));
  };
  let lastAssignments = calendarSignature(assignments);
  let assignmentRequest = 0;
  const archiveAssignment = async row => {
    if (!confirm('«' + row.topic + '» тапсырмасын мұрағатқа жібересіз бе? Жауаптар мен бағалар сақталады.')) return;
    await rpc('archive',{p_kind:'homework',p_id:row.id,p_restore:false});
    await refreshAssignments();
    message.replaceChildren(document.createTextNode('Тапсырма мұрағатталды. '),button('Қайтару',async()=>{
      await rpc('archive',{p_kind:'homework',p_id:row.id,p_restore:true});
      await refreshAssignments();
      message.textContent='Тапсырма қалпына келтірілді.';
    },true));
  };
  function renderAssignments() {
    const now = Date.now();
    assignmentRows.replaceChildren();
    showCalendar(assignmentRows,currentAssignments.filter(row => {
      const state = assignmentStatus(row,now);
      return (!status.value || status.value === state) && row.topic.toLocaleLowerCase('kk').includes(search.value.trim().toLocaleLowerCase('kk'));
    }),false,archiveAssignment,refreshAssignments);
  }
  async function refreshAssignments() {
    const request = ++assignmentRequest;
    const current = await rpc('teacher_homework',{p_class:group.id});
    if(request!==assignmentRequest || revision!==navigationRevision)return;
    const next = calendarSignature(current);
    if (next === lastAssignments) return;
    currentAssignments=current;
    lastAssignments=next;
    renderAssignments();
  }
  search.addEventListener('input',renderAssignments);
  status.addEventListener('change',renderAssignments);
  renderAssignments();
  resultsRefresh=setInterval(()=>{
    if (!document.hidden) refreshAssignments().catch(error=>{if(revision===navigationRevision)showError(error)});
  },10000);
  const composer = panel('Тапсырма жасау', card);
  assignmentForm(composer, group, loadMaterials, async()=>{
    if(revision!==navigationRevision)return;
    await refreshAssignments();
    if(revision===navigationRevision)tabBar.querySelector("button").click();
  });
  const tabBar = tabs([
    ['Тапсырмалар', assignmentCard], ['Жаңа тапсырма', composer],
    ['Оқушылар', rosterCard], ['Ата-аналар', parents], ['Оқу материалдары', resources],
  ],next==='learners'?'Оқушылар':next==='parents'?'Ата-аналар':'Тапсырмалар');
  card.prepend(tabBar);
  void rpc('report').then(results=>{
    if(revision===navigationRevision)noticeCenter(assignments,results,'teacher');
  }).catch(error=>{if(revision===navigationRevision)showError(error)});
}


function choiceEditor(parent){
 const wrap=el('div','','choice-editor');wrap.append(el('strong','Жауап нұсқалары'));
 const list=el('div');wrap.append(list);parent.append(wrap);
 let locked=false,required=true;
 const add=button('Нұсқа қосу',()=>{if(list.children.length<10)row('');},true);wrap.append(add);
 function row(value){const label=el('label','','choice-line');label.append(el('b',String.fromCharCode(65+list.children.length)));const input=el('input');input.value=value;input.required=required;input.maxLength=300;input.readOnly=locked;label.append(input);list.append(label);}
 return {parentElement:wrap,get value(){return [...list.querySelectorAll('input')].map(c=>c.value).join('\n')},set value(v){list.replaceChildren();v.split('\n').filter(Boolean).forEach(row);},set readOnly(v){locked=v;for(const c of list.querySelectorAll('input'))c.readOnly=v;add.hidden=v;},set required(v){required=v;for(const c of list.querySelectorAll('input'))c.required=v;}};
}

function validSortCard(word, boxes, answer) {
  return word.length<=24 && /^\p{Script=Cyrillic}+(?:-\p{Script=Cyrillic}+)?$/u.test(word) &&
    boxes.length>=2 && boxes.length<=4 && boxes.includes(answer) &&
    boxes.every(box=>box.length<=28 && /^\p{Script=Cyrillic}+(?:[ -]\p{Script=Cyrillic}+){0,2}$/u.test(box));
}
function assignmentForm(card, group, loadMaterials, onPublished) {
  card.append(el('p', 'Ашылу және жабылу уақыты Қазақстан уақытымен (UTC+5) көрсетіледі.'));
  const questions = [];
  let busy = false;
  let draftContext;
  const draftKey='komektap-draft-v2:'+session.user.id+':'+group.id;
  let restoring=true;
  const { form, submit } = formIn(card, 'Тапсырманы жариялау', async () => {
    const immediate=startMode.value==='now';
    if(!closes.valid()||(!immediate&&!opens.valid()))return;

    if (busy || draftContext !== context() || !questions.length) throw new Error('Алдымен тапсырманы генерациялаңыз.');
    if(mode.value==='game')validateGames();
    if(mode.value==='game'&&questions.some((q,i)=>sequence[i]==='sort'&&!validSortCard(q.prompt.value,q.choices.value.split('\n'),q.answer.value)))throw new Error('Сұрыптау ойынының бұрынғы жобасын жаңадан жасаңыз. Карточкада бір сөз, қораптарда қысқа санат атаулары болуы керек.');
    const selectedFormat = baseFormat(format.value);
    await rpc('assign_generated', { p_class: group.id, p_topic: topic.value, p_rule: (mode.value==='game' ? 'Ойын бағыты · '+sequence.join(',')+'\nОйын топтары · '+sortGroups.join(',')+'\n' : '') + rule.value,
      p_opens:immediate?'now':new Date(opens.value+'+05:00').toISOString(),p_closes:new Date(closes.value+'+05:00').toISOString(),
      p_format: selectedFormat, p_questions: questions.map((q,index) => ({
        prompt: q.prompt.value + (mode.value==='game' && ['span','magnet'].includes(sequence[index])?'\n◇ '+JSON.stringify(q.answer.value.trim().split(sequence[index]==='span'?/\s+/:/\s*\+\s*/).sort((x,y)=>x.localeCompare(y))):''), answer: selectedFormat === 'survey' ? 'Қатысу' : mode.value==='game'&&sequence[index]==='magnet'?q.answer.value.replace(/\s*\+\s*/g,'+').trim():mode.value==='game'&&sequence[index]==='span'?q.answer.value.trim().replace(/\s+/g,' '):q.answer.value,
        explanation: q.explanation.value, choices: q.choices.value.split('\n').map(item => mode.value==='game'&&sequence[index]==='magnet'?item.trim().replace(/\s*\+\s*/g,'+'):mode.value==='game'&&sequence[index]==='span'?item.trim().replace(/\s+/g,' '):item.trim()).filter(Boolean),
      })) });
    form.reset();
    sequence.splice(0);
    sortGroups.splice(0);
    questions.splice(0);
    list.replaceChildren();
    opens.clear();
    closes.clear();
    draftContext = undefined;
    syncMode();
    syncSequence();
    updateDraftState();
    try{localStorage.removeItem(draftKey)}catch{}
    try{
      await onPublished();
      message.textContent='Тапсырма жарияланды.';
    }
    catch{message.textContent='Тапсырма жарияланды. Тізімді жаңарту үшін «Тапсырмалар» бөліміне өтіңіз.'}
  });

  const mode=field(form,'1. Орындау тәсілі',{options:{'':'Таңдаңыз',standard:'Тапсырма',game:'Ойын арқылы'}});
  const format = field(form,'Тапсырма форматы',{options:{'':'Форматты таңдаңыз',...taskKinds,...Object.fromEntries(Object.entries(missions).map(([k,v])=>[k,v[0]]))}});
  for(const option of format.options)if(missions[option.value])option.hidden=true;
  const gameGallery=el('div','','game-gallery');gameGallery.hidden=true;
  gameGallery.append(el('h3','Ойын үлгісін таңдаңыз'),el('p','Ойындарды таңдаңыз, тақырыпты жазыңыз — сөздер мен жауаптарды ЖИ өзі жасайды.','field-hint'));
  const sequence=[];
  const sortGroups=[];
  const symbols={sort:'bridge',wire:'spark',span:'book',catchword:'search',magnet:'lab',room:'lock'};
  const itinerary=el('ol','','itinerary');
  const newGroup=()=>String(Date.now())+Math.random().toString(36).slice(2,7);
  function syncSequence(){
    itinerary.replaceChildren();
    const stages=[];
    for(let i=0;i<sequence.length;){
      const start=i,group=sortGroups[i],key=sequence[i];
      while(i<sequence.length&&sortGroups[i]===group)i++;
      stages.push({start,end:i,group,key});
    }
    stages.forEach(({start,end,group,key},index)=>{
      const li=el('li','','game-stage-row');
      li.append(el('strong',(index+1)+'. '+missions[key][0]+' · 3 кезең'));
      const actions=el('div','','game-stage-actions');
      const move=direction=>{
        const other=stages[index+direction];if(!other)return;
        const entries=sequence.splice(start,end-start),ids=sortGroups.splice(start,end-start);
        const target=direction<0?other.start:other.end-(end-start);
        sequence.splice(target,0,...entries);sortGroups.splice(target,0,...ids);changed();
      };
      const order=field(actions,'Реті',{options:Object.fromEntries(stages.map((_,i)=>[i,i+1]))});order.value=index;order.onchange=()=>move(Number(order.value)-index);
      const remove=button('× Жою',()=>{
        sequence.splice(start,end-start);sortGroups.splice(start,end-start);changed();
      },true);
      remove.classList.add("remove-game");remove.querySelector("svg")?.remove();actions.append(remove);li.append(actions);itinerary.append(li);
    });
    for(const tile of gameGallery.querySelectorAll('[data-game]')){
      const positions=stages.flatMap((g,i)=>g.key===tile.dataset.game?[i+1]:[]);
      tile.dataset.positions=positions.join(', ');tile.setAttribute('aria-pressed',String(!!positions.length));
    }
    if(mode.value==='game'){format.value=sequence[0]||'';count.value=sequence.length||'';count.readOnly=true;}else count.readOnly=false;
  }
  function changed(){syncSequence();updateDraftState();persistDraft();}
  for(const [key,game] of Object.entries(missions)){
    const choice=button('',()=>{
      const n=['sort','wire'].includes(key)?9:3;
      if(sequence.length+n>30)throw new Error('Ең көбі 30 сөз/кезең.');
      const groupId='v3'+newGroup();
      for(let i=0;i<n;i++){sequence.push(key);sortGroups.push(groupId);}
      changed();
    },true);
    choice.className='secondary game-choice';choice.dataset.game=key;
    const cover=el('span','','game-art mission');cover.dataset.scene=String(Object.keys(missions).indexOf(key));
    const props={sort:['кітап','Жалқы есім','Жалпы есім'],wire:['кітап','оқулық'],span:['Мен','кітап','оқыдым'],catchword:['бала','қала','🧺'],magnet:['бала','+лар','балалар'],room:['🔒','1','2','3']};
    const scene=el('span','','cover-props cover-'+key);
    for(const word of props[key])scene.append(el('span',word,'cover-object'));
    const art=el('span','','playfield');art.style.backgroundImage='url(./games/art/'+key+'.jpg)';cover.append(art,scene);
    choice.append(cover,icon(symbols[key]),el('strong',game[0]),el('span',game[1].split('.')[0]),el('small','+ Ойынды қосу'));gameGallery.append(choice);
  }
  gameGallery.append(itinerary);
  function syncMode(reset=false){
    gameGallery.hidden=mode.value!=='game';format.parentElement.hidden=!gameGallery.hidden;
    count.parentElement.hidden=!gameGallery.hidden;count.disabled=!gameGallery.hidden;
    editor.hidden=false;rule.parentElement.hidden=!gameGallery.hidden;
    generate.textContent=mode.value==='game'?'✦ Ойынды автоматты жасау':'Генерациялау';
    if(reset){format.value='';count.value='';}syncSequence();syncStart();}
  mode.addEventListener('change',()=>{syncMode(true);updateDraftState();});
  form.append(gameGallery);
  form.append(el('h3','2. Тақырып пен деңгей'));
  const topic=field(form,'Тақырып');
  const difficulty=field(form,'Қиындық деңгейі',{options:{'':'Деңгейді таңдаңыз',easy:'Оңай',medium:'Орташа',hard:'Қиын'}});
  form.append(el('h3','3. Орындау уақыты'));

  const startMode=field(form,'Қашан ашылады?',{options:{scheduled:'Белгіленген уақытта ашу',now:'Жариялағанда бірден ашу'}});
  const timeNote=el('p','','field-hint');form.append(timeNote);
  const opens=calendarInput(form,'Ашылуы'),closes=calendarInput(form,'Аяқталуы');
  const minutesInput=field(form,'Орындау ұзақтығы (минут)',{type:'number'});
  Object.assign(minutesInput,{min:'1',max:'240',step:'1',value:''});
  function syncStart(){
    const now=startMode.value==='now';

    for(const [picker,hidden] of [[opens,now],[closes,false]]){picker.section.hidden=hidden;for(const input of picker.section.querySelectorAll('input,button'))input.disabled=hidden;}
    minutesInput.parentElement.hidden=minutesInput.disabled=true;
    timeNote.textContent='Аяқталу күні мен уақытын көрсетіңіз (Қазақстан уақыты). Мерзім біткенде тапсырма жабылады.';
  }
  startMode.addEventListener('change',syncStart);
  const durations=el('div','','duration-options');durations.append(el('span','Ұзақтығы:'));
  for(const minutes of [15,30,45,60])durations.append(button(minutes+' минут',()=>{
    if(startMode.value!=='now'&&!opens.valid())return;
    const date=new Date((startMode.value==='now'?Date.now():Date.parse(opens.value+'+05:00'))+minutes*60000+5*3600000);
    closes.value=date.toISOString().slice(0,16);form.dispatchEvent(new Event('input',{bubbles:true}));
  },true));
  form.append(durations);syncStart();
  const count = field(form, 'Сұрақ саны', { type: 'number' });
  Object.assign(count, { min: '1', max: '30', step: '1', value: '' });
  const draft = el('div');
  const curriculum = el('div');
  const rule = field(draft, 'Ереже және анықтама', { type: 'textarea', maxlength: 10000 });
  const sources = el('div');
  const list = el('div');
  const preview = el('div','','game-preview');
  const previewStage = el('div','','game-preview-stage');
  const editor = el('details','','game-editor');editor.append(el('summary','Кезеңдердің мәтінін өзгерту'),list);
  const context = () => JSON.stringify([mode.value,mode.value==='game'?[sequence,sortGroups]:[],topic.value.trim(), format.value, Number(count.value),difficulty.value]);
  function updateDraftState() {
    const current = draftContext === context();
    draft.hidden = !current;
    if(current) refreshPreview();
    submit.disabled = !current || busy;
    for (const node of draft.querySelectorAll('button')) node.disabled = busy;
  }
  async function requestDraft(row,amount=1) {
    if(busy)return;
    for(const control of [mode,topic,difficulty,count]) if(!control.reportValidity())return;
    if(!format.value)throw new Error('Тапсырма форматын немесе ойын үлгісін таңдаңыз.');
    const rowIndex=row?questions.indexOf(row):-1;
    const partialSort=row&&amount===1&&mode.value==='game'&&sequence[rowIndex]==='sort';
    const expectedBoxes=partialSort?questions[rowIndex].choices.value.split('\n').map(x=>x.trim()).filter(Boolean):null;
    const expectedCount=row?amount:Number(count.value);
    const expected = context();
    const currentTopic = topic.value.trim();
    const difficultyLabel = difficulty.selectedOptions[0].textContent;
    const kind = format.value;
    const selectedFormat = baseFormat(kind);
    busy = true;
    activity.hidden = false;
    activity.textContent = 'Материалдар оқылып жатыр…';
    generate.textContent = 'Дайындалуда…';
    updateDraftState();
    message.textContent = 'КТЖ, оқулықтар мен интернет деректері қаралып жатыр…';
    try {
      const materials = await loadMaterials(currentTopic);
      activity.textContent = currentTopic + (row ? ' · Сұрақ жаңартылып жатыр…' : ' · '+count.value+' сұрақ жасалып жатыр…');
      const make=(instruction,n,gameKind)=>generateDraft({classId:group.id,topic:currentTopic,gameKind,format:'Қиындық: '+difficultyLabel+' · '+instruction,count:n,materials,replace:row?.prompt.value,teacherNote:teacherNote.value.trim(),mode:selectedFormat==='survey'?'survey':['test','match'].includes(selectedFormat)?'choice':'text'});
      let result;
      if(mode.value==='game'){
        const keys=row?sequence.slice(questions.indexOf(row),questions.indexOf(row)+amount):[...sequence];
        const ordered=new Array(keys.length);
        const batches=keys.map((key,i)=>key+':'+sortGroups[row?questions.indexOf(row):i]);
        for(const batch of new Set(batches)){
          const key=batch.split(':')[0];
          const indexes=batches.map((value,i)=>value===batch?i:-1).filter(i=>i>=0);
          const instruction=missions[key][1]+(key==='wire'?' prompt тек қысқа атау, сұрақ емес. Әр үш жұп бірмәнді, жауаптары әртүрлі болсын. Мысалы қала — Алматы, өзен — Ертіс, тау — Алатау.':'')+(key==='sort'?' Барлық '+indexes.length+' сөзге бірдей 2–4 санатты choices өрісіне жаз. prompt өрісінде бір сөз, answer өрісінде санаттардың бірі болсын.':'')
            +(expectedBoxes?' Мына санаттарды өзгертпей пайдалан: '+expectedBoxes.join(', ')+'.':'');
          const part=await make(instruction,indexes.length,key);
          if(key==='sort'){
            const boxes=part.questions[0]?.choices || [];
            if(!part.questions.length||part.questions.some(q=>!validSortCard(q.prompt,q.choices,q.answer)||q.choices.join('|')!==boxes.join('|')))
              throw new Error('ЖИ сұрыптауға сай карточкалар құра алмады. Қайта жасап көріңіз.');
            if(expectedBoxes&&JSON.stringify([...expectedBoxes].sort())!==JSON.stringify([...boxes].sort()))
              throw new Error('Жаңа сөз бұрынғы санаттарға сай құрастырылмады. Қайта байқап көріңіз.');
          }
          if(part.questions.length!==indexes.length)throw new Error('Кезең саны сәйкес келмеді. Қайта генерациялаңыз.');
          result=result||part;indexes.forEach((idx,j)=>ordered[idx]=part.questions[j]);
        }
        result={...result,questions:ordered};
      }else result=await make(taskKinds[kind],row?1:Number(count.value));
      if (expected !== context()) throw new Error('Тапсырма параметрлері өзгерді. Қайта генерациялаңыз.');
      if(!Array.isArray(result.questions)||result.questions.length!==expectedCount)
        throw new Error('Жауаптағы тапсырма саны сәйкес келмеді. Қайта байқап көріңіз.');
      if (row) {
        result.questions.forEach((item,j)=>fillQuestion(questions[rowIndex+j],item));
      } else {
        questions.length = 0;
        list.replaceChildren();
        rule.value = result.rule;
        for (const item of result.questions) addQuestion(item);
        curriculum.replaceChildren();
        if (result.period) curriculum.append(el('p', 'Кезең · ' + result.period));
        if(result.objective)curriculum.append(el('p', 'Оқу мақсаты · ' + result.objective));
        if (result.evidence) curriculum.append(el('p', result.evidence));
        sources.replaceChildren();
        if (result.searchNote) sources.append(el('p', result.searchNote));
        for (const source of result.sources) {
          const link = el('a', source.title);
          link.href = source.url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          const line = el('p');
          line.append(link);
          sources.append(line);
        }
        draftContext = expected;
      }
      message.textContent = row ? 'Сұрақ ауыстырылды.' : 'Тапсырма дайын. Тексеріп, жариялай аласыз.';
    } finally {
      busy = false;
      activity.hidden = true;
      generate.textContent = mode.value==='game'?'✦ Ойынды автоматты жасау':'Генерациялау';
      updateDraftState();
      persistDraft();
    }
  }
  function validateGames(){
    const seen=new Set();
    for(let i=0;i<questions.length;i++){
      const key=sequence[i],q=questions[i],p=q.prompt.value.trim(),a=q.answer.value.trim(),opts=q.choices.value.split('\n').map(x=>x.trim()).filter(Boolean);
      if(!sortGroups[i]?.startsWith('v3'))throw Error('Ескі жобадағы ойындарды қайта таңдаңыз.');
      if(!p||p.length>170||!a||!opts.includes(a)||new Set(opts).size!==opts.length||seen.has(JSON.stringify([key,p,a]))||
          key==='catchword'&&(opts.length>4||opts.some(x=>x.length>18||/\s/.test(x)))||
          key==='room'&&opts.some(x=>x.length>32)||
          key==='span'&&!/^(\S+\s+){2,6}\S+$/.test(a)||
          key==='magnet'&&!a.includes('+')||
          key==='sort'&&!validSortCard(p,opts,a))throw Error((i+1)+'-тапсырманы тексеріңіз немесе қайта құрастырыңыз.');
      seen.add(JSON.stringify([key,p,a]));
      if(key==='sort'&&i%3!==2){
        const next=questions[i+1]?.choices.value.split('\n').map(x=>x.trim()).filter(Boolean);
        if(JSON.stringify([...opts].sort())!==JSON.stringify(next?.sort()))throw Error((i+1)+'-тапсырма: бір кезеңдегі сөздердің санаттары бірдей болуы керек.');
      }
      if(key==='wire'&&i%3===0){
        const pairs=questions.slice(i,i+3),values=pairs.map(q=>q.answer.value.trim());
        if(new Set(values).size!==3||new Set(pairs.map(q=>q.prompt.value.trim())).size!==3||pairs.some(q=>q.prompt.value.length>28||q.answer.value.length>28))throw Error((i+1)+'-жұптан бастап үш қысқа, әртүрлі сәйкестік керек.');
        for(const pair of pairs)pair.choices.value=values.join('\n');
      }
    }
  }
  async function previewGame(){
    validateGames();
    const active=questions.map((q,i)=>({id:String(i+1),prompt:q.prompt.value+(['span','magnet'].includes(sequence[i])?'\n◇ '+JSON.stringify(q.answer.value.trim().split(sequence[i]==='span'?/\s+/:/\s*\+\s*/).sort((a,b)=>a.localeCompare(b))):''),choices:q.choices.value.split('\n').filter(Boolean)}));
    const revision=navigationRevision;
    const {runMission}=await import('./mission.mjs?v=school8');
    if(revision!==navigationRevision)return;
    const overlay=el('div','','game-preview-overlay');
    const previewCard=panel('Ойын көрінісі',overlay);
    document.body.append(overlay);
    const closes='infinity';
    const answers={};
    let cleanup=()=>{};
    const close=()=>{cleanup();overlay.remove();};
    cleanup=runMission({card:previewCard,work:{rule:'Ойын бағыты · '+sequence.join(',')+'\nОйын топтары · '+sortGroups.join(','),closes,questions:active},
      id:'preview',answers,el,button,rpc:async(_name,args)=>{
        const index=Number(args.p_question)-1, answer=questions[index].answer.value.trim();
        return args.p_move===(sequence[index]==='magnet'?answer.replace(/\s*\+\s*/g,'+'):sequence[index]==='span'?answer.replace(/\s+/g,' '):answer);
      },
      save:async()=>0,route:async()=>close(),showError,counter:el('span')});
  }
  function refreshPreview(){
    preview.replaceChildren();
    if(mode.value!=='game'||!questions.length)return;
    preview.append(el('h3','Оқушы көретін ойын'));
    for(let i=0,stage=1;i<sequence.length;stage++){
      const key=sequence[i],groupId=sortGroups[i],first=i;
      while(i<sequence.length&&sortGroups[i]===groupId)i++;
      const q=questions[first];if(!q)continue;
      const tile=el('article','','game-preview-tile');
      tile.classList.add('mission');tile.dataset.scene=String(Object.keys(missions).indexOf(key));
      const art=el('div','','playfield');art.style.backgroundImage='url(./games/art/'+key+'.jpg)';tile.append(art);
      tile.append(el('span',stage+'-ойын'+' · 3 кезең'),el('strong',missions[key][0]),el('small',key==='sort'?'Сөздерді тиісті қорапқа сүйреп апар':q.prompt.value.split('\n◇ ')[0]));
      if(groupId.startsWith('v3')&&questions.length===sequence.length){
        const size=(i-first)/3;
        for(let j=0;j<3;j++)tile.append(button((j+1)+'-кезеңді қайта құру',()=>requestDraft(questions[first+j*size],size),true));
      }
      preview.append(tile);
    }
    preview.append(button('Ойынды алдын ала ойнау',previewGame));
  }
  const teacherNote = field(form, 'Қосымша нұсқаулық', { type: 'textarea', required: false, maxlength: 2000 }); teacherNote.placeholder = 'Мысалы: тек жалқы және жалпы есімді оқыт, басқа тақырыпты қоспа.'; const generate = button('✦ ЖИ арқылы ойын жасау', () => requestDraft());
  draft.prepend(curriculum);
  draft.append(sources,preview,editor,submit);
  const activity = el('div','','generation-state');
  activity.setAttribute('role','status'); activity.hidden = true;
  form.append(generate,activity,draft);
  function adapt() {
    const selected = baseFormat(format.value);
    const choiceFormat = ['test', 'match', 'survey'].includes(selected);
    for (const q of questions) {
      q.choices.parentElement.hidden = !choiceFormat;
      q.choices.required = choiceFormat;
      q.answer.parentElement.hidden = selected === 'survey';
      q.answer.required = selected !== 'survey';
    }
  }
  function fillQuestion(controls, item) {
    for (const name of ['prompt','answer','explanation','choices']) {
      controls[name].value = name === 'choices' ? item.choices.join('\n') : item[name];
      controls[name].readOnly = true;
    }
  }
  function addQuestion(item) {
    if (questions.length >= 30) return;
    const row = el('fieldset');
    row.append(el('legend', mode.value==='game' ? (questions.length+1)+'. '+missions[sequence[questions.length]][0] : 'Сұрақ ' + (questions.length + 1)));
    const controls = {
      prompt: field(row, mode.value==='game'&&sequence[questions.length]==='sort'?'Сұрыпталатын сөз':'Сұрақ немесе тапсырма', { type: 'textarea', maxlength: 2000 }),
      choices: choiceEditor(row),
      answer: field(row, 'Дұрыс жауап', { maxlength: 2000 }),
      explanation: field(row, 'Түсіндірме немесе бағалау өлшемдері', { type: 'textarea', maxlength: 2000 }),
    };
    questions.push(controls);
    fillQuestion(controls,item);
    row.append(button('Сұрақты өзгерту', () => {
      for (const input of Object.values(controls)) input.readOnly = false;
      controls.prompt.focus();
    }, true),button('Сұрақты қайта генерациялау', () => requestDraft(controls), true));
    list.append(row);
    adapt();
    refreshPreview();
  }

  const savedState=el('p','','draft-status');savedState.setAttribute('role','status');form.append(savedState);
  function persistDraft(){
    if(restoring)return;
    try{
      localStorage.setItem(draftKey,JSON.stringify({sequence,sortGroups,startMode:startMode.value,minutes:minutesInput.value,mode:mode.value,format:format.value,topic:topic.value,difficulty:difficulty.value,opens:opens.value,closes:closes.value,count:count.value,rule:rule.value,draftContext,questions:questions.map(q=>Object.fromEntries(Object.entries(q).map(([k,c])=>[k,c.value])))}));
      savedState.textContent='Сақталды · осы браузерде';
    }catch{savedState.textContent='Құрылғыға сақтау мүмкін болмады. Бетті жаппаңыз.';}
  }
  for (const input of [format,topic,count,difficulty,mode]) input.addEventListener('input',updateDraftState);
  form.addEventListener('input',persistDraft);form.addEventListener('change',persistDraft);
  try{
    const cached=JSON.parse(localStorage.getItem(draftKey)||'null');
    if(cached){
      for(const [key,input] of Object.entries({mode,format,topic,difficulty,count,rule}))input.value=cached[key]||'';
      sequence.push(...(cached.sequence||[]).filter(k=>missions[k]));
      sortGroups.push(...sequence.map((_,i)=>cached.sortGroups?.[i]||newGroup()));
      opens.value=cached.opens;closes.value=cached.closes;
      startMode.value=cached.startMode||'scheduled';minutesInput.value=cached.minutes||'';syncStart();
      for(const q of cached.questions||[])addQuestion({...q,choices:q.choices.split('\n')});
      draftContext=cached.draftContext;syncMode();savedState.textContent='Сақталған жоба қалпына келтірілді.';
    }
  }catch{savedState.textContent='Алдыңғы жобаны оқу мүмкін болмады.';}
  restoring=false;syncMode();updateDraftState();refreshPreview();
  mode.addEventListener('change',()=>{editor.open=mode.value!=='game';});
  editor.open=mode.value!=='game';
  form.addEventListener('input',()=>{if(mode.value==='game')refreshPreview();});

}

async function openWork(id) {
  const revision = ++navigationRevision;
  markView('assignments');
  clearInterval(resultsRefresh);
  const work = await rpc('open', { p_id: id });
  if (revision !== navigationRevision) return;
  if (!work) return route();
  workCleanup();
  const notices = document.querySelector('#notice-center');
  area.replaceChildren(...(notices ? [notices] : []));
  if(work.rule.startsWith('Ойын бағыты')&&!confirm('Алғашқы әрекеттер бағаланады. Қателер дәлдікті төмендетеді. Мерзім біткенде орындалмаған бөлікке ұпай берілмейді. Бастайсыз ба?'))return route('assignments');
  const card = panel(work.topic);
  const rule=work.rule.startsWith('Ойын бағыты · ')
    ?work.rule.split('\n').filter((line,index)=>index>0&&!(index===1&&line.startsWith('Ойын топтары · '))).join('\n')
    :work.rule;
  if(rule)card.append(el('p',rule,'rule'));
  const counter = el('p', '', 'timer');
  card.append(counter);
  const answers = work.answers;
  const backup='answers:'+session.user.id+':'+id;
  const isGame=work.rule.startsWith('Ойын бағыты');
  const readBackup = () => {
    try {
      const value=JSON.parse(localStorage.getItem(backup)||'null');
      return value?.answers && typeof value.answers==='object' && !Array.isArray(value.answers) ? value : null;
    } catch { return null; }
  };
  const clearBackup = () => { try { localStorage.removeItem(backup); } catch {} };
  const cached=!isGame&&readBackup();
  if(cached&&(cached.revision===work.revision||confirm('Құрылғыдағы жіберілмеген жауаптарды қалпына келтіресіз бе?'))){
    for(const {id,choices} of work.questions){
      const value=cached.answers[id];
      if(typeof value==='string'&&(!choices?.length||choices.includes(value)))answers[id]=value;
    }
  }
  else if(cached)clearBackup();
  let pending = Promise.resolve();
  let timer;
  let clock;
  let finished = false;
  function save(final) {
    const snapshot = structuredClone(answers);
    const operation = pending.then(async () => {
      work.revision = await rpc('save', { p_id: id, p_revision: work.revision, p_answers: snapshot, p_submit: final });
      if(!isGame&&JSON.stringify(readBackup()?.answers)===JSON.stringify(snapshot))clearBackup();
      if(revision===navigationRevision)message.textContent=final?'Жұмыс тапсырылды.':'Серверде сақталды.';
    });
    pending = operation.catch(showError);
    return operation;
  }
  function flush() {
    if (!timer) return pending;
    clearTimeout(timer);
    timer = undefined;
    return save(false);
  }
  const progress = el('p','','quiz-progress');
  card.append(progress);
  function updateProgress() {
    progress.textContent = 'Жауап берілді · ' + work.questions.filter(q => String(answers[q.id] ?? '').trim()).length + ' / ' + work.questions.length;
  }
  updateProgress();
  if(work.rule.startsWith('Ойын бағыты · ')){
    const {runMission}=await import('./mission.mjs?v=school8');
    if(revision!==navigationRevision)return;
    const cleanup=runMission({card,work,id,answers,el,button,rpc,save,route,showError,counter});
    const deadline=Date.parse(work.closes);
    const end=Number.isFinite(deadline)?setInterval(()=>{if(Date.now()>=deadline){clearInterval(end);route().catch(showError);}},300):undefined;
    workCleanup=()=>{cleanup();clearInterval(end)};return;
  }
  for (const [index, question] of work.questions.entries()) {
    const box = el('fieldset','','quiz-question');
    box.append(el('legend',(index+1)+'-сұрақ'),el('h3',question.prompt));
    const record = value => {
      if (finished) return;
      answers[question.id] = value;
      updateProgress();
      try {
        localStorage.setItem(backup,JSON.stringify({revision:work.revision,answers}));
        message.textContent='Құрылғыда сақталды.';
      } catch { message.textContent='Жауап серверге жіберіліп жатыр.'; }
      clearTimeout(timer);
      timer = setTimeout(() => { void flush().catch(showError); },160);
    };
    if(question.choices?.length) {
      for(const choice of question.choices) {
        const label=el('label','','quiz-option');
        const radio=el('input');
        radio.type='radio'; radio.name='q-'+question.id; radio.checked=answers[question.id]===choice;
        radio.onchange=()=>record(choice);
        label.append(radio,el('span',choice));box.append(label);
      }
    } else {
      const input=field(box,'Жауабыңыз',{type:'textarea',maxlength:2000});
      input.value=answers[question.id] || ''; input.oninput=()=>record(input.value);
    }
    card.append(box);
  }
  const submit = button('Тапсыру', async () => {
    finished = true;
    const inputs=[...card.querySelectorAll('input,textarea')];
    inputs.forEach(input=>{input.disabled=true});
    clearTimeout(timer);
    timer = undefined;
    try { await save(true); }
    catch (error) {
      finished=false;
      inputs.forEach(input=>{input.disabled=false});
      throw error;
    }
    if(revision===navigationRevision)await route('assignments');
  });
  card.append(submit, button('Күнтізбеге оралу', async () => { if (!finished) await flush(); await route(); }, true));
  function updateClock() {
    const deadline=Date.parse(work.closes);
    if(!Number.isFinite(deadline))return;
    const second = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    if (second) {
      counter.textContent = Math.floor(second / 60) + ':' + String(second % 60).padStart(2,'0');
      return;
    }
    finished = true;
    clearInterval(clock);
    clearTimeout(timer);
    timer = undefined;
    void pending.then(async () => {
      if(revision!==navigationRevision)return;
      await route('results');
      if(view==='results')message.textContent='Тапсырма уақыты аяқталды.';
    }).catch(showError);
  }
  if (Number.isFinite(Date.parse(work.closes))) clock = setInterval(updateClock, 250);
  workCleanup = () => { clearInterval(clock); void flush().catch(showError); };
  if(cached&&readBackup())void save(false).catch(showError);
  updateClock();
}

function familyPage(){
 const card=panel('Баламды қосу');
 card.append(el('p','Мұғалім балаңызды тіркелген поштаңызға байланыстырған соң, оны осы жерден таба аласыз.'));
 const mail=field(card,'Баланың тіркелген поштасы',{type:'email'}),result=el('div');
 mail.oninput=()=>result.replaceChildren();
 card.append(button('@gmail.com',()=>{
   const value=mail.value.trim();
   if(value&&!value.includes('@'))mail.value=value+'@gmail.com';
   result.replaceChildren();mail.focus();
 },true),button('Іздеу',async()=>{
   if(!mail.reportValidity())return;
   const address=mail.value;
   const [child]=await rpc('family',{op:'find',mail:address});
   if(address!==mail.value)return;
   result.replaceChildren(child
     ?button(child.name+' · Баламның сыныбын ашу',()=>route('classes'))
     :el('p','Бала табылмады. Мұғалімге өзіңіздің тіркелген поштаңызды беріңіз.'));
 }),result);
}
let chatTarget;
function startChat(c,id){chatTarget={c,id};return route('chat')}
async function chatPage(revision){
 const contacts=await rpc('chat');if(revision!==navigationRevision)return;
 const card=panel('Жеке хаттар');
 if(!contacts.length){card.append(el('p','Сыныпқа қосылғаннан кейін хат алмасуға болады.'));return}
 const pick=field(card,'Сынып және алушы',{options:Object.fromEntries(contacts.map((x,i)=>[i,x.label+' · '+roles[x.role]+' · '+x.name]))});
 const pane=el('div');card.append(pane);
 const index=contacts.findIndex(x=>x.c===chatTarget?.c&&x.id===chatTarget.id);chatTarget=null;if(index>=0)pick.value=index;
 async function open(){
  clearInterval(resultsRefresh);pane.replaceChildren();
  const person=contacts[pick.value],feed=el('div','','chat-feed'),key='dm:'+session.user.id+person.c+person.id;
  let serial=0,blocked=false,previous='',updating=false,polling=false;
  const block=button('Бұғаттау',()=>sync(blocked?'unblock':'block'),true);
  pane.append(block,feed);
  const {form,submit}=formIn(pane,'Жіберу',async()=>{
   const body=input.value;await sync('send',body);
   if(input.value===body){input.value='';sessionStorage.removeItem(key)}
  });
  const input=field(form,'Хабарлама',{type:'textarea',maxlength:2000});input.value=sessionStorage.getItem(key)||'';input.oninput=()=>sessionStorage.setItem(key,input.value);form.append(submit);
  async function sync(op='read',msg){
   if(op==='read'&&(updating||polling))return;
   if(op!=='read'&&updating)throw Error('Алдыңғы әрекет аяқталып жатыр.');
   if(op==='read')polling=true;else updating=true;
   const ticket=++serial;
   let data;
   try{data=await rpc('chat',{grp:person.c,peer:person.id,op,msg})}
   finally{if(op==='read')polling=false;else updating=false}
   if(!feed.isConnected||ticket!==serial||revision!==navigationRevision)return;
   blocked=data.blocked;block.textContent=blocked?'Бұғаттан шығару':'Бұғаттау';
   const json=JSON.stringify(data.messages);if(previous===json)return;
   const wasAtBottom=previous===''||feed.scrollHeight-feed.scrollTop-feed.clientHeight<32;
   const previousScroll=feed.scrollTop;
   previous=json;feed.replaceChildren();
   for(const m of data.messages){
    const line=el('article','',m.mine?'mine':'');line.append(el('small',new Date(m.ts).toLocaleString('kk-KZ')),el('p',m.body));
    if(!m.mine)line.append(m.reported?el('span','Шағым тіркелді'):button('Шағымдану',()=>confirm('Шағым тіркейсіз бе?')&&sync('report',m.id),true));feed.append(line);
   }
   feed.scrollTop=wasAtBottom||op==='send'?feed.scrollHeight:previousScroll;
  }
  await sync();
  if(feed.isConnected&&revision===navigationRevision)resultsRefresh=setInterval(()=>{
    if(!document.hidden)sync().catch(error=>{if(feed.isConnected&&revision===navigationRevision)showError(error)});
  },6000);
 }
 pick.onchange=()=>open().catch(showError);await open();
}
let routeProfile;
async function route(next=view==='profile'?'home':view){
 const request=Symbol();area.loading=request;
 const indicator=setTimeout(()=>{if(area.loading===request)area.classList.add('loading')},180);
 try{await renderRoute(next)}finally{clearTimeout(indicator);if(area.loading===request){area.loading=null;area.classList.remove('loading')}}
}
async function renderRoute(next){
  const revision = ++navigationRevision;
  if (typeof next !== 'string') next = 'home';

  markView(next);
  workCleanup();
  clearInterval(resultsRefresh);
  account.replaceChildren();
  area.replaceChildren();
  sessionStorage.setItem('practice-user',session?.user.id||'guest');
  if (!session) { navigation(null); markView('home'); return signIn(); }
  account.append(button('Профиль', () => settings(), true), button('Шығу', async () => {
    await authCall(client.auth.signOut({ scope: 'local' }));
    session = null;
    await route('home');
  }));
  const owner=session.user.id;
  if (routeProfile?.owner!==owner) {
    const request={owner,promise:rpc('profile')};routeProfile=request;
    request.promise.catch(()=>{if(routeProfile===request)routeProfile=null});
  }
  const profile = await routeProfile.promise;
  if (revision !== navigationRevision) return;
  if(sidebar.dataset.owner!==session.user.id+profile?.role||sidebar.hidden){navigation(profile?.role);sidebar.dataset.owner=session.user.id+profile?.role;}
  markView(next);
  if (!profile) {routeProfile=null;return profileForm();}
  if(next==='home') title.textContent=roles[profile.role]+' кабинеті';
  if(next==='chat')return chatPage(revision);
  if(next==='results'){
    const rows=await rpc('report');
    if(revision!==navigationRevision)return;
    watchResults(await showResults(rows),rows);return;
  }
  if(next==='family')return profile.role==='guardian'?familyPage():route('home');
  if (profile.role === 'teacher') {
    if (!profile.approved) {
      panel('Мұғалім мәртебесі').append(el('p', 'Тіркелу сақталды. Сынып ашу үшін жоба әкімшісінің растауы қажет.'));
      return;
    }
    return teacher(next, revision);
  }
  const [memberships,schedule]=await Promise.all([
    rpc('membership'),rpc(profile.role==='student'?'calendar':'family_calendar')
  ]);
  const results=[];
  if(revision===navigationRevision && next==='notifications'){
    const report=await rpc('report');
    if(revision===navigationRevision)noticeCenter(schedule,report,profile.role);
    return;
  }

  if (revision !== navigationRevision) return;
  if (profile.role === 'student') {
    const card = panel('Менің сыныптарым');card.hidden=!['home','classes'].includes(next);
    card.append(el('p', memberships.length ? memberships.map(row => row.class).join(', ') : 'Мұғалім тіркелген поштаңызды сынып тізіміне қосқанда сынып осы жерде көрінеді.'));
    const current = schedule.filter(row => row.status === 'open').sort((a,b)=>a.closes.localeCompare(b.closes));
    const priority = panel('Қазір орындауға болады');priority.hidden=next!=='home';if(next==='home')card.before(priority);
    if (current.length) showCalendar(priority, current, true);
    else priority.append(el('p', 'Қазір ашық тапсырма жоқ. Келесі тапсырмалар күнтізбеде көрсетілген.'));
    const calendarCard = panel('Тапсырма күнтізбесі');
    showCalendar(calendarCard, schedule, true);
    let previousSchedule = JSON.stringify(schedule);
    const resultsCard = await showResults(results);
    resultsCard.hidden=next!=='results';
    calendarCard.hidden=next!=='assignments';
    card.hidden = !['home','classes'].includes(next);
    priority.hidden = next !== 'home';
    if (next === 'classes') calendarCard.hidden = true;
    markView(next);
    noticeCenter(schedule, results, 'student');
    watchResults(resultsCard, results, async () => {
      const current = await rpc('calendar');
      if(revision!==navigationRevision)return;
      const next = JSON.stringify(current);
      if (next === previousSchedule) return;
      previousSchedule = next;
      priority.replaceChildren(el('h2', 'Қазір орындауға болады'));
      const active = current.filter(row => row.status === 'open').sort((a,b)=>a.closes.localeCompare(b.closes));
      if (active.length) showCalendar(priority, active, true);
      else priority.append(el('p', 'Қазір ашық тапсырма жоқ. Келесі тапсырмалар күнтізбеде көрсетілген.'));
      calendarCard.replaceChildren(el('h2', 'Тапсырма күнтізбесі'));
      showCalendar(calendarCard, current, true);
      const updatedResults=await rpc('report');
      if(revision===navigationRevision)noticeCenter(current,updatedResults,'student');
    });
  } else {
    const card = panel('Балаңыздың сыныбы');
    if (!memberships.length) card.append(el('p', '«Баламды қосу» бөлімінде балаңыздың поштасын таңдаңыз.'));
    card.append(button('Баламды қосу',()=>route('family'),true));
    for (const row of memberships)
      card.append(el('p', row.child + ' · ' + row.class + ' · ' + (row.approved ? 'Расталды' : 'Отбасылық байланыс расталмаған')));
    const familySchedule = schedule;
    const familyCard = panel('Балаңызға берілген тапсырмалар');
    showCalendar(familyCard, familySchedule, false);
    const familyResults = await showResults(results);
    familyResults.hidden=next!=='results';
    familyCard.hidden=!['home','assignments'].includes(next);
    card.hidden = !['home','classes'].includes(next);
    if (next === 'classes') familyCard.hidden = true;
    markView(next);
    watchResults(familyResults, results);
    noticeCenter(familySchedule, results, 'guardian');
  }
}

let recovering = false;
client.auth.onAuthStateChange((event, authSession) => {
  if (event === 'PASSWORD_RECOVERY') {
    recovering = true;
    session = authSession;
    setTimeout(() => settings(true), 0);
  }
});
authCall(client.auth.getSession()).then(data => {
  session = data.session;
  if (!recovering) return route(session && sessionStorage.getItem('komektap-class:'+session.user.id) ? 'assignments' : 'home');
}).catch(showError);
