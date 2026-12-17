// Доповіді (Nexus) — застосунок. Без збірки: чистий JS + supabase-js.
(function () {
  'use strict';
  const cfg = window.DV_CONFIG;
  // Режим «усередині ERP»: сторінку відкрито у вбудованому вікні ERP 2.0, вхід — одноразовим токеном з ERP (#embed=1&t=...); без embed=1 той самий токен (#t=...) відкриває сайт у звичайній вкладці з уже виконаним входом.
  const HASH = new URLSearchParams(location.hash.replace(/^#/, ''));
  const EMBED = HASH.get('embed') === '1';
  const ERP_TOKEN = HASH.get('t');
  const APP_V = 24; // збільшувати разом з ?v= в index.html і version.json
  // Позначка версії й підказка про нову версію (щоб не гадати, чи завантажився свіжий сайт)
  setTimeout(() => {
    const ver = document.createElement('div'); ver.id = 'ver'; ver.textContent = 'версія ' + APP_V; document.body.appendChild(ver);
    fetch('version.json?cb=' + Date.now(), { cache: 'no-store' }).then((r) => r.json()).then((j) => {
      if (!j || !(j.v > APP_V)) return;
      const b = document.createElement('div'); b.className = 'newver'; b.setAttribute('role', 'status');
      b.append(document.createTextNode('Є нова версія сайту (' + j.v + '). '));
      if (EMBED) b.append(document.createTextNode('Натисніть «↻ Оновити» над вікном.'));
      else { const a = document.createElement('button'); a.type = 'button'; a.textContent = 'Оновити'; a.onclick = () => location.replace(location.pathname + '?cb=' + Date.now() + location.hash); b.append(a); }
      document.body.prepend(b);
    }).catch(() => {});
  }, 1500);
  // Сховище сесії: localStorage, а якщо браузер його блокує у вбудованому вікні — пам'ять сторінки.
  const mem = {};
  const store = {
    getItem: (k) => { try { return localStorage.getItem(k); } catch (e) { return k in mem ? mem[k] : null; } },
    setItem: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { mem[k] = v; } },
    removeItem: (k) => { try { localStorage.removeItem(k); } catch (e) { delete mem[k]; } }
  };
  const sb = window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: !EMBED && !ERP_TOKEN, storage: store } });
  const root = document.getElementById('app');
  const S = { session: null, me: null, units: [], unit: null, tab: null };

  // ---------- утиліти ----------
  function h(tag, attrs) {
    const el = document.createElement(tag);
    Object.keys(attrs || {}).forEach((k) => {
      const v = attrs[k];
      if (k === 'class') el.className = v; else if (k === 'text') el.textContent = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, ''); else if (v !== false && v != null) el.setAttribute(k, v);
    });
    for (let i = 2; i < arguments.length; i++) { const c = arguments[i]; if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c))); }
    return el;
  }
  const errText = (e) => String((e && (e.message || e.error_description)) || e || '').replace(/^Error:\s*/, '');
  function toast(t, ms) { const d = h('div', { class: 'toast', role: 'status', text: t }); document.body.appendChild(d); setTimeout(() => d.remove(), ms || 3000); }
  const field = (label, ctl, cls) => h('label', { class: 'f ' + (cls || '') }, h('span', { text: label }), ctl);
  const chip = (t, k) => h('span', { class: 'chip ' + (k || ''), text: t });
  // колір підрозділу — стабільний від назви (кожен підрозділ має свій відтінок)
  const unitHue = (name) => { let n = 0; const t = String(name || ''); for (let i = 0; i < t.length; i++) n = (n * 31 + t.charCodeAt(i)) % 360; return n; };
  const hueStyle = (name) => '--h:' + unitHue(name);
  const plural = (n, a, b, c) => { const m = n % 100, k = n % 10; return n + ' ' + (m > 10 && m < 20 ? c : k === 1 ? a : k >= 2 && k <= 4 ? b : c); };
  const priChip = (p) => (p ? chip(PRI[p], p === 2 ? 'urg' : 'hi') : null);
  const repChip = (r, txt) => chip(r && r !== 'none' ? '↻ ' + txt : txt, 'rep');
  const dateChip = (from, to, repeat) => {
    const t = today(); const end = to || from; const once = !repeat || repeat === 'none';
    const k = once ? (from < t ? 'red' : from === t ? 'today' : 'date') : (to && to < t ? 'red' : 'date');
    return chip('📅 ' + fmt(from) + (to ? ' – ' + fmt(to) : ''), k);
  };
  // ---------- іконки (вбудовані, без залежностей) ----------
  const IC = {
    anchor: '<circle cx="12" cy="5" r="2"/><path d="M12 7v14M8.5 11h7M5 13c.5 4 3.4 8 7 8s6.5-4 7-8"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21a2 2 0 0 1 2-2h13M9 7h6"/>',
    bars: '<path d="M4 20V10M10 20V4M16 20v-7M2 20h20"/>',
    tasks: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="m8 12 3 3 5-6"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c2 .7 3.2 2.4 3.5 5.2"/>',
    sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
    pen: '<path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    half: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17a8.5 8.5 0 0 1 0-17z" fill="currentColor"/>',
    x: '<path d="m6 6 12 12M18 6 6 18"/>',
    fwd: '<path d="M4 12h14M13 6l6 6-6 6"/>',
    palette: '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.5-2-.6-1.2.2-2.5 1.6-2.5H17a4 4 0 0 0 4-4C21 6.5 17 3 12 3z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15" cy="8" r="1"/>',
    flame: '<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.3 1 2 2 2 0-3-1-5 1-8z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    back: '<path d="M20 12H6M11 6l-6 6 6 6"/>',
    logout: '<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>',
    wave: '<path d="M2 12c2.5 0 2.5-3 5-3s2.5 3 5 3 2.5-3 5-3 2.5 3 5 3M2 18c2.5 0 2.5-3 5-3s2.5 3 5 3 2.5-3 5-3 2.5 3 5 3"/>'
  };
  function ico(n, cls) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i' + (cls ? ' ' + cls : '')); s.setAttribute('aria-hidden', 'true'); s.innerHTML = IC[n] || ''; return s; }
  const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const uaDays = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? ' день' : [2, 3, 4].indexOf(n % 10) >= 0 && [12, 13, 14].indexOf(n % 100) < 0 ? ' дні' : ' днів');
  const CAT_COL = ['#2D6A9F', '#17855C', '#B85C06', '#8A4FBF', '#C0392B', '#0B7C7C', '#8A7A00', '#4F5D75'];
  // кольорові гами: auto | deep | storm | wave | beret
  const THEMES = [['deep', 'Глибина (світла)', '#3C93C9'], ['wave', 'Хвиля', '#27A39A'], ['beret', 'Берет', '#D7263D'], ['storm', 'Шторм (темна)', '#07131C'], ['auto', 'Як на пристрої', '#8EA6B5']];
  function applyTheme(t) { const el = document.documentElement; if (!t || t === 'deep') el.removeAttribute('data-theme'); else el.setAttribute('data-theme', t); }
  applyTheme(store.getItem('dv_theme'));
  function themeMenu() {
    const old = document.getElementById('thm'); if (old) { old.remove(); return; }
    const cur = store.getItem('dv_theme') || 'deep';
    const box = h('div', { id: 'thm', class: 'card', style: 'position:fixed;top:3.6rem;right:.7rem;z-index:40;min-width:13rem' }, h('h4', { text: 'Колірна гама' }),
      h('div', { class: 'pal' }, ...THEMES.map((t) => h('button', { type: 'button', class: 'sm' + (cur === t[0] ? ' pri' : ''), onclick: () => { store.setItem('dv_theme', t[0]); applyTheme(t[0]); box.remove(); } }, h('span', { class: 'sw', style: 'background:' + t[2] }), t[1]))));
    document.body.append(box);
  }
  const emptyArt = (title, text, action) => h('div', { class: 'card empty' }, ico('wave', 'art'), h('h3', { text: title }), h('p', { class: 'muted', text: text }), action || null);

  const ROLE = { admin: 'Адміністратор', head: 'Керівник', member: 'Учасник' };
  async function rpc(name, args) { const r = await sb.rpc(name, args || {}); if (r.error) throw r.error; return r.data; }
  async function q(builder) { const r = await builder; if (r.error) throw r.error; return r.data; }
  function view(...nodes) { root.textContent = ''; nodes.forEach((n) => n && root.append(n)); }

  // ---------- вхід ----------
  function renderLogin(msg) {
    const shell = (...kids) => view(h('div', { class: 'login card' }, h('div', { class: 'stripe thick' }), h('div', { class: 'in' }, h('div', { class: 'logo-big' }, ico('anchor')), h('h1', { text: 'Доповіді' }), ...kids)));
    if (EMBED) {
      shell(h('p', { class: 'err', text: msg || 'Не вдалося увійти автоматично.' }), h('p', { class: 'muted', text: 'Оновіть сторінку ERP. Якщо не допомагає — відкрийте «Доповіді» в окремій вкладці.' }),
        h('a', { class: 'btn', href: location.origin + location.pathname, target: '_blank', rel: 'noopener', text: 'Відкрити в новій вкладці' }));
      return;
    }
    shell(h('p', { class: 'muted', text: 'Щоденна доповідь за хвилини. Вхід — робочою поштою Google.' }), msg ? h('p', { class: 'err', text: msg }) : null,
      h('button', { class: 'pri', type: 'button', text: 'Увійти через Google', onclick: async (e) => {
        e.target.disabled = true;
        const r = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
        if (r.error) { e.target.disabled = false; toast('⚠ ' + errText(r.error), 6000); }
      } }));
  }
  async function signOut() { await sb.auth.signOut(); S.session = S.me = null; S.units = []; S.unit = null; renderLogin(); }

  // ---------- каркас ----------
  function top() {
    return h('div', { class: 'top' }, h('div', { class: 'top-in' }, h('div', { class: 'brand' + (S.goAll ? ' clk' : ''), onclick: () => { if (S.goAll) S.goAll(); }, title: S.goAll ? 'До дашборду всіх підрозділів' : null }, h('span', { class: 'logo' }, ico('anchor')), 'Доповіді'),
      h('div', { class: 'who' }, h('button', { class: 'ico sm', type: 'button', 'aria-label': 'Колірна гама', title: 'Колірна гама', onclick: themeMenu }, ico('palette')),
        S.me ? h('span', { class: 'ava', 'aria-hidden': 'true', text: initials(S.me.name) }) : null, S.me ? h('span', { class: 'nm', text: S.me.name }) : null,
        EMBED ? null : h('button', { class: 'ico sm', type: 'button', 'aria-label': 'Вийти', title: 'Вийти', onclick: signOut }, ico('logout')))), h('div', { class: 'stripe' }));
  }
  async function boot() {
    const me = await rpc('dv_me');
    if (!me || !me.length) { view(top(), h('div', { class: 'wrap' }, h('div', { class: 'card' }, h('h2', { text: 'Немає доступу' }), h('p', { text: 'Вашу пошту не знайдено серед активних користувачів системи. Зверніться до адміністратора.' })))); return; }
    S.me = me[0]; S.units = await rpc('dv_my_units');
    S.unit = (S.unit && S.units.find((u) => u.id === S.unit.id)) || S.units.find((u) => u.active && !u.archived) || S.units[0] || null;
    renderMain();
  }
  function renderMain() {
    const live = S.units.filter((u) => !u.archived), arch = S.units.filter((u) => u.archived);
    const multi = live.length > 1;
    if (S.all === undefined) S.all = multi;
    if (!multi) S.all = false;
    const sel = h('select', { 'aria-label': 'Підрозділ', onchange: (e) => { if (e.target.value === 'all') { S.all = true; } else { S.all = false; S.unit = S.units.find((u) => String(u.id) === e.target.value); } S.tab = null; S.open = null; renderMain(); } },
      multi ? h('option', { value: 'all', selected: S.all, text: 'Усі підрозділи (' + live.length + ')' }) : null,
      ...live.map((u) => h('option', { value: u.id, selected: !S.all && S.unit && u.id === S.unit.id, text: u.name + (u.active ? '' : ' (вимкнено)') })),
      arch.length ? h('optgroup', { label: 'Архів' }, ...arch.map((u) => h('option', { value: u.id, selected: !S.all && S.unit && u.id === S.unit.id, text: u.name }))) : null);
    S.goAll = multi ? () => { S.all = true; S.aview = 'dash'; S.tab = null; S.open = null; renderMain(); } : null;
    const head = h('div', { class: 'row', style: 'margin:.2rem 0 .8rem' },
      multi && !S.all ? h('button', { class: 'sm', type: 'button', onclick: () => S.goAll() }, '‹ Усі підрозділи · дашборд') : null,
      S.units.length ? h('label', { class: 'grow', style: 'min-width:12rem' }, h('span', { class: 'sr', text: 'Підрозділ' }), sel) : h('p', { class: 'muted grow', text: S.me.can_create ? 'У вас ще немає підрозділів. Створіть перший.' : 'Вас ще не додано до жодного підрозділу. Зверніться до адміністратора.' }),
      !S.all && S.unit ? chip(ROLE[S.unit.role] || S.unit.role, 'blue') : null, !S.all && S.unit && S.unit.archived ? chip('В архіві', 'amber') : !S.all && S.unit && !S.unit.active ? chip('Вимкнено', 'amber') : null,
      S.me.is_admin ? h('button', { class: 'sm', type: 'button', onclick: () => renderAdmin() }, 'Керування') : null,
      S.me.can_create ? h('button', { class: 'pri sm', type: 'button', onclick: renderNewUnit }, ico('plus'), 'Новий підрозділ') : null);
    const body = h('div', { id: 'body' });
    view(top(), h('div', { class: 'wrap' }, head, S.unit ? body : null));
    const fail = (e) => { body.textContent = ''; body.append(h('p', { class: 'err', text: errText(e) })); };
    if (S.all && live.length > 1) renderAll(body).catch(fail);
    else if (S.unit) renderUnit(body).catch(fail);
  }

  // ---------- підрозділ ----------
  const PRI = ['звичайний', 'високий', 'терміновий'];
  const DOW = ['', 'понеділок', 'вівторок', 'середа', 'четвер', 'пʼятниця', 'субота', 'неділя'];
  const DOWS = ['', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
  const today = () => new Date().toLocaleDateString('sv');
  const fmt = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('.') : '');
  const isBoss = () => S.unit && (S.unit.role === 'admin' || S.unit.role === 'head');
  const busy = (btn, fn) => async () => { btn.disabled = true; try { await fn(); } catch (e) { toast('⚠ ' + errText(e), 6000); } finally { btn.disabled = false; } };

  const TABICO = { report: 'pen', journal: 'book', analytics: 'bars', tasks: 'tasks', people: 'users', settings: 'sliders', overview: 'compass' };
  async function renderUnit(body) {
    const id = S.unit.id;
    const [cats, sets, people] = await Promise.all([
      q(sb.from('dv_categories').select('id,title,is_block,active,sort').eq('unit_id', id).order('sort').order('id')),
      q(sb.from('dv_settings').select('key,value').eq('unit_id', id)),
      rpc('dv_unit_people', { p_unit: id })]);
    const kv = {}; sets.forEach((r) => { kv[r.key] = r.value; });
    const U = { id, cats, kv, people, role: S.unit.role, reload: () => renderUnit(body) };
    const tabs = isBoss() ? [['journal', 'Журнал'], ['analytics', 'Аналітика'], ['tasks', 'Задачі'], ['people', 'Учасники'], ['settings', 'Налаштування'], ['overview', 'Огляд']]
      : [['report', 'Доповідь'], ['journal', 'Журнал'], ['tasks', 'Мої задачі'], ['overview', 'Огляд']];
    if (!tabs.some((t) => t[0] === S.tab)) S.tab = tabs[0][0];
    const box = h('div');
    body.textContent = '';
    body.append(
      h('div', { class: 'tabs', role: 'tablist' }, ...tabs.map((t) => h('button', { class: 'tab' + (S.tab === t[0] ? ' on' : ''), type: 'button', role: 'tab', onclick: () => { S.tab = t[0]; S.open = null; U.reload().catch((e) => toast('⚠ ' + errText(e), 6000)); } }, ico(TABICO[t[0]]), h('span', { text: t[1] })))),
      box);
    const fn = { overview: tabOverview, tasks: tabTasks, people: tabPeople, settings: tabSettings, report: tabReport, journal: tabJournal, analytics: tabAnalytics }[S.tab];
    await fn(box, U);
  }

  function tabOverview(box, U) {
    const kv = U.kv; const act = U.cats.filter((c) => c.active);
    box.append(
      h('div', { class: 'card' }, h('h3', { text: 'Розклад' }),
        h('p', { class: 'muted', text: `Нагадування ${kv.remind_time || '—'} · прострочка ${kv.overdue_time || '—'} · зведення ${kv.summary_time || '—'} · робочі дні ${(kv.work_days || '').split(',').filter(Boolean).map((d) => DOWS[d]).join(', ') || '—'} · здача заднім числом ${kv.back_days || '0'} дн.` })),
      h('div', { class: 'card' }, h('h3', { text: 'Категорії (' + act.length + ')' }),
        act.length ? h('ul', { class: 'plain' }, ...act.map((c) => h('li', {}, c.title, ' ', c.is_block ? chip('блок доповіді', 'blue') : chip('мітка')))) : h('p', { class: 'muted', text: 'Категорій немає — підрозділ працює лише із задачами.' })),
      h('div', { class: 'card' }, h('h3', { text: 'Учасники' }), h('p', { class: 'muted', text: isBoss() ? U.people.filter((m) => m.active).length + ' активних (керівник бачить усіх, учасник — лише себе)' : 'Ви бачите лише свої задачі та доповіді.' })),
      h('div', { class: 'card' }, h('p', { class: 'muted', text: 'Далі: нагадування, зведення та листи, потім календар — наступні етапи.' })));
  }

  // ---------- етап 3: доповідь дня, журнал, аналітика ----------
  const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const isoDow = (d) => new Date(d + 'T00:00:00Z').getUTCDay() || 7;
  const isWork = (kv, d) => (kv.work_days || '1,2,3,4,5').split(',').indexOf(String(isoDow(d))) >= 0 && (kv.off_days || '').split(',').indexOf(d) < 0;
  const backDays = (U) => Number(U.kv.back_days || 2);
  const RES = [['done', 'Виконано'], ['no', 'Не виконано'], ['moved', 'Перенесено']];
  const RESN = { done: 'виконано', part: 'частково', no: 'не виконано', moved: 'перенесено' };
  const linkify = (txt) => { const wrap = h('div', { class: 'pre' }); wrap.textContent = txt; return wrap; };

  async function reportView(box, U, userId, day, opts) {
    opts = opts || {};
    box.textContent = '';
    const pn = {}; U.people.forEach((p) => { pn[p.user_id] = p.name; });
    const mine = userId === S.me.id;
    const inWindow = day <= today() && day >= addDays(today(), -backDays(U)) && S.unit.active;
    const editable = mine && inWindow && S.unit.role === 'member';
    const [plan, reps, hist] = await Promise.all([
      rpc('dv_plan', { p_unit: U.id, p_user: userId, p_day: day }),
      q(sb.from('dv_reports').select('id,status,submitted_at').eq('unit_id', U.id).eq('user_id', userId).eq('day', day)),
      mine ? q(sb.from('dv_reports').select('day,status').eq('unit_id', U.id).eq('user_id', userId).gte('day', addDays(today(), -70)).limit(200)) : Promise.resolve([])]);
    const rep = reps[0];
    const saved = rep ? await q(sb.from('dv_report_blocks').select('category_id,text,links').eq('report_id', rep.id)) : [];
    const bmap = {}; saved.forEach((b) => { bmap[b.category_id] = b; });
    const cats = U.cats.filter((c) => c.is_block && c.active);
    const st = {}; plan.forEach((p) => { st[p.task_id] = { result: p.result || '', note: p.note || '', moved_to: p.moved_to || '' }; });
    const again = () => reportView(box, U, userId, day, opts);

    // локальна чернетка: текст не губиться, якщо вкладку закрили до збереження
    const lk = 'dvd|' + U.id + '|' + userId + '|' + day; let restored = false;
    if (editable && (!rep || rep.status === 'draft')) {
      try {
        const loc = JSON.parse(store.getItem(lk) || 'null');
        if (loc) {
          (loc.blocks || []).forEach((b) => { if (b.text || (b.links || []).length) { bmap[b.category_id] = { category_id: b.category_id, text: b.text, links: b.links }; restored = true; } });
          (loc.results || []).forEach((r) => { if (st[r.task_id] && !st[r.task_id].result) { st[r.task_id] = { result: r.result, note: r.note || '', moved_to: r.moved_to || '' }; restored = true; } });
        }
      } catch (e) { /* ignore */ }
    }

    // шапка
    let streak = 0;
    if (mine) { const sub = {}; hist.forEach((r) => { if (r.status === 'submitted') sub[r.day] = 1; }); let d = sub[today()] ? today() : addDays(today(), -1); for (let i = 0; i < 70; i++) { if (!isWork(U.kv, d)) { d = addDays(d, -1); continue; } if (sub[d]) { streak++; d = addDays(d, -1); } else break; } }
    const statusChip = rep ? (rep.status === 'submitted' ? chip('Подано ' + new Date(rep.submitted_at).toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' }), 'green') : chip('Чернетка', 'amber')) : chip('Не подано');
    const prog = h('i'); const progTxt = h('span', { class: 'big' });
    const updProg = () => { const n = plan.filter((p) => st[p.task_id].result).length; prog.style.width = (plan.length ? Math.round((n / plan.length) * 100) : (rep && rep.status === 'submitted' ? 100 : 0)) + '%'; progTxt.textContent = plan.length ? n + ' з ' + plan.length + ' задач має результат' : 'Задач на цей день немає'; };
    const dstr = new Date(day + 'T00:00:00').toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long' });
    if (mine) {
      const hr = new Date().getHours(); const greet = day !== today() ? 'Доповідь за день' : hr < 5 ? 'Доброї ночі' : hr < 12 ? 'Доброго ранку' : hr < 18 ? 'Доброго дня' : 'Доброго вечора';
      const submitted = rep && rep.status === 'submitted';
      const hero = h('div', { class: 'card hero' },
        h('p', { class: 'greet', text: greet }), h('div', { class: 'row' }, h('h2', { class: 'grow', text: dstr }), submitted ? h('span', { class: 'stamp' + (S.justSubmitted ? ' pop' : '') }, ico('check'), 'Подано') : null),
        h('div', { class: 'prog', 'aria-hidden': 'true' }, prog), h('div', { class: 'row' }, progTxt, h('span', { class: 'grow' }), streak ? h('span', { class: 'streak', title: 'Робочих днів поспіль із поданою доповіддю' }, ico('flame'), 'Серія ' + uaDays(streak)) : null), h('div', { class: 'stripe' }));
      S.justSubmitted = false;
      box.append(hero);
    } else {
      const head = h('div', { class: 'card' }, h('div', { class: 'row end' }, opts.onBack ? h('button', { type: 'button', onclick: opts.onBack }, ico('back'), 'До журналу') : null,
        h('b', { class: 'grow', text: 'Доповідь: ' + (pn[userId] || '') + ', ' + dstr }), statusChip));
      box.append(head);
    }
    if (opts.nav && editable) {
      const mn = addDays(today(), -backDays(U));
      const dt = h('input', { type: 'date', value: day, min: mn, max: today(), 'aria-label': 'Дата доповіді' });
      dt.onchange = () => { if (dt.value >= mn && dt.value <= today()) opts.nav(dt.value); };
      box.append(h('div', { class: 'row sub' }, h('button', { class: 'sm', type: 'button', 'aria-label': 'Попередній день', disabled: day <= mn, onclick: () => opts.nav(addDays(day, -1)) }, ico('back')), dt,
        h('button', { class: 'sm', type: 'button', 'aria-label': 'Наступний день', disabled: day >= today(), onclick: () => opts.nav(addDays(day, 1)) }, ico('fwd')),
        h('span', { class: 'muted', text: 'Здати можна за останні ' + backDays(U) + ' дн.' }), mine && rep ? statusChip : null));
    }
    if (mine && !inWindow) box.append(h('p', { class: 'muted', text: 'Цей день поза вікном редагування — лише перегляд.' }));
    if (!isWork(U.kv, day)) box.append(h('p', { class: 'muted', text: 'Це неробочий день підрозділу.' }));
    if (restored) box.append(h('div', { class: 'row sub' }, chip('Відновлено текст, який не встиг зберегтись', 'amber'), h('button', { class: 'sm', type: 'button', text: 'Скинути', onclick: () => { try { store.removeItem(lk); } catch (e) { /* ignore */ } again(); } })));

    // задачі дня
    const RI = { done: 'check', part: 'half', no: 'x', moved: 'fwd' };
    const tcard = h('div', { class: 'card' }, h('h3', { text: 'Задачі дня (' + plan.length + ')' }));
    if (!plan.length) tcard.append(h('p', { class: 'muted', text: editable ? 'На цей день задач немає. Опишіть зроблене в блоках нижче й подайте доповідь.' : 'На цей день задач немає.' }));
    let persist = () => {};
    plan.forEach((p) => {
      const s = st[p.task_id];
      const item = h('div', { class: 'ti' }, h('div', { class: 'row' }, h('b', { class: 'grow', text: p.title }), p.overdue ? chip('прострочена', 'red') : null, p.early ? chip('на ' + fmt(p.date_from) + ' (достроково)', 'blue') : null, p.priority ? chip(PRI[p.priority], p.priority === 2 ? 'amber' : 'blue') : null, p.repeat !== 'none' ? chip(p.repeat === 'daily' ? 'щодня' : 'щотижня') : null));
      if (p.description) item.append(h('p', { class: 'muted', style: 'margin:.2rem 0', text: p.description }));
      if (!editable) {
        item.append(h('div', { class: 'row' }, s.result ? h('span', { class: 'res ' + s.result }, ico(RI[s.result]), RESN[s.result]) : chip('без результату'), s.note ? h('span', { text: s.note }) : null, s.moved_to ? chip('на ' + fmt(s.moved_to)) : null));
      } else {
        const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Результат: ' + p.title });
        const extra = h('div', { class: 'row sub' });
        const draw = () => {
          seg.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b.dataset.v === s.result); b.setAttribute('aria-pressed', b.dataset.v === s.result ? 'true' : 'false'); });
          extra.textContent = ''; extra.hidden = !s.result || s.result === 'done';
          if (s.result === 'moved') { const d = h('input', { type: 'date', value: s.moved_to || addDays(day, 1), min: addDays(day, 1), 'aria-label': 'Нова дата' }); s.moved_to = d.value; d.onchange = () => { s.moved_to = d.value; persist(); }; extra.append(field('Нова дата', d)); }
          if (s.result && s.result !== 'done') { const n = h('input', { type: 'text', maxlength: 500, value: s.note, placeholder: s.result === 'moved' ? 'Причина перенесення' : 'Чому не виконано', 'aria-label': 'Пояснення' }); n.oninput = () => { s.note = n.value; persist(); }; extra.append(field('Пояснення', n, 'grow')); }
          updProg();
        };
        RES.forEach((r) => { if (r[0] === 'moved' && (p.repeat !== 'none' || p.for_all)) return; seg.append(h('button', { type: 'button', 'data-v': r[0], onclick: () => { s.result = r[0]; draw(); persist(); } }, ico(RI[r[0]]), r[1])); });
        item.append(seg, extra); draw();
      }
      tcard.append(item);
    });
    box.append(tcard); if (!editable) updProg(); else updProg();

    // блоки
    const inputs = {};
    if (cats.length) {
      const bc = h('div', { class: 'card' }, h('h3', { text: 'Доповідь по напрямах' }));
      let any = false;
      cats.forEach((c, ci) => {
        const b = bmap[c.id] || { text: '', links: [] };
        const dot = h('span', { class: 'dot', style: 'background:' + CAT_COL[ci % CAT_COL.length] });
        if (editable) {
          const ta = h('textarea', { rows: 3, maxlength: 20000, 'aria-label': c.title }); ta.value = b.text;
          const ln = h('textarea', { rows: 2, placeholder: 'Посилання: по одному в рядку (https://…)', 'aria-label': 'Посилання: ' + c.title }); ln.value = (b.links || []).join('\n');
          ta.oninput = () => persist(); ln.oninput = () => persist();
          inputs[c.id] = { ta, ln };
          bc.append(h('details', { class: 'blk', open: !!(b.text || (b.links || []).length) }, h('summary', {}, dot, h('b', { class: 'grow', text: c.title }), (b.text || (b.links || []).length) ? chip('заповнено', 'green') : null), field('Текст', ta), field('Посилання', ln)));
        } else if (b.text || (b.links || []).length) {
          any = true;
          bc.append(h('div', { class: 'blk-ro' }, h('div', { class: 'row' }, dot, h('b', { text: c.title })), linkify(b.text), ...(b.links || []).map((u) => h('div', {}, ico('link'), ' ', h('a', { href: u, target: '_blank', rel: 'noopener noreferrer', text: u })))));
        }
      });
      if (!editable && !any) bc.append(h('p', { class: 'muted', text: 'Блоки не заповнено.' }));
      box.append(bc);
    }
    // дії
    if (editable) {
      const collect = () => ({
        blocks: cats.map((c) => ({ category_id: c.id, text: inputs[c.id].ta.value, links: inputs[c.id].ln.value.split('\n').map((x) => x.trim()).filter(Boolean) })),
        results: plan.filter((p) => st[p.task_id].result).map((p) => ({ task_id: p.task_id, result: st[p.task_id].result, note: st[p.task_id].note, moved_to: st[p.task_id].result === 'moved' ? st[p.task_id].moved_to : null }))
      });
      let tm = null;
      persist = () => { clearTimeout(tm); tm = setTimeout(() => { try { store.setItem(lk, JSON.stringify(collect())); } catch (e) { /* ignore */ } }, 400); };
      const go = (submit, btn, okText) => busy(btn, async () => { const c = collect(); await rpc('dv_report_save', { p_unit: U.id, p_day: day, p_blocks: c.blocks, p_results: c.results, p_submit: submit }); try { store.removeItem(lk); } catch (e) { /* ignore */ } toast(okText); if (submit) S.justSubmitted = true; await again(); });
      const submitted = rep && rep.status === 'submitted';
      const b1 = h('button', { type: 'button' }, ico('pen'), 'Зберегти чернетку'); b1.onclick = go(false, b1, 'Чернетку збережено');
      const b2 = h('button', { class: 'pri', type: 'button' }, ico('check'), submitted ? 'Зберегти зміни' : 'Подати доповідь'); b2.onclick = go(true, b2, submitted ? 'Зміни збережено' : 'Доповідь подано');
      box.append(h('div', { class: 'card bar' }, submitted ? null : b1, b2, h('span', { class: 'muted', text: U.kv.require_results === '0' || submitted || !plan.length ? '' : 'Для здачі потрібен результат по кожній задачі дня.' })));
    }
    // коментарі та історія
    if (rep) {
      const cm = h('div', { class: 'card' }); box.append(cm);
      const draw = async () => {
        const [com, hs] = await Promise.all([rpc('dv_report_comments', { p_report: rep.id }), rpc('dv_report_history', { p_report: rep.id })]);
        cm.textContent = '';
        const inp = h('input', { type: 'text', maxlength: 2000, placeholder: 'Коментар…', 'aria-label': 'Коментар до доповіді' });
        const ok = h('button', { class: 'sm', type: 'button' }, ico('chat'), 'Надіслати');
        ok.onclick = busy(ok, async () => { if (!inp.value.trim()) return; await q(sb.from('dv_comments').insert({ unit_id: U.id, report_id: rep.id, author_id: S.me.id, body: inp.value.trim() })); await draw(); });
        cm.append(h('h3', { text: 'Коментарі (' + com.length + ')' }),
          h('ul', { class: 'plain' }, ...com.map((c) => h('li', {}, h('b', { text: c.author_name }), ' ', h('span', { class: 'muted', text: new Date(c.created_at).toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' }) }), h('div', { text: c.body })))),
          h('div', { class: 'row' }, h('span', { class: 'grow' }, inp), ok));
        if (hs.length) cm.append(h('h4', { text: 'Історія змін після здачі' }), h('ul', { class: 'plain' }, ...hs.map((x) => h('li', {}, h('span', { class: 'muted', text: new Date(x.at).toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' }) + ' — ' + x.user_name + ', ' + x.field }), h('div', { text: (x.old_value || '—') + ' → ' + (x.new_value || '—') })))));
      };
      await draw();
    }
  }

  async function tabReport(box, U) {
    S.day = S.day || today();
    const host = h('div'); box.append(host);
    const show = (d) => { S.day = d; return reportView(host, U, S.me.id, d, { nav: show }); };
    await show(S.day > today() ? today() : S.day);
  }

  async function tabJournal(box, U) {
    const boss = isBoss();
    if (S.open) { const host = h('div'); box.append(host); await reportView(host, U, S.open.userId, S.open.day, { onBack: () => { S.open = null; U.reload(); }, nav: boss ? null : (d) => { S.open = { userId: S.me.id, day: d }; U.reload(); } }); return; }
    S.jr = S.jr || { n: 14 };
    const to = today(), from = addDays(to, -(S.jr.n - 1));
    const cols = U.people.filter((p) => p.role === 'member' && (p.active || boss));
    const reps = cols.length ? await q(sb.from('dv_reports').select('id,user_id,day,status,submitted_at').eq('unit_id', U.id).gte('day', from).lte('day', to).limit(2000)) : [];
    const map = {}; reps.forEach((r) => { map[r.user_id + '|' + r.day] = r; });
    const sel = h('select', { 'aria-label': 'Період' }, ...[[7, '7 днів'], [14, '14 днів'], [31, '31 день'], [62, '62 дні']].map((o) => h('option', { value: o[0], selected: S.jr.n === o[0], text: o[1] })));
    sel.onchange = () => { S.jr.n = Number(sel.value); U.reload(); };
    box.append(h('div', { class: 'card' }, h('div', { class: 'row end' }, field('Період', sel),
      h('div', { class: 'legend grow' }, h('span', {}, h('span', { class: 'cell ok' }, ico('check')), 'подано'), h('span', {}, h('span', { class: 'cell late' }, ico('clock')), 'із запізненням'), h('span', {}, h('span', { class: 'cell dr' }, ico('pen')), 'чернетка'), h('span', {}, h('span', { class: 'cell bad' }, ico('x')), 'не подано')))));
    if (!cols.length) { box.append(emptyArt('Ще немає, кому звітувати', isBoss() ? 'Додайте учасників на вкладці «Учасники» — і тут з’явиться журнал здач.' : 'Вас ще не додано як учасника підрозділу.')); return; }
    const tbl = h('table', { class: 'jt' }), thr = h('tr', {}, h('th', { text: 'День' }), ...cols.map((c) => h('th', { text: c.name })));
    tbl.append(h('thead', {}, thr)); const tb = h('tbody');
    for (let d = to; d >= from; d = addDays(d, -1)) {
      const work = isWork(U.kv, d);
      const tr = h('tr', { class: (work ? '' : 'off ') + (d === to ? 'today' : '') }, h('td', { text: fmt(d).slice(0, 5) + ' ' + DOWS[isoDow(d)] }));
      cols.forEach((c) => {
        const r = map[c.user_id + '|' + d];
        const late = r && r.status === 'submitted' && new Date(r.submitted_at).toLocaleDateString('sv') > d;
        const kind = r ? (r.status === 'submitted' ? (late ? 'late' : 'ok') : 'dr') : (work && d < to ? 'bad' : 'na');
        const icn = { ok: 'check', late: 'clock', dr: 'pen', bad: 'x' }[kind];
        const lab = { ok: 'Подано', late: 'Подано із запізненням', dr: 'Чернетка', bad: 'Не подано', na: 'Не потрібно' }[kind];
        const can = r || (work && (boss || c.user_id === S.me.id));
        tr.append(h('td', { class: 'c' }, can ? h('button', { class: 'cell ' + kind, type: 'button', 'aria-label': lab + ', ' + c.name + ', ' + fmt(d), title: lab, onclick: () => { S.open = { userId: c.user_id, day: d }; U.reload(); } }, icn ? ico(icn) : '·') : h('span', { class: 'cell ' + kind, title: lab }, icn ? ico(icn) : '·')));
      });
      tb.append(tr);
    }
    tbl.append(tb); box.append(h('div', { class: 'card scroll' }, tbl));
  }

  async function tabAnalytics(box, U) {
    S.an = S.an || { from: addDays(today(), -13), to: today() };
    const f = h('input', { type: 'date', value: S.an.from, max: today(), 'aria-label': 'Від' }), t = h('input', { type: 'date', value: S.an.to, max: today(), 'aria-label': 'До' });
    const pre = h('select', { 'aria-label': 'Швидкий вибір' }, h('option', { value: '', text: 'Швидкий вибір…' }), h('option', { value: '7', text: 'Останні 7 днів' }), h('option', { value: '14', text: 'Останні 14 днів' }), h('option', { value: '30', text: 'Останні 30 днів' }), h('option', { value: 'm', text: 'Поточний місяць' }));
    pre.onchange = () => { if (!pre.value) return; S.an.to = today(); S.an.from = pre.value === 'm' ? today().slice(0, 8) + '01' : addDays(today(), -(Number(pre.value) - 1)); U.reload(); };
    const go = h('button', { class: 'pri', type: 'button', text: 'Показати' }); go.onclick = () => { if (!f.value || !t.value || f.value > t.value) return toast('⚠ Перевірте період', 4000); if (f.value < addDays(t.value, -92)) return toast('⚠ Період не довший за 93 дні', 4000); S.an = { from: f.value, to: t.value }; U.reload(); };
    box.append(h('div', { class: 'card' }, h('div', { class: 'row end' }, field('Від', f), field('До', t), field('Швидко', pre), go)));
    const rows = await rpc('dv_analytics', { p_unit: U.id, p_from: S.an.from, p_to: S.an.to });
    if (!rows.length) { box.append(emptyArt('Немає кого аналізувати', 'Додайте учасників на вкладці «Учасники».')); return; }
    const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
    const tot = rows.reduce((s, r) => { ['submitted', 'late', 'drafts', 'done', 'part', 'undone', 'moved', 'blocks_filled', 'expected'].forEach((k) => { s[k] = (s[k] || 0) + r[k]; }); return s; }, {});
    // клікабельні показники: список задач за результатом (усі учасники або один)
    const host = h('div'), RL = { done: 'Виконано', no: 'Не виконано', part: 'Частково (раніше)', moved: 'Перенесено', bad: 'Частково або не виконано', 'r:submitted': 'Подані доповіді', 'r:late': 'Доповіді із запізненням', 'r:draft': 'Чернетки' };
    let cur = null;
    const show = async (kind, user, uname) => {
      const key = kind + '|' + (user || '');
      if (cur === key) { cur = null; host.textContent = ''; return; }
      cur = key; host.textContent = '';
      const card = h('div', { class: 'card sub' }, h('p', { class: 'muted', text: 'Завантаження…' })); host.append(card);
      try {
        if (kind.startsWith('r:')) {
          const list = await rpc('dv_analytics_reports', { p_unit: U.id, p_from: S.an.from, p_to: S.an.to, p_kind: kind.slice(2), p_user: user || null });
          const close = h('button', { class: 'sm', type: 'button', text: 'Закрити' }); close.onclick = () => { cur = null; host.textContent = ''; };
          card.textContent = '';
          card.append(h('div', { class: 'row' }, h('h3', { class: 'grow', text: RL[kind] + (uname ? ' · ' + uname : '') + ' — ' + list.length + ' (' + fmt(S.an.from) + ' – ' + fmt(S.an.to) + ')' }), close));
          if (!list.length) card.append(h('p', { class: 'muted', text: 'За цей період таких доповідей немає.' }));
          else card.append(h('ul', { class: 'plain' }, ...list.map((x) => h('li', {},
            h('div', { class: 'row' }, h('b', { class: 'grow', text: 'Доповідь за ' + fmt(x.day) + (uname ? '' : ' · ' + x.user_name) }), x.status === 'draft' ? chip('чернетка', 'amber') : x.late_days ? chip('із запізненням на ' + x.late_days + ' дн.', 'amber') : chip('вчасно', 'green')),
            x.submitted_at ? h('div', { class: 'muted', text: 'Подано ' + new Date(x.submitted_at).toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' }) }) : null))));
          card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          return;
        }
        const list = await rpc('dv_analytics_tasks', { p_unit: U.id, p_from: S.an.from, p_to: S.an.to, p_result: kind, p_user: user || null });
        const close = h('button', { class: 'sm', type: 'button', text: 'Закрити' }); close.onclick = () => { cur = null; host.textContent = ''; };
        card.textContent = '';
        card.append(h('div', { class: 'row' }, h('h3', { class: 'grow', text: RL[kind] + (uname ? ' · ' + uname : '') + ' — ' + list.length + ' (' + fmt(S.an.from) + ' – ' + fmt(S.an.to) + ')' }), close));
        if (!list.length) card.append(h('p', { class: 'muted', text: 'За цей період таких задач немає.' }));
        else card.append(h('ul', { class: 'plain' }, ...list.map((x) => h('li', {},
          h('div', { class: 'row' }, h('b', { class: 'grow', text: x.title }), chip(RESN[x.result] || x.result, x.result === 'done' ? 'green' : x.result === 'moved' ? 'blue' : 'amber')),
          h('div', { class: 'muted', text: fmt(x.day) + (uname ? '' : ' · ' + x.user_name) + (x.moved_to ? ' · перенесено на ' + fmt(x.moved_to) : '') + (x.note ? ' · ' + x.note : '') })))));
        card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } catch (e) { cur = null; host.textContent = ''; toast('⚠ ' + errText(e), 6000); }
    };
    const kb = (num, label, kind) => { const b = h('button', { class: 'k', type: 'button', 'aria-label': label + ': показати задачі' }, h('b', { text: String(num) }), h('span', { text: label })); b.onclick = () => show(kind, null, null); return b; };
    box.append(h('div', { class: 'kpi' },
      (() => { const b = h('button', { class: 'k', type: 'button', 'aria-label': 'Доповідей подано: показати' }, h('b', { text: pct(tot.submitted, tot.expected) + '%' }), h('span', { text: 'доповідей подано (' + tot.submitted + ' з ' + tot.expected + ')' })); b.onclick = () => show('r:submitted', null, null); return b; })(),
      kb(tot.late, 'із запізненням', 'r:late'),
      kb(tot.done, 'задач виконано', 'done'), kb(tot.part + tot.undone, 'частково або не виконано', 'bad'), kb(tot.moved, 'перенесено', 'moved')), host);
    rows.forEach((r) => {
      const res = r.done + r.part + r.undone + r.moved;
      const w = (n) => 'width:' + (res ? (n / res) * 100 : 0) + '%';
      box.append(h('div', { class: 'card mem' },
        h('div', { class: 'head' }, h('span', { class: 'ava', 'aria-hidden': 'true', text: initials(r.name) }), h('b', { class: 'grow', text: r.name + (r.active ? '' : ' (вимкнено)') }), chip(pct(r.submitted, r.expected) + '%', pct(r.submitted, r.expected) >= 80 ? 'green' : pct(r.submitted, r.expected) >= 50 ? 'amber' : 'red')),
        h('div', { class: 'pbar', title: 'Подано ' + r.submitted + ' з ' + r.expected + ' робочих днів' }, h('i', { style: 'width:' + Math.min(100, pct(r.submitted, r.expected)) + '%' })),
        h('div', { class: 'muted', text: 'Подано ' + r.submitted + ' з ' + r.expected + ' робочих днів' }),
        h('div', { class: 'sbar', title: 'Результати задач' }, h('i', { class: 'd', style: w(r.done) }), h('i', { class: 'p', style: w(r.part) }), h('i', { class: 'n', style: w(r.undone) }), h('i', { class: 'm', style: w(r.moved) })),
        h('div', { class: 'stats' }, ...[['done', 'check', r.done, 'done'], ['part', 'half', r.part, 'part'], ['no', 'x', r.undone, 'no'], ['moved', 'fwd', r.moved, 'moved']].map((k) => { const b = h('button', { class: 'res ' + k[0] + ' lnk', type: 'button', 'aria-label': RL[k[3]] + ': ' + k[2] + ' — показати задачі ' + r.name }, ico(k[1]), k[2]); b.disabled = !k[2]; b.onclick = () => show(k[3], r.user_id, r.name); return b; }),
          ...[['r:late', r.late, ' із запізненням', 'amber'], ['r:draft', r.drafts, ' чернеток', '']].map((k) => { if (!k[1]) return null; const b = h('button', { class: 'chip lnk ' + k[3], type: 'button', text: k[1] + k[2], 'aria-label': RL[k[0]] + ': ' + k[1] + ' — показати ' + r.name }); b.onclick = () => show(k[0], r.user_id, r.name); return b; }), chip('блоки: ' + r.blocks_filled))));
    });
    box.append(h('p', { class: 'muted', text: 'Робочі дні — за розкладом підрозділу (без вихідних дат), рахуються до сьогодні. «Із запізненням» — подано пізніше за день доповіді.' }));
  }

  // ----- учасники -----
  async function tabPeople(box, U) {
    const cand = await rpc('dv_candidates', { p_unit: U.id });
    const sel = h('select', { 'aria-label': 'Кого додати' }, h('option', { value: '', text: 'Оберіть людину…' }), ...cand.map((c) => h('option', { value: c.id, text: c.name })));
    const role = h('select', { 'aria-label': 'Роль' }, h('option', { value: 'member', text: 'Учасник (звітує)' }), h('option', { value: 'head', text: 'Керівник' }));
    const add = h('button', { class: 'pri', type: 'button', text: 'Додати' });
    add.onclick = busy(add, async () => {
      if (!sel.value) throw new Error('Оберіть людину');
      await q(sb.from('dv_members').insert({ unit_id: U.id, user_id: sel.value, role: role.value }));
      toast('Додано'); await U.reload();
    });
    const upd = async (m, patch) => { await q(sb.from('dv_members').update(patch).eq('unit_id', U.id).eq('user_id', m.user_id)); toast('Збережено'); await U.reload(); };
    box.append(
      h('div', { class: 'card' }, h('h3', { text: 'Додати до підрозділу' }), h('div', { class: 'row end' }, field('Людина', sel, 'grow'), field('Роль', role), add),
        cand.length ? null : h('p', { class: 'muted', text: 'Усі активні користувачі системи вже в підрозділі.' })),
      h('div', { class: 'card' }, h('h3', { text: 'Склад (' + U.people.length + ')' }),
        h('ul', { class: 'plain' }, ...U.people.map((m) => {
          const rs = h('select', { 'aria-label': 'Роль ' + m.name }, h('option', { value: 'member', selected: m.role === 'member', text: 'Учасник' }), h('option', { value: 'head', selected: m.role === 'head', text: 'Керівник' }));
          rs.onchange = () => upd(m, { role: rs.value }).catch((e) => { toast('⚠ ' + errText(e), 6000); U.reload(); });
          const tg = h('button', { class: 'sm', type: 'button', text: m.active ? 'Вимкнути' : 'Увімкнути' });
          tg.onclick = busy(tg, () => upd(m, { active: !m.active }));
          return h('li', { class: 'row' }, h('span', { class: 'grow', text: m.name }), m.active ? null : chip('вимкнено', 'amber'), rs, tg);
        }))));
  }

  // ----- налаштування і категорії -----
  async function tabSettings(box, U) {
    const kv = U.kv;
    const name = h('input', { type: 'text', maxlength: 120, value: S.unit.name, 'aria-label': 'Назва' });
    const act = h('input', { type: 'checkbox', checked: S.unit.active });
    const tm = (k, d) => h('input', { type: 'time', value: kv[k] || d });
    const rem = tm('remind_time', '16:00'), ovr = tm('overdue_time', '09:00'), sum = tm('summary_time', '18:00');
    const wd = (kv.work_days || '1,2,3,4,5').split(',');
    const wds = [1, 2, 3, 4, 5, 6, 7].map((d) => h('label', { class: 'inl' }, h('input', { type: 'checkbox', value: d, checked: wd.indexOf(String(d)) >= 0 }), ' ' + DOWS[d]));
    const off = h('textarea', { rows: 2, placeholder: 'РРРР-ММ-ДД, через кому або з нового рядка', 'aria-label': 'Вихідні дати' }); off.value = (kv.off_days || '').split(',').filter(Boolean).join(', ');
    const back = h('input', { type: 'number', min: 0, max: 30, value: kv.back_days || '2' });
    const req = h('input', { type: 'checkbox', checked: (kv.require_results || '1') === '1' });
    const en = h('input', { type: 'checkbox', checked: (kv.enabled || '1') === '1' });
    const nf = (k) => h('input', { type: 'checkbox', checked: (kv[k] || '1') === '1' }); const nRem = nf('notify_remind'), nOvr = nf('notify_overdue'), nSum = nf('notify_summary'), nRet = nf('notify_return');
    const calOn = h('input', { type: 'checkbox', checked: (kv.calendar_sync || '1') === '1' });
    const calTime = h('input', { type: 'time', value: kv.calendar_time || '' }); const calMin = h('input', { type: 'number', min: 5, max: 480, step: 5, value: kv.calendar_minutes || '30' });
    const save = h('button', { class: 'pri', type: 'button', text: 'Зберегти налаштування' });
    save.onclick = busy(save, async () => {
      const n = name.value.trim(); if (!n) throw new Error('Вкажіть назву');
      const days = wds.map((l) => l.firstChild).filter((c) => c.checked).map((c) => c.value);
      if (!days.length) throw new Error('Оберіть хоча б один робочий день');
      const offs = off.value.split(/[\s,;]+/).filter(Boolean);
      offs.forEach((d) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('Вихідні дати — у форматі РРРР-ММ-ДД'); });
      const bd = Number(back.value); if (!(bd >= 0 && bd <= 30)) throw new Error('Заднім числом: від 0 до 30 днів');
      if (!rem.value || !ovr.value || !sum.value) throw new Error('Вкажіть час нагадувань');
      await q(sb.from('dv_units').update({ name: n, active: act.checked }).eq('id', U.id));
      const rows = [['remind_time', rem.value], ['overdue_time', ovr.value], ['summary_time', sum.value], ['work_days', days.join(',')], ['off_days', offs.join(',')], ['back_days', String(bd)], ['require_results', req.checked ? '1' : '0'], ['enabled', en.checked ? '1' : '0'], ['notify_remind', nRem.checked ? '1' : '0'], ['notify_overdue', nOvr.checked ? '1' : '0'], ['notify_summary', nSum.checked ? '1' : '0'], ['notify_return', nRet.checked ? '1' : '0'], ['calendar_sync', calOn.checked ? '1' : '0'], ['calendar_time', calTime.value || ''], ['calendar_minutes', String(Math.min(480, Math.max(5, Number(calMin.value) || 30)))]]
        .map((r) => ({ unit_id: U.id, key: r[0], value: r[1] }));
      await q(sb.from('dv_settings').upsert(rows, { onConflict: 'unit_id,key' }));
      const u = S.units.find((x) => x.id === U.id); if (u) { u.name = n; u.active = act.checked; }
      S.unit = u || S.unit; toast('Збережено'); renderMain();
    });
    box.append(
      h('div', { class: 'card' }, h('h3', { text: 'Підрозділ' }), field('Назва', name), h('label', { class: 'inl' }, act, ' Підрозділ активний')),
      h('div', { class: 'card' }, h('h3', { text: 'Розклад' }),
        h('div', { class: 'row' }, field('Нагадування', rem), field('Прострочені задачі', ovr), field('Зведення керівнику', sum)),
        h('div', { class: 'field-block' }, h('span', { class: 'lbl', text: 'Робочі дні' }), h('div', { class: 'row' }, ...wds)),
        field('Вихідні (святкові) дати', off), field('Скільки днів назад можна здати доповідь', back),
        h('label', { class: 'inl' }, req, ' Вимагати результат по кожній задачі дня'), h('br'), h('label', { class: 'inl' }, en, ' Листи й нагадування увімкнені'), h('div', { class: 'lbl', text: 'Які листи надсилати' }),
        h('label', { class: 'inl' }, nRem, ' Нагадування тим, хто не подав'), h('label', { class: 'inl' }, nOvr, ' Прострочене й пропущене (зранку)'), h('label', { class: 'inl' }, nSum, ' Зведення керівнику ввечері'), h('label', { class: 'inl' }, nRet, ' Лист виконавцю, коли керівник повертає задачу в роботу')),
      h('div', { class: 'card' }, h('h3', { text: 'Календар' }), h('p', { class: 'muted', text: 'Разові задачі з виконавцем потрапляють у спільний календар ERP, а виконавець отримує запрошення. Повторювані задачі в календар не йдуть. Перенесена задача переїжджає в календарі сама, виконана зникає.' }),
        h('label', { class: 'inl' }, calOn, ' Показувати задачі в календарі'), h('div', { class: 'row' }, field('Час початку (порожньо — на весь день)', calTime), field('Тривалість, хв (якщо вказано час)', calMin))),
      h('div', { class: 'card' }, save), catsCard(U), endCard(U));
  }
  function catsCard(U) {
    const list = h('ul', { class: 'plain' });
    const maxSort = U.cats.reduce((m, c) => Math.max(m, c.sort), 0);
    const upd = async (c, patch) => { await q(sb.from('dv_categories').update(patch).eq('id', c.id)); toast('Збережено'); await U.reload(); };
    U.cats.forEach((c, i) => {
      const t = h('input', { type: 'text', maxlength: 120, value: c.title, 'aria-label': 'Назва категорії' });
      t.onchange = () => { if (!t.value.trim()) { t.value = c.title; return; } upd(c, { title: t.value.trim() }).catch((e) => toast('⚠ ' + errText(e), 6000)); };
      const blk = h('label', { class: 'inl' }, h('input', { type: 'checkbox', checked: c.is_block }), ' блок доповіді');
      blk.firstChild.onchange = () => upd(c, { is_block: blk.firstChild.checked }).catch((e) => toast('⚠ ' + errText(e), 6000));
      const sw = (o, txt) => { const b = h('button', { class: 'sm', type: 'button', text: txt, disabled: !o }); if (o) b.onclick = busy(b, async () => { await q(sb.from('dv_categories').update({ sort: o.sort }).eq('id', c.id)); await q(sb.from('dv_categories').update({ sort: c.sort }).eq('id', o.id)); await U.reload(); }); return b; };
      const off = h('button', { class: 'sm', type: 'button', text: c.active ? 'В архів' : 'Повернути' }); off.onclick = busy(off, () => upd(c, { active: !c.active }));
      list.append(h('li', { class: 'row' + (c.active ? '' : ' dim') }, t, blk, sw(U.cats[i - 1], '↑'), sw(U.cats[i + 1], '↓'), off));
    });
    const nt = h('input', { type: 'text', maxlength: 120, placeholder: 'Нова категорія', 'aria-label': 'Нова категорія' });
    const nb = h('label', { class: 'inl' }, h('input', { type: 'checkbox', checked: true }), ' блок доповіді');
    const nbtn = h('button', { class: 'pri', type: 'button', text: 'Додати' });
    nbtn.onclick = busy(nbtn, async () => { if (!nt.value.trim()) throw new Error('Вкажіть назву'); await q(sb.from('dv_categories').insert({ unit_id: U.id, title: nt.value.trim(), is_block: nb.firstChild.checked, sort: maxSort + 1 })); toast('Додано'); await U.reload(); });
    return h('div', { class: 'card' }, h('h3', { text: 'Категорії' }), h('p', { class: 'muted', text: '«Блок доповіді» — окреме поле тексту в доповіді дня; без позначки — лише мітка задачі. Видалення немає: категорію можна відправити в архів.' }),
      U.cats.length ? list : h('p', { class: 'muted', text: 'Категорій ще немає.' }), h('div', { class: 'row end' }, nt, nb, nbtn));
  }

  // ----- задачі -----
  async function tabTasks(box, U) {
    const boss = isBoss();
    const tasks = await q(sb.from('dv_tasks').select('*').eq('unit_id', U.id).order('date_from', { ascending: true }).order('id'));
    const pn = {}; U.people.forEach((p) => { pn[p.user_id] = p.name; });
    const cn = {}; U.cats.forEach((c) => { cn[c.id] = c.title; });
    S.tf = S.tf || { status: 'active', who: '' };
    const list = h('div');
    const draw = () => {
      list.textContent = '';
      const rows = tasks.filter((t) => (!boss || t.status === S.tf.status) && (!boss || !S.tf.who || (S.tf.who === '_all' ? !t.assignee_id : t.assignee_id === S.tf.who)) && (boss || t.status !== 'closed'));
      if (!rows.length) list.append(emptyArt('Задач немає', boss ? 'Створіть першу задачу — разову чи повторювану.' : 'Тут з’являться ваші задачі від керівника та власні.'));
      rows.forEach((t) => list.append(taskItem(U, t, pn, cn, boss)));
    };
    const top = h('div', { class: 'card' });
    const newBtn = h('button', { class: 'pri', type: 'button' }, ico('plus'), boss ? 'Нова задача' : 'Моя задача');
    const formHost = h('div');
    newBtn.onclick = () => { formHost.textContent = ''; formHost.append(boss ? taskForm(U, null, () => U.reload()) : ownForm(U)); };
    if (boss) {
      const st = h('select', { 'aria-label': 'Статус' }, ...[['active', 'Активні'], ['paused', 'На паузі'], ['closed', 'Закриті']].map((s) => h('option', { value: s[0], selected: S.tf.status === s[0], text: s[1] })));
      const who = h('select', { 'aria-label': 'Виконавець' }, h('option', { value: '', text: 'Усі виконавці' }), h('option', { value: '_all', text: 'Задачі для всіх' }), ...U.people.map((p) => h('option', { value: p.user_id, selected: S.tf.who === p.user_id, text: p.name })));
      st.onchange = () => { S.tf.status = st.value; draw(); }; who.onchange = () => { S.tf.who = who.value; draw(); };
      top.append(h('div', { class: 'row end' }, field('Статус', st), field('Виконавець', who), h('span', { class: 'grow' }), newBtn));
    } else top.append(h('div', { class: 'row end' }, h('p', { class: 'muted grow', text: 'Тут ваші задачі від керівника та власні.' }), newBtn));
    S.tview = S.tview || 'list';
    const vw = h('div', { class: 'seg vw', role: 'group', 'aria-label': 'Вигляд' });
    [['list', 'Список'], ['board', 'Дошка']].forEach((v) => { const b = h('button', { type: 'button', text: v[1], 'aria-pressed': S.tview === v[0] ? 'true' : 'false' }); b.classList.toggle('on', S.tview === v[0]); b.onclick = () => { S.tview = v[0]; U.reload().catch((e) => toast('⚠ ' + errText(e), 6000)); }; vw.append(b); });
    top.prepend(vw);
    if (S.tview === 'board') { box.append(top, formHost); await drawBoard(box, U, tasks, pn, boss); return; }
    box.append(top, formHost, list); draw();
  }

  // Канбан-дошка: колонки виводяться з плану дня й результатів доповіді (нових даних у базі немає).
  // Одна й та сама дошка працює для одного підрозділу і для «Усіх підрозділів» (groups — по підрозділу).
  async function drawBoard(box, U, tasks, pn, boss) {
    const cn = {}; U.cats.forEach((c) => { cn[c.id] = c.title; });
    await drawBoardMulti(box, [{ U, tasks, pn, cn, boss, name: S.unit && S.unit.name }], { multi: false, reload: () => U.reload() });
  }
  async function drawBoardMulti(box, groups, opt) {
    const day = today(), multi = !!opt.multi, reload = opt.reload;
    const items = [];
    const perGroup = await Promise.all(groups.map(async (g) => {
      g.members = g.boss ? g.U.people.filter((p) => p.active && p.role === 'member') : [{ user_id: S.me.id, name: g.pn[S.me.id] || 'Я' }];
      const lists = await Promise.all(g.members.map((m) => rpc('dv_plan', { p_unit: g.U.id, p_user: m.user_id, p_day: day }).then((r) => (r || []).map((x) => Object.assign({ who: m.user_id, g }, x)))));
      return [].concat(...lists);
    }));
    perGroup.forEach((l) => items.push(...l));
    const inPlan = new Set(items.map((x) => x.task_id));
    if (S.tfuture === undefined) S.tfuture = true;
    const whoMap = {}; groups.forEach((g) => { if (g.boss) g.members.forEach((m) => { whoMap[m.user_id] = m.name; }); });
    const whoIds = Object.keys(whoMap);
    const filt = h('select', { 'aria-label': 'Виконавець' }, h('option', { value: '', text: 'Усі виконавці' }), ...whoIds.map((id) => h('option', { value: id, selected: S.bwho === id, text: whoMap[id] })));
    const fut = h('input', { type: 'checkbox', checked: S.tfuture });
    const anyBoss = groups.some((g) => g.boss), anyMine = groups.some((g) => !g.boss);
    const bar = h('div', { class: 'card row end' }, anyBoss ? field('Виконавець', filt) : null, h('label', { class: 'inl' }, fut, ' Показувати майбутні задачі'), h('span', { class: 'grow' }),
      h('span', { class: 'muted', text: anyMine ? 'Перетягніть картку або оберіть «Перемістити в…». Клік по картці відкриває її.' : 'Результати ставлять виконавці; керівник бачить стан і може передати задачу в її картці.' }));
    const host = h('div'), board = h('div', { class: 'board' }), byId = {};
    const COLS = [['work', 'В роботі', 'blue'], ['done', 'Виконано', 'ok'], ['no', 'Не виконано', 'bad'], ['moved', 'Перенесено', 'sa']];
    const colOf = (x) => (!x.result ? 'work' : x.result === 'part' ? 'no' : x.result);
    const fail = (e) => toast('⚠ ' + errText(e), 6000);
    const place = (x, target) => {
      host.textContent = '';
      if (target === colOf(x) || x.g.boss) return;
      if (target === 'work') { if (!x.result) return; rpc('dv_task_reopen', { p_task: x.task_id, p_user: x.who, p_day: day, p_comment: '' }).then(() => { toast('Повернуто в роботу'); return reload(); }).catch(fail); return; }
      if (x.future && target === 'no') { toast('Майбутню задачу можна лише виконати достроково або перенести'); return; }
      if (target === 'moved' && x.for_all) { toast('Задачу «для всіх» не переносять: оберіть «Не виконано» з поясненням'); return; }
      if (target === 'done') { rpc('dv_task_result', { p_task: x.task_id, p_result: 'done', p_note: '' }).then(() => { toast('Виконано'); return reload(); }).catch(fail); return; }
      if (target === 'moved' && x.repeat && x.repeat !== 'none') { toast('Повторювану задачу не переносять: оберіть «Не виконано» з поясненням'); return; }
      const note = h('input', { type: 'text', maxlength: 500, placeholder: target === 'moved' ? 'Причина перенесення' : 'Чому не виконано', 'aria-label': 'Пояснення' });
      const d = target === 'moved' ? h('input', { type: 'date', value: addDays(day, 1), min: addDays(day, 1), 'aria-label': 'Нова дата' }) : null;
      const ok = h('button', { class: 'pri sm', type: 'button', text: 'Зберегти' }), no = h('button', { class: 'sm', type: 'button', text: 'Скасувати' });
      no.onclick = () => { host.textContent = ''; };
      ok.onclick = busy(ok, async () => {
        if (target === 'moved') await rpc('dv_task_move', { p_task: x.task_id, p_date: d.value, p_reason: note.value });
        else await rpc('dv_task_result', { p_task: x.task_id, p_result: 'no', p_note: note.value });
        toast('Записано в доповідь за сьогодні'); await reload();
      });
      host.append(h('div', { class: 'card sub' }, h('b', { text: (target === 'moved' ? 'Перенести: ' : 'Не виконано: ') + x.title }), h('div', { class: 'row end' }, d ? field('Нова дата', d) : null, field('Пояснення', note, 'grow'), ok, no)));
      note.focus();
    };
    const openCard = (x) => {
      const t = x.g.tasks.find((y) => y.id === x.task_id); if (!t) return;
      host.textContent = '';
      const det = taskItem(x.g.U, t, x.g.pn, x.g.cn, x.g.boss); det.open = true;
      const close = h('button', { class: 'sm', type: 'button', text: 'Закрити картку' }); close.onclick = () => { host.textContent = ''; };
      host.append(h('div', { class: 'card sub' }, h('div', { class: 'row' }, h('b', { class: 'grow', text: 'Картка задачі' + (multi ? ' · ' + x.g.name : '') }), close), det));
      host.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    const card = (x) => {
      const canMove = !x.g.boss;
      const c = h('div', { class: 'bcard' + (x.future ? ' fut' : ''), draggable: canMove ? 'true' : 'false' },
        h('b', { text: x.title }),
        h('div', { class: 'row' }, multi ? h('span', { class: 'chip unit', style: hueStyle(x.g.name), text: x.g.name }) : null, x.overdue ? chip('прострочена', 'red') : null, x.future ? chip('на ' + fmt(x.date_from)) : null, priChip(x.priority),
          x.repeat && x.repeat !== 'none' ? repChip(x.repeat, x.repeat === 'daily' ? 'щодня' : 'щотижня') : null, x.g.boss ? chip('👤 ' + (x.g.pn[x.who] || '—'), 'vio') : null, x.moved_to ? chip('на ' + fmt(x.moved_to)) : null, x.result === 'part' ? chip('частково (раніше)', 'amber') : null),
        x.note ? h('p', { class: 'muted', style: 'margin:.2rem 0 0', text: x.note }) : null);
      c.tabIndex = 0; c.setAttribute('role', 'button'); c.setAttribute('aria-label', 'Відкрити задачу: ' + x.title);
      c.addEventListener('click', (e) => { if (e.target.closest('select,option,input,button')) return; openCard(x); });
      c.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === c) { e.preventDefault(); openCard(x); } });
      if (canMove) {
        c.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', String(x.task_id) + '|' + x.who); e.dataTransfer.effectAllowed = 'move'; c.classList.add('drag'); });
        c.addEventListener('dragend', () => c.classList.remove('drag'));
        const mv = h('select', { 'aria-label': 'Перемістити в…' }, h('option', { value: '', text: 'Перемістити в…' }), ...COLS.filter((k) => k[0] !== colOf(x) && (k[0] !== 'work' || x.result) && !(x.future && k[0] === 'no') && !(k[0] === 'moved' && (x.for_all || (x.repeat && x.repeat !== 'none')))).map((k) => h('option', { value: k[0], text: k[1] })));
        mv.onchange = () => { const v = mv.value; mv.value = ''; if (v) place(x, v); };
        c.append(mv);
      }
      return c;
    };
    const draw = () => {
      board.textContent = '';
      Object.keys(byId).forEach((k) => delete byId[k]);
      const rows = items.filter((x) => !S.bwho || x.who === S.bwho);
      let futs = [];
      if (S.tfuture) groups.forEach((g) => {
        g.tasks.filter((t) => t.status === 'active' && t.repeat === 'none' && t.date_from > day && !inPlan.has(t.id) && (!S.bwho || t.assignee_id === S.bwho) && (g.boss || t.assignee_id === S.me.id || (!t.assignee_id && t.kind === 'standing')))
          .forEach((t) => futs.push({ task_id: t.id, title: t.title, priority: t.priority, repeat: t.repeat, date_from: t.date_from, future: true, who: t.assignee_id, for_all: !t.assignee_id, result: null, g }));
      });
      rows.concat(futs).forEach((x) => { byId[x.task_id] = x; });
      COLS.forEach((k) => {
        const list = rows.filter((x) => colOf(x) === k[0]).concat(k[0] === 'work' ? futs : []);
        const col = h('section', { class: 'bcol ' + k[2], 'aria-label': k[1] }, h('h3', {}, k[1], ' ', h('span', { class: 'cnt', text: String(list.length) })));
        if (!list.length) col.append(h('p', { class: 'muted', text: 'Порожньо' }));
        list.forEach((x) => col.append(card(x)));
        if (anyMine) {
          col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('over'); });
          col.addEventListener('dragleave', () => col.classList.remove('over'));
          col.addEventListener('drop', (e) => { e.preventDefault(); col.classList.remove('over'); const id = Number((e.dataTransfer.getData('text/plain') || '').split('|')[0]); const x = byId[id]; if (x) place(x, k[0]); });
        }
        board.append(col);
      });
    };
    filt.onchange = () => { S.bwho = filt.value; draw(); }; fut.onchange = () => { S.tfuture = fut.checked; draw(); };
    box.append(bar, host, board); draw();
  }

  // «Усі підрозділи»: одна сторінка замість перебору підрозділів — доповіді за сьогодні, дошка або список задач з усіх підрозділів
  async function renderAll(body) {
    const units = S.units.filter((u) => u.active && !u.archived);
    const groups = await Promise.all(units.map(async (u) => {
      const [cats, sets, people, tasks] = await Promise.all([
        q(sb.from('dv_categories').select('id,title,is_block,active,sort').eq('unit_id', u.id).order('sort').order('id')),
        q(sb.from('dv_settings').select('key,value').eq('unit_id', u.id)),
        rpc('dv_unit_people', { p_unit: u.id }),
        q(sb.from('dv_tasks').select('*').eq('unit_id', u.id).order('date_from', { ascending: true }).order('id'))]);
      const kv = {}; sets.forEach((r) => { kv[r.key] = r.value; });
      const pn = {}; people.forEach((p) => { pn[p.user_id] = p.name; });
      const cn = {}; cats.forEach((c) => { cn[c.id] = c.title; });
      const boss = u.role === 'admin' || u.role === 'head';
      return { U: { id: u.id, cats, kv, people, role: u.role, name: u.name, reload: () => renderAll(body) }, tasks, pn, cn, boss, name: u.name, unit: u };
    }));
    body.textContent = '';
    const goUnit = (u, tab) => { S.all = false; S.unit = u; S.tab = tab; S.open = null; renderMain(); };
    const mine = groups.filter((g) => !g.boss);
    if (mine.length) {
      const reps = await q(sb.from('dv_reports').select('unit_id,status').eq('user_id', S.me.id).eq('day', today()));
      body.append(h('div', { class: 'card' }, h('h3', { text: 'Доповіді за сьогодні' }),
        h('div', { class: 'row' }, ...mine.map((g) => {
          const r = reps.find((x) => x.unit_id === g.U.id), st = r ? (r.status === 'submitted' ? 'подано' : 'чернетка') : 'не подано';
          const b = h('button', { class: 'sm rep ' + (r ? (r.status === 'submitted' ? 'ok' : 'dr') : 'no'), type: 'button', text: g.name + ': ' + st, title: 'Відкрити доповідь підрозділу' });
          b.onclick = () => goUnit(g.unit, 'report'); return b;
        }))));
    }
    S.aview = S.aview || 'dash';
    const vw = h('div', { class: 'seg vw', role: 'group', 'aria-label': 'Вигляд' });
    [['dash', 'Дашборд'], ['list', 'Список'], ['board', 'Дошка']].forEach((v) => { const b = h('button', { type: 'button', text: v[1], 'aria-pressed': S.aview === v[0] ? 'true' : 'false' }); b.classList.toggle('on', S.aview === v[0]); b.onclick = () => { S.aview = v[0]; renderAll(body).catch((e) => toast('⚠ ' + errText(e), 6000)); }; vw.append(b); });
    const us = h('select', { 'aria-label': 'Підрозділ' }, h('option', { value: '', text: 'Усі підрозділи' }), ...groups.map((g) => h('option', { value: g.U.id, selected: String(S.bunit) === String(g.U.id), text: g.name })));
    us.onchange = () => { S.bunit = us.value; renderAll(body).catch((e) => toast('⚠ ' + errText(e), 6000)); };
    body.append(h('div', { class: 'card' }, vw, h('div', { class: 'row end' }, field('Підрозділ', us), h('span', { class: 'grow' }), h('span', { class: 'muted', text: 'Задачі з усіх ваших підрозділів на одній сторінці.' }))));
    if (S.aview === 'dash') { await drawDash(body, groups, goUnit); return; }
    const gs = groups.filter((g) => !S.bunit || String(g.U.id) === String(S.bunit));
    if (!gs.length) { body.append(emptyArt('Підрозділів немає', 'Вас ще не додано до жодного активного підрозділу.')); return; }
    if (S.aview === 'board') { await drawBoardMulti(body, gs, { multi: true, reload: () => renderAll(body) }); return; }
    gs.forEach((g) => {
      const rows = g.tasks.filter((t) => t.status === 'active');
      const head = clickable(h('div', { class: 'row' }, h('h3', { class: 'grow', text: g.name }), chip(plural(rows.length, 'задача', 'задачі', 'задач'), 'cnt'), chip(ROLE[g.unit.role] || g.unit.role, 'blue'), h('span', { class: 'go', 'aria-hidden': 'true', text: '›' })), () => goUnit(g.unit, g.boss ? 'tasks' : 'report'), 'Відкрити підрозділ ' + g.name);
      const sec = h('div', { class: 'card ucard', style: hueStyle(g.name) }, head);
      if (!rows.length) sec.append(h('p', { class: 'muted', text: 'Активних задач немає.' }));
      rows.forEach((t) => sec.append(taskItem(g.U, t, g.pn, g.cn, g.boss)));
      body.append(sec);
    });
  }

  function taskForm(U, t, done) {
    const title = h('input', { type: 'text', maxlength: 200, value: t ? t.title : '', 'aria-label': 'Назва задачі' });
    const desc = h('textarea', { rows: 3, maxlength: 1000, 'aria-label': 'Опис' }); desc.value = t ? t.description : '';
    const cat = h('select', {}, h('option', { value: '', text: '— без категорії —' }), ...U.cats.filter((c) => c.active || (t && t.category_id === c.id)).map((c) => h('option', { value: c.id, selected: t && t.category_id === c.id, text: c.title })));
    const pri = h('select', {}, ...PRI.map((p, i) => h('option', { value: i, selected: t && t.priority === i, text: p })));
    const who = h('select', {}, h('option', { value: '', text: 'Усім учасникам' }), ...U.people.filter((p) => p.active && p.role === 'member' || (t && t.assignee_id === p.user_id)).map((p) => h('option', { value: p.user_id, selected: t && t.assignee_id === p.user_id, text: p.name })));
    const rep = h('select', {}, ...[['none', 'Разово'], ['daily', 'Щодня (у робочі дні)'], ['weekly', 'Щотижня']].map((r) => h('option', { value: r[0], selected: t && t.repeat === r[0], text: r[1] })));
    const dow = h('select', {}, ...[1, 2, 3, 4, 5, 6, 7].map((d) => h('option', { value: d, selected: t && t.repeat_dow === d, text: DOW[d] })));
    const from = h('input', { type: 'date', value: t ? t.date_from : today() });
    const to = h('input', { type: 'date', value: t && t.date_to ? t.date_to : '' });
    const dowF = field('День тижня', dow);
    const fromF = field('Дата', from), toF = field('Діє до (необов’язково)', to);
    const sync2 = () => { dowF.hidden = rep.value !== 'weekly'; fromF.firstChild.textContent = rep.value === 'none' ? 'Дата' : 'Діє з'; toF.hidden = rep.value === 'none'; };
    rep.onchange = sync2; sync2();
    const ok = h('button', { class: 'pri', type: 'button', text: t ? 'Зберегти' : 'Створити' });
    const card = h('div', { class: 'card' }, h('h3', { text: t ? 'Редагувати задачу' : 'Нова задача' }), field('Назва', title), field('Опис (до 1000 символів)', desc),
      h('div', { class: 'row' }, field('Категорія', cat), field('Пріоритет', pri), field('Виконавець', who)),
      h('div', { class: 'row' }, field('Повтор', rep), dowF, fromF, toF),
      h('div', { class: 'row' }, h('button', { type: 'button', text: 'Скасувати', onclick: () => card.remove() }), ok));
    ok.onclick = busy(ok, async () => {
      if (!title.value.trim()) throw new Error('Вкажіть назву задачі');
      if (!from.value) throw new Error('Вкажіть дату');
      const row = { title: title.value.trim(), description: desc.value.trim(), category_id: cat.value ? Number(cat.value) : null, priority: Number(pri.value), assignee_id: who.value || null,
        repeat: rep.value, repeat_dow: rep.value === 'weekly' ? Number(dow.value) : null, date_from: from.value, date_to: rep.value !== 'none' && to.value ? to.value : null };
      if (t) await q(sb.from('dv_tasks').update(row).eq('id', t.id));
      else await q(sb.from('dv_tasks').insert(Object.assign(row, { unit_id: U.id, kind: 'standing', created_by: S.me.id })));
      toast(t ? 'Збережено' : 'Задачу створено'); await done();
    });
    return card;
  }
  function ownForm(U) {
    const title = h('input', { type: 'text', maxlength: 200, 'aria-label': 'Назва задачі' });
    const desc = h('textarea', { rows: 3, maxlength: 1000, 'aria-label': 'Опис' });
    const date = h('input', { type: 'date', value: today() });
    const ok = h('button', { class: 'pri', type: 'button', text: 'Додати' });
    const card = h('div', { class: 'card' }, h('h3', { text: 'Моя задача' }), field('Назва', title), field('Опис (необов’язково)', desc), field('Дата', date),
      h('div', { class: 'row' }, h('button', { type: 'button', text: 'Скасувати', onclick: () => card.remove() }), ok));
    ok.onclick = busy(ok, async () => {
      if (!title.value.trim()) throw new Error('Вкажіть назву задачі');
      await rpc('dv_task_add_own', { p_unit: U.id, p_title: title.value, p_description: desc.value.trim(), p_date: date.value || today() });
      toast('Додано'); await U.reload();
    });
    return card;
  }

  function taskItem(U, t, pn, cn, boss) {
    const rep = t.repeat === 'none' ? 'разово' : t.repeat === 'daily' ? 'щодня' : 'щотижня (' + DOWS[t.repeat_dow] + ')';
    const sumry = h('summary', { class: 'row' }, h('b', { class: 'grow', text: t.title }),
      priChip(t.priority), repChip(t.repeat, rep), dateChip(t.date_from, t.date_to, t.repeat),
      boss ? chip((t.assignee_id ? '👤 ' + (pn[t.assignee_id] || '—') : '👥 усі'), 'vio') : (t.kind === 'own' ? chip('моя', 'vio') : null), t.status !== 'active' ? chip(t.status === 'paused' ? 'пауза' : 'закрита', 'amber') : null);
    const det = h('details', { class: 'card task' }, sumry);
    const inner = h('div', { class: 'task-in' });
    det.append(inner);
    let loaded = false;
    det.addEventListener('toggle', async () => {
      if (!det.open || loaded) return; loaded = true;
      inner.textContent = '';
      inner.append(h('p', { class: 'muted', text: [t.category_id ? 'Категорія: ' + (cn[t.category_id] || '—') : '', t.description].filter(Boolean).join(' · ') || 'Без опису.' }));
      const acts = h('div', { class: 'row' }), host = h('div'), cm = h('div'), resBox = h('div'); let quick = false;
      const reload = () => U.reload();
      if (!boss && t.status === 'active' && U.role === 'member') {
        try { quick = await drawQuickResult(resBox, U, t, reload); } catch (e) { /* плану на сьогодні немає — блок не показуємо */ }
      }
      const mine = t.assignee_id === S.me.id;
      if (boss) {
        acts.append(h('button', { class: 'sm', type: 'button', text: 'Редагувати', onclick: () => { host.textContent = ''; host.append(taskForm(U, t, reload)); } }));
        if (t.status === 'active') acts.append(stBtn(t, 'paused', 'Пауза', reload), stBtn(t, 'closed', 'Закрити', reload));
        else acts.append(stBtn(t, 'active', 'Відновити', reload));
        acts.append(h('button', { class: 'sm', type: 'button', text: 'Передати…', onclick: () => { host.textContent = ''; host.append(reassignForm(U, t, reload)); } }));
      }
      if (t.status === 'active' && t.repeat === 'none' && (boss || mine) && !quick) acts.append(h('button', { class: 'sm', type: 'button', text: 'Перенести…', onclick: () => { host.textContent = ''; host.append(moveForm(t, reload)); } }));
      const rsBox = h('div');
      try { await drawResults(rsBox, U, t, reload, boss); } catch (e) { /* результатів немає або недоступні */ }
      inner.append(resBox, rsBox, acts, host, cm);
      await drawComments(cm, t);
    });
    return det;
  }
  async function drawQuickResult(box, U, t, reload) {
    const plan = await rpc('dv_plan', { p_unit: U.id, p_user: S.me.id, p_day: today() });
    const row = (plan || []).find((x) => x.task_id === t.id);
    if (!row) {
      // задача не з плану сьогодні: майбутню разову можна виконати достроково (або перенести кнопкою нижче)
      if (t.repeat === 'none' && t.date_from > today() && (t.assignee_id === S.me.id || (!t.assignee_id && t.kind === 'standing'))) {
        const b = h('button', { class: 'sm', type: 'button', text: 'Виконано' });
        b.onclick = busy(b, async () => { await rpc('dv_task_result', { p_task: t.id, p_result: 'done', p_note: '' }); toast('Виконано — записано в доповідь за сьогодні'); await reload(); });
        box.append(h('div', { class: 'sub' }, h('div', { class: 'lbl', text: 'Задача стоїть на ' + fmt(t.date_from) + ' — можна виконати вже зараз (достроково)' }), b));
      }
      return false;
    }
    const RIQ = { done: 'check', part: 'half', no: 'x', moved: 'fwd' };
    const s = { result: row.result || '', note: row.note || '', moved_to: row.moved_to || '' };
    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Результат: ' + t.title }), extra = h('div', { class: 'row sub' });
    const save = h('button', { class: 'pri sm', type: 'button', text: 'Зберегти результат' });
    const draw = () => {
      seg.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b.dataset.v === s.result); b.setAttribute('aria-pressed', b.dataset.v === s.result ? 'true' : 'false'); });
      extra.textContent = ''; extra.hidden = !s.result || s.result === 'done'; save.hidden = !s.result;
      if (s.result === 'moved') { const d = h('input', { type: 'date', value: s.moved_to || addDays(today(), 1), min: addDays(today(), 1), 'aria-label': 'Нова дата' }); s.moved_to = d.value; d.onchange = () => { s.moved_to = d.value; }; extra.append(field('Нова дата', d)); }
      if (s.result && s.result !== 'done') { const n = h('input', { type: 'text', maxlength: 500, value: s.note, placeholder: s.result === 'moved' ? 'Причина перенесення' : 'Чому не виконано', 'aria-label': 'Пояснення' }); n.oninput = () => { s.note = n.value; }; extra.append(field('Пояснення', n, 'grow')); }
    };
    RES.forEach((r) => { if (r[0] === 'moved' && (row.repeat !== 'none' || row.for_all)) return; seg.append(h('button', { type: 'button', 'data-v': r[0], onclick: () => { s.result = r[0]; draw(); } }, ico(RIQ[r[0]]), r[1])); });
    save.onclick = busy(save, async () => {
      if (s.result === 'moved') await rpc('dv_task_move', { p_task: t.id, p_date: s.moved_to, p_reason: s.note });
      else await rpc('dv_task_result', { p_task: t.id, p_result: s.result, p_note: s.note });
      toast('Записано в доповідь за сьогодні'); await reload();
    });
    box.textContent = '';
    box.append(h('div', { class: 'sub' }, h('div', { class: 'lbl', text: 'Результат за сьогодні' + (row.result ? ': ' + RESN[row.result] + (row.result === 'moved' && row.moved_to ? ' → ' + fmt(row.moved_to) : '') : '') }), seg, extra, save,
      h('p', { class: 'muted', text: 'Це чернетка доповіді дня — ті самі результати, що у вкладці «Доповідь». Результат можна змінити до кінця дня; якщо скасувати перенесення, задача повернеться на попередню дату.' })));
    draw();
    return true;
  }
  // Результати задачі по днях і повернення в роботу (виконавець — свої, керівник — будь-чиї, з обов'язковим коментарем)
  async function drawResults(box, U, t, reload, boss) {
    const rows = ((await rpc('dv_task_results', { p_task: t.id })) || []).filter((r) => r.result);
    if (!rows.length) return;
    const back = Number((U.kv && U.kv.back_days) || 2);
    const minDay = addDays(today(), -back);
    const cm = h('input', { type: 'text', maxlength: 500, placeholder: boss ? 'Коментар для виконавця (обовʼязково): що саме не доділано' : 'Коментар (необовʼязково)', 'aria-label': 'Коментар до повернення' });
    const list = h('ul', { class: 'plain' });
    rows.forEach((r) => {
      const can = boss || r.day >= minDay;
      const b = h('button', { class: 'sm', type: 'button', text: 'Повернути в роботу' }); b.disabled = !can; if (!can) b.title = 'Минуло забагато днів';
      b.onclick = busy(b, async () => { await rpc('dv_task_reopen', { p_task: t.id, p_user: r.user_id, p_day: r.day, p_comment: cm.value }); toast('Повернуто в роботу'); await reload(); });
      list.append(h('li', { class: 'row' }, h('span', { class: 'grow', text: fmt(r.day) + (boss ? ' · ' + r.name : '') + ': ' + (RESN[r.result] || r.result) + (r.moved_to ? ' → ' + fmt(r.moved_to) : '') + (r.note ? ' — ' + r.note : '') }), b));
    });
    box.append(h('div', { class: 'sub' }, h('div', { class: 'lbl', text: 'Результати та повернення в роботу' }), list, field('Коментар', cm)));
  }
  const stBtn = (t, st, txt, reload) => { const b = h('button', { class: 'sm', type: 'button', text: txt }); b.onclick = busy(b, async () => { await q(sb.from('dv_tasks').update({ status: st }).eq('id', t.id)); toast('Готово'); await reload(); }); return b; };
  function moveForm(t, reload) {
    const d = h('input', { type: 'date', value: t.date_from, 'aria-label': 'Нова дата' }), r = h('input', { type: 'text', maxlength: 300, placeholder: 'Причина (обовʼязково)', 'aria-label': 'Причина' });
    const ok = h('button', { class: 'pri sm', type: 'button', text: 'Перенести' });
    ok.onclick = busy(ok, async () => { await rpc('dv_task_move', { p_task: t.id, p_date: d.value, p_reason: r.value }); toast('Перенесено'); await reload(); });
    return h('div', { class: 'row end sub' }, field('Нова дата', d), field('Причина', r, 'grow'), ok);
  }
  function reassignForm(U, t, reload) {
    const who = h('select', { 'aria-label': 'Кому' }, h('option', { value: '', text: 'Усім учасникам' }), ...U.people.filter((p) => p.active && p.role === 'member').map((p) => h('option', { value: p.user_id, selected: p.user_id === t.assignee_id, text: p.name })));
    const r = h('input', { type: 'text', maxlength: 300, placeholder: 'Причина (обовʼязково)', 'aria-label': 'Причина' });
    const ok = h('button', { class: 'pri sm', type: 'button', text: 'Передати' });
    ok.onclick = busy(ok, async () => { await rpc('dv_task_reassign', { p_task: t.id, p_assignee: who.value || null, p_reason: r.value }); toast('Передано'); await reload(); });
    return h('div', { class: 'row end sub' }, field('Кому', who), field('Причина', r, 'grow'), ok);
  }
  async function drawComments(cm, t) {
    cm.textContent = '';
    const rows = await rpc('dv_task_comments', { p_task: t.id });
    const inp = h('input', { type: 'text', maxlength: 2000, placeholder: 'Коментар…', 'aria-label': 'Коментар' });
    const ok = h('button', { class: 'sm', type: 'button', text: 'Надіслати' });
    ok.onclick = busy(ok, async () => { if (!inp.value.trim()) return; await q(sb.from('dv_comments').insert({ unit_id: t.unit_id, task_id: t.id, author_id: S.me.id, body: inp.value.trim() })); await drawComments(cm, t); });
    cm.append(h('h4', { text: 'Коментарі і історія (' + rows.length + ')' }),
      h('ul', { class: 'plain' }, ...rows.map((c) => h('li', {}, h('b', { text: c.author_name }), ' ', h('span', { class: 'muted', text: new Date(c.created_at).toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' }) }), h('div', { text: c.body })))),
      h('div', { class: 'row' }, h('span', { class: 'grow' }, inp), ok));
  }

  // Робить елемент клікабельним цілком (миша, Enter/Пробіл); кліки по вкладених кнопках і полях не перехоплює.
  function clickable(el, fn, label) {
    el.classList.add('clk'); el.tabIndex = 0; el.setAttribute('role', 'button'); el.setAttribute('aria-label', label);
    el.addEventListener('click', (e) => { if (e.target.closest('button,select,input,a,textarea')) return; fn(); });
    el.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === el) { e.preventDefault(); fn(); } });
    return el;
  }

  // ---------- загальний дашборд по підрозділах ----------
  async function drawDash(body, groups, goUnit) {
    const rows = await rpc('dv_dashboard');
    const live = rows.filter((r) => r.r_active && !r.r_archived);
    const byId = {}; groups.forEach((g) => { byId[g.U.id] = g; });
    const boss = (r) => r.r_role === 'admin' || r.r_role === 'head';
    const sum = (f) => live.filter(boss).reduce((a, r) => a + (f(r) || 0), 0);
    const mine = live.filter((r) => !boss(r));
    const expected = sum((r) => (r.r_workday ? r.r_members : 0)), submitted = sum((r) => (r.r_workday ? r.r_submitted : 0));
    const tiles = [], panel = h('div');
    let cur = null, cache = null;
    const KL = { sub: 'Доповіді сьогодні', over: 'Прострочені задачі', open: 'В роботі на сьогодні', done: 'Виконано сьогодні', mover: 'Мої прострочені', mopen: 'Мої задачі на сьогодні' };
    const loadItems = async () => {
      if (cache) return cache;
      cache = [];
      await Promise.all(groups.map(async (g) => {
        const members = g.boss ? g.U.people.filter((q) => q.active && q.role === 'member') : [{ user_id: S.me.id, name: g.pn[S.me.id] || 'Я' }];
        const lists = await Promise.all(members.map((m) => rpc('dv_plan', { p_unit: g.U.id, p_user: m.user_id, p_day: today() }).then((r) => (r || []).map((x) => Object.assign({ g, who: m.name }, x)))));
        lists.forEach((l) => cache.push(...l));
      }));
      return cache;
    };
    const show = async (key) => {
      if (cur === key) { cur = null; panel.textContent = ''; tiles.forEach((t) => t.classList.remove('on')); return; }
      cur = key; tiles.forEach((t) => t.classList.toggle('on', t.dataset.k === key));
      const card = h('div', { class: 'card sub' }), close = h('button', { class: 'sm', type: 'button', text: 'Закрити' });
      close.onclick = () => { cur = null; panel.textContent = ''; tiles.forEach((t) => t.classList.remove('on')); };
      panel.textContent = ''; panel.append(card);
      if (key === 'sub') {
        const rs = live.filter(boss).filter((r) => r.r_workday).sort((x, y) => (y.r_members - y.r_submitted) - (x.r_members - x.r_submitted));
        card.append(h('div', { class: 'row' }, h('h3', { class: 'grow', text: KL[key] + ' — ' + rs.reduce((a, r) => a + r.r_submitted, 0) + ' з ' + rs.reduce((a, r) => a + r.r_members, 0) }), close));
        if (!rs.length) card.append(h('p', { class: 'muted', text: 'Сьогодні вихідний у всіх ваших підрозділах.' }));
        else card.append(h('ul', { class: 'plain' }, ...rs.map((r) => clickable(h('li', { class: 'row' }, h('b', { class: 'grow', text: r.r_name }), chip(r.r_submitted + ' з ' + r.r_members, r.r_submitted >= r.r_members ? 'green' : 'amber'), r.r_drafts ? chip('чернеток ' + r.r_drafts) : null, h('span', { class: 'go', 'aria-hidden': 'true', text: '›' })), () => { const g = byId[r.r_unit]; if (g) goUnit(g.unit, 'journal'); }, 'Відкрити підрозділ ' + r.r_name))));
        card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return;
      }
      card.append(h('p', { class: 'muted', text: 'Завантаження…' }));
      let list = [];
      try { list = await loadItems(); } catch (e) { card.textContent = ''; card.append(h('p', { class: 'err', text: errText(e) })); return; }
      if (cur !== key) return;
      const mineKey = key === 'mover' || key === 'mopen';
      const f = { over: (x) => !x.result && x.overdue, mover: (x) => !x.result && x.overdue, open: (x) => !x.result && !x.overdue, mopen: (x) => !x.result && !x.overdue, done: (x) => x.result === 'done' }[key];
      const rows = list.filter((x) => (mineKey ? !x.g.boss : x.g.boss) && f(x)).sort((x, y) => x.g.name.localeCompare(y.g.name, 'uk'));
      card.textContent = '';
      card.append(h('div', { class: 'row' }, h('h3', { class: 'grow', text: KL[key] + ' — ' + rows.length }), close));
      if (!rows.length) card.append(h('p', { class: 'muted', text: 'Таких задач немає.' }));
      else card.append(h('ul', { class: 'plain' }, ...rows.map((x) => clickable(h('li', { class: 'row' }, h('b', { class: 'grow', text: x.title }),
        h('span', { class: 'chip unit', style: hueStyle(x.g.name), text: x.g.name }), x.g.boss ? chip('👤 ' + x.who, 'vio') : null, x.overdue ? chip('прострочена', 'red') : null, priChip(x.priority), h('span', { class: 'go', 'aria-hidden': 'true', text: '›' })),
        () => goUnit(x.g.unit, x.g.boss ? 'tasks' : 'report'), 'Відкрити підрозділ ' + x.g.name + ': ' + x.title))));
      card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    const tile = (key, bad, big, label) => { const t = clickable(h('div', { class: 'k' + (bad ? ' bad' : ''), 'data-k': key }, h('b', { text: big }), h('span', { text: label })), () => show(key), label + ': ' + big + ' — показати'); tiles.push(t); return t; };
    if (live.some(boss)) {
      tile('sub', false, expected ? submitted + ' з ' + expected : '—', 'доповідей подано сьогодні');
      tile('over', sum((r) => r.r_overdue), String(sum((r) => r.r_overdue)), 'прострочених задач');
      tile('open', false, String(sum((r) => r.r_open)), 'в роботі на сьогодні');
      tile('done', false, String(sum((r) => r.r_done)), 'виконано сьогодні');
    }
    if (mine.length) {
      const mo = mine.reduce((a, r) => a + r.r_overdue, 0), mp = mine.reduce((a, r) => a + r.r_open, 0);
      tile('mover', mo, String(mo), 'моїх прострочених');
      tile('mopen', false, String(mp), 'моїх задач на сьогодні');
    }
    if (tiles.length) body.append(h('div', { class: 'kpi' }, ...tiles), panel);
    // проблемні підрозділи зверху: прострочені, потім ті, де ще не подали
    const score = (r) => (r.r_overdue || 0) * 100 + (r.r_workday ? Math.max(0, r.r_members - r.r_submitted) : 0);
    live.slice().sort((a, b) => score(b) - score(a) || a.r_name.localeCompare(b.r_name, 'uk')).forEach((r) => {
      const isBoss = boss(r), pct = r.r_members && r.r_workday ? Math.round(100 * r.r_submitted / r.r_members) : 0;
      const open = () => { const g = byId[r.r_unit]; if (g) goUnit(g.unit, isBoss ? 'journal' : 'report'); };
      const rep = r.r_workday
        ? (isBoss ? 'Доповіді: ' + r.r_submitted + ' з ' + r.r_members + (r.r_drafts ? ' · чернеток ' + r.r_drafts : '') : (r.r_submitted ? 'Доповідь подано' : r.r_drafts ? 'Доповідь: чернетка' : 'Доповідь не подано'))
        : 'Сьогодні вихідний';
      body.append(clickable(h('div', { class: 'card dunit ucard', style: hueStyle(r.r_name) },
        h('div', { class: 'row' }, h('b', { class: 'grow', text: r.r_name }), chip(ROLE[r.r_role] || r.r_role, 'blue'), h('span', { class: 'go', 'aria-hidden': 'true', text: '›' })),
        h('div', { class: 'row' }, h('span', { text: rep }), r.r_rate7 !== null && r.r_rate7 !== undefined ? h('span', { class: 'muted', text: 'за 7 днів: ' + r.r_rate7 + '%' }) : null),
        isBoss && r.r_workday ? h('div', { class: 'bar', role: 'img', 'aria-label': 'Подано ' + pct + '%' }, h('i', { style: 'width:' + pct + '%' })) : null,
        h('div', { class: 'row' }, r.r_overdue ? chip('прострочено ' + r.r_overdue, 'red') : null, chip('в роботі ' + r.r_open), chip('виконано ' + r.r_done, 'green'), r.r_no ? chip('не виконано ' + r.r_no, 'amber') : null, r.r_moved ? chip('перенесено ' + r.r_moved) : null)), open, 'Відкрити підрозділ ' + r.r_name));
    });
    if (!live.length) body.append(emptyArt('Підрозділів немає', 'Вас ще не додано до жодного активного підрозділу.'));
    const arch = rows.filter((r) => r.r_archived || !r.r_active);
    if (arch.length) body.append(h('p', { class: 'muted', text: 'В архіві або вимкнено: ' + arch.map((r) => r.r_name).join(', ') }));
  }

  // ---------- завершення роботи підрозділу: архів і видалення ----------
  async function refreshUnits() {
    S.units = await rpc('dv_my_units');
    S.unit = (S.unit && S.units.find((u) => u.id === S.unit.id)) || S.units.find((u) => u.active && !u.archived) || S.units[0] || null;
  }
  function confirmDelete(unit, host, done) {
    host.textContent = '';
    const nm = h('input', { type: 'text', maxlength: 120, placeholder: 'Введіть точну назву', 'aria-label': 'Назва для підтвердження' });
    const ok = h('button', { class: 'pri sm', type: 'button', text: 'Видалити назавжди' }), no = h('button', { class: 'sm', type: 'button', text: 'Скасувати' });
    no.onclick = () => { host.textContent = ''; };
    ok.onclick = busy(ok, async () => { await rpc('dv_unit_delete', { p_unit: unit.id, p_confirm: nm.value }); toast('Підрозділ видалено'); await done(); });
    host.append(h('div', { class: 'card sub' }, h('b', { text: 'Видалити «' + unit.name + '» назавжди?' }),
      h('p', { class: 'muted', text: 'Разом із підрозділом зникнуть усі його задачі, доповіді, коментарі й налаштування. Відновити не можна. Якщо робота лише завершена — краще архів.' }),
      h('div', { class: 'row end' }, field('Щоб підтвердити, введіть назву підрозділу', nm, 'grow'), ok, no)));
    nm.focus();
  }
  function endCard(U) {
    const u = S.units.find((x) => x.id === U.id) || S.unit; const host = h('div');
    const ar = h('button', { class: 'sm', type: 'button', text: u.archived ? 'Відновити з архіву' : 'Архівувати підрозділ' });
    ar.onclick = busy(ar, async () => { await rpc('dv_unit_archive', { p_unit: U.id, p_archive: !u.archived }); toast(u.archived ? 'Підрозділ відновлено' : 'Підрозділ в архіві'); await refreshUnits(); S.tab = null; S.all = false; renderMain(); });
    const del = h('button', { class: 'sm danger', type: 'button', text: 'Видалити назавжди…' });
    del.onclick = () => confirmDelete(u, host, async () => { await refreshUnits(); S.tab = null; renderMain(); });
    return h('div', { class: 'card' }, h('h3', { text: 'Завершення роботи' }),
      h('p', { class: 'muted', text: 'Архів: підрозділ зникає з щоденної роботи, нагадування й календар вимикаються, а всі дані лишаються — їх можна переглянути або повернути. Видалення стирає все без відновлення; його може зробити адміністратор або той, хто створив підрозділ.' }),
      h('div', { class: 'row' }, ar, del), host);
  }

  // ---------- керування (адміністратор): усі підрозділи та доступ ----------
  async function renderAdmin(tabName) {
    const tab = tabName || S.atab || 'units'; S.atab = tab;
    const bar = h('div', { class: 'row', style: 'margin:.2rem 0 .8rem' }, h('button', { class: 'sm', type: 'button', text: '← До підрозділів', onclick: renderMain }), h('h2', { class: 'grow', style: 'margin:0', text: 'Керування' }),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Розділ' }, ...[['units', 'Усі підрозділи'], ['access', 'Доступ']].map((k) => { const b = h('button', { type: 'button', text: k[1], 'aria-pressed': tab === k[0] ? 'true' : 'false' }); b.classList.toggle('on', tab === k[0]); b.onclick = () => renderAdmin(k[0]); return b; })));
    const body = h('div'); view(top(), h('div', { class: 'wrap' }, bar, body));
    const fail = (e) => body.append(h('p', { class: 'err', text: errText(e) }));
    try {
      if (tab === 'units') {
        const rows = await rpc('dv_admin_units');
        const host = h('div');
        const reload = async () => { await refreshUnits(); renderAdmin('units'); };
        body.append(h('p', { class: 'muted', text: 'Усі підрозділи системи, хто їх створив і як вони працюють. Адміністратор бачить і може відкрити будь-який.' }), host);
        if (!rows.length) body.append(emptyArt('Підрозділів ще немає', 'Створіть перший кнопкою «Новий підрозділ».'));
        rows.forEach((r) => {
          const open = () => { S.unit = S.units.find((x) => x.id === r.id) || S.unit; S.all = false; S.tab = null; S.open = null; renderMain(); };
          const ar = h('button', { class: 'sm', type: 'button', text: r.archived ? 'Відновити' : 'В архів' });
          ar.onclick = busy(ar, async () => { await rpc('dv_unit_archive', { p_unit: r.id, p_archive: !r.archived }); toast(r.archived ? 'Відновлено' : 'В архіві'); await reload(); });
          const del = h('button', { class: 'sm danger', type: 'button', text: 'Видалити…' }); del.onclick = () => confirmDelete(r, host, reload);
          body.append(h('div', { class: 'card' + (r.archived ? ' dim' : '') }, clickable(h('div', { class: 'row' }, h('b', { class: 'grow', text: r.name }), r.archived ? chip('В архіві', 'amber') : !r.active ? chip('Вимкнено', 'amber') : null, ar, del), open, 'Відкрити підрозділ ' + r.name),
            h('div', { class: 'muted', text: 'Створив: ' + r.created_by_name + ' · керівники: ' + r.heads + ' · учасників: ' + r.members + ' · активних задач: ' + r.open_tasks + ' · доповідей за 7 днів: ' + r.reports_7d + ' · остання: ' + (r.last_report ? fmt(r.last_report) : '—') })));
        });
      } else {
        const list = await rpc('dv_access_list');
        body.append(h('div', { class: 'card' }, h('p', { class: 'muted', text: '«Створює підрозділи» — людина може створювати власні підрозділи й бачить лише їх. «Адміністратор» — бачить усі підрозділи й керує ними. Адміністратори ERP мають повний доступ завжди.' })));
        list.forEach((u) => {
          const sel = h('select', { 'aria-label': 'Доступ: ' + u.name, disabled: u.system_role === 'admin' },
            h('option', { value: '', text: 'Звичайний' }), h('option', { value: 'creator', selected: u.level === 'creator', text: 'Створює підрозділи' }), h('option', { value: 'admin', selected: u.level === 'admin', text: 'Адміністратор' }));
          sel.onchange = async () => { try { await rpc('dv_access_set', { p_user: u.user_id, p_level: sel.value }); toast('Збережено'); } catch (e) { toast('⚠ ' + errText(e), 6000); renderAdmin('access'); } };
          body.append(h('div', { class: 'card row' }, h('b', { class: 'grow', text: u.name }), u.system_role === 'admin' ? chip('Адміністратор ERP', 'blue') : null, sel));
        });
      }
    } catch (e) { fail(e); }
  }

  // ---------- новий підрозділ ----------
  async function renderNewUnit() {
    const name = h('input', { type: 'text', maxlength: 120, 'aria-label': 'Назва підрозділу' });
    const tpl = h('select', { 'aria-label': 'Категорії' }, h('option', { value: 'empty', text: 'Порожній — категорії задам сам' }), h('option', { value: 'blocks10', text: 'Шаблон «Доповідь осередків» (10 блоків + «Інше»)' }));
    const src = h('input', { type: 'text', maxlength: 200, placeholder: 'необов’язково', 'aria-label': 'З якого проєкту' });
    view(top(), h('div', { class: 'wrap' }, h('div', { class: 'card' }, h('h2', { text: 'Новий підрозділ' }),
      field('Назва', name), field('Категорії з самого початку', tpl), field('З якого проєкту (для пам’яті)', src),
      h('div', { class: 'row' }, h('button', { type: 'button', text: 'Скасувати', onclick: renderMain }),
        h('button', { class: 'pri', type: 'button', text: 'Створити', onclick: async (e) => {
          e.target.disabled = true;
          try { const id = await rpc('dv_create_unit', { p_name: name.value, p_template: tpl.value, p_source_project: src.value || null }); toast('Підрозділ створено'); S.all = false; S.unit = { id: id }; await boot(); }
          catch (er) { toast('⚠ ' + errText(er), 6000); e.target.disabled = false; }
        } })))));
  }

  // ---------- старт ----------
  async function start() {
    try {
      if (ERP_TOKEN) {
        const v = await sb.auth.verifyOtp({ token_hash: ERP_TOKEN, type: 'magiclink' });
        history.replaceState(null, '', location.pathname + location.search);
        if (v.error) throw v.error;
      }
      const { data, error } = await sb.auth.getSession();
      if (error) throw error;
      S.session = data.session;
      if (!S.session) { renderLogin(); return; }
      await boot();
    } catch (e) { renderLogin('Помилка входу: ' + errText(e)); }
  }
  sb.auth.onAuthStateChange((ev, session) => { if (ev === 'SIGNED_OUT') { S.session = null; renderLogin(); } else if (ev === 'SIGNED_IN' && !S.me && session) { S.session = session; boot().catch((e) => renderLogin(errText(e))); } });
  start();
})();
