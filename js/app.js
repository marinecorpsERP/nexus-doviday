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
    const sel = h('select', { 'aria-label': 'Підрозділ', onchange: (e) => { S.unit = S.units.find((u) => String(u.id) === e.target.value); S.tab = null; S.open = null; renderMain(); } },
      ...S.units.map((u) => h('option', { value: u.id, selected: S.unit && u.id === S.unit.id, text: u.name + (u.active ? '' : ' (вимкнено)') })));
    const head = h('div', { class: 'card' }, h('div', { class: 'row end' },
      S.units.length ? field('Підрозділ', sel, 'grow') : h('p', { class: 'muted grow', text: S.me.can_create ? 'У вас ще немає підрозділів. Створіть перший.' : 'Вас ще не додано до жодного підрозділу. Зверніться до адміністратора.' }),
      S.me.can_create ? h('button', { class: 'pri', type: 'button', text: '+ Новий підрозділ', onclick: renderNewUnit }) : null));
    const body = h('div', { id: 'body' });
    view(top(), h('div', { class: 'wrap' }, head, S.unit ? body : null));
    if (S.unit) renderUnit(body).catch((e) => { body.textContent = ''; body.append(h('p', { class: 'err', text: errText(e) })); });
  }

  // ---------- підрозділ ----------
  const PRI = ['звичайний', 'високий', 'терміновий'];
  const DOW = ['', 'понеділок', 'вівторок', 'середа', 'четвер', 'пʼятниця', 'субота', 'неділя'];
  const DOWS = ['', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
  const today = () => new Date().toLocaleDateString('sv');
  const fmt = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('.') : '');
  const isBoss = () => S.unit && (S.unit.role === 'admin' || S.unit.role === 'head');
  const busy = (btn, fn) => async () => { btn.disabled = true; try { await fn(); } catch (e) { toast('⚠ ' + errText(e), 6000); } finally { btn.disabled = false; } };

  async function renderUnit(body) {
    const id = S.unit.id;
    const [cats, sets, people] = await Promise.all([
      q(sb.from('dv_categories').select('id,title,is_block,active,sort').eq('unit_id', id).order('sort').order('id')),
      q(sb.from('dv_settings').select('key,value').eq('unit_id', id)),
      rpc('dv_unit_people', { p_unit: id })]);
    const kv = {}; sets.forEach((r) => { kv[r.key] = r.value; });
    const U = { id, cats, kv, people, reload: () => renderUnit(body) };
    const tabs = isBoss() ? [['journal', 'Журнал'], ['analytics', 'Аналітика'], ['tasks', 'Задачі'], ['people', 'Учасники'], ['settings', 'Налаштування'], ['overview', 'Огляд']]
      : [['report', 'Доповідь'], ['journal', 'Журнал'], ['tasks', 'Мої задачі'], ['overview', 'Огляд']];
    if (!tabs.some((t) => t[0] === S.tab)) S.tab = tabs[0][0];
    const box = h('div');
    body.textContent = '';
    body.append(
      h('div', { class: 'card' }, h('h2', { text: S.unit.name }), h('div', { class: 'row' }, chip(ROLE[S.unit.role] || S.unit.role, 'blue'), S.unit.active ? chip('Активний', 'green') : chip('Вимкнено', 'amber'))),
      h('div', { class: 'tabs', role: 'tablist' }, ...tabs.map((t) => h('button', { class: 'tab' + (S.tab === t[0] ? ' on' : ''), type: 'button', role: 'tab', text: t[1], onclick: () => { S.tab = t[0]; S.open = null; U.reload().catch((e) => toast('⚠ ' + errText(e), 6000)); } }))),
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
  const RES = [['done', 'Виконано'], ['part', 'Частково'], ['no', 'Не виконано'], ['moved', 'Перенесено']];
  const RESN = { done: 'виконано', part: 'частково', no: 'не виконано', moved: 'перенесено' };
  const linkify = (txt) => { const wrap = h('div', { class: 'pre' }); wrap.textContent = txt; return wrap; };

  async function reportView(box, U, userId, day, opts) {
    opts = opts || {};
    box.textContent = '';
    const pn = {}; U.people.forEach((p) => { pn[p.user_id] = p.name; });
    const mine = userId === S.me.id;
    const inWindow = day <= today() && day >= addDays(today(), -backDays(U)) && S.unit.active;
    const editable = mine && inWindow && S.unit.role === 'member';
    const [plan, reps] = await Promise.all([
      rpc('dv_plan', { p_unit: U.id, p_user: userId, p_day: day }),
      q(sb.from('dv_reports').select('id,status,submitted_at').eq('unit_id', U.id).eq('user_id', userId).eq('day', day))]);
    const rep = reps[0];
    const saved = rep ? await q(sb.from('dv_report_blocks').select('category_id,text,links').eq('report_id', rep.id)) : [];
    const bmap = {}; saved.forEach((b) => { bmap[b.category_id] = b; });
    const cats = U.cats.filter((c) => c.is_block && c.active);
    const st = {}; plan.forEach((p) => { st[p.task_id] = { result: p.result || '', note: p.note || '', moved_to: p.moved_to || '' }; });
    const again = () => reportView(box, U, userId, day, opts);

    // шапка
    const head = h('div', { class: 'card' });
    const row = h('div', { class: 'row end' });
    if (opts.onBack) row.append(h('button', { type: 'button', text: '← До журналу', onclick: opts.onBack }));
    row.append(h('b', { class: 'grow', text: (mine ? 'Моя доповідь' : 'Доповідь: ' + (pn[userId] || '')) + ' · ' + fmt(day) + ' (' + DOWS[isoDow(day)] + ')' }));
    row.append(rep ? (rep.status === 'submitted' ? chip('Подано ' + new Date(rep.submitted_at).toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' }), 'green') : chip('Чернетка', 'amber')) : chip('Не подано'));
    head.append(row);
    if (opts.nav && editable) {
      const mn = addDays(today(), -backDays(U));
      const dt = h('input', { type: 'date', value: day, min: mn, max: today(), 'aria-label': 'Дата доповіді' });
      dt.onchange = () => { if (dt.value >= mn && dt.value <= today()) opts.nav(dt.value); };
      head.append(h('div', { class: 'row sub' }, h('button', { class: 'sm', type: 'button', text: '←', disabled: day <= mn, onclick: () => opts.nav(addDays(day, -1)) }), dt,
        h('button', { class: 'sm', type: 'button', text: '→', disabled: day >= today(), onclick: () => opts.nav(addDays(day, 1)) }),
        h('span', { class: 'muted', text: 'Здати можна за останні ' + backDays(U) + ' дн.' })));
    }
    if (mine && !inWindow) head.append(h('p', { class: 'muted', text: 'Цей день поза вікном редагування — лише перегляд.' }));
    if (!isWork(U.kv, day)) head.append(h('p', { class: 'muted', text: 'Це неробочий день підрозділу.' }));
    box.append(head);

    // задачі дня
    const tcard = h('div', { class: 'card' }, h('h3', { text: 'Задачі дня (' + plan.length + ')' }));
    if (!plan.length) tcard.append(h('p', { class: 'muted', text: 'На цей день задач немає.' }));
    plan.forEach((p) => {
      const s = st[p.task_id];
      const item = h('div', { class: 'ti' }, h('div', { class: 'row' }, h('b', { class: 'grow', text: p.title }), p.overdue ? chip('прострочена', 'amber') : null, p.priority ? chip(PRI[p.priority], p.priority === 2 ? 'amber' : 'blue') : null, p.repeat !== 'none' ? chip(p.repeat === 'daily' ? 'щодня' : 'щотижня') : null));
      if (p.description) item.append(h('p', { class: 'muted', text: p.description }));
      if (!editable) {
        item.append(h('div', { class: 'row' }, s.result ? chip(RESN[s.result], s.result === 'done' ? 'green' : 'amber') : chip('без результату'), s.note ? h('span', { text: s.note }) : null, s.moved_to ? chip('на ' + fmt(s.moved_to)) : null));
      } else {
        const seg = h('div', { class: 'seg' });
        const extra = h('div', { class: 'row sub' });
        const draw = () => {
          seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === s.result));
          extra.textContent = ''; extra.hidden = !s.result || s.result === 'done';
          if (s.result === 'moved') { const d = h('input', { type: 'date', value: s.moved_to || addDays(day, 1), min: addDays(day, 1), 'aria-label': 'Нова дата' }); s.moved_to = d.value; d.onchange = () => { s.moved_to = d.value; }; extra.append(field('Нова дата', d)); }
          if (s.result && s.result !== 'done') { const n = h('input', { type: 'text', maxlength: 500, value: s.note, placeholder: s.result === 'moved' ? 'Причина перенесення' : 'Що саме / чому', 'aria-label': 'Пояснення' }); n.oninput = () => { s.note = n.value; }; extra.append(field('Пояснення', n, 'grow')); }
        };
        RES.forEach((r) => { if (r[0] === 'moved' && p.repeat !== 'none') return; seg.append(h('button', { type: 'button', 'data-v': r[0], text: r[1], onclick: () => { s.result = r[0]; draw(); } })); });
        item.append(seg, extra); draw();
      }
      tcard.append(item);
    });
    box.append(tcard);

    // блоки
    const inputs = {};
    if (cats.length) {
      const bc = h('div', { class: 'card' }, h('h3', { text: 'Доповідь по напрямах' }));
      let any = false;
      cats.forEach((c) => {
        const b = bmap[c.id] || { text: '', links: [] };
        if (editable) {
          const ta = h('textarea', { rows: 3, maxlength: 20000, 'aria-label': c.title }); ta.value = b.text;
          const ln = h('textarea', { rows: 2, placeholder: 'Посилання: по одному в рядку (https://…)', 'aria-label': 'Посилання: ' + c.title }); ln.value = (b.links || []).join('\n');
          inputs[c.id] = { ta, ln };
          bc.append(h('details', { class: 'blk', open: !!(b.text || (b.links || []).length) }, h('summary', {}, h('b', { text: c.title }), ' ', (b.text || (b.links || []).length) ? chip('заповнено', 'green') : null), field('Текст', ta), field('Посилання', ln)));
        } else if (b.text || (b.links || []).length) {
          any = true;
          bc.append(h('div', { class: 'blk-ro' }, h('b', { text: c.title }), linkify(b.text), ...(b.links || []).map((u) => h('div', {}, h('a', { href: u, target: '_blank', rel: 'noopener noreferrer', text: u })))));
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
      const go = (submit, btn, okText) => busy(btn, async () => { const c = collect(); await rpc('dv_report_save', { p_unit: U.id, p_day: day, p_blocks: c.blocks, p_results: c.results, p_submit: submit }); toast(okText); await again(); });
      const b1 = h('button', { type: 'button', text: 'Зберегти чернетку' }); b1.onclick = go(false, b1, 'Чернетку збережено');
      const b2 = h('button', { class: 'pri', type: 'button', text: rep && rep.status === 'submitted' ? 'Зберегти зміни' : 'Подати доповідь' }); b2.onclick = go(true, b2, rep && rep.status === 'submitted' ? 'Зміни збережено' : 'Доповідь подано');
      box.append(h('div', { class: 'card bar' }, rep && rep.status === 'submitted' ? null : b1, b2, h('span', { class: 'muted', text: U.kv.require_results === '0' ? '' : 'Для здачі потрібен результат по кожній задачі дня.' })));
    }
    // коментарі та історія
    if (rep) {
      const cm = h('div', { class: 'card' }); box.append(cm);
      const draw = async () => {
        const [com, hist] = await Promise.all([rpc('dv_report_comments', { p_report: rep.id }), rpc('dv_report_history', { p_report: rep.id })]);
        cm.textContent = '';
        const inp = h('input', { type: 'text', maxlength: 2000, placeholder: 'Коментар…', 'aria-label': 'Коментар до доповіді' });
        const ok = h('button', { class: 'sm', type: 'button', text: 'Надіслати' });
        ok.onclick = busy(ok, async () => { if (!inp.value.trim()) return; await q(sb.from('dv_comments').insert({ unit_id: U.id, report_id: rep.id, author_id: S.me.id, body: inp.value.trim() })); await draw(); });
        cm.append(h('h3', { text: 'Коментарі (' + com.length + ')' }),
          h('ul', { class: 'plain' }, ...com.map((c) => h('li', {}, h('b', { text: c.author_name }), ' ', h('span', { class: 'muted', text: new Date(c.created_at).toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' }) }), h('div', { text: c.body })))),
          h('div', { class: 'row' }, h('span', { class: 'grow' }, inp), ok));
        if (hist.length) cm.append(h('h4', { text: 'Історія змін після здачі' }), h('ul', { class: 'plain' }, ...hist.map((x) => h('li', {}, h('span', { class: 'muted', text: new Date(x.at).toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' }) + ' · ' + x.user_name + ' · ' + x.field }), h('div', { text: (x.old_value || '—') + ' → ' + (x.new_value || '—') })))));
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
    box.append(h('div', { class: 'card' }, h('div', { class: 'row end' }, field('Період', sel), h('span', { class: 'muted grow', text: '✓ подано · ✎ чернетка · ✗ не подано (робочий день) · · не потрібно. Клік по клітинці — відкрити доповідь.' }))));
    if (!cols.length) { box.append(h('div', { class: 'card' }, h('p', { class: 'muted', text: 'У підрозділі ще немає учасників, які звітують.' }))); return; }
    const tbl = h('table', { class: 'jt' }), thr = h('tr', {}, h('th', { text: 'День' }), ...cols.map((c) => h('th', { text: c.name })));
    tbl.append(h('thead', {}, thr)); const tb = h('tbody');
    for (let d = to; d >= from; d = addDays(d, -1)) {
      const tr = h('tr', { class: isWork(U.kv, d) ? '' : 'off' }, h('td', { text: fmt(d).slice(0, 5) + ' ' + DOWS[isoDow(d)] }));
      cols.forEach((c) => {
        const r = map[c.user_id + '|' + d]; const work = isWork(U.kv, d);
        const late = r && r.status === 'submitted' && new Date(r.submitted_at).toLocaleDateString('sv') > d;
        const txt = r ? (r.status === 'submitted' ? (late ? '✓⏱' : '✓') : '✎') : (work && d < to ? '✗' : '·');
        const can = r || (work && (boss || c.user_id === S.me.id));
        const td = h('td', { class: 'c ' + (r ? (r.status === 'submitted' ? 'ok' : 'dr') : (work && d < to ? 'bad' : '')) }, can ? h('button', { class: 'cell', type: 'button', text: txt, title: late ? 'Подано із запізненням' : '', onclick: () => { S.open = { userId: c.user_id, day: d }; U.reload(); } }) : h('span', { text: txt }));
        tr.append(td);
      });
      tb.append(tr);
    }
    tbl.append(tb); box.append(h('div', { class: 'card scroll' }, tbl));
  }

  async function tabAnalytics(box, U) {
    S.an = S.an || { from: addDays(today(), -13), to: today() };
    const f = h('input', { type: 'date', value: S.an.from, max: today() }), t = h('input', { type: 'date', value: S.an.to, max: today() });
    const pre = h('select', { 'aria-label': 'Швидкий вибір' }, h('option', { value: '', text: 'Швидкий вибір…' }), h('option', { value: '7', text: 'Останні 7 днів' }), h('option', { value: '14', text: 'Останні 14 днів' }), h('option', { value: '30', text: 'Останні 30 днів' }), h('option', { value: 'm', text: 'Поточний місяць' }));
    pre.onchange = () => { if (!pre.value) return; S.an.to = today(); S.an.from = pre.value === 'm' ? today().slice(0, 8) + '01' : addDays(today(), -(Number(pre.value) - 1)); U.reload(); };
    const go = h('button', { class: 'pri', type: 'button', text: 'Показати' }); go.onclick = () => { if (!f.value || !t.value || f.value > t.value) return toast('⚠ Перевірте період', 4000); if (addDays(f.value, 0) < addDays(t.value, -92)) return toast('⚠ Період не довший за 93 дні', 4000); S.an = { from: f.value, to: t.value }; U.reload(); };
    box.append(h('div', { class: 'card' }, h('div', { class: 'row end' }, field('Від', f), field('До', t), field('Швидко', pre), go)));
    const rows = await rpc('dv_analytics', { p_unit: U.id, p_from: S.an.from, p_to: S.an.to });
    if (!rows.length) { box.append(h('div', { class: 'card' }, h('p', { class: 'muted', text: 'Немає учасників для аналізу.' }))); return; }
    const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
    const tot = rows.reduce((s, r) => { ['submitted', 'late', 'drafts', 'done', 'part', 'undone', 'moved', 'blocks_filled', 'expected'].forEach((k) => { s[k] = (s[k] || 0) + r[k]; }); return s; }, {});
    const line = (r, name, bold) => h('tr', { class: bold ? 'tot' : '' }, h('td', { text: name }),
      h('td', {}, r.submitted + ' / ' + r.expected + ' ', h('span', { class: 'bar-w' }, h('span', { class: 'bar-i', style: 'width:' + Math.min(100, pct(r.submitted, r.expected)) + '%' })), ' ' + pct(r.submitted, r.expected) + '%'),
      h('td', { text: String(r.late) }), h('td', { text: String(r.drafts) }), h('td', { text: String(r.done) }), h('td', { text: String(r.part) }), h('td', { text: String(r.undone) }), h('td', { text: String(r.moved) }), h('td', { text: String(r.blocks_filled) }));
    const tbl = h('table', { class: 'jt' }, h('thead', {}, h('tr', {}, ...['Учасник', 'Подано / робочих днів', 'Із запізненням', 'Чернетки', 'Виконано', 'Частково', 'Не виконано', 'Перенесено', 'Заповнено блоків'].map((x) => h('th', { text: x })))),
      h('tbody', {}, ...rows.map((r) => line(r, r.name + (r.active ? '' : ' (вимкнено)'))), line(Object.assign({}, tot, { expected: tot.expected }), 'Разом', true)));
    box.append(h('div', { class: 'card scroll' }, tbl), h('p', { class: 'muted', text: 'Робочі дні — за розкладом підрозділу (без вихідних дат), рахуються до сьогодні. «Із запізненням» — подано пізніше за день доповіді.' }));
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
      const rows = [['remind_time', rem.value], ['overdue_time', ovr.value], ['summary_time', sum.value], ['work_days', days.join(',')], ['off_days', offs.join(',')], ['back_days', String(bd)], ['require_results', req.checked ? '1' : '0'], ['enabled', en.checked ? '1' : '0']]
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
        h('label', { class: 'inl' }, req, ' Вимагати результат по кожній задачі дня'), h('br'), h('label', { class: 'inl' }, en, ' Нагадування увімкнені')),
      h('div', { class: 'card' }, save), catsCard(U));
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
      if (!rows.length) list.append(h('div', { class: 'card' }, h('p', { class: 'muted', text: 'Задач немає.' })));
      rows.forEach((t) => list.append(taskItem(U, t, pn, cn, boss)));
    };
    const top = h('div', { class: 'card' });
    const newBtn = h('button', { class: 'pri', type: 'button', text: boss ? '+ Нова задача' : '+ Моя задача' });
    const formHost = h('div');
    newBtn.onclick = () => { formHost.textContent = ''; formHost.append(boss ? taskForm(U, null, () => U.reload()) : ownForm(U)); };
    if (boss) {
      const st = h('select', { 'aria-label': 'Статус' }, ...[['active', 'Активні'], ['paused', 'На паузі'], ['closed', 'Закриті']].map((s) => h('option', { value: s[0], selected: S.tf.status === s[0], text: s[1] })));
      const who = h('select', { 'aria-label': 'Виконавець' }, h('option', { value: '', text: 'Усі виконавці' }), h('option', { value: '_all', text: 'Задачі для всіх' }), ...U.people.map((p) => h('option', { value: p.user_id, selected: S.tf.who === p.user_id, text: p.name })));
      st.onchange = () => { S.tf.status = st.value; draw(); }; who.onchange = () => { S.tf.who = who.value; draw(); };
      top.append(h('div', { class: 'row end' }, field('Статус', st), field('Виконавець', who), h('span', { class: 'grow' }), newBtn));
    } else top.append(h('div', { class: 'row end' }, h('p', { class: 'muted grow', text: 'Тут ваші задачі від керівника та власні.' }), newBtn));
    box.append(top, formHost, list); draw();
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
      t.priority ? chip(PRI[t.priority], t.priority === 2 ? 'amber' : 'blue') : null, chip(rep), chip(fmt(t.date_from) + (t.date_to ? ' – ' + fmt(t.date_to) : '')),
      boss ? chip(t.assignee_id ? (pn[t.assignee_id] || '—') : 'усі', 'green') : (t.kind === 'own' ? chip('моя') : null), t.status !== 'active' ? chip(t.status === 'paused' ? 'пауза' : 'закрита', 'amber') : null);
    const det = h('details', { class: 'card task' }, sumry);
    const inner = h('div', { class: 'task-in' });
    det.append(inner);
    let loaded = false;
    det.addEventListener('toggle', async () => {
      if (!det.open || loaded) return; loaded = true;
      inner.textContent = '';
      inner.append(h('p', { class: 'muted', text: [t.category_id ? 'Категорія: ' + (cn[t.category_id] || '—') : '', t.description].filter(Boolean).join(' · ') || 'Без опису.' }));
      const acts = h('div', { class: 'row' }), host = h('div'), cm = h('div');
      const mine = t.assignee_id === S.me.id;
      const reload = () => U.reload();
      if (boss) {
        acts.append(h('button', { class: 'sm', type: 'button', text: 'Редагувати', onclick: () => { host.textContent = ''; host.append(taskForm(U, t, reload)); } }));
        if (t.status === 'active') acts.append(stBtn(t, 'paused', 'Пауза', reload), stBtn(t, 'closed', 'Закрити', reload));
        else acts.append(stBtn(t, 'active', 'Відновити', reload));
        acts.append(h('button', { class: 'sm', type: 'button', text: 'Передати…', onclick: () => { host.textContent = ''; host.append(reassignForm(U, t, reload)); } }));
      }
      if (t.status === 'active' && t.repeat === 'none' && (boss || mine)) acts.append(h('button', { class: 'sm', type: 'button', text: 'Перенести…', onclick: () => { host.textContent = ''; host.append(moveForm(t, reload)); } }));
      inner.append(acts, host, cm);
      await drawComments(cm, t);
    });
    return det;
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
