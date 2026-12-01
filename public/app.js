import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const TOTAL_DAYS = 24;
// Rögzített "kevert" sorrend, mint egy igazi kalendáriumon
const ORDER = [7, 15, 2, 20, 11, 4, 23, 9, 1, 17, 13, 6, 24, 10, 3, 19, 8, 14, 21, 5, 12, 18, 22, 16];
const OPENED_KEY = 'advent-opened-days';
const MARKETING_KEY = 'advent-marketing-optin';

const $ = (sel) => document.querySelector(sel);
const VIEWS = ['loading', 'login', 'sent', 'calendar', 'error'];

let sb;
let config;
let session = null;
let waitingForEmail = false;
const opened = new Set(JSON.parse(localStorage.getItem(OPENED_KEY) || '[]'));

function show(view) {
  for (const v of VIEWS) $(`#view-${v}`).hidden = v !== view;
}

function showError(text) {
  $('#error-text').textContent = text;
  show('error');
}

let toastTimer;
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 3500);
}

/** "december 5-én", "december 2-án" – helyes magyar raggal */
function decemberOn(n) {
  const last = n % 10;
  const suffix = last === 0 ? (n === 10 ? 'én' : 'án') : { 1: 'jén', 2: 'án', 3: 'án', 4: 'én', 5: 'én', 6: 'án', 7: 'én', 8: 'án', 9: 'én' }[last];
  return `december ${n}-${suffix}`;
}

const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const linkify = (s) => s.replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');

// ---------- Indítás ----------

async function init() {
  try {
    const r = await fetch('/api/config', { cache: 'no-store' });
    config = await r.json();
    if (!r.ok) throw new Error(config.error || 'config');
  } catch (e) {
    showError('A kalendárium most nem érhető el. Kérjük, nézz vissza kicsit később.');
    return;
  }

  // Lejárt / hibás belépő link esetén a Supabase a címben adja vissza a hibát
  const hash = new URLSearchParams(location.hash.slice(1));
  const linkError = hash.get('error_code') || hash.get('error');

  sb = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    // implicit: a belépő link akkor is működik, ha a levelezőprogram másik böngészőben nyitja meg
    auth: { flowType: 'implicit', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });

  sb.auth.onAuthStateChange((_event, s) => {
    session = s;
    render();
  });
  const { data } = await sb.auth.getSession();
  session = data.session;
  render();

  if (linkError && !session) {
    history.replaceState(null, '', location.pathname);
    setLoginMsg('Ez a belépő link lejárt vagy már felhasználták. Kérj újat lent.', true);
  }
}

function render() {
  const loggedIn = !!session;
  $('#user-box').hidden = !loggedIn;
  if (loggedIn) {
    waitingForEmail = false;
    const name = session.user.user_metadata?.name;
    $('#user-name').textContent = name ? `Szia, ${name}!` : session.user.email;
    if (location.hash.includes('access_token')) history.replaceState(null, '', location.pathname);
    saveMarketingOptIn();
    renderCalendar();
    show('calendar');
  } else {
    show(waitingForEmail ? 'sent' : 'login');
    if (!waitingForEmail) renderCaptcha($('#pane-password').hidden ? 'link' : 'password');
  }
}

// ---------- CAPTCHA (Cloudflare Turnstile) ----------
// Csak akkor aktív, ha a szerver ad TURNSTILE_SITE_KEY-t. A token egyszer használható,
// ezért minden belépési kísérlet után új ellenőrzés indul.

const CAPTCHA_WAIT = 'Kérjük, várd meg, amíg a gomb fölötti biztonsági ellenőrzés zöld pipát mutat.';
const captcha = { link: { id: null, token: null }, password: { id: null, token: null } };
let turnstilePromise = null;

function loadTurnstile() {
  if (!turnstilePromise) {
    turnstilePromise = new Promise((resolve, reject) => {
      window.onTurnstileLoad = () => resolve(window.turnstile);
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onTurnstileLoad';
      s.async = true;
      s.onerror = () => {
        turnstilePromise = null;
        reject(new Error('A biztonsági ellenőrzés nem töltődött be.'));
      };
      document.head.appendChild(s);
    });
  }
  return turnstilePromise;
}

async function renderCaptcha(which) {
  if (!config?.turnstileSiteKey || captcha[which].id !== null) return;
  captcha[which].id = 'pending';
  const el = $(`#captcha-${which}`);
  el.hidden = false;
  try {
    const ts = await loadTurnstile();
    captcha[which].id = ts.render(el, {
      sitekey: config.turnstileSiteKey,
      language: 'hu',
      theme: 'light',
      size: 'flexible',
      callback: (token) => (captcha[which].token = token),
      'expired-callback': () => (captcha[which].token = null),
      'error-callback': () => {
        captcha[which].token = null;
      },
    });
  } catch (e) {
    captcha[which].id = null;
    el.textContent = 'A biztonsági ellenőrzés nem töltődött be. Frissítsd az oldalt.';
  }
}

const captchaPending = (which) => !!config?.turnstileSiteKey && !captcha[which].token;
const captchaToken = (which) => captcha[which].token || undefined;

function resetCaptcha(which) {
  const id = captcha[which].id;
  captcha[which].token = null;
  if (id !== null && id !== 'pending' && window.turnstile) window.turnstile.reset(id);
}

// ---------- Belépés ----------

let savingMarketing = false;
async function saveMarketingOptIn() {
  if (savingMarketing || localStorage.getItem(MARKETING_KEY) !== '1') return;
  savingMarketing = true;
  const { error } = await sb.rpc('set_marketing_consent');
  if (!error) localStorage.removeItem(MARKETING_KEY); // hiba esetén a következő betöltéskor újrapróbálja
  else console.warn('Marketing hozzájárulás mentése sikertelen:', error.message);
  savingMarketing = false;
}

function setLoginMsg(text, isError = false) {
  const el = $('#login-msg');
  el.textContent = text;
  el.classList.toggle('error', isError);
}

let privacyVersion = null;
async function getPrivacyVersion() {
  if (privacyVersion) return privacyVersion;
  try {
    const r = await fetch('/api/privacy', { cache: 'no-store' });
    if (r.ok) privacyVersion = (await r.json()).version;
  } catch {}
  return privacyVersion;
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const name = form.name.value.trim();
  const email = form.email.value.trim();

  if (!name) return setLoginMsg('Kérjük, add meg a neved.', true);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setLoginMsg('Kérjük, érvényes e-mail címet adj meg.', true);
  if (!form.consent.checked) return setLoginMsg('A belépéshez el kell fogadnod az Adatkezelési Tájékoztatót.', true);

  const marketing = form.marketing.checked;
  // Visszatérő felhasználónál a Supabase nem frissíti a regisztrációs adatokat,
  // ezért a hozzájárulást belépés után külön rögzítjük (lásd saveMarketingOptIn).
  if (marketing) localStorage.setItem(MARKETING_KEY, '1');
  else localStorage.removeItem(MARKETING_KEY);

  if (captchaPending('link')) return setLoginMsg(CAPTCHA_WAIT, true);

  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true;
  setLoginMsg('Küldés…');

  const { error } = await sb.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: location.origin + location.pathname,
      captchaToken: captchaToken('link'),
      data: {
        name,
        privacy_accepted_at: new Date().toISOString(),
        privacy_version: await getPrivacyVersion(),
        marketing_consent: marketing,
      },
    },
  });
  btn.disabled = false;
  resetCaptcha('link'); // a token egyszer használható

  if (error) {
    console.error('Belépő link hiba:', error.status, error.code, error.message);
    setLoginMsg(otpErrorText(error), true);
    return;
  }
  setLoginMsg('');
  $('#sent-email').textContent = email;
  waitingForEmail = true;
  show('sent');
});

function otpErrorText(error) {
  const code = error.code || '';
  const msg = error.message || '';
  if (code === 'captcha_failed' || /captcha/i.test(msg)) {
    return 'A biztonsági ellenőrzés nem sikerült. Várd meg az új ellenőrzést, és próbáld újra.';
  }
  if (error.status === 429 || /rate_limit/.test(code) || /rate limit|seconds/i.test(msg)) {
    return 'Most túl sok belépő levél ment ki. Kérjük, várj pár percet, és próbáld újra.';
  }
  if (code === 'email_address_invalid' || /invalid/i.test(msg) && /email/i.test(msg)) {
    return 'Ez az e-mail cím nem fogadható el. Kérjük, ellenőrizd.';
  }
  if (code === 'signup_disabled' || /signups? not allowed/i.test(msg)) {
    return 'A regisztráció jelenleg le van zárva.';
  }
  if (code === 'email_address_not_authorized' || /not authorized/i.test(msg)) {
    return 'A levélküldés még nincs beállítva (saját SMTP szükséges). Kérjük, nézz vissza később.';
  }
  if (error.status >= 500 || /sending|smtp/i.test(msg)) {
    return 'A belépő levelet most nem sikerült elküldeni. Kérjük, próbáld újra kicsit később.';
  }
  return `Nem sikerült elküldeni a belépő linket. (${msg || 'ismeretlen hiba'})`;
}

$('#back-login').addEventListener('click', () => {
  waitingForEmail = false;
  show('login');
});

// ---------- Fülek: belépő link / jelszó ----------

const PREFERS_PASSWORD_KEY = 'advent-prefers-password';

function selectTab(which) {
  const isPw = which === 'password';
  $('#tab-password').classList.toggle('active', isPw);
  $('#tab-link').classList.toggle('active', !isPw);
  $('#tab-password').setAttribute('aria-selected', String(isPw));
  $('#tab-link').setAttribute('aria-selected', String(!isPw));
  $('#pane-password').hidden = !isPw;
  $('#pane-link').hidden = isPw;
  renderCaptcha(isPw ? 'password' : 'link'); // csak látható fülön jelenítjük meg
}
$('#tab-link').addEventListener('click', () => selectTab('link'));
$('#tab-password').addEventListener('click', () => selectTab('password'));
$('#to-link').addEventListener('click', () => {
  const email = $('#password-form').email.value.trim();
  if (email) $('#login-form').email.value = email;
  selectTab('link');
});
// Aki már beállított jelszót ezen az eszközön, annak a jelszavas fül nyílik meg elsőként
if (localStorage.getItem(PREFERS_PASSWORD_KEY) === '1') selectTab('password');

// ---------- Belépés jelszóval ----------

function setPwLoginMsg(text, isError = false) {
  const el = $('#password-msg');
  el.textContent = text;
  el.classList.toggle('error', isError);
}

$('#password-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const email = form.email.value.trim();
  const password = form.password.value;
  if (!email || !password) return setPwLoginMsg('Add meg az e-mail címed és a jelszavad.', true);

  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true;
  if (captchaPending('password')) {
    btn.disabled = false;
    return setPwLoginMsg(CAPTCHA_WAIT, true);
  }
  setPwLoginMsg('Belépés…');
  const { error } = await sb.auth.signInWithPassword({
    email,
    password,
    options: { captchaToken: captchaToken('password') },
  });
  btn.disabled = false;
  resetCaptcha('password');

  if (error) {
    console.error('Jelszavas belépés hiba:', error.status, error.code, error.message);
    if (error.code === 'invalid_credentials' || /invalid login credentials/i.test(error.message)) {
      setPwLoginMsg('Hibás e-mail cím vagy jelszó. Ha még nem állítottál be jelszót, kérj belépő linket.', true);
    } else if (error.code === 'captcha_failed' || /captcha/i.test(error.message)) {
      setPwLoginMsg('A biztonsági ellenőrzés nem sikerült. Várd meg az új ellenőrzést, és próbáld újra.', true);
    } else if (error.code === 'email_not_confirmed') {
      setPwLoginMsg('Az e-mail címed még nincs megerősítve. Kérj belépő linket.', true);
    } else if (error.status === 429) {
      setPwLoginMsg('Túl sok próbálkozás. Kérjük, várj pár percet.', true);
    } else {
      setPwLoginMsg(`Nem sikerült belépni. (${error.message || 'ismeretlen hiba'})`, true);
    }
    return;
  }
  form.password.value = '';
  setPwLoginMsg('');
  localStorage.setItem(PREFERS_PASSWORD_KEY, '1');
});

// ---------- Jelszó beállítása (belépés után) ----------

const pwModal = $('#pw-modal');

function setPwMsg(text, kind = '') {
  const el = $('#pw-msg');
  el.textContent = text;
  el.classList.toggle('error', kind === 'error');
  el.classList.toggle('ok', kind === 'ok');
}

$('#set-password').addEventListener('click', () => {
  const form = $('#pw-form');
  form.reset();
  form.username.value = session?.user?.email || '';
  setPwMsg('');
  pwModal.showModal();
});
$('#pw-close').addEventListener('click', () => pwModal.close());
pwModal.addEventListener('click', (e) => {
  if (e.target === pwModal) pwModal.close();
});

$('#pw-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const password = form.password.value;
  if (password.length < 8) return setPwMsg('A jelszó legyen legalább 8 karakter.', 'error');
  if (password !== form.password2.value) return setPwMsg('A két jelszó nem egyezik.', 'error');

  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true;
  setPwMsg('Mentés…');
  const { error } = await sb.auth.updateUser({ password });
  btn.disabled = false;

  if (error) {
    console.error('Jelszó mentése hiba:', error.status, error.code, error.message);
    if (error.code === 'weak_password') {
      setPwMsg('Ez a jelszó túl gyenge vagy túl gyakori. Válassz egy hosszabbat, betűkkel és számokkal.', 'error');
    } else if (error.code === 'same_password') {
      setPwMsg('Ez megegyezik a jelenlegi jelszavaddal.', 'error');
    } else if (error.code === 'reauthentication_needed' || error.status === 401) {
      setPwMsg('Biztonsági okból lépj ki, lépj be újra belépő linkkel, és utána állítsd be a jelszót.', 'error');
    } else {
      setPwMsg(`Nem sikerült menteni. (${error.message || 'ismeretlen hiba'})`, 'error');
    }
    return;
  }
  localStorage.setItem(PREFERS_PASSWORD_KEY, '1');
  pwModal.close();
  toast('A jelszavad elmentve. Legközelebb jelszóval is beléphetsz.');
});

$('#logout').addEventListener('click', async () => {
  await sb.auth.signOut();
});

// ---------- Naptár ----------

function renderCalendar() {
  const upTo = config.openUpTo;
  const today = config.todayDay;

  let intro;
  if (today) intro = `Ma december ${today}. van – a mai ablak már kinyitható!`;
  else if (upTo === 0) intro = 'Az első ablak december 1-jén nyílik. Addig is: készülődj nyugalomban!';
  else intro = 'Minden ablak nyitva. Nézd vissza bármikor a módszereket!';
  $('#intro').textContent = intro;

  const grid = $('#grid');
  grid.innerHTML = '';
  for (const n of ORDER) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'door';
    btn.dataset.day = n;
    const locked = n > upTo;
    if (locked) btn.classList.add('locked');
    if (opened.has(n)) btn.classList.add('opened');
    if (n === today) btn.classList.add('today');
    btn.setAttribute(
      'aria-label',
      locked ? `${n}. ablak – ${decemberOn(n)} nyílik` : `${n}. ablak${opened.has(n) ? ' (már megnyitottad)' : ''}`
    );
    btn.innerHTML = `<span class="num">${n}</span>${
      locked ? '<span class="tag" aria-hidden="true">🔒</span>' : opened.has(n) ? '<span class="tag" aria-hidden="true">✓</span>' : ''
    }`;
    btn.addEventListener('click', () => openDay(n));
    grid.appendChild(btn);
  }
}

async function openDay(n) {
  if (n > config.openUpTo) {
    toast(`Türelem! Ez az ablak ${decemberOn(n)} nyílik.`);
    return;
  }

  const modal = $('#modal');
  $('#modal-title').textContent = `December ${n}.`;
  const body = $('#modal-body');
  body.innerHTML = '<p class="muted center">Betöltés…</p>';
  if (!modal.open) modal.showModal();

  try {
    const { data } = await sb.auth.getSession(); // friss token
    const r = await fetch(`/api/day?day=${n}`, {
      headers: { Authorization: `Bearer ${data.session?.access_token || ''}` },
      cache: 'no-store',
    });
    const json = await r.json();
    if (r.status === 401) {
      modal.close();
      await sb.auth.signOut();
      setLoginMsg(json.error || 'Lépj be újra.', true);
      return;
    }
    if (!r.ok) throw new Error(json.error || 'Hiba');

    await renderFiles(body, json.files);
    opened.add(n);
    localStorage.setItem(OPENED_KEY, JSON.stringify([...opened]));
    const door = document.querySelector(`.door[data-day="${n}"]`);
    if (door && !door.classList.contains('opened')) {
      door.classList.add('opened');
      door.insertAdjacentHTML('beforeend', '<span class="tag" aria-hidden="true">✓</span>');
    }
  } catch (e) {
    body.innerHTML = `<p class="error center">${esc(e.message || 'Nem sikerült betölteni a tartalmat.')}</p>`;
  }
}

// ---------- Tartalom megjelenítése ----------

async function fetchText(url) {
  const buf = await (await fetch(url)).arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1250').decode(buf); // régi Windows-os magyar szövegfájlok
  }
}

function textToHtml(text) {
  return text
    .replace(/\r\n/g, '\n')
    .trim()
    .split(/\n\s*\n/)
    .map((block) => {
      const h = block.match(/^(#{1,3})\s+(.*)$/);
      if (h) return `<h3>${linkify(esc(h[2]))}</h3>`;
      if (block.split('\n').every((l) => /^\s*[-*•]\s+/.test(l))) {
        return `<ul>${block.split('\n').map((l) => `<li>${inline(l.replace(/^\s*[-*•]\s+/, ''))}</li>`).join('')}</ul>`;
      }
      return `<p>${inline(block).replace(/\n/g, '<br>')}</p>`;
    })
    .join('');
}
const inline = (s) => linkify(esc(s)).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|\W)_(.+?)_(?=\W|$)/g, '$1<em>$2</em>');

function sanitizeHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, link, meta, base, form, object, embed').forEach((n) => n.remove());
  doc.querySelectorAll('*').forEach((el) => {
    for (const attr of [...el.attributes]) {
      const val = attr.value.trim().toLowerCase();
      if (attr.name.startsWith('on') || ((attr.name === 'href' || attr.name === 'src') && val.startsWith('javascript:'))) {
        el.removeAttribute(attr.name);
      }
    }
    if (el.tagName === 'A') { el.target = '_blank'; el.rel = 'noopener'; }
  });
  return doc.body.innerHTML;
}

async function renderFiles(container, files) {
  if (!files || files.length === 0) {
    container.innerHTML = '<p class="muted center">A mai tartalom hamarosan felkerül. Nézz vissza kicsit később!</p>';
    return;
  }
  const parts = await Promise.all(
    files.map(async (f) => {
      const url = esc(f.url);
      const name = esc(f.name);
      switch (f.kind) {
        case 'image':
          return `<figure><img src="${url}" alt="" loading="lazy"></figure>`;
        case 'video':
          return `<video src="${url}" controls playsinline preload="metadata"></video>`;
        case 'audio':
          return `<audio src="${url}" controls preload="metadata"></audio>`;
        case 'pdf':
          return `<div class="pdf"><iframe src="${url}" title="${name}"></iframe>
                  <a class="btn small" href="${url}" target="_blank" rel="noopener">PDF megnyitása</a></div>`;
        case 'text':
        case 'markdown':
          return `<div class="text">${textToHtml(await fetchText(f.url))}</div>`;
        case 'html':
          return `<div class="text">${sanitizeHtml(await fetchText(f.url))}</div>`;
        default:
          return `<p><a class="btn small" href="${url}" target="_blank" rel="noopener">${name} letöltése</a></p>`;
      }
    })
  );
  container.innerHTML = parts.join('');
}

// ---------- Ablak (modal) ----------

const modal = $('#modal');
$('#modal-close').addEventListener('click', () => modal.close());
modal.addEventListener('click', (e) => {
  if (e.target === modal) modal.close(); // kattintás a háttérre
});
modal.addEventListener('close', () => {
  modal.querySelectorAll('video, audio').forEach((m) => m.pause());
});

// ---------- Hó ----------

if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const snow = document.querySelector('.snow');
  for (let i = 0; i < 40; i++) {
    const f = document.createElement('i');
    f.style.left = `${Math.random() * 100}%`;
    f.style.animationDuration = `${8 + Math.random() * 10}s`;
    f.style.animationDelay = `${-Math.random() * 18}s`;
    f.style.opacity = (0.25 + Math.random() * 0.5).toFixed(2);
    const size = 2 + Math.random() * 4;
    f.style.width = f.style.height = `${size}px`;
    snow.appendChild(f);
  }
}

init();
