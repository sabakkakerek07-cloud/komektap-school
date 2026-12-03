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
const games = {
  detective:['Тіл детективі','Сөйлемнен қатені тауып, дұрыс түзетуді таңда','Із'],
  bridge:['Сөз көпірі','Бос орынға лайық сөзді таңдап, сөйлемді аяқта','Көпір'],
  vault:['Шифр сандығы','Тілдік жұмбақтың шешуін тап','Құлып'],
  trail:['Оқиға жолы','Шағын оқиғаның келесі сөйлемін грамматикаға сай таңда','Аялдама'],
  lab:['Сөз зертханасы','Түбірге берілген қосымшаны жалғағандағы дұрыс тұлғаны таңда','Тәжірибе'],
  duel:['Тіл төрешісі','Екі пікірдің арасынан нақты тілдік дәлелді таңда','Раунд']
};
const missions = {
 sort:['Сөздерді сұрыпта','Берілген сөзді тиісті санатқа жікте','Қорап'],
 wire:['Сымды жалға','Берілген сөзге сәйкес жұпты тап','Тізбек'],
 span:['Сөйлем көпірі','Сөздерден сөйлем құра. Дұрыс жауап 3–7 сөзді толық сөйлем болсын','Көпір'],
 catchword:['Сөз аулаушы','Сипаттамаға сәйкес бір сөзді тап. Нұсқалар бір сөзден тұрсын','Себет'],
 magnet:['Сөз құрастыр','Түбір мен қосымшаларды құрастыр. Дұрыс жауап бөліктерге + арқылы бөлінсін, мысалы бала+лар+ға','Шеберхана'],
 room:['Құпия бөлме','Сөз жұмбағын шеш. Нұсқалар қысқа сөздер болсын','Бөлме']
};
const baseFormat = kind => (missions[kind] || games[kind]) ? 'test' : kind.startsWith('writing-') || kind === 'fill' ? 'example' :
  ['boolean', 'select'].includes(kind) ? 'test' : kind;
const statuses = { scheduled: 'Жоспарланған', open: 'Орындауға ашық', submitted: 'Тапсырылды',
  closed: 'Бағалау күтілуде', graded: 'Бағаланды', missed: 'Орындалмады' };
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
 plus:'M12 5v14M5 12h14',search:'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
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
 return /іздеу/.test(label)?'search':/Жою|тастау/.test(label)?'trash':/өзгер|өңдеу|Өңдеу/.test(label)?'edit':/оралу|Алдыңғы/.test(label)?'back':/Генера|генера/.test(label)?'spark':/Сақтау|сақтау/.test(label)?'save':/қосу|ашу/.test(label)?'plus':/Профиль|Оқушы|Ата-ана/.test(label)?'user':/күн|Күн|Бүгін|Ертең|Уақыт/.test(label)?'calendar':/Хабар/.test(label)?'bell':'arrow';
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
 const api={day,clock,section,get value(){return selected&&clock.value?selected+'T'+clock.value:''},set value(v){if(!v)return;const [d,t]=v.split('T');choose(d);clock.value=t.slice(0,5);month=new Date(d.slice(0,7)+'-01T00:00:00Z');},valid(){if(!selected){day.setCustomValidity('Күнді таңдаңыз.');day.reportValidity();return false;}return clock.reportValidity();}};
 if(initial)api.value=initial;
 return api;
}
function schoolSelection(parent,school,role,initial=''){
 const wrap=el('div','','school-selection');parent.append(wrap);
 const grade=field(wrap,'Сыныбыңыз',{options:{'':'Сыныпты таңдаңыз',...Object.fromEntries(Array.from({length:11},(_,i)=>[i+1,(i+1)+'-сынып']))}});
 const teacher=field(wrap,'Мұғаліміңіз',{options:{'':'Алдымен мектепті енгізіңіз'}});
 const note=el('p','Мұғалімді таңдау сыныпқа автоматты түрде қоспайды. Мұғалім тіркелген поштаңызды қосады.','field-hint');wrap.append(note);
 let generation=0;
 async function refresh(){const token=++generation;teacher.replaceChildren(new Option('Ізделуде…',''));try{const rows=await rpc('teacher_directory',{p_school:school.value});if(token!==generation)return;teacher.replaceChildren(new Option('Мұғалімді таңдаңыз',''));for(const row of rows)teacher.add(new Option(row.name,row.name));if(!rows.length)teacher.add(new Option('Мұғалім әлі тіркелмеген','pending'));const previous=initial.split(' · ').slice(1).join(' · ');if(rows.some(r=>r.name===previous))teacher.value=previous;}catch(e){showError(e);teacher.replaceChildren(new Option('Тізімді қайта жүктеңіз',''));}}
 school.addEventListener('change',refresh);
 const free=field(parent,'Қосымша мәлімет');
 function update(){const student=role()==='student';wrap.hidden=!student;grade.required=teacher.required=student;free.parentElement.hidden=student;free.required=!student;free.parentElement.firstChild.textContent=role()==='guardian'?'Балаңыздың толық аты-жөні':'Сабақ беретін сыныптар';}
 free.value=initial;const match=initial.match(/^(\d+)-сынып/);if(match)grade.value=match[1];
 update();if(school.value)refresh();
 return {get value(){return role()==='student'?grade.value+'-сынып · '+(teacher.value==='pending'?'Мұғалім кейін қосады':teacher.value):free.value},update,refresh};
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
  if (label && !/^[0-9✓‹›]/.test(label)) control.prepend(icon(buttonIcon(label)));
  control.onclick = async () => {
    control.disabled = true;
    message.textContent = '';
    try { await handler(); }
    catch (error) { showError(error); }
    finally { if (control.isConnected) control.disabled = false; }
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
  if (type === 'tel') { control.pattern = '[+0-9() -]{7,25}'; control.title = 'Телефон нөмірін цифрмен енгізіңіз.'; }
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
    try { await handler(); }
    catch (error) { showError(error); }
    finally { if (submit.isConnected) submit.disabled = false; }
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

function tabs(items) {
  const tabKey='komektap-tab:'+session?.user.id+':'+(sessionStorage.getItem('komektap-class:'+session?.user.id)||'home')+':'+items.map(i=>i[0]).join('|');
  const bar = el('nav', '', 'portal-tabs');
  const sections = items.map(([label, card]) => {
    const tab = button(label, () => activate(card), true);
    tab.setAttribute('aria-pressed', 'false');
    bar.append(tab);
    return { tab, card };
  });
  function activate(selected) {
    sessionStorage.setItem(tabKey,String(sections.findIndex(s=>s.card===selected)));
    for (const { tab, card } of sections) {
      const active = card === selected;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-pressed', String(active));
      card.hidden = !active;
    }
  }
  if (sections.length) activate(sections[Number(sessionStorage.getItem(tabKey))]?.card||sections[0].card);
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
  function decode(key) { return decodeURIComponent(filename(key).replaceAll('@','%')); }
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
  if (mode !== 'register') navigation.append(button('Тіркелу', () => signIn('register'), true));
  if (mode === 'login') navigation.append(button('Құпиясөзді ұмыттыңыз ба?', () => signIn('reset'), true));
  card.append(navigation);
}

async function settings(recovery = false) {
  clearInterval(resultsRefresh);
  document.querySelector('#notice-button')?.remove();
  area.replaceChildren();
  const card = panel(recovery ? 'Жаңа құпиясөз' : 'Менің профилім');
  if (!recovery) {
    const profile = await rpc('profile');
    if (profile) {
      card.append(el('p', roles[profile.role] + ' · ' + (session.user.email || '')));
      card.append(el('p', profile.full_name + ' · ' + profile.school + ' · ' + profile.region, 'profile-summary'));
      const edit = formIn(reveal(card, 'Профильді өңдеу'), 'Өзгерістерді сақтау', async () => {
        await rpc('update_profile', { p_name: name.value, p_age: Number(age.value), p_phone: phone.value,
          p_region: region.value, p_school: school.value, p_details: details.value });
        message.textContent = 'Профиль жаңартылды.';
        await settings();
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
    await route();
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
  card.append(button('Кабинетке оралу', route, true));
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
  return stamp.format(new Date(row.opens)) + ' – ' + stamp.format(new Date(row.closes));
}

function showCalendar(card, rows, student, onArchive) {
  if (!rows.length) card.append(el('p', 'Тапсырма әзірше жарияланбаған.'));
  for (const row of rows) {
    const item = el('article', '', 'task portal-task');
    item.append(el('h3', row.topic), el('p', dates(row)));
    if (student) {
      item.append(el('span', statuses[row.status], 'task-status'));
      if (row.status === 'open') item.append(button('Орындау', () => openWork(row.id)));
    }
    if (row.student_count != null) {
      item.append(el('p', 'Жауап бергені: ' + row.answered_count + ' / ' + row.student_count +
        ' · Бағаланғаны: ' + row.graded_count + ' / ' + row.student_count));
    }
    if (onArchive && row.id) item.append(button('Өңдеу / уақытын өзгерту',()=>editSchedule(row),true),button('Жою', () => onArchive(row), true));
    card.append(item);
  }
}


async function editSchedule(row){
 const dialog=el('dialog','','schedule-dialog');document.body.append(dialog);
 const closed=Date.parse(row.closes)<=Date.now();
 dialog.append(el('h2',closed?'Тапсырманы қайта беру':'Тапсырманы өңдеу'));
 dialog.append(el('p',closed?'Мерзімі өткен жұмыстың жауаптары ашылған. Бұрынғы баға сақталады; жаңа уақытпен бөлек көшірме жасалады.':'Орындалып жатқан жұмыстың аяқталуын ұзартуға болады.','field-hint'));
 const local=value=>new Date(Date.parse(value)+5*3600000).toISOString().slice(0,16);
 const {form,submit}=formIn(dialog,closed?'Көшірмені жариялау':'Сақтау',async()=>{
  if(!opens.valid()||!closes.valid())return;
  const result=await rpc('reschedule',{p_id:row.id,p_topic:topic.value,p_opens:new Date(opens.value+'+05:00').toISOString(),p_closes:new Date(closes.value+'+05:00').toISOString()});
  dialog.close();dialog.remove();await route();message.textContent=result.copied?'Тапсырма жаңа уақытпен қайта берілді. Бұрынғы нәтижелер сақталды.':'Тапсырманың уақыты жаңартылды.';
 });
 const topic=field(form,'Тақырып');topic.value=row.topic;
 const opens=calendarInput(form,'Ашылуы',closed?'':local(row.opens));
 const closes=calendarInput(form,'Аяқталуы',closed?'':local(row.closes));
 if(!closed&&Date.parse(row.opens)<=Date.now())for(const c of opens.section.querySelectorAll('input,button'))c.disabled=true;
 form.append(submit,button('Бас тарту',()=>{dialog.close();dialog.remove()},true));
 dialog.addEventListener('cancel',()=>dialog.remove());dialog.showModal();
}

async function showResults(preloaded, existingCard) {
  const rows = preloaded ?? await rpc('report');
  const card = existingCard || panel('Нәтижелер мен қатемен жұмыс');
  if (existingCard) card.replaceChildren(el('h2', 'Нәтижелер мен қатемен жұмыс'));
  if (!rows.length) card.append(el('p', 'Мерзімі аяқталған, бағаланған жұмыс әзірше жоқ.'));
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Qyzylorda' });
  const day = new Date(today + 'T00:00:00+05:00');
  const monday = new Date(day.getTime() - ((day.getUTCDay() + 7) % 7) * 86400000);
  const average = scores => (scores.reduce((sum, row) => sum + Number(row.score), 0) / scores.length).toFixed(1);
  const metrics = el('div', '', 'metrics');
  const week = rows.filter(row => Date.parse(row.closes) >= monday.getTime());
  for (const [label, scores] of [['Жалпы орташа балл', rows], ['Осы апта', week]]) {
    const tile = el('div');
    tile.append(el('span', label), el('strong', scores.length ? average(scores) + ' / 10' : '—'));
    metrics.append(tile);
  }
  card.append(metrics);
  const filter = field(card, 'Нәтижелерді көрсету', {options:{all:'Барлық жұмыс',pending:'Растау күтілуде',confirmed:'Расталған'}});
  filter.onchange = () => {
    let count = 0;
    for (const entry of card.querySelectorAll('.portal-result')) {
      entry.hidden = filter.value !== 'all' && filter.value !== entry.dataset.state;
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
    const head = el('summary');
    head.append(el('strong',row.topic),el('span',[row.student_name,row.attempted === false ? 'Орындалмады' : ''].filter(Boolean).join(' · ')),el('b',row.score + ' / 10'));
    item.append(head,el('p',row.confirmed ? 'Мұғалім растады' : 'Растау күтілуде'));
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
      await route();
      message.textContent = 'Баға расталды.';
    }));
    card.append(item);
  }
  return card;
}

function watchResults(card, initialRows, refreshCalendar) {
  let last = JSON.stringify(initialRows);
  clearInterval(resultsRefresh);
  resultsRefresh = setInterval(async () => {
    if (document.hidden) return;
    try {
      const rows = await rpc('report');
      const next = JSON.stringify(rows);
      if (next !== last) {
        last = next;
        await showResults(rows, card);
        noticeCenter(noticeSchedule, rows, noticeRole);
      }
      if (refreshCalendar) await refreshCalendar();
    } catch (error) { showError(error); }
  }, 10000);
}

function noticeCenter(schedule, results, role) {
  noticeSchedule = schedule;
  noticeRole = role;
  const now = Date.now();
  const notices = [];
  for (const row of schedule) {
    const key = row.id || [row.topic,row.opens,row.closes].join(':');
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
  const bell = document.querySelector('#notice-button');
  if (bell) bell.remove();
  const control = button('Хабарламалар' + (unread ? ' · ' + unread : ''), () => {
    card.hidden = !card.hidden;
    if (!card.hidden) {
      localStorage.setItem(storageKey, JSON.stringify(notices.slice(0,100).map(item => item.key)));
      for (const line of card.querySelectorAll('.unread')) line.classList.remove('unread');
      control.textContent = 'Хабарламалар';
    }
  }, true);
  control.id = 'notice-button';
  account.prepend(control);
  card.hidden = true;
  area.prepend(card);
}

async function teacher() {
  const groups = await rpc('classes');
  const previous=groups.find(g=>g.id===sessionStorage.getItem('komektap-class:'+session.user.id));
  if(previous)return classroom(previous);
  const card = panel('Сыныптар');
  card.append(el('p', 'Сыныпты таңдаңыз. Қосымша әрекеттер қажет болғанда ғана ашылады.'));
  const classList = el('div', '', 'portal-class-list');
  for (const group of groups) {
    const item = el('div', '', 'portal-class-item');
    item.append(button(group.name + ' · ' + group.grade + '-сынып', () => classroom(group), true),
      button('Жою', async () => {
        if (!confirm('«' + group.name + '» сыныбын тізімнен алып тастайсыз ба? Оқушылардың жауаптары мен бағалары сақталады. Кейін қалпына келтіруге болады.')) return;
        await rpc('archive', { p_kind: 'class', p_id: group.id, p_restore: false });
        await route();
      }, true));
    classList.append(item);
  }
  card.append(classList);
  if (!groups.length) card.append(el('p', 'Әзірше сынып ашылған жоқ.'));
  const create = reveal(card, '+ Сынып ашу');
  const { form, submit } = formIn(create, 'Сынып ашу', async () => {
    await rpc('create_class', { p_name: name.value, p_grade: Number(grade.value) });
    await route();
  });
  const name = field(form, 'Сынып атауы');
  const grade = field(form, 'Сынып деңгейі', { options: {'':'Сыныпты таңдаңыз', ...Object.fromEntries(Array.from({ length: 7 }, (_, i) => [i + 5, i + 5 + '-сынып']))} });
  form.append(submit);
  const archive = reveal(card, 'Жойылғандарды көру және қалпына келтіру');
  const archived = await rpc('archived');
  for (const group of archived.classes || []) {
    const line = el('div', '', 'portal-archive-row');
    line.append(el('span', group.name + ' · ' + group.grade + '-сынып'),
      button('Қалпына келтіру', async () => {
        await rpc('archive', { p_kind: 'class', p_id: group.id, p_restore: true });
        await route();
      }, true));
    archive.append(line);
  }
  for (const work of archived.homework || []) {
    const line = el('div', '', 'portal-archive-row');
    line.append(el('span', work.class_name + ' · ' + work.topic),
      button('Қалпына келтіру', async () => {
        await rpc('archive', { p_kind: 'homework', p_id: work.id, p_restore: true });
        await route();
      }, true));
    archive.append(line);
  }
  if (!(archived.classes?.length || archived.homework?.length))
    archive.append(el('p', 'Жойылған сынып немесе тапсырма жоқ.'));
  const service = reveal(card, 'Қосымша: жазбаша жұмыстарды қайта тексеру');
  service.append(el('p', 'Әдетте бағалау автоматты түрде жүреді. Тек нәтиже кідірсе қолданыңыз.'));
  service.append(button('Қазір қайта тексеру', async () => {
    const { session: activeSession } = await authCall(client.auth.getSession());
    const response = await fetch(supabaseUrl + '/functions/v1/grade-examples', {
      method: 'POST', headers: { Authorization: 'Bearer ' + activeSession.access_token,
        apikey: supabasePublishableKey, 'Content-Type': 'application/json' }, body: '{}' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Бағалау іске аспады');
    await route();
    message.textContent = result.graded ? 'Бір оқушының жұмысы бағаланды. «Қатемен жұмыс» бөлімінен нәтижені қарап, растаңыз.' : result.message;
  }, true));
  const results = await rpc('report');
  const resultsCard = await showResults(results);
  area.insertBefore(tabs([
    ['Менің сыныптарым', card], ['Нәтижелер', resultsCard],
  ]), card);
  watchResults(resultsCard, results);
  const schedules = await Promise.all(groups.map(group => rpc('teacher_homework', { p_class: group.id })));
  noticeCenter(schedules.flat(), results, 'teacher');
}

async function classroom(group) {
  sessionStorage.setItem('komektap-class:'+session.user.id,group.id);
  clearInterval(resultsRefresh);
  const [roster, materials, assignments] = await Promise.all([
    rpc('roster', { p_class: group.id }), rpc('materials', { p_class: group.id }), rpc('teacher_homework', { p_class: group.id }),
  ]);
  area.replaceChildren(button('Сыныптарға оралу', ()=>{sessionStorage.removeItem('komektap-class:'+session.user.id);return route();}, true));
  const card = panel(group.name + ' · ' + group.grade + '-сынып');
  const rosterCard = panel('Оқушылар', card);
  if (!roster.length) rosterCard.append(el('p', 'Оқушы тізімі бос.'));
  for (const row of roster) rosterCard.append(el('p', row.learner_name + ' · ' + row.learner_email + ' · ' + (row.student ? 'Сыныпқа қосылған' : 'Тізімге енгізілді · осы поштамен кірсін')));
  let selectedEmail='';
  const add=formIn(reveal(rosterCard,'+ Оқушы қосу'),'Сыныпқа қосу',async()=>{
    if(selectedEmail!==email.value.trim().toLowerCase()) throw new Error('Алдымен іздеу нәтижесінен оқушыны таңдаңыз.');
    await rpc('add_registered',{p_class:group.id,p_email:selectedEmail,p_parent:parent.value});
    await classroom(group); message.textContent='Оқушы сыныпқа қосылды.';
  });
  const email=field(add.form,'Оқушының тіркелген поштасы',{type:'email'});
  const found=el('div');found.setAttribute('aria-live','polite');
  const reset=()=>{selectedEmail='';found.replaceChildren();found.className='';};email.oninput=reset;
  function gmail(input){return button('@gmail.com',()=>{input.value=input.value.trim().split('@')[0]+'@gmail.com';input.dispatchEvent(new Event('input'));input.focus();},true);}
  add.form.append(gmail(email),button('Оқушыны іздеу',async()=>{
    reset();if(!email.reportValidity())return;
    const query=email.value.trim().toLowerCase();
    const rows=await rpc('find_student',{p_class:group.id,p_email:query});
    if(query!==email.value.trim().toLowerCase())return;
    if(!rows.length){found.textContent='Осы поштада расталған оқушы аккаунты табылмады.';return;}
    const row=rows[0];
    found.append(button(row.full_name+' · '+row.email,()=>{
      selectedEmail=query;found.replaceChildren(icon('check'),el('strong',row.full_name),el('p',row.email));found.className='selected-student';
    },true));
  },true),found);
  const parent=field(add.form,'Ата-ананың поштасы',{type:'email'});add.form.append(gmail(parent),add.submit);
  const parents = panel('Ата-аналар', card);
  parents.append(el('p', 'Ата-ана осы тізімдегі Google поштасымен кіріп, «Ата-ана» рөлін таңдайды. Баланың аты-жөнін тізімдегідей жазғаннан кейін өтінімді осы жерден растайсыз.'));
  for (const row of roster) {
    parents.append(el('p', row.learner_name + ' · ' + row.guardian_email + ' · ' + (row.guardian_approved ? 'Расталған' : row.guardian_request ? (row.student ? 'Растауға дайын' : 'Алдымен оқушы осы сайтқа кірсін') : 'Пошта тізімде · ата-ана осы поштамен кірсін')));
    if (row.student && row.guardian_request && !row.guardian_approved)
      parents.append(button('Ата-ана байланысын растау', async () => {
        await rpc('approve_guardian', { p_roster: row.id });
        await classroom(group);
      }));
  }
  if (!roster.length) parents.append(el('p', 'Ата-ана поштасы оқушыны қосқанда енгізіледі.'));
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
  const archiveAssignment = async row => {
    if (!confirm('«' + row.topic + '» тапсырмасын күнтізбеден алып тастайсыз ба? Жауаптар мен бағалар сақталады. Кейін қалпына келтіруге болады.')) return;
    await rpc('archive', { p_kind: 'homework', p_id: row.id, p_restore: false });
    await classroom(group);
  };
  showCalendar(assignmentCard, assignments, false, archiveAssignment);
  let lastAssignments = JSON.stringify(assignments);
  resultsRefresh = setInterval(async () => {
    if (document.hidden) return;
    try {
      const current = await rpc('teacher_homework', { p_class: group.id });
      const next = JSON.stringify(current);
      if (next !== lastAssignments) {
        lastAssignments = next;
        assignmentCard.replaceChildren(el('h2', 'Жарияланған тапсырмалар'));
        showCalendar(assignmentCard, current, false, archiveAssignment);
      }
    } catch (error) { showError(error); }
  }, 10000);
  const composer = panel('Тапсырма жасау', card);
  assignmentForm(composer, group, loadMaterials);
  card.prepend(tabs([
    ['Тапсырмалар', assignmentCard], ['Жаңа тапсырма', composer],
    ['Оқушылар', rosterCard], ['Ата-аналар', parents], ['Оқу материалдары', resources],
  ]));
  const results = await rpc('report');
  noticeCenter(assignments, results, 'teacher');
}


function choiceEditor(parent){
 const wrap=el('div','','choice-editor');wrap.append(el('strong','Жауап нұсқалары'));
 const list=el('div');wrap.append(list);parent.append(wrap);
 let locked=false,required=true;
 const add=button('Нұсқа қосу',()=>{if(list.children.length<10)row('');},true);wrap.append(add);
 function row(value){const label=el('label','','choice-line');label.append(el('b',String.fromCharCode(65+list.children.length)));const input=el('input');input.value=value;input.required=required;input.maxLength=300;input.readOnly=locked;label.append(input);list.append(label);}
 return {parentElement:wrap,get value(){return [...list.querySelectorAll('input')].map(c=>c.value).join('\n')},set value(v){list.replaceChildren();v.split('\n').filter(Boolean).forEach(row);},set readOnly(v){locked=v;for(const c of list.querySelectorAll('input'))c.readOnly=v;add.hidden=v;},set required(v){required=v;for(const c of list.querySelectorAll('input'))c.required=v;}};
}

function assignmentForm(card, group, loadMaterials) {
  card.append(el('p', 'Ашылу және жабылу уақыты Қазақстан уақытымен (UTC+5) көрсетіледі.'));
  const questions = [];
  let busy = false;
  let draftContext;
  const draftKey='komektap-draft-v2:'+session.user.id+':'+group.id;
  let restoring=true;
  const { form, submit } = formIn(card, 'Тапсырманы жариялау', async () => {
    const immediate=startMode.value==='now';
    if(immediate){if(!minutesInput.reportValidity())return;}
    else {
      if(!opens.valid()||!closes.valid())return;
      if(closes.value<=opens.value)throw new Error('Жабылу уақыты ашылудан кейін болуы керек.');
      if(Date.parse(closes.value+'+05:00')<=Date.now())throw new Error('Аяқталу уақыты өтіп кетті. Жаңа уақыт қойыңыз немесе «Жариялағанда бірден ашу» таңдаңыз.');
    }
    if (busy || draftContext !== context() || !questions.length) throw new Error('Алдымен тапсырманы генерациялаңыз.');
    const selectedFormat = baseFormat(format.value);
    await rpc(immediate?'assign_now':'assign_generated', { p_class: group.id, p_topic: topic.value, p_rule: (mode.value==='game' ? 'Ойын бағыты · '+sequence.join(',')+'\nОйын топтары · '+sortGroups.join(',')+'\n' : '') + rule.value,
      ...(immediate?{p_minutes:Number(minutesInput.value)}:{p_opens: new Date(opens.value + '+05:00').toISOString(), p_closes: new Date(closes.value + '+05:00').toISOString()}),
      p_format: selectedFormat, p_questions: questions.map((q,index) => ({
        prompt: q.prompt.value + (mode.value==='game' && ['span','magnet'].includes(sequence[index])?'\n◇ '+JSON.stringify(q.answer.value.trim().split(sequence[index]==='span'?/\s+/:/\s*\+\s*/).sort((x,y)=>x.localeCompare(y))):''), answer: selectedFormat === 'survey' ? 'Қатысу' : mode.value==='game'&&sequence[index]==='magnet'?q.answer.value.replace(/\s*\+\s*/g,'+').trim():mode.value==='game'&&sequence[index]==='span'?q.answer.value.trim().replace(/\s+/g,' '):q.answer.value,
        explanation: q.explanation.value, choices: q.choices.value.split('\n').map(item => mode.value==='game'&&sequence[index]==='magnet'?item.trim().replace(/\s*\+\s*/g,'+'):mode.value==='game'&&sequence[index]==='span'?item.trim().replace(/\s+/g,' '):item.trim()).filter(Boolean),
      })) });
    localStorage.removeItem(draftKey);
    sessionStorage.setItem('komektap-tab:'+session.user.id+':'+group.id+':Тапсырмалар|Жаңа тапсырма|Оқушылар|Ата-аналар|Оқу материалдары','0');
    await classroom(group);
    message.textContent = 'Тапсырма жарияланды.';
  });

  const mode=field(form,'1. Орындау тәсілі',{options:{'':'Таңдаңыз',standard:'Кәдімгі тапсырма',game:'Ойын арқылы'}});
  const format = field(form,'Тапсырма форматы',{options:{'':'Форматты таңдаңыз',...taskKinds,...Object.fromEntries(Object.entries(missions).map(([k,v])=>[k,v[0]]))}});
  for(const option of format.options)if(missions[option.value])option.hidden=true;
  const gameGallery=el('div','','game-gallery');gameGallery.hidden=true;
  gameGallery.append(el('h3','Ойын үлгісін таңдаңыз'),el('p','Әр ойынның өз форматы бар. Бөлек «Тест» таңдаудың қажеті жоқ.','field-hint'));
  const sequence=[];
  const sortGroups=[];
  const symbols={sort:'bridge',wire:'spark',span:'book',catchword:'search',magnet:'lab',room:'lock'};
  const itinerary=el('ol','','itinerary');
  const sortSettings={};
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
      li.append(el('strong',(index+1)+'. '+missions[key][0]+(end-start>1?' · '+(end-start)+' сөз':'')));
      const actions=el('div','','game-stage-actions');
      const move=direction=>{
        const other=stages[index+direction];if(!other)return;
        const entries=sequence.splice(start,end-start),ids=sortGroups.splice(start,end-start);
        const target=direction<0?other.start:other.end-(end-start);
        sequence.splice(target,0,...entries);sortGroups.splice(target,0,...ids);changed();
      };
      const up=button('Жоғары',()=>move(-1),true);up.disabled=!index;
      const down=button('Төмен',()=>move(1),true);down.disabled=index===stages.length-1;
      const remove=button('✕ '+missions[key][0]+' ойынын алу',()=>{
        sequence.splice(start,end-start);sortGroups.splice(start,end-start);delete sortSettings[group];changed();
      },true);
      actions.append(up,down,remove);li.append(actions);itinerary.append(li);
    });
    if(mode.value==='game'){format.value=sequence[0]||'';count.value=sequence.length||'';count.readOnly=true;}else count.readOnly=false;
  }
  function changed(){syncSequence();updateDraftState();persistDraft();}
  const sortPanel=el('details','','sort-config');sortPanel.append(el('summary','📦 Сөздерді сұрыпта · қораптар мен сөздерді баптау'));
  const sortHelp=el('p','Алдымен қорап атауларын және сөз санын таңдаңыз. Сөздердің өзін «Қолмен құрастыру» арқылы жазуға немесе ЖИ-ға жасатуға болады.','field-hint');
  const sortBoxes=field(sortPanel,'Қорап атаулары (әр жолға біреу)',{type:'textarea',maxlength:300});
  sortBoxes.value='Жалқы есім\nЖалпы есім';sortBoxes.rows=3;sortBoxes.required=false;
  const sortWords=field(sortPanel,'Неше сөз сұрыпталады?',{type:'number'});Object.assign(sortWords,{min:'2',max:'12',step:'1',value:'4'});sortWords.required=false;
  const addSort=button('📦 Сұрыптау ойынын қосу',()=>{
    const labels=sortBoxes.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    if(labels.length<2||labels.length>8||new Set(labels).size!==labels.length)throw new Error('Қайталанбайтын 2–8 қорап атауын жазыңыз.');
    if(!sortWords.value||!sortWords.checkValidity())throw new Error('2–12 сөз санын таңдаңыз.');
    const n=Number(sortWords.value);
    if(sequence.length+n>30)throw new Error('Ең көбі 30 сөз/кезең.');
    const groupId=newGroup();sortSettings[groupId]=labels;
    for(let i=0;i<n;i++){sequence.push('sort');sortGroups.push(groupId);}
    changed();sortPanel.open=false;
  });
  sortPanel.append(sortHelp,addSort);
  for(const [key,game] of Object.entries(missions)){
    const choice=button('',()=>{if(key==='sort'){sortPanel.open=true;sortBoxes.focus();return;}if(sequence.length>=30)throw new Error('Ең көбі 30 кезең.');sequence.push(key);sortGroups.push(newGroup());changed();},true);
    choice.className='secondary game-choice';choice.dataset.game=key;
    const cover=el('span','','game-art mission');cover.dataset.scene=String(Object.keys(missions).indexOf(key));cover.append(el('span','','playfield'));
    choice.append(cover,icon(symbols[key]),el('strong',game[0]),el('span',game[1].split('.')[0]),el('small',key==='sort'?'Қораптар мен сөздерді баптау':'+ Кезең қосу'));gameGallery.append(choice);
  }
  gameGallery.append(sortPanel,itinerary);
  function syncMode(reset=false){if(mode.value==='game'&&!document.querySelector('#mission-style')){const link=el('link');link.id='mission-style';link.rel='stylesheet';link.href='./mission.css';document.head.append(link);}
    gameGallery.hidden=mode.value!=='game';manual.hidden=gameGallery.hidden;format.parentElement.hidden=!gameGallery.hidden;
    if(reset){format.value='';count.value='';}syncSequence();}
  mode.addEventListener('change',()=>{syncMode(true);updateDraftState();});
  form.append(gameGallery);
  form.append(el('h3','2. Тақырып пен деңгей'));
  const topic=field(form,'Тақырып');
  const difficulty=field(form,'Қиындығы',{options:{'':'Деңгейді таңдаңыз',easy:'Оңай',medium:'Орташа',hard:'Қиын'}});
  form.append(el('h3','3. Орындау уақыты'));

  const startMode=field(form,'Қашан ашылады?',{options:{scheduled:'Белгіленген уақытта ашу',now:'Жариялағанда бірден ашу'}});
  const timeNote=el('p','','field-hint');form.append(timeNote);
  const opens=calendarInput(form,'Ашылуы'),closes=calendarInput(form,'Аяқталуы');
  const minutesInput=field(form,'Орындау ұзақтығы (минут)',{type:'number'});
  Object.assign(minutesInput,{min:'1',max:'240',step:'1',value:''});
  function syncStart(){
    const now=startMode.value==='now';
    for(const picker of [opens,closes]){picker.section.hidden=now;for(const input of picker.section.querySelectorAll('input,button'))input.disabled=now;}
    minutesInput.parentElement.hidden=!now;minutesInput.disabled=!now;minutesInput.required=now;
    timeNote.textContent=now?'Уақыт «Тапсырманы жариялау» басылғанда басталады. Дайындауға кеткен уақыт есептелмейді. Барлық оқушыға бірдей мерзім беріледі.':'Күнтізбеден басталу және аяқталу уақытын таңдаңыз. Барлық оқушыға бірдей уақытта ашылады.';
  }
  startMode.addEventListener('change',syncStart);syncStart();
  const durations=el('div','','duration-options');durations.append(el('span','Ұзақтығы:'));
  for(const minutes of [15,30,45,60])durations.append(button(minutes+' минут',()=>{
    if(startMode.value==='now'){minutesInput.value=String(minutes);form.dispatchEvent(new Event('input',{bubbles:true}));return;}
    if(!opens.valid())return;
    const date=new Date(new Date(opens.value+'+05:00').getTime()+minutes*60000+5*3600000);
    closes.value=date.toISOString().slice(0,16);form.dispatchEvent(new Event('input',{bubbles:true}));
  },true));
  form.append(durations);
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
  const context = () => JSON.stringify([mode.value,mode.value==='game'?[sequence,sortGroups,sortSettings]:[],topic.value.trim(), format.value, Number(count.value),difficulty.value]);
  function updateDraftState() {
    const current = draftContext === context();
    draft.hidden = !current;
    if(current) refreshPreview();
    submit.disabled = !current || busy;
    for (const node of draft.querySelectorAll('button')) node.disabled = busy;
  }
  async function requestDraft(row) {
    if(busy)return;
    for(const control of [mode,topic,difficulty,count]) if(!control.reportValidity())return;
    if(!format.value)throw new Error('Тапсырма форматын немесе ойын үлгісін таңдаңыз.');
    const expected = context();
    const currentTopic = topic.value.trim();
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
      const make=(instruction,n)=>generateDraft({classId:group.id,topic:currentTopic,format:instruction+' · '+difficulty.selectedOptions[0].textContent,count:n,materials,replace:row?.prompt.value,mode:selectedFormat==='survey'?'survey':['test','match'].includes(selectedFormat)?'choice':'text'});
      let result;
      if(mode.value==='game'){
        const keys=row?[sequence[questions.indexOf(row)]]:[...sequence];
        const ordered=new Array(keys.length);
        const batches=keys.map((key,i)=>key==='sort'?'sort:'+sortGroups[row?questions.indexOf(row):i]:key);
        for(const batch of new Set(batches)){
          const key=batch.split(':')[0];
          const indexes=batches.map((value,i)=>value===batch?i:-1).filter(i=>i>=0);
          const labels=key==='sort'?sortSettings[sortGroups[indexes[0]]]:null;
          const instruction=missions[key][1]+(labels?' prompt өрісінде тек сұрыпталатын бір сөз болсын, сөйлем жазба. Әр сөзді тек мына қораптардың біріне жікте: '+labels.join(', ')+'. choices тек осы қорап атаулары болсын, answer қорап атауымен дәл сәйкес болсын.':'');
          const part=await make(instruction,indexes.length);
          if(labels)for(const q of part.questions){if(!labels.includes(q.answer?.trim()))throw new Error('ЖИ қорап атауларын сақтамады. Сұрыптау сөздерін қолмен түзетіңіз немесе қайта генерациялаңыз.');q.choices=[...labels];}
          if(part.questions.length!==indexes.length)throw new Error('Кезең саны сәйкес келмеді. Қайта генерациялаңыз.');
          result=result||part;indexes.forEach((idx,j)=>ordered[idx]=part.questions[j]);
        }
        result={...result,questions:ordered};
      }else result=await make(taskKinds[kind],row?1:Number(count.value));
      if (expected !== context()) throw new Error('Тапсырма параметрлері өзгерді. Қайта генерациялаңыз.');
      if (row) {
        fillQuestion(row, result.questions[0]);
      } else {
        questions.length = 0;
        list.replaceChildren();
        rule.value = result.rule;
        for (const item of result.questions) addQuestion(item);
        curriculum.replaceChildren();
        if (result.period) curriculum.append(el('p', 'Кезең · ' + result.period));
        curriculum.append(el('p', result.objective ? 'Оқу мақсаты · ' + result.objective : 'КТЖ-дан осы тақырыпқа сәйкес оқу мақсаты табылмады.'));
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
      generate.textContent = '✦ ЖИ арқылы ойын жасау';
      updateDraftState();
      persistDraft();
    }
  }
  async function previewGame(){
    const active=questions.map((q,i)=>({id:String(i+1),prompt:q.prompt.value+(['span','magnet'].includes(sequence[i])?'\n◇ '+JSON.stringify(q.answer.value.trim().split(sequence[i]==='span'?/\s+/:/\s*\+\s*/).sort((a,b)=>a.localeCompare(b))):''),choices:q.choices.value.split('\n').filter(Boolean)}));
    const previewCard=panel('Ойын көрінісі');
    const overlay=el('div','','game-preview-overlay');overlay.append(previewCard);document.body.append(overlay);
    const closes=new Date(Date.now()+60*60*1000).toISOString();
    const {runMission}=await import('./mission.mjs?v=2');
    const answers={};
    let cleanup=()=>{};
    const close=()=>{cleanup();overlay.remove();};
    cleanup=runMission({card:previewCard,work:{rule:'Ойын бағыты · '+sequence.join(','),closes,questions:active},
      id:'preview',answers,el,button,rpc:async(_name,args)=>args.p_move===questions[Number(args.p_question)-1].answer.value.trim(),
      save:async()=>0,route:async()=>close(),showError,counter:el('span')});
  }
  function refreshPreview(){
    preview.replaceChildren();
    if(mode.value!=='game'||!questions.length)return;
    preview.append(el('h3','Оқушы көретін ойын'));
    sequence.forEach((key,i)=>{
      const q=questions[i];if(!q)return;
      const tile=el('article','','game-preview-tile');
      tile.classList.add('mission');tile.dataset.scene=String(Object.keys(missions).indexOf(key));
      const background=el('div','','playfield');tile.append(background);
      tile.append(el('span',(i+1)+'-деңгей'),el('strong',missions[key][0]),el('small',q.prompt.value.split('\n◇ ')[0]));
      preview.append(tile);
    });
    preview.append(button('Ойынды алдын ала ойнау',previewGame));
  }
  const generate = button('✦ ЖИ арқылы ойын жасау', () => requestDraft());
  const manual = button('✎ Ойынды өзім құрастырамын',()=>{
    for(const control of [mode,topic,difficulty,count])if(!control.reportValidity())return;
    if(!format.value)throw new Error('Алдымен ойындарды таңдаңыз.');
    questions.length=0;list.replaceChildren();curriculum.replaceChildren();sources.replaceChildren();rule.value='Ойын тапсырмаларын орындаңыз.';
    sequence.forEach((key,i)=>{const labels=key==='sort'?sortSettings[sortGroups[i]]:[];addQuestion({prompt:'',choices:labels||[],answer:'',explanation:'Ойын ережесін дұрыс орындау.'});for(const input of Object.values(questions[i]))input.readOnly=false;});
    draftContext=context();editor.open=true;updateDraftState();persistDraft();editor.scrollIntoView({behavior:'smooth',block:'start'});
  },true);manual.hidden=true;
  draft.prepend(curriculum);
  draft.append(sources,preview,editor,submit);
  const activity = el('div','','generation-state');
  activity.setAttribute('role','status'); activity.hidden = true;
  form.append(generate,manual,activity,draft);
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
      localStorage.setItem(draftKey,JSON.stringify({sequence,sortGroups,sortSettings,startMode:startMode.value,minutes:minutesInput.value,mode:mode.value,format:format.value,topic:topic.value,difficulty:difficulty.value,opens:opens.value,closes:closes.value,count:count.value,rule:rule.value,draftContext,questions:questions.map(q=>Object.fromEntries(Object.entries(q).map(([k,c])=>[k,c.value])))}));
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
      sortGroups.push(...sequence.map((_,i)=>cached.sortGroups?.[i]||newGroup()));Object.assign(sortSettings,cached.sortSettings||{});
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
  clearInterval(resultsRefresh);
  document.querySelector('#notice-button')?.remove();
  const work = await rpc('open', { p_id: id });
  if (!work) return route();
  workCleanup();
  area.replaceChildren();
  const card = panel(work.topic);
  card.append(el('p', work.rule, 'rule'));
  const counter = el('p', '', 'timer');
  card.append(counter);
  const answers = work.answers;
  let pending = Promise.resolve();
  let timer;
  let clock;
  let finished = false;
  function save(final) {
    const snapshot = structuredClone(answers);
    const operation = pending.then(async () => {
      work.revision = await rpc('save', { p_id: id, p_revision: work.revision, p_answers: snapshot, p_submit: final });
      message.textContent = final ? 'Жұмыс тапсырылды.' : 'Жауап сақталды.';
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
    const {runMission}=await import('./mission.mjs?v=2');
    const cleanup=runMission({card,work,id,answers,el,button,rpc,save,route,showError,counter});
    const end=setInterval(()=>{if(Date.now()>=Date.parse(work.closes)){clearInterval(end);route().catch(showError);}},300);workCleanup=()=>{cleanup();clearInterval(end)};return;
  }
  for (const [index, question] of work.questions.entries()) {
    const box = el('fieldset','','quiz-question');
    box.append(el('legend',(index+1)+'-сұрақ'),el('h3',question.prompt));
    const record = value => {
      answers[question.id] = value;
      updateProgress();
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
  const game=Object.values(games).find(g=>work.rule.startsWith('Ойын · '+g[0]+'\n'));
  if(game){
    const boxes=[...card.querySelectorAll('.quiz-question')];
    const board=el('div','','game-board');
    const stage=el('strong'),map=el('div','','game-map');
    const prev=button('Алдыңғы',()=>move(pos-1),true);
    const next=button('Келесі',()=>move(pos+1));
    let pos=0;
    const steps=boxes.map((box,i)=>button(String(i+1),()=>move(i),true));
    function move(i){pos=Math.max(0,Math.min(boxes.length-1,i));boxes.forEach((box,j)=>box.hidden=j!==pos);steps.forEach((b,j)=>{b.setAttribute('aria-current',j===pos?'step':'false');b.textContent=(answers[work.questions[j].id]?'✓ ':'')+(j+1);});stage.textContent=game[2]+' '+(pos+1)+' / '+boxes.length;prev.hidden=pos===0;next.hidden=pos===boxes.length-1;}
    map.append(...steps);board.append(el('h3',game[0]),el('p',game[1]),stage,map,prev,next);
    card.insertBefore(board,boxes[0]);card.addEventListener('input',()=>queueMicrotask(()=>move(pos)));move(0);
  }
  const submit = button('Тапсыру', async () => {
    clearTimeout(timer);
    timer = undefined;
    await save(true);
    finished = true;
    await route();
  });
  card.append(submit, button('Күнтізбеге оралу', async () => { if (!finished) await flush(); await route(); }, true));
  function updateClock() {
    const second = Math.max(0, Math.ceil((Date.parse(work.closes) - Date.now()) / 1000));
    if (second) {
      counter.textContent = Math.floor(second / 60) + ':' + String(second % 60).padStart(2,'0');
      return;
    }
    finished = true;
    clearInterval(clock);
    clearTimeout(timer);
    timer = undefined;
    void pending.then(() => route()).then(() => {
      message.textContent = 'Тапсырма уақыты аяқталды. Нәтиже мен қатемен жұмыс төменде көрсетілді.';
    }).catch(showError);
  }
  clock = setInterval(updateClock, 250);
  workCleanup = () => { clearInterval(clock); clearTimeout(timer); };
  updateClock();
}

async function route() {
  workCleanup();
  clearInterval(resultsRefresh);
  account.replaceChildren();
  area.replaceChildren();
  if (!session) return signIn();
  title.textContent = 'Жеке кабинет';
  account.append(button('Профиль', () => settings(), true), button('Шығу', async () => {
    await authCall(client.auth.signOut({ scope: 'local' }));
    session = null;
    signIn();
  }));
  const profile = await rpc('profile');
  if (!profile) return profileForm();
  title.textContent = roles[profile.role] + ' кабинеті';
  if (profile.role === 'teacher') {
    if (!profile.approved) {
      panel('Мұғалім мәртебесі').append(el('p', 'Тіркелу сақталды. Сынып ашу үшін жоба әкімшісінің растауы қажет.'));
      return;
    }
    return teacher();
  }
  const memberships = await rpc('membership');
  const results = await rpc('report');
  if (profile.role === 'student') {
    const card = panel('Менің сыныптарым');
    card.append(el('p', memberships.length ? memberships.map(row => row.class).join(', ') : 'Мұғалім тіркелген поштаңызды сынып тізіміне қосқанда сынып осы жерде көрінеді.'));
    const schedule = await rpc('calendar');
    const current = schedule.filter(row => row.status === 'open');
    const priority = panel('Қазір орындауға болады');
    if (current.length) showCalendar(priority, current, true);
    else priority.append(el('p', 'Қазір ашық тапсырма жоқ. Келесі тапсырмалар күнтізбеде көрсетілген.'));
    const calendarCard = panel('Тапсырма күнтізбесі');
    showCalendar(calendarCard, schedule, true);
    let previousSchedule = JSON.stringify(schedule);
    const resultsCard = await showResults(results);
    area.insertBefore(tabs([
      ['Күнтізбе', calendarCard], ['Нәтижелер мен қатемен жұмыс', resultsCard],
    ]), calendarCard);
    noticeCenter(schedule, results, 'student');
    watchResults(resultsCard, results, async () => {
      const current = await rpc('calendar');
      const next = JSON.stringify(current);
      if (next === previousSchedule) return;
      previousSchedule = next;
      priority.replaceChildren(el('h2', 'Қазір орындауға болады'));
      const active = current.filter(row => row.status === 'open');
      if (active.length) showCalendar(priority, active, true);
      else priority.append(el('p', 'Қазір ашық тапсырма жоқ. Келесі тапсырмалар күнтізбеде көрсетілген.'));
      calendarCard.replaceChildren(el('h2', 'Тапсырма күнтізбесі'));
      showCalendar(calendarCard, current, true);
      noticeCenter(current, await rpc('report'), 'student');
    });
  } else {
    const card = panel('Балаңыздың сыныбы');
    if (!memberships.length) card.append(el('p', 'Байланыс табылмады. Мұғалім енгізген пошта мен балаңыздың толық аты-жөні сәйкес болуға тиіс.'));
    for (const row of memberships)
      card.append(el('p', row.child + ' · ' + row.class + ' · ' + (row.approved ? 'Расталды' : 'Мұғалім растауы күтілуде')));
    const familySchedule = await rpc('family_calendar');
    const familyCard = panel('Балаңызға берілген тапсырмалар');
    showCalendar(familyCard, familySchedule, false);
    const familyResults = await showResults(results);
    area.insertBefore(tabs([
      ['Тапсырмалар', familyCard], ['Бағалар мен кері байланыс', familyResults],
    ]), familyCard);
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
  if (!recovering) return route();
}).catch(showError);
