import { supabaseUrl, supabasePublishableKey } from './auth-config.mjs';
const area = document.querySelector('#workspace');
const message = document.querySelector('#message');
const stamp = time => new Date(time).toLocaleString('kk-KZ');
function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
function action(label, handler) {
  const button = element('button', label);
  button.onclick = () => handler().catch(error => {message.textContent = error.message;});
  return button;
}
async function start() {
  if (!supabaseUrl || !supabasePublishableKey) {
    message.textContent = 'Дерекқор бапталған соң жеке кабинет ашылады.';
    return;
  }
  const {createClient} = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  const client = createClient(supabaseUrl, supabasePublishableKey);
  const session = await client.auth.getSession();
  if (session.error) throw session.error;
  if (!session.data.session) {
    area.append(action('Google арқылы кіру', async () => {
      const {error} = await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.href.split('?')[0]}});
      if (error) throw error;
    }));
    return;
  }
  async function rpc(name, args) {
    const {data,error} = await client.rpc('komektap_' + name,args);
    if (error) throw error;
    return data;
  }
  function homeworkForm(groups) {
    const form = element('form','');
    function field(container, caption, tag='input', type='text') {
      const label = element('label',caption);
      const control = element(tag,'');
      if (tag === 'input') control.type = type;
      control.required = true;
      label.append(control);
      container.append(label);
      return control;
    }
    const group = field(form,'Сынып','select');
    for (const row of groups) group.add(new Option(row.name,row.id));
    const topic = field(form,'Тақырып');
    const rule = field(form,'Ереже','textarea');
    const opens = field(form,'Ашылу уақыты','input','datetime-local');
    const closes = field(form,'Жабылу уақыты','input','datetime-local');
    const questionList = element('div','');
    form.append(questionList);
    const questions = [];
    function addQuestion() {
      const row = element('fieldset','');
      row.append(element('legend','Сұрақ '+(questions.length+1)));
      questions.push({
        prompt:field(row,'Сұрақ','textarea'),
        answer:field(row,'Дұрыс жауап'),
        explanation:field(row,'Түсіндірме','textarea'),
      });
      questionList.append(row);
      add.disabled = questions.length >= 30;
    }
    const add = element('button','Сұрақ қосу');
    add.type = 'button';
    add.onclick = addQuestion;
    addQuestion();
    const publish = element('button','Тапсырманы жариялау');
    form.append(add,publish);
    form.onsubmit = async event => {
      event.preventDefault();
      publish.disabled = true;
      try {
        await rpc('publish',{
          p_class:group.value,p_topic:topic.value,p_rule:rule.value,
          p_opens:new Date(opens.value).toISOString(),p_closes:new Date(closes.value).toISOString(),
          p_questions:questions.map(q=>({prompt:q.prompt.value,answer:q.answer.value,explanation:q.explanation.value})),
        });
        message.textContent = 'Тапсырма жарияланды.';
        await calendar();
      } catch (error) {
        message.textContent = error.message;
      } finally {
        publish.disabled = false;
      }
    };
    return form;
  }
  async function calendar() {
    const rows = await rpc('calendar');
    area.replaceChildren(element('h2','Тапсырмалар'));
    if (!rows.length) area.append(element('p','Саған жарияланған тапсырма әзірге жоқ.'));
    for (const row of rows) {
      const button = action(row.topic, () => openWork(row.id));
      button.disabled = row.status !== 'open';
      area.append(button,element('p',stamp(row.opens)+' — '+stamp(row.closes)));
    }
    const isTeacher = await rpc('is_teacher');
    if (isTeacher) {
      area.append(element('h2','Менің сыныптарым'));
      const groups = await rpc('classes');
      for (const group of groups) area.append(element('p',group.name));
      const name = element('input','');
      name.placeholder = 'Сынып атауы';
      name.setAttribute('aria-label','Сынып атауы');
      const grade = element('select','');
      grade.setAttribute('aria-label','Сынып деңгейі');
      for (let n=5;n<=11;n++) grade.add(new Option(n+'-сынып',n));
      area.append(name,grade,action('Сынып ашу',async () => {
        await rpc('create_class',{p_name:name.value,p_grade:Number(grade.value)});
        await calendar();
      }));
      if (groups.length) area.append(element('h2','Жаңа тапсырма'),homeworkForm(groups));
    }
    const family = await rpc('family_calendar');
    if (family.length) area.append(element('h2','Балама берілген тапсырмалар'));
    for (const item of family) area.append(element('p',item.topic+' · '+stamp(item.opens)+' — '+stamp(item.closes)));
    const results = await rpc('results');
    for (const result of results) area.append(element('h3',result.topic+' · '+result.score+' / 10'),element('p',typeof result.feedback==='string'?result.feedback:JSON.stringify(result.feedback)));
  }
  async function openWork(id) {
    const work = await rpc('open',{p_id:id});
    if (!work) return calendar();
    area.replaceChildren(element('h2',work.topic),element('p',work.rule));
    const answers = work.answers;
    let queue = Promise.resolve(), timer, submitted = false;
    function save(final) {
      const snapshot = structuredClone(answers);
      const operation = queue.then(async () => {
        work.revision = await rpc('save',{p_id:id,p_revision:work.revision,p_answers:snapshot,p_submit:final});
        message.textContent = final?'Жауабың тапсырылды.':'Жауабың сақталды.';
      });
      queue = operation.catch(() => {});
      return operation;
    }
    const onEdit = (question,value) => {
      answers[question.id] = value;
      message.textContent = 'Сақталуда…';
      clearTimeout(timer);
      timer = setTimeout(() => save(false).catch(error => {message.textContent = error.message;}),250);
    };
    for (const question of work.questions) {
      const label = element('label',question.prompt);
      const input = document.createElement(question.choices?.length?'select':'textarea');
      if (question.choices?.length) {
        input.add(new Option('Жауапты таңда',''));
        for (const choice of question.choices) input.add(new Option(choice,choice));
      }
      input.value = answers[question.id] || '';
      input.oninput = () => onEdit(question,input.value);
      label.append(input);
      area.append(label);
    }
    const submit = action('Тапсыру',async () => {
      if (submitted) return;
      submitted = true;
      clearTimeout(timer);
      submit.disabled = true;
      try {
        await save(true);
      } catch (error) {
        submitted = false;
        submit.disabled = Date.now() >= Date.parse(work.closes);
        throw error;
      }
      clearInterval(clock);
      await calendar();
    });
    area.append(submit);
    const clock = setInterval(() => {
      if (Date.now() >= Date.parse(work.closes)) {
        clearInterval(clock);
        clearTimeout(timer);
        area.querySelectorAll('button,textarea,select').forEach(node => node.disabled = true);
        message.textContent = 'Уақыт аяқталды. Сервер соңғы сақталған жауапты қабылдайды.';
      }
    },500);
  }
  await calendar();
}
start().catch(error => {message.textContent=error.message;});
