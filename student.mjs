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
const baseFormat = kind => games[kind] ? 'test' : kind.startsWith('writing-') || kind === 'fill' ? 'example' :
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
  const bar = el('nav', '', 'portal-tabs');
  const sections = items.map(([label, card]) => {
    const tab = button(label, () => activate(card), true);
    tab.setAttribute('aria-pressed', 'false');
    bar.append(tab);
    return { tab, card };
  });
  function activate(selected) {
    for (const { tab, card } of sections) {
      const active = card === selected;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-pressed', String(active));
      card.hidden = !active;
    }
  }
  if (sections.length) activate(sections[0].card);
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
      const details = field(edit.form, profile.role === 'teacher' ? 'Сабақ беретін сыныптар' :
        profile.role === 'guardian' ? 'Баланың толық аты-жөні' : 'Сыныбы және мұғалім', { maxlength: 240 });
      details.value = profile.details;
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
  const details = field(form, 'Сабақ беретін сыныптар');
  function update() {
    details.parentElement.firstChild.textContent = {
      teacher: 'Сабақ беретін сыныптар', student: 'Сыныбыңыз және мұғалімнің аты-жөні', guardian: 'Балаңыздың толық аты-жөні',
    }[role.value];
  }
  role.onchange = update;
  update();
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
    if (onArchive && row.id) item.append(button('Жою', () => onArchive(row), true));
    card.append(item);
  }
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
  clearInterval(resultsRefresh);
  const [roster, materials, assignments] = await Promise.all([
    rpc('roster', { p_class: group.id }), rpc('materials', { p_class: group.id }), rpc('teacher_homework', { p_class: group.id }),
  ]);
  area.replaceChildren(button('Сыныптарға оралу', route, true));
  const card = panel(group.name + ' · ' + group.grade + '-сынып');
  const rosterCard = panel('Оқушылар', card);
  if (!roster.length) rosterCard.append(el('p', 'Оқушы тізімі бос.'));
  for (const row of roster) rosterCard.append(el('p', row.learner_name + ' · ' + row.learner_email + ' · ' + (row.student ? 'Сыныпқа қосылған' : 'Тізімге енгізілді · осы поштамен кірсін')));
  let selectedEmail='';
  const add=formIn(reveal(rosterCard,'+ Оқушы қосу'),'Сыныпқа қосу',async()=>{
    if(selectedEmail!==email.value.trim().toLowerCase()) throw new Error('Алдымен іздеу нәтижесінен оқушыны таңдаңыз.');
    await rpc('link_student',{p_class:group.id,p_email:selectedEmail,p_first:first.value,p_last:last.value,p_parent:parent.value});
    await classroom(group); message.textContent='Оқушы сыныпқа қосылды.';
  });
  const email=field(add.form,'Оқушының тіркелген поштасы',{type:'email'});
  const found=el('div');found.setAttribute('aria-live','polite');
  const reset=()=>{selectedEmail='';found.replaceChildren();};email.oninput=reset;
  function gmail(input){return button('@gmail.com',()=>{input.value=input.value.trim().split('@')[0]+'@gmail.com';input.dispatchEvent(new Event('input'));input.focus();},true);}
  add.form.append(gmail(email),button('Оқушыны іздеу',async()=>{
    reset();if(!email.reportValidity())return;
    const query=email.value.trim().toLowerCase();
    const rows=await rpc('find_student',{p_class:group.id,p_email:query});
    if(query!==email.value.trim().toLowerCase())return;
    if(!rows.length){found.textContent='Осы поштада расталған оқушы аккаунты табылмады.';return;}
    const row=rows[0];
    found.append(button(row.full_name+' · '+row.email,()=>{
      selectedEmail=query;found.textContent='Таңдалды · '+row.full_name;
    },true));
  },true),found);
  const first=field(add.form,'Аты'),last=field(add.form,'Тегі');
  for(const input of [first,last]) {input.maxLength=59;input.oninput=()=>input.setCustomValidity(/^[\p{L}][\p{L}\p{M} ’'-]*$/u.test(input.value)?'':'Аты мен тегін әріптермен жазыңыз.');}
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

function assignmentForm(card, group, loadMaterials) {
  card.append(el('p', 'Ашылу және жабылу уақыты Қазақстан уақытымен (UTC+5) көрсетіледі.'));
  const questions = [];
  let busy = false;
  let draftContext;
  const { form, submit } = formIn(card, 'Тапсырманы жариялау', async () => {
    if(closes.value<=opens.value)throw new Error('Жабылу уақыты ашылудан кейін болуы керек.');
    if (busy || draftContext !== context() || !questions.length) throw new Error('Алдымен тапсырманы генерациялаңыз.');
    const selectedFormat = baseFormat(format.value);
    await rpc('assign_generated', { p_class: group.id, p_topic: topic.value, p_rule: (games[format.value] ? 'Ойын · '+games[format.value][0]+'\n' : '') + rule.value,
      p_opens: new Date(opens.value + '+05:00').toISOString(), p_closes: new Date(closes.value + '+05:00').toISOString(),
      p_format: selectedFormat, p_questions: questions.map(q => ({
        prompt: q.prompt.value, answer: selectedFormat === 'survey' ? 'Қатысу' : q.answer.value,
        explanation: q.explanation.value, choices: q.choices.value.split('\n').map(item => item.trim()).filter(Boolean),
      })) });
    await classroom(group);
    message.textContent = 'Тапсырма жарияланды.';
  });
  const format = field(form, 'Тапсырма түрі', { options: {'':'Таңдаңыз',...taskKinds,...Object.fromEntries(Object.entries(games).map(([k,v])=>[k,'Ойын · '+v[0]]))} });
  const gameGallery=el('div','','game-gallery');
  gameGallery.append(el('h3','Ойын арқылы үйрену'));
  for(const [key,game] of Object.entries(games)){
    const choice=button(game[0]+' — '+game[1],()=>{
      format.value=key;format.dispatchEvent(new Event('input'));
      for(const item of gameGallery.querySelectorAll('button'))item.setAttribute('aria-pressed',String(item===choice));
    },true);
    choice.setAttribute('aria-pressed','false');gameGallery.append(choice);
  }
  form.append(gameGallery);
  const topic = field(form, 'Тақырып');
  const difficulty=field(form,'Қиындығы',{options:{'':'Таңдаңыз',easy:'Оңай',medium:'Орташа',hard:'Қиын'}});
  const today=new Date(Date.now()+5*3600000);
  const months={'':'Айды таңдаңыз'};
  for(let i=0;i<13;i++){
    const date=new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth()+i,1));
    months[date.toISOString().slice(0,7)]=date.toLocaleDateString('kk-KZ',{month:'long',timeZone:'UTC',...(date.getUTCFullYear()!==today.getUTCFullYear()?{year:'numeric'}:{})});
  }
  function dateTime(label){
    const section=el('fieldset','','schedule-picker');section.append(el('legend',label+' уақыты'));form.append(section);
    const month=field(section,'Ай',{options:months}),day=field(section,'Күн',{options:{'':'Күн'}}),clock=field(section,'Сағат',{type:'time'});
    const refresh=()=>{
      day.replaceChildren(new Option('Күн',''));
      if(!month.value)return;
      const [year,m]=month.value.split('-').map(Number);
      const days=new Date(Date.UTC(year,m,0)).getUTCDate();
      for(let n=1;n<=days;n++){const iso=month.value+'-'+String(n).padStart(2,'0');if(iso>=today.toISOString().slice(0,10))day.add(new Option(n,iso));}
    };
    month.onchange=refresh;
    for(const [n,text] of ['Бүгін','Ертең'].entries())section.append(button(text,()=>{const iso=new Date(+today+n*86400000).toISOString().slice(0,10);month.value=iso.slice(0,7);refresh();day.value=iso;clock.focus();},true));
    return {get value(){return day.value+'T'+clock.value},day,clock};
  }
  const opens=dateTime('Ашылу'),closes=dateTime('Жабылу');
  const count = field(form, 'Сұрақ саны', { type: 'number' });
  Object.assign(count, { min: '1', max: '30', step: '1', value: '' });
  const draft = el('div');
  const curriculum = el('div');
  const rule = field(draft, 'Ереже және анықтама', { type: 'textarea', maxlength: 10000 });
  const sources = el('div');
  const list = el('div');
  const context = () => JSON.stringify([topic.value.trim(), format.value, Number(count.value),difficulty.value]);
  function updateDraftState() {
    const current = draftContext === context();
    draft.hidden = !current;
    submit.disabled = !current || busy;
    for (const node of draft.querySelectorAll('button')) node.disabled = busy;
  }
  async function requestDraft(row) {
    if(busy)return;
    for(const control of [format,topic,difficulty,opens.day,opens.clock,closes.day,closes.clock,count]) if(!control.reportValidity())return;
    if(closes.value<=opens.value)throw new Error('Жабылу уақыты ашылудан кейін болуы керек.');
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
      const result = await generateDraft({ classId:group.id, topic:currentTopic, format:(games[kind]?.[1] || taskKinds[kind])+' · Деңгей: '+difficulty.selectedOptions[0].textContent,
        count:row ? 1 : Number(count.value), materials, replace:row?.prompt.value,
        mode:selectedFormat === 'survey' ? 'survey' : ['test','match'].includes(selectedFormat) ? 'choice' : 'text',
      });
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
      generate.textContent = 'Генерациялау';
      updateDraftState();
    }
  }
  const generate = button('Генерациялау', () => requestDraft());
  draft.prepend(curriculum);
  draft.append(sources,list,submit);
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
    row.append(el('legend', 'Сұрақ ' + (questions.length + 1)));
    const controls = {
      prompt: field(row, 'Сұрақ немесе тапсырма', { type: 'textarea', maxlength: 2000 }),
      choices: field(row, 'Жауап нұсқалары (әр жолға бір нұсқа)', { type: 'textarea', maxlength: 3010 }),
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
  }
  for (const input of [format,topic,count,difficulty]) input.addEventListener('input',updateDraftState);
  updateDraftState();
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
