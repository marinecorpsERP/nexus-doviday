// Доповіді (Nexus) — застосунок. Без збірки: чистий JS + supabase-js.
(function () {
  'use strict';
  const cfg = window.DV_CONFIG;
  // Режим «усередині ERP»: сторінку відкрито у вбудованому вікні ERP 2.0, вхід — одноразовим токеном з ERP (#embed=1&t=...).
  const HASH = new URLSearchParams(location.hash.replace(/^#/, ''));
  const EMBED = HASH.get('embed') === '1';
  const ERP_TOKEN = HASH.get('t');
  // Сховище сесії: localStorage, а якщо браузер його блокує у вбудованому вікні — пам'ять сторінки.
  const mem = {};
  const store = {
    getItem: (k) => { try { return localStorage.getItem(k); } catch (e) { return k in mem ? mem[k] : null; } },
    setItem: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { mem[k] = v; } },
    removeItem: (k) => { try { localStorage.removeItem(k); } catch (e) { delete mem[k]; } }
  };
  const sb = window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: !EMBED, storage: store } });
  const root = document.getElementById('app');
  const S = { session: null, me: null, units: [], unit: null, tab: 'overview' };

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
  const ROLE = { admin: 'Адміністратор', head: 'Керівник', member: 'Учасник' };
  async function rpc(name, args) { const r = await sb.rpc(name, args || {}); if (r.error) throw r.error; return r.data; }
  async function q(builder) { const r = await builder; if (r.error) throw r.error; return r.data; }
  function view(...nodes) { root.textContent = ''; nodes.forEach((n) => n && root.append(n)); }

  // ---------- вхід ----------
  function renderLogin(msg) {
    if (EMBED) {
      view(h('div', { class: 'login card' },
        h('h1', { text: '📑 Доповіді' }),
        h('p', { class: 'err', text: msg || 'Не вдалося увійти автоматично.' }),
        h('p', { class: 'muted', text: 'Оновіть сторінку ERP. Якщо не допомагає — відкрийте Доповіді в окремій вкладці.' }),
        h('a', { class: 'btn', href: location.origin + location.pathname, target: '_blank', rel: 'noopener', text: 'Відкрити в новій вкладці' })));
      return;
    }
    view(h('div', { class: 'login card' },
      h('h1', { text: '📑 Доповіді' }),
      h('p', { class: 'muted', text: 'Вхід лише для користувачів системи. Використовуйте робочу пошту Google.' }),
      msg ? h('p', { class: 'err', text: msg }) : null,
      h('button', { class: 'pri', type: 'button', text: 'Увійти через Google', onclick: async (e) => {
        e.target.disabled = true;
        const r = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
        if (r.error) { e.target.disabled = false; toast('⚠ ' + errText(r.error), 6000); }
      } })));
  }
  async function signOut() { await sb.auth.signOut(); S.session = S.me = null; S.units = []; S.unit = null; renderLogin(); }

  // ---------- каркас ----------
  function top() {
    return h('div', { class: 'top' }, h('b', { text: '📑 Доповіді' }),
      h('div', { class: 'row' }, h('span', { class: 'muted', text: S.me ? S.me.name : '' }), EMBED ? null : h('button', { class: 'sm', type: 'button', text: 'Вийти', onclick: signOut })));
  }
  async function boot() {
    const me = await rpc('dv_me');
    if (!me || !me.length) { view(top(), h('div', { class: 'wrap' }, h('div', { class: 'card' }, h('h2', { text: 'Немає доступу' }), h('p', { text: 'Вашу пошту не знайдено серед активних користувачів системи. Зверніться до адміністратора.' })))); return; }
    S.me = me[0]; S.units = await rpc('dv_my_units');
    S.unit = (S.unit && S.units.find((u) => u.id === S.unit.id)) || S.units.find((u) => u.active) || S.units[0] || null;
    renderMain();
  }
  function renderMain() {
    const sel = h('select', { 'aria-label': 'Підрозділ', onchange: (e) => { S.unit = S.units.find((u) => String(u.id) === e.target.value); S.tab = 'overview'; renderMain(); } },
      ...S.units.map((u) => h('option', { value: u.id, selected: S.unit && u.id === S.unit.id, text: u.name + (u.active ? '' : ' (вимкнено)') })));
    const head = h('div', { class: 'card' }, h('div', { class: 'row end' },
      S.units.length ? field('Підрозділ', sel, 'grow') : h('p', { class: 'muted grow', text: S.me.can_create ? 'У вас ще немає підрозділів. Створіть перший.' : 'Вас ще не додано до жодного підрозділу. Зверніться до адміністратора.' }),
      S.me.can_create ? h('button', { class: 'pri', type: 'button', text: '+ Новий підрозділ', onclick: renderNewUnit }) : null));
    const body = h('div', { id: 'body' });
    view(top(), h('div', { class: 'wrap' }, head, S.unit ? body : null));
    if (S.unit) renderUnit(body).catch((e) => { body.textContent = ''; body.append(h('p', { class: 'err', text: errText(e) })); });
  }

  // ---------- підрозділ (огляд) ----------
  async function renderUnit(body) {
    const id = S.unit.id;
    const [cats, sets, members] = await Promise.all([
      q(sb.from('dv_categories').select('id,title,is_block,active,sort').eq('unit_id', id).order('sort')),
      q(sb.from('dv_settings').select('key,value').eq('unit_id', id)),
      q(sb.from('dv_members').select('user_id,role,active').eq('unit_id', id))]);
    const kv = {}; sets.forEach((r) => { kv[r.key] = r.value; });
    const activeCats = cats.filter((c) => c.active);
    body.textContent = '';
    body.append(
      h('div', { class: 'card' }, h('h2', { text: S.unit.name }), h('div', { class: 'row' }, chip(ROLE[S.unit.role] || S.unit.role, 'blue'), S.unit.active ? chip('Активний', 'green') : chip('Вимкнено', 'amber'))),
      h('div', { class: 'card' }, h('h3', { text: 'Розклад' }),
        h('p', { class: 'muted', text: `Нагадування ${kv.remind_time || '—'} · прострочка ${kv.overdue_time || '—'} · зведення ${kv.summary_time || '—'} · робочі дні ${kv.work_days || '—'} · здача заднім числом ${kv.back_days || '0'} дн.` })),
      h('div', { class: 'card' }, h('h3', { text: 'Категорії (' + activeCats.length + ')' }),
        activeCats.length ? h('ul', { class: 'plain' }, ...activeCats.map((c) => h('li', {}, c.title, ' ', c.is_block ? chip('блок доповіді', 'blue') : chip('мітка')))) : h('p', { class: 'muted', text: 'Категорій немає — підрозділ працює лише із задачами.' })),
      h('div', { class: 'card' }, h('h3', { text: 'Учасники' }), h('p', { class: 'muted', text: members.filter((m) => m.active).length + ' (керівник бачить усіх, учасник — лише себе)' })),
      h('div', { class: 'card' }, h('p', { class: 'muted', text: 'Далі: задачі, доповідь дня, журнал, аналітика — наступні етапи.' })));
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
          try { const id = await rpc('dv_create_unit', { p_name: name.value, p_template: tpl.value, p_source_project: src.value || null }); toast('Підрозділ створено'); S.unit = { id: id }; await boot(); }
          catch (er) { toast('⚠ ' + errText(er), 6000); e.target.disabled = false; }
        } })))));
  }

  // ---------- старт ----------
  async function start() {
    try {
      if (EMBED && ERP_TOKEN) {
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
