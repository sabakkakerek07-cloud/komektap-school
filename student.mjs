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
const baseFormat = kind => kind.startsWith('writing-') || kind === 'fill' ? 'example' :
  ['boolean', 'select'].includes(kind) ? 'test' : kind;
const statuses = { scheduled: 'Жоспарланған', open: 'Орындауға ашық', submitted: 'Тапсырылды',
  closed: 'Бағалау күтілуде', graded: 'Бағаланды', missed: 'Орындалмады' };
let session;
let workCleanup = () => {};
let resultsRefresh;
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
  control.required = required;
  label.append(control);
  parent.append(label);
  return control;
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

function settings(recovery = false) {
  area.replaceChildren();
  const card = panel(recovery ? 'Жаңа құпиясөз' : 'Аккаунт баптаулары');
  const { form, submit } = formIn(card, 'Құпиясөзді сақтау', async () => {
    await authCall(client.auth.updateUser({ password: password.value }));
    await route();
    message.textContent = 'Құпиясөз сақталды.';
  });
  const password = field(form, 'Жаңа құпиясөз', { type: 'password', autocomplete: 'new-password' });
  password.minLength = 12;
  form.append(submit);
  if (recovery) return;
  const emailForm = formIn(card, 'Логин поштасын өзгерту', async () => {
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
  const name = field(form, 'Аты-жөні', { autocomplete: 'name' });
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

function showCalendar(card, rows, student) {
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
  if (rows.length) card.append(el('p', 'Жалпы орташа балл · ' + average(rows) + ' / 10'));
  const week = rows.filter(row => Date.parse(row.closes) >= monday.getTime());
  if (week.length) card.append(el('p', 'Осы аптадағы орташа балл · ' + average(week) + ' / 10'));
  for (const [index, row] of rows.entries()) {
    const item = el('details', '', 'portal-result');
    item.open = index === 0;
    item.append(el('summary', [row.student_name, row.topic,
      row.attempted === false ? 'Орындалмады · 0 / 10' : row.score + ' / 10'].filter(Boolean).join(' · ')));
    item.append(el('p', row.confirmed ? 'Мұғалім растады' : 'Растау күтілуде'));
    if (Array.isArray(row.feedback)) {
      for (const [index, answer] of row.feedback.entries()) {
        if (typeof answer.score === 'number') {
          const status = answer.score === 10 ? 'Дұрыс' : answer.score > 0 ? 'Жартылай дұрыс' : 'Қате';
          item.append(el('h3', (index + 1) + '-сұрақ · ' + answer.question),
            el('p', 'Оқушы жауабы · ' + (answer.response || 'Жауап берілмеген')),
            el('p', status + ' · ' + answer.score + ' / 10'));
          if (answer.mistake) item.append(el('p', 'Қате кеткен жер · ' + answer.mistake));
          if (answer.explanation) item.append(el('p', 'ЖИ түсіндірмесі · ' + answer.explanation));
          if (answer.correction || answer.answer) item.append(el('p', 'Дұрыс жауап немесе үлгі · ' + (answer.correction || answer.answer)));
          continue;
        }
        item.append(el('h3', answer.question), el('p', 'Жауап · ' + (answer.response || 'Бос')),
          el('p', (answer.correct ? 'Дұрыс. ' : 'Қате. ') + (answer.answer ? 'Дұрыс жауап · ' + answer.answer + '. ' : '') + (answer.explanation || '')));
      }
    } else if (typeof row.feedback === 'string') item.append(el('p', row.feedback));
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
      }
      if (refreshCalendar) await refreshCalendar();
    } catch (error) { showError(error); }
  }, 10000);
}

function studentNotifications(rows) {
  const active = rows.filter(row => row.status === 'open' || row.status === 'submitted');
  if (!active.length) return;
  const card = panel('Хабарламалар');
  for (const row of active) {
    const text = row.status === 'open' ? 'Тапсырма ашылды' : 'Жауабыңыз қабылданды. Нәтиже мерзім аяқталғанда көрінеді';
    card.append(el('p', row.topic + ' · ' + text));
  }
}

async function teacher() {
  const groups = await rpc('classes');
  const card = panel('Менің сыныптарым');
  for (const group of groups) card.append(button(group.name + ' · ' + group.grade + '-сынып', () => classroom(group), true));
  if (!groups.length) card.append(el('p', 'Әзірше сынып ашылған жоқ.'));
  const { form, submit } = formIn(card, 'Сынып ашу', async () => {
    await rpc('create_class', { p_name: name.value, p_grade: Number(grade.value) });
    await route();
  });
  const name = field(form, 'Сынып атауы');
  const grade = field(form, 'Сынып деңгейі', { options: Object.fromEntries(Array.from({ length: 7 }, (_, i) => [i + 5, i + 5 + '-сынып'])) });
  form.append(submit);
  card.append(button('Жазбаша жауаптарды ЖИ арқылы бағалау', async () => {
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
  watchResults(await showResults(results), results);
}

async function classroom(group) {
  clearInterval(resultsRefresh);
  const [roster, materials, assignments] = await Promise.all([
    rpc('roster', { p_class: group.id }), rpc('materials', { p_class: group.id }), rpc('teacher_homework', { p_class: group.id }),
  ]);
  area.replaceChildren(button('Сыныптарға оралу', route, true));
  const card = panel(group.name + ' · ' + group.grade + '-сынып');
  const rosterCard = panel('Оқушылар', card);
  rosterCard.append(el('p', 'Осы жерге пошта қосылғанда хат пен код жіберілмейді. Оқушы тізімдегі поштамен «Google арқылы кіру» батырмасын басып, «Оқушы» рөлін таңдайды.'));
  if (!roster.length) rosterCard.append(el('p', 'Оқушы тізімі бос.'));
  for (const row of roster) rosterCard.append(el('p', row.learner_name + ' · ' + row.learner_email + ' · ' + (row.student ? 'Сыныпқа қосылған' : 'Тізімге енгізілді · осы поштамен кірсін')));
  const add = formIn(rosterCard, 'Оқушыны қосу', async () => {
    await rpc('add_learner', { p_class: group.id, p_name: name.value, p_email: email.value, p_parent: parent.value });
    await classroom(group);
    message.textContent = 'Оқушы мен ата-ана пошталары тізімге сақталды. Екеуі де сайтқа өз Google поштасымен кіреді.';
  });
  const name = field(add.form, 'Оқушының аты-жөні');
  const email = field(add.form, 'Оқушының поштасы', { type: 'email', maxlength: 254 });
  const parent = field(add.form, 'Ата-ана поштасы', { type: 'email', maxlength: 254 });
  add.form.append(add.submit);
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
  showCalendar(assignmentCard, assignments, false);
  let lastAssignments = JSON.stringify(assignments);
  resultsRefresh = setInterval(async () => {
    if (document.hidden) return;
    try {
      const current = await rpc('teacher_homework', { p_class: group.id });
      const next = JSON.stringify(current);
      if (next !== lastAssignments) {
        lastAssignments = next;
        assignmentCard.replaceChildren(el('h2', 'Жарияланған тапсырмалар'));
        showCalendar(assignmentCard, current, false);
      }
    } catch (error) { showError(error); }
  }, 10000);
  assignmentForm(panel('Жаңа тапсырма', card), group, loadMaterials);
}

function assignmentForm(card, group, loadMaterials) {
  card.append(el('p', 'Ашылу және жабылу уақыты Қазақстан уақытымен (UTC+5) көрсетіледі.'));
  const questions = [];
  let busy = false;
  let draftContext;
  const { form, submit } = formIn(card, 'Тапсырманы жариялау', async () => {
    if (busy || draftContext !== context() || !questions.length) throw new Error('Алдымен тапсырманы генерациялаңыз.');
    const selectedFormat = baseFormat(format.value);
    await rpc('assign_generated', { p_class: group.id, p_topic: topic.value, p_rule: rule.value,
      p_opens: new Date(opens.value + '+05:00').toISOString(), p_closes: new Date(closes.value + '+05:00').toISOString(),
      p_format: selectedFormat, p_questions: questions.map(q => ({
        prompt: q.prompt.value, answer: selectedFormat === 'survey' ? 'Қатысу' : q.answer.value,
        explanation: q.explanation.value, choices: q.choices.value.split('\n').map(item => item.trim()).filter(Boolean),
      })) });
    await classroom(group);
    message.textContent = 'Тапсырма жарияланды.';
  });
  const format = field(form, 'Тапсырма түрі', { options: taskKinds });
  const topic = field(form, 'Тақырып');
  const opens = field(form, 'Ашылу уақыты', { type: 'datetime-local' });
  const closes = field(form, 'Жабылу уақыты', { type: 'datetime-local' });
  const count = field(form, 'Сұрақ саны', { type: 'number' });
  Object.assign(count, { min: '1', max: '30', step: '1', value: '5' });
  const draft = el('div');
  const curriculum = el('div');
  const rule = field(draft, 'Ереже және анықтама', { type: 'textarea', maxlength: 10000 });
  const sources = el('div');
  const list = el('div');
  const context = () => JSON.stringify([topic.value.trim(), format.value, Number(count.value)]);
  function updateDraftState() {
    const current = draftContext === context();
    draft.hidden = !current;
    submit.disabled = !current || busy;
    for (const node of draft.querySelectorAll('button')) node.disabled = busy;
  }
  async function requestDraft(row) {
    if (busy || !topic.reportValidity() || !count.reportValidity()) return;
    const expected = context();
    const currentTopic = topic.value.trim();
    const kind = format.value;
    const selectedFormat = baseFormat(kind);
    busy = true;
    updateDraftState();
    message.textContent = 'КТЖ, оқулықтар мен интернет деректері қаралып жатыр…';
    try {
      const materials = await loadMaterials(currentTopic);
      const result = await generateDraft({ classId:group.id, topic:currentTopic, format:taskKinds[kind],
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
      updateDraftState();
    }
  }
  const generate = button('Генерациялау', () => requestDraft());
  draft.prepend(curriculum);
  draft.append(sources,list,submit);
  form.append(generate,draft);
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
  for (const input of [format,topic,count]) input.addEventListener('input',updateDraftState);
  updateDraftState();
}

async function openWork(id) {
  clearInterval(resultsRefresh);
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
  for (const question of work.questions) {
    const choices = question.choices?.length && Object.fromEntries([['', 'Жауапты таңдаңыз'], ...question.choices.map(c => [c, c])]);
    const input = field(card, question.prompt, { type: 'textarea', options: choices, maxlength: 2000 });
    input.value = answers[question.id] || '';
    input.oninput = () => {
      answers[question.id] = input.value;
      clearTimeout(timer);
      timer = setTimeout(() => { void flush().catch(showError); }, 160);
    };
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
  account.append(button('Аккаунт', () => settings(), true), button('Шығу', async () => {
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
    studentNotifications(schedule);
    const calendarCard = panel('Тапсырма күнтізбесі');
    showCalendar(calendarCard, schedule, true);
    let previousSchedule = JSON.stringify(schedule);
    const resultsCard = await showResults(results);
    watchResults(resultsCard, results, async () => {
      const current = await rpc('calendar');
      const next = JSON.stringify(current);
      if (next === previousSchedule) return;
      previousSchedule = next;
      calendarCard.replaceChildren(el('h2', 'Тапсырма күнтізбесі'));
      showCalendar(calendarCard, current, true);
    });
  } else {
    const card = panel('Балаңыздың сыныбы');
    if (!memberships.length) card.append(el('p', 'Байланыс табылмады. Мұғалім енгізген пошта мен балаңыздың толық аты-жөні сәйкес болуға тиіс.'));
    for (const row of memberships)
      card.append(el('p', row.child + ' · ' + row.class + ' · ' + (row.approved ? 'Расталды' : 'Мұғалім растауы күтілуде')));
    showCalendar(panel('Балаңызға берілген тапсырмалар'), await rpc('family_calendar'), false);
    watchResults(await showResults(results), results);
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
