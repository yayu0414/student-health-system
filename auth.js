(() => {
  'use strict';
  const USERS_KEY = 'studentHealth.users.v1';
  const SESSION_KEY = 'studentHealth.session.v1';
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const encoder = new TextEncoder();
  const loadUsers = () => { try { return JSON.parse(localStorage.getItem(USERS_KEY)) || {}; } catch { return {}; } };
  const saveUsers = (users) => localStorage.setItem(USERS_KEY, JSON.stringify(users));
  const normalize = (value) => String(value || '').trim().toLowerCase();
  const hashPassword = async (password) => {
    const digest = await crypto.subtle.digest('SHA-256', encoder.encode(password));
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  };
  const setSession = (user) => localStorage.setItem(SESSION_KEY, JSON.stringify({ username: user.username, displayName: user.displayName, signedInAt: new Date().toISOString() }));

  if (localStorage.getItem(SESSION_KEY)) { window.location.replace('app.html'); return; }

  const switchMode = (mode) => {
    const register = mode === 'register';
    $('#loginView').hidden = register;
    $('#registerView').hidden = !register;
    $('#loginView').classList.toggle('is-active', !register);
    $('#registerView').classList.toggle('is-active', register);
    $$('.auth-tab').forEach((tab) => {
      const active = tab.dataset.mode === mode;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    if (location.hash !== `#${mode}`) history.replaceState(null, '', `#${mode}`);
    setTimeout(() => (register ? $('#registerName') : $('#loginUsername'))?.focus(), 80);
  };

  $$('.auth-tab').forEach((tab) => tab.addEventListener('click', () => switchMode(tab.dataset.mode)));
  $$('[data-switch]').forEach((button) => button.addEventListener('click', () => switchMode(button.dataset.switch)));

  $('#loginForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const error = $('#loginError');
    error.textContent = '';
    const username = normalize($('#loginUsername').value);
    const password = $('#loginPassword').value;
    const users = loadUsers();
    const user = users[username];
    if (!user) { error.textContent = '用户名或密码不正确。'; return; }
    const passwordHash = await hashPassword(password);
    if (passwordHash !== user.passwordHash) { error.textContent = '用户名或密码不正确。'; return; }
    setSession(user);
    window.location.replace('app.html');
  });

  $('#registerForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const error = $('#registerError');
    error.textContent = '';
    const displayName = $('#registerName').value.trim();
    const username = normalize($('#registerUsername').value);
    const password = $('#registerPassword').value;
    const confirm = $('#registerConfirm').value;
    if (!/^[a-z0-9_]{3,24}$/.test(username)) { error.textContent = '用户名需为 3–24 位字母、数字或下划线。'; return; }
    if (password.length < 6) { error.textContent = '密码至少需要 6 位。'; return; }
    if (password !== confirm) { error.textContent = '两次输入的密码不一致。'; return; }
    const users = loadUsers();
    if (users[username]) { error.textContent = '该用户名已被注册，请更换一个。'; return; }
    const user = { username, displayName: displayName || username, passwordHash: await hashPassword(password), createdAt: new Date().toISOString() };
    users[username] = user;
    saveUsers(users);
    setSession(user);
    window.location.replace('app.html');
  });

  window.addEventListener('hashchange', () => switchMode(location.hash === '#register' ? 'register' : 'login'));
  if (location.hash === '#register') switchMode('register'); else switchMode('login');
})();

