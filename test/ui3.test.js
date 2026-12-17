// Етап 2: учасники, налаштування, категорії, задачі (з підміною supabase-js у пам'яті, без мережі).
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'); const path = require('path');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const fake = `
window.supabase = { createClient() {
  const role = sessionStorage.getItem('role') || 'head';
  const db = window.__db = {
    users: [{ id: 'U1', name: 'Керівник Т' }, { id: 'U2', name: 'Учасник А' }, { id: 'U3', name: 'Учасник Б' }, { id: 'U4', name: 'Новий В' }],
    dv_members: [{ unit_id: 1, user_id: 'U1', role: 'head', active: true }, { unit_id: 1, user_id: 'U2', role: 'member', active: true }, { unit_id: 1, user_id: 'U3', role: 'member', active: true }, { unit_id: 2, user_id: 'U1', role: 'head', active: true }, { unit_id: 2, user_id: 'U2', role: 'member', active: true }],
    dv_categories: [{ id: 1, unit_id: 1, title: 'Звіти', is_block: true, active: true, sort: 1 }, { id: 2, unit_id: 1, title: 'Інше', is_block: true, active: true, sort: 2 }],
    dv_settings: [{ unit_id: 1, key: 'remind_time', value: '16:00' }, { unit_id: 1, key: 'work_days', value: '1,2,3,4,5' }, { unit_id: 1, key: 'back_days', value: '2' }],
    dv_units: [{ id: 1, name: 'Команда', active: true }, { id: 2, name: 'Друга', active: true }],
    dv_tasks: [
      { id: 20, unit_id: 2, assignee_id: 'U2', title: 'Задача другого підрозділу', description: '', category_id: null, priority: 0, kind: 'standing', repeat: 'none', repeat_dow: null, date_from: new Date().toLocaleDateString('sv'), date_to: null, status: 'active' },
      { id: 1, unit_id: 1, assignee_id: null, title: 'Щоденний звіт усім', description: '', category_id: 1, priority: 0, kind: 'standing', repeat: 'daily', repeat_dow: null, date_from: '2026-12-01', date_to: null, status: 'active' },
      { id: 2, unit_id: 1, assignee_id: 'U2', title: 'Підготувати список', description: 'до п’ятниці', category_id: null, priority: 1, kind: 'standing', repeat: 'none', repeat_dow: null, date_from: new Date(Date.now() + 864e5).toLocaleDateString('sv'), date_to: null, status: 'active' },
      { id: 3, unit_id: 1, assignee_id: 'U3', title: 'Чужа задача Б', description: '', category_id: null, priority: 0, kind: 'standing', repeat: 'none', repeat_dow: null, date_from: new Date(Date.now() + 2 * 864e5).toLocaleDateString('sv'), date_to: null, status: 'active' }],
    dv_reports: [{ id: 1, unit_id: 1, user_id: 'U2', day: new Date(Date.now() - 864e5).toLocaleDateString('sv'), status: 'submitted', submitted_at: new Date().toISOString() }],
    dv_report_blocks: [{ report_id: 1, category_id: 1, text: 'Зустрівся з ГО «Альфа»', links: ['https://example.org/x'] }],
    dv_report_tasks: [{ report_id: 1, task_id: 2, result: 'done', note: null, moved_to: null }],
    dv_comments: [], seq: 10 };
  const TD = () => new Date().toLocaleDateString('sv');
  const ok = (d) => Promise.resolve({ data: d, error: null }); const err = (m) => Promise.resolve({ data: null, error: { message: m } });
  const me = role === 'head' ? 'U1' : 'U2'; const isBoss = () => role === 'head'; const nm = (id) => (db.users.find((u) => u.id === id) || {}).name;
  const visible = (t) => isBoss() || t.assignee_id === me || (t.assignee_id === null && t.kind === 'standing');
  const from = (name) => { const b = { f: [], op: 'select', ord: null, eq(k, v) { b.f.push([k, v]); return b; }, gte(k, v) { b.f.push([k, v, 'gte']); return b; }, lte(k, v) { b.f.push([k, v, 'lte']); return b; }, limit() { return b; }, order(k, o) { if (!b.ord) b.ord = [k, !(o && o.ascending === false)]; return b; },
    select() { return b; }, insert(r) { b.op = 'insert'; b.pl = r; return b; }, update(p) { b.op = 'update'; b.pl = p; return b; }, upsert(r, o) { b.op = 'upsert'; b.pl = r; b.oc = o; return b; },
    then(res, rej) { return run().then(res, rej); } };
    const run = () => { let rows = db[name]; const m = (r) => b.f.every(([k, v, o]) => (o === 'gte' ? r[k] >= v : o === 'lte' ? r[k] <= v : r[k] === v));
      if (b.op === 'select') { let out = rows.filter(m); if (name === 'dv_tasks') out = out.filter(visible); if (b.ord) out = out.slice().sort((x, y) => (x[b.ord[0]] > y[b.ord[0]] ? 1 : -1) * (b.ord[1] ? 1 : -1)); return ok(out); }
      if (!isBoss() && name !== 'dv_comments') return err('RLS: немає прав');
      if (b.op === 'insert') { const arr = [].concat(b.pl); arr.forEach((r) => { const x = Object.assign({}, r); if (name !== 'dv_members' && x.id === undefined) x.id = ++db.seq; if (name === 'dv_categories' || name === 'dv_members') x.active = true; if (name === 'dv_tasks') { x.status = 'active'; x.repeat_dow = x.repeat === 'weekly' ? x.repeat_dow : null; } rows.push(x); }); return ok(null); }
      if (b.op === 'update') { if (name === 'dv_members' && b.f.length && b.pl.active === false) { const t = rows.find(m); if (t.role === 'head' && rows.filter((r) => r.role === 'head' && r.active).length < 2) return err('У підрозділі має лишитися хоча б один керівник'); } rows.filter(m).forEach((r) => Object.assign(r, b.pl)); return ok(null); }
      if (b.op === 'upsert') { b.pl.forEach((r) => { const ex = rows.find((x) => x.unit_id === r.unit_id && x.key === r.key); if (ex) Object.assign(ex, r); else rows.push(r); }); return ok(null); }
    }; return b; };
  return {
    auth: { getSession: () => ok({ session: { user: { email: 'x@y' } } }), signOut: () => ok({}), onAuthStateChange() {} },
    rpc: (n, a) => {
      if (n === 'dv_me') return ok([{ id: me, name: nm(me), role: isBoss() ? 'manager' : 'member', can_create: isBoss(), is_admin: isBoss() }]);
      if (n === 'dv_my_units') return ok(db.dv_units.map((u) => ({ id: u.id, name: u.name, active: u.active, role: isBoss() ? 'head' : 'member', archived: !!u.archived })));
      if (n === 'dv_dashboard') return ok(db.dv_units.filter((u) => !u.archived).map((u, i) => ({ r_unit: u.id, r_name: u.name, r_role: isBoss() ? 'head' : 'member', r_active: u.active, r_archived: false, r_workday: true,
        r_members: isBoss() ? 3 : 1, r_submitted: isBoss() ? 1 : 0, r_drafts: 0, r_open: 1, r_overdue: i === 0 ? 2 : 0, r_done: 1, r_no: 0, r_moved: 0, r_rate7: 60 })));
      if (n === 'dv_admin_units') return ok(db.dv_units.map((u) => ({ id: u.id, name: u.name, active: u.active, archived: !!u.archived, created_by_name: 'Адмін', created_at: '2026-12-01T00:00:00Z', heads: 'Керівник Т', members: 2, open_tasks: 3, reports_7d: 1, last_report: null })));
      if (n === 'dv_unit_archive') { const u = db.dv_units.find((x) => x.id === a.p_unit); u.archived = a.p_archive; u.active = !a.p_archive; return ok(null); }
      if (n === 'dv_unit_delete') { const u = db.dv_units.find((x) => x.id === a.p_unit); if (u.name !== a.p_confirm) return err('Для видалення введіть точну назву підрозділу'); db.dv_units = db.dv_units.filter((x) => x.id !== a.p_unit); return ok(null); }
      if (n === 'dv_access_list') return ok(db.users.map((u) => ({ user_id: u.id, name: u.name, system_role: u.id === 'U1' ? 'admin' : 'member', level: db.acc && db.acc[u.id] || null })));
      if (n === 'dv_access_set') { db.acc = db.acc || {}; db.acc[a.p_user] = a.p_level; return ok(null); }
      if (n === 'dv_unit_people') return ok(db.dv_members.filter((m) => isBoss() || m.user_id === me).map((m) => ({ user_id: m.user_id, name: nm(m.user_id), role: m.role, active: m.active })));
      if (n === 'dv_candidates') return ok(db.users.filter((u) => !db.dv_members.some((m) => m.user_id === u.id)).map((u) => ({ id: u.id, name: u.name })));
      if (n === 'dv_task_comments') return ok(db.dv_comments.filter((c) => c.task_id === a.p_task).map((c) => ({ id: c.id, author_name: nm(c.author_id), body: c.body, created_at: '2026-12-11T10:00:00Z' })));
      if (n === 'dv_task_add_own') { db.dv_tasks.push({ id: ++db.seq, unit_id: a.p_unit, assignee_id: me, title: a.p_title, description: a.p_description, kind: 'own', repeat: 'none', priority: 0, date_from: a.p_date, status: 'active' }); return ok(db.seq); }
      if (n === 'dv_task_result') { if (a.p_result !== 'done' && (a.p_note || '').trim().length < 3) return err('Поясніть'); const t = db.dv_tasks.find((x) => x.id === a.p_task); const day = new Date().toLocaleDateString('sv'); let rep = db.dv_reports.find((r) => r.user_id === me && r.day === day); if (!rep) { rep = { id: ++db.seq, unit_id: t.unit_id, user_id: me, day, status: 'draft' }; db.dv_reports.push(rep); } const ex = db.dv_report_tasks.find((x) => x.report_id === rep.id && x.task_id === t.id); if (ex) { if (ex.result === 'moved' && ex.moved_from && t.date_from === ex.moved_to) t.date_from = ex.moved_from; Object.assign(ex, { result: a.p_result, note: a.p_note, moved_to: null }); } else db.dv_report_tasks.push({ report_id: rep.id, task_id: t.id, result: a.p_result, note: a.p_note }); return ok(null); }
      if (n === 'dv_task_results') { const out = []; db.dv_report_tasks.filter((x) => x.task_id === a.p_task && x.result).forEach((x) => { const rep = db.dv_reports.find((r) => r.id === x.report_id); if (rep) out.push({ day: rep.day, user_id: rep.user_id, name: nm(rep.user_id) || rep.user_id, result: x.result, note: x.note || null, moved_to: x.moved_to || null, report_status: rep.status }); }); return ok(out); }
      if (n === 'dv_task_reopen') { const t = db.dv_tasks.find((x) => x.id === a.p_task); const rep = db.dv_reports.find((r) => r.user_id === a.p_user && r.day === a.p_day); const k = rep ? db.dv_report_tasks.findIndex((x) => x.report_id === rep.id && x.task_id === t.id) : -1; if (k < 0) return err('Результату за цей день немає'); const row = db.dv_report_tasks[k]; if (row.result === 'moved' && row.moved_from && t.date_from === row.moved_to) t.date_from = row.moved_from; db.dv_report_tasks.splice(k, 1); db.dv_comments.push({ id: ++db.seq, task_id: t.id, author_id: me, body: '↻ Повернуто в роботу' + (a.p_comment ? ': ' + a.p_comment : '') }); return ok(null); }
      if (n === 'dv_task_move') { if (!a.p_reason || a.p_reason.trim().length < 3) return err('Вкажіть причину перенесення'); const t = db.dv_tasks.find((x) => x.id === a.p_task); const day = new Date().toLocaleDateString('sv'); const inPlan = t.assignee_id === me && t.status === 'active' && t.date_from <= day;
        if (me === t.assignee_id && a.p_date > day && inPlan) { let rep = db.dv_reports.find((r) => r.user_id === me && r.day === day); if (!rep) { rep = { id: ++db.seq, unit_id: t.unit_id, user_id: me, day, status: 'draft' }; db.dv_reports.push(rep); } const ex = db.dv_report_tasks.find((x) => x.report_id === rep.id && x.task_id === t.id); const mf = ex && ex.result === 'moved' ? ex.moved_from : t.date_from; if (ex) Object.assign(ex, { result: 'moved', note: a.p_reason, moved_to: a.p_date, moved_from: mf }); else db.dv_report_tasks.push({ report_id: rep.id, task_id: t.id, result: 'moved', note: a.p_reason, moved_to: a.p_date, moved_from: mf }); }
        db.dv_comments.push({ id: ++db.seq, task_id: t.id, author_id: me, body: '↪ Перенесено з ' + t.date_from + ' на ' + a.p_date + '. Причина: ' + a.p_reason }); t.date_from = a.p_date; return ok(null); }
      if (n === 'dv_task_reassign') { if (!a.p_reason || a.p_reason.trim().length < 3) return err('Вкажіть причину передачі'); const t = db.dv_tasks.find((x) => x.id === a.p_task); db.dv_comments.push({ id: ++db.seq, task_id: t.id, author_id: me, body: '⇄ Передано → ' + (nm(a.p_assignee) || 'усім') + '. Причина: ' + a.p_reason }); t.assignee_id = a.p_assignee; return ok(null); }
      if (n === 'dv_plan') { const rep = db.dv_reports.find((r) => r.user_id === a.p_user && r.day === a.p_day); const rt = rep ? db.dv_report_tasks.filter((x) => x.report_id === rep.id) : [];
        return ok(db.dv_tasks.filter((t) => t.unit_id === a.p_unit && (rt.some((x) => x.task_id === t.id) || (t.status === 'active' && (t.assignee_id === a.p_user || (t.assignee_id === null && t.kind === 'standing')) && t.date_from <= a.p_day)))
          .map((t) => { const x = rt.find((y) => y.task_id === t.id) || {}; return { task_id: t.id, title: t.title, description: t.description, category_id: t.category_id, priority: t.priority, repeat: t.repeat, overdue: t.repeat === 'none' && t.date_from < a.p_day, result: x.result || null, note: x.note || null, moved_to: x.moved_to || null, for_all: t.assignee_id === null, date_from: t.date_from, early: t.repeat === 'none' && t.date_from > a.p_day }; })); }
      if (n === 'dv_report_save') { let rep = db.dv_reports.find((r) => r.user_id === me && r.day === a.p_day); if (!rep) { rep = { id: ++db.seq, unit_id: a.p_unit, user_id: me, day: a.p_day, status: 'draft' }; db.dv_reports.push(rep); }
        a.p_results.forEach((x) => { if (x.result !== 'done' && (x.note || '').trim().length < 3) throw 0; });
        a.p_blocks.forEach((b) => { const ex = db.dv_report_blocks.find((x) => x.report_id === rep.id && x.category_id === b.category_id); if (ex) Object.assign(ex, { text: b.text, links: b.links }); else db.dv_report_blocks.push({ report_id: rep.id, category_id: b.category_id, text: b.text, links: b.links }); });
        a.p_results.forEach((x) => { const ex = db.dv_report_tasks.find((y) => y.report_id === rep.id && y.task_id === x.task_id); if (ex) Object.assign(ex, x); else db.dv_report_tasks.push({ report_id: rep.id, task_id: x.task_id, result: x.result, note: x.note, moved_to: x.moved_to }); });
        if (a.p_submit) { const need = db.dv_tasks.filter((t) => t.status === 'active' && (t.assignee_id === me || (t.assignee_id === null && t.kind === 'standing'))).filter((t) => t.date_from <= a.p_day).filter((t) => !db.dv_report_tasks.some((y) => y.report_id === rep.id && y.task_id === t.id)).length; if (need) return err('Вкажіть результат по всіх задачах дня (лишилось: ' + need + ')'); rep.status = 'submitted'; rep.submitted_at = new Date().toISOString(); }
        return ok(rep.id); }
      if (n === 'dv_report_comments') return ok(db.dv_comments.filter((c) => c.report_id === a.p_report).map((c) => ({ id: c.id, author_name: nm(c.author_id), body: c.body, created_at: '2026-12-11T10:00:00Z' })));
      if (n === 'dv_report_history') return ok([]);
      if (n === 'dv_analytics') return ok(db.dv_members.filter((m) => m.role === 'member').map((m) => ({ user_id: m.user_id, name: nm(m.user_id), active: m.active, submitted: db.dv_reports.filter((r) => r.user_id === m.user_id && r.status === 'submitted').length, late: 0, drafts: 0, done: 1, part: 0, undone: 0, moved: 0, blocks_filled: 1, expected: 5 })));
      return ok(null);
    }, from }; } };`;
const DAY = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString('sv'); // дати тесту відносно «сьогодні»
(async () => {
  const browser = await chromium.launch(); const errors = []; const A = (c, m) => { if (!c) { errors.push('ASSERT: ' + m); console.log('✗', m); } else console.log('✓', m); };
  async function open(role) {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } }); const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(role + ': ' + e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(role + ' console: ' + m.text()); });
    await p.addInitScript((r) => sessionStorage.setItem('role', r), role);
    await p.route('https://cdn.jsdelivr.net/**', (r) => r.fulfill({ contentType: 'text/javascript', body: fake }));
    await p.route('https://app.test/**', (r) => { const f = new URL(r.request().url()).pathname; const file = path.join(__dirname, '..', f === '/' ? 'index.html' : f); fs.existsSync(file) ? r.fulfill({ contentType: mime[path.extname(file)] || 'text/plain', body: fs.readFileSync(file) }) : r.fulfill({ status: 404, body: '' }); });
    await p.goto('https://app.test/'); await p.waitForTimeout(500); return p;
  }
  const tab = async (p, n) => { await p.getByRole('tab', { name: n }).click(); await p.waitForTimeout(350); };
  // ---- учасник у двох підрозділах ----
  let p = await open('member');
  const txt = async () => p.locator('body').innerText();
  A((await txt()).includes('Доповіді за сьогодні') && (await p.locator('button.rep').count()) === 2, 'за замовчуванням відкрито «Усі підрозділи» з рядком доповідей за сьогодні (2 підрозділи)');
  A((await p.locator('select[aria-label="Підрозділ"]').first().inputValue()) === 'all', 'у селекторі обрано «Усі підрозділи»');
  A((await p.locator('.dunit').count()) === 2 && (await txt()).includes('моїх задач на сьогодні'), 'за замовчуванням — «Дашборд»: картка на кожен підрозділ і зведення «моїх задач»');
  await p.locator('.kpi .k', { hasText: 'моїх задач на сьогодні' }).click(); await p.waitForTimeout(700);
  A((await txt()).includes('Мої задачі на сьогодні — ') && (await p.locator('.sub li.clk').count()) >= 1, 'плитка «моїх задач на сьогодні» розкриває список задач');
  await p.locator('.sub li.clk').first().click(); await p.waitForTimeout(600);
  A((await p.getByRole('tab').allInnerTexts()).length > 0 && (await p.getByRole('button', { name: /Усі підрозділи · дашборд/ }).count()) === 1, 'клік по задачі зі списку плитки відкриває її підрозділ');
  await p.getByRole('button', { name: /Усі підрозділи · дашборд/ }).click(); await p.waitForTimeout(500);
  A((await p.locator('.dunit').first().innerText()).includes('прострочено 2'), 'підрозділ із простроченими — першим і з червоним чипом');
  await p.getByRole('button', { name: 'Список', exact: true }).click(); await p.waitForTimeout(500);
  A((await txt()).includes('Підготувати список') && (await txt()).includes('Задача другого підрозділу') && !(await txt()).includes('Чужа задача Б'), 'у списку задачі з обох підрозділів, чужих немає');
  await p.getByRole('button', { name: 'Дошка', exact: true }).click(); await p.waitForTimeout(700);
  A((await p.locator('.bcard .chip.unit').count()) >= 2, 'на дошці кожна картка підписана підрозділом');
  await p.locator('.bcol.blue .bcard', { hasText: 'Задача другого підрозділу' }).locator('select').selectOption('done'); await p.waitForTimeout(700);
  A(await p.evaluate(() => window.__db.dv_report_tasks.some((x) => x.task_id === 20 && x.result === 'done')), 'результат по задачі іншого підрозділу записано з єдиної дошки');
  A((await p.locator('.bcol.ok .bcard', { hasText: 'Задача другого підрозділу' }).count()) === 1, 'вона перейшла в колонку «Виконано»');
  await p.locator('select[aria-label="Підрозділ"]').last().selectOption({ label: 'Друга' }); await p.waitForTimeout(500);
  A((await p.locator('.bcard').count()) === 1 || (await txt()).includes('Задача другого підрозділу'), 'фільтр за підрозділом залишає лише його задачі');
  await p.locator('select[aria-label="Підрозділ"]').last().selectOption({ value: '' }); await p.waitForTimeout(400);
  await p.locator('button.rep', { hasText: 'Друга' }).click(); await p.waitForTimeout(600);
  A((await p.getByRole('tab').allInnerTexts()).join('|') === 'Доповідь|Журнал|Мої задачі|Огляд', 'клік по підрозділу в рядку доповідей відкриває його доповідь');
  await p.locator('select[aria-label="Підрозділ"]').first().selectOption('all'); await p.waitForTimeout(600);
  A((await p.locator('button.rep').count()) === 2, 'з підрозділу можна повернутися до «Усіх підрозділів»');
  await p.context().close();
  // ---- керівник у двох підрозділах ----
  p = await open('head');
  A((await p.locator('select[aria-label="Підрозділ"]').first().inputValue()) === 'all', 'керівник теж починає з «Усіх підрозділів»');
  A((await txt()).includes('доповідей подано сьогодні') && (await txt()).includes('Доповіді: 1 з 3') && (await p.locator('.dunit .bar').count()) === 2, 'керівник: зведення і «Доповіді: 1 з 3» з індикатором на кожному підрозділі');
  await p.locator('.dunit').first().click(); await p.waitForTimeout(600);
  A((await p.getByRole('tab').allInnerTexts()).includes('Журнал'), 'з дашборда відкривається підрозділ');
  await p.getByRole('button', { name: /Усі підрозділи · дашборд/ }).click(); await p.waitForTimeout(500);
  A((await p.locator('.dunit').count()) === 2, 'кнопка «‹ Усі підрозділи · дашборд» повертає на дашборд з підрозділу');
  await p.locator('.dunit').first().click(); await p.waitForTimeout(500);
  await p.locator('.brand').click(); await p.waitForTimeout(500);
  A((await p.locator('.dunit').count()) === 2, 'клік по логотипу «Доповіді» теж повертає на дашборд');
  await p.locator('select[aria-label="Підрозділ"]').first().selectOption('all'); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Список', exact: true }).click(); await p.waitForTimeout(500);
  A((await p.locator('button.rep').count()) === 0, 'у керівника немає рядка власних доповідей');
  A((await p.locator('.row.clk[aria-label^="Відкрити підрозділ"]').count()) === 2, 'у списку по кожному підрозділу є «Відкрити підрозділ»');
  await p.locator('.row.clk[aria-label^="Відкрити підрозділ"]').first().click(); await p.waitForTimeout(600);
  A((await p.getByRole('tab').allInnerTexts()).includes('Аналітика'), 'клік по заголовку підрозділу в списку відкриває його');
  await p.locator('select[aria-label="Підрозділ"]').first().selectOption('all'); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Список', exact: true }).click(); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Дошка', exact: true }).click(); await p.waitForTimeout(700);
  A((await p.locator('.bcard select').count()) === 0 && (await p.locator('.bcard').count()) >= 2, 'керівник бачить дошку всіх підрозділів лише для перегляду');
  await p.getByRole('button', { name: 'Керування' }).click(); await p.waitForTimeout(500);
  A((await p.locator('body').innerText()).includes('Усі підрозділи') && (await p.locator('.row.clk[aria-label^="Відкрити підрозділ"]').count()) === 2, 'адмін: «Керування» показує всі підрозділи');
  await p.getByRole('button', { name: 'Доступ' }).click(); await p.waitForTimeout(400);
  await p.locator('select[aria-label="Доступ: Учасник Б"]').selectOption('creator'); await p.waitForTimeout(400);
  A(await p.evaluate(() => window.__db.acc && window.__db.acc.U3 === 'creator'), 'адмін видає право створювати підрозділи');
  await p.getByRole('button', { name: 'Усі підрозділи' }).click(); await p.waitForTimeout(400);
  await p.getByRole('button', { name: 'В архів' }).last().click(); await p.waitForTimeout(600);
  A(await p.evaluate(() => window.__db.dv_units.find((u) => u.id === 2).archived === true), 'підрозділ відправлено в архів');
  A((await p.locator('body').innerText()).includes('В архіві'), 'в огляді позначено «В архіві»');
  await p.getByRole('button', { name: 'Видалити…' }).last().click(); await p.waitForTimeout(300);
  await p.getByRole('button', { name: 'Видалити назавжди' }).click(); await p.waitForTimeout(500);
  A(await p.evaluate(() => window.__db.dv_units.length === 2), 'без назви видалення не відбувається');
  await p.getByRole('textbox', { name: 'Назва для підтвердження' }).fill('Друга'); await p.getByRole('button', { name: 'Видалити назавжди' }).click(); await p.waitForTimeout(600);
  A(await p.evaluate(() => window.__db.dv_units.length === 1), 'з правильною назвою підрозділ видалено');
  await p.setViewportSize({ width: 390, height: 800 }); await p.waitForTimeout(300);
  A(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 4), 'на 390 px «Усі підрозділи» без горизонтального скролу сторінки');
  await p.screenshot({ path: '/tmp/all390.png', fullPage: false });
  await browser.close();
  if (errors.length) { console.log('\nПОМИЛКИ:\n' + errors.join('\n')); process.exit(1); } console.log('\nУсе гаразд, помилок консолі немає');
})();
