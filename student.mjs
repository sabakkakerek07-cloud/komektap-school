import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { supabaseUrl, supabasePublishableKey } from './auth-config.mjs';

const client = createClient(supabaseUrl, supabasePublishableKey, { auth: { flowType: 'pkce' } });
const area = document.querySelector('#workspace');
const message = document.querySelector('#message');
const account = document.querySelector('#account');
const title = document.querySelector('#page-title');
const redirectTo = new URL('./', location.href).href;
const stamp = new Intl.DateTimeFormat('kk-KZ', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Qyzylorda' });
const roles = { teacher: 'Мұғалім', student: 'Оқушы', guardian: 'Ата-ана' };
const formats = { test: 'Тест', match: 'Сәйкестендіру', fill: 'Бос орынды толтыру', example: 'Мысал жазу', survey: 'Сауалнама' };
const statuses = { scheduled: 'Жоспарланған', open: 'Орындауға ашық', submitted: 'Тапсырылды', closed: 'Мерзімі аяқталды' };
let session;
let workCleanup = () => {};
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
    card.append(item);
  }
}

async function showResults() {
  const rows = await rpc('report');
  const card = panel('Нәтижелер мен қатемен жұмыс');
  if (!rows.length) card.append(el('p', 'Мерзімі аяқталған, бағаланған жұмыс әзірше жоқ.'));
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Qyzylorda' });
  const day = new Date(today + 'T00:00:00+05:00');
  const monday = new Date(day.getTime() - ((day.getUTCDay() + 7) % 7) * 86400000);
  const average = scores => (scores.reduce((sum, row) => sum + Number(row.score), 0) / scores.length).toFixed(1);
  if (rows.length) card.append(el('p', 'Жалпы орташа балл · ' + average(rows) + ' / 10'));
  const week = rows.filter(row => Date.parse(row.closes) >= monday.getTime());
  if (week.length) card.append(el('p', 'Осы аптадағы орташа балл · ' + average(week) + ' / 10'));
  for (const row of rows) {
    const item = el('details', '', 'portal-result');
    item.append(el('summary', [row.student_name, row.topic, row.score + ' / 10'].filter(Boolean).join(' · ')));
    item.append(el('p', row.confirmed ? 'Мұғалім растады' : 'Растау күтілуде'));
    if (Array.isArray(row.feedback)) {
      for (const answer of row.feedback) {
        if (typeof answer.score === 'number') {
          item.append(el('h3', answer.question), el('p', 'Жауап · ' + (answer.response || 'Бос')),
            el('p', 'ЖИ бағасы: ' + answer.score + ' / 10. ' + (answer.explanation || '')));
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
  card.append(button('Жабылған еркін жауапты ЖИ арқылы бағалау', async () => {
    const { session: activeSession } = await authCall(client.auth.getSession());
    const response = await fetch(supabaseUrl + '/functions/v1/grade-examples', {
      method: 'POST', headers: { Authorization: 'Bearer ' + activeSession.access_token,
        apikey: supabasePublishableKey, 'Content-Type': 'application/json' }, body: '{}' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Бағалау іске аспады');
    await route();
    message.textContent = result.graded ? 'Бір еркін жауап бағаланды. Нәтижені қарап, растаңыз.' : result.message;
  }, true));
  await showResults();
}

async function classroom(group) {
  const [roster, materials, assignments] = await Promise.all([
    rpc('roster', { p_class: group.id }), rpc('materials', { p_class: group.id }), rpc('teacher_homework', { p_class: group.id }),
  ]);
  area.replaceChildren(button('Сыныптарға оралу', route, true));
  const card = panel(group.name + ' · ' + group.grade + '-сынып');
  const rosterCard = panel('Оқушылар', card);
  if (!roster.length) rosterCard.append(el('p', 'Оқушы тізімі бос.'));
  for (const row of roster) rosterCard.append(el('p', row.learner_name + ' · ' + row.learner_email + ' · ' + (row.student ? 'Тіркелген' : 'Тіркелу күтілуде')));
  const add = formIn(rosterCard, 'Оқушыны қосу', async () => {
    await rpc('add_learner', { p_class: group.id, p_name: name.value, p_email: email.value, p_parent: parent.value });
    await classroom(group);
  });
  const name = field(add.form, 'Оқушының аты-жөні');
  const email = field(add.form, 'Оқушының поштасы', { type: 'email', maxlength: 254 });
  const parent = field(add.form, 'Ата-ана поштасы', { type: 'email', maxlength: 254 });
  add.form.append(add.submit);
  const parents = panel('Ата-аналар', card);
  for (const row of roster) {
    parents.append(el('p', row.learner_name + ' · ' + row.guardian_email + ' · ' + (row.guardian_approved ? 'Расталған' : row.guardian_request ? 'Өтінім бар' : 'Өтінім түскен жоқ')));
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
  const text = field(edit.form, 'Жоспар, тақырыптар және оқулық сілтемелері', { type: 'textarea', required: false, maxlength: 20000 });
  text.value = materials || '';
  edit.form.append(edit.submit);
  showCalendar(panel('Жарияланған тапсырмалар', card), assignments, false);
  assignmentForm(panel('Жаңа тапсырма', card), group);
}

function assignmentForm(card, group) {
  card.append(el('p', 'Ашылу және жабылу уақыты Қазақстан уақытымен (UTC+5) көрсетіледі.'));
  const questions = [];
  const { form, submit } = formIn(card, 'Тапсырманы жариялау', async () => {
    await rpc('assign', { p_class: group.id, p_topic: topic.value, p_rule: rule.value,
      p_opens: new Date(opens.value + '+05:00').toISOString(), p_closes: new Date(closes.value + '+05:00').toISOString(),
      p_format: format.value, p_questions: questions.map(q => ({
        prompt: q.prompt.value, answer: format.value === 'survey' ? 'Қатысу' : q.answer.value,
        explanation: q.explanation.value, choices: q.choices.value.split('\n').map(item => item.trim()).filter(Boolean),
      })) });
    await classroom(group);
    message.textContent = 'Тапсырма жарияланды.';
  });
  const format = field(form, 'Тапсырма түрі', { options: formats });
  const topic = field(form, 'Тақырып');
  const rule = field(form, 'Ереже және анықтама', { type: 'textarea', maxlength: 10000 });
  const opens = field(form, 'Ашылу уақыты', { type: 'datetime-local' });
  const closes = field(form, 'Жабылу уақыты', { type: 'datetime-local' });
  const list = el('div');
  const add = button('Сұрақ қосу', () => addQuestion(), true);
  form.append(list, add, submit);
  function adapt() {
    const choiceFormat = ['test', 'match', 'survey'].includes(format.value);
    for (const q of questions) {
      q.choices.parentElement.hidden = !choiceFormat;
      q.choices.required = choiceFormat;
      q.answer.parentElement.hidden = format.value === 'survey';
      q.answer.required = format.value !== 'survey';
    }
  }
  function addQuestion() {
    if (questions.length >= 30) return;
    const row = el('fieldset');
    row.append(el('legend', 'Сұрақ ' + (questions.length + 1)));
    questions.push({
      prompt: field(row, 'Сұрақ немесе тапсырма', { type: 'textarea', maxlength: 2000 }),
      choices: field(row, 'Жауап нұсқалары (әр жолға бір нұсқа)', { type: 'textarea', maxlength: 3010 }),
      answer: field(row, 'Дұрыс жауап', { maxlength: 2000 }),
      explanation: field(row, 'Түсіндірме немесе бағалау өлшемдері', { type: 'textarea', maxlength: 2000 }),
    });
    list.append(row);
    adapt();
  }
  format.onchange = adapt;
  addQuestion();
}

async function openWork(id) {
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
    counter.textContent = Math.floor(second / 60) + ':' + String(second % 60).padStart(2,'0');
    if (second) return;
    finished = true;
    clearInterval(clock);
    card.querySelectorAll('textarea, select').forEach(control => { control.disabled = true; });
    submit.remove();
    message.textContent = 'Уақыт аяқталды. Соңғы сақталған жауап тапсырылады.';
  }
  clock = setInterval(updateClock, 250);
  workCleanup = () => { clearInterval(clock); clearTimeout(timer); };
  updateClock();
}

async function route() {
  workCleanup();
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
  if (profile.role === 'student') {
    const card = panel('Менің сыныптарым');
    card.append(el('p', memberships.length ? memberships.map(row => row.class).join(', ') : 'Мұғалім тіркелген поштаңызды сынып тізіміне қосқанда сынып осы жерде көрінеді.'));
    const schedule = await rpc('calendar');
    studentNotifications(schedule);
    showCalendar(panel('Тапсырма күнтізбесі'), schedule, true);
  } else {
    const card = panel('Балаңыздың сыныбы');
    if (!memberships.length) card.append(el('p', 'Байланыс табылмады. Мұғалім енгізген пошта мен балаңыздың толық аты-жөні сәйкес болуға тиіс.'));
    for (const row of memberships)
      card.append(el('p', row.child + ' · ' + row.class + ' · ' + (row.approved ? 'Расталды' : 'Мұғалім растауы күтілуде')));
    showCalendar(panel('Балаңызға берілген тапсырмалар'), await rpc('family_calendar'), false);
  }
  await showResults();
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
