import { supabaseUrl, supabasePublishableKey } from './auth-config.mjs';

const app = document.querySelector('#app');
let auth;
let signedIn = false;
let busy = true;
let status = '';

function showControl() {
  const signup = app.querySelector('#signup-form');
  const destination = signup || app.querySelector('header');
  if (!destination) return;

  let control = destination.querySelector('[data-google-auth]');
  if (!control) {
    control = document.createElement('div');
    control.dataset.googleAuth = '';
    control.className = 'google-auth';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.addEventListener('click', onClick);
    const message = document.createElement('small');
    message.setAttribute('role', 'status');
    const workspace = document.createElement('a');
    workspace.href = './student.html';
    workspace.textContent = 'Жеке кабинет';
    control.append(button, message, workspace);
    if (signup) signup.prepend(control);
    else destination.insertBefore(control, destination.querySelector('.profile'));
  }

  const [button, message, workspace] = control.children;
  workspace.hidden = !signedIn;
  button.textContent = signedIn ? 'Шығу' : 'Google арқылы кіру';
  button.disabled = busy || !auth;
  message.textContent = status || (signedIn ? 'Google аккаунты расталды' : '');
}

async function onClick() {
  if (!auth || busy) return;
  busy = true;
  status = '';
  showControl();
  try {
    if (signedIn) {
      const { error } = await auth.signOut({ scope: 'local' });
      if (error) throw error;
      signedIn = false;
    } else {
      const redirectTo = new URL(location.pathname, location.origin).href;
      const { error } = await auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo },
      });
      if (error) throw error;
      return;
    }
  } catch {
    status = 'Google аккаунтына қосылу сәтсіз болды. Қайта байқап көріңіз.';
  }
  busy = false;
  showControl();
}

async function initialize() {
  if (!supabaseUrl || !supabasePublishableKey || !/^https?:$/.test(location.protocol)) {
    busy = false;
    status = 'Google арқылы кіру әзірге бапталмаған.';
    showControl();
    return;
  }

  try {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    auth = createClient(supabaseUrl, supabasePublishableKey, {
      auth: { flowType: 'pkce', detectSessionInUrl: true },
    }).auth;
    const { data, error } = await auth.getSession();
    if (error) throw error;
    signedIn = Boolean(data.session);
    if (new URLSearchParams(location.search).has('error')) {
      status = 'Google арқылы кіру аяқталмады. Қайта байқап көріңіз.';
    }
    auth.onAuthStateChange((_event, session) => {
      signedIn = Boolean(session);
      showControl();
    });
  } catch {
    status = 'Google арқылы кіру қызметіне қосылу мүмкін болмады.';
    auth = undefined;
  } finally {
    busy = false;
    showControl();
  }
}

new MutationObserver(showControl).observe(app, { childList: true });
showControl();
void initialize();
