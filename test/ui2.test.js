// Етап 2: учасники, налаштування, категорії, задачі (з підміною supabase-js у пам'яті, без мережі).
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'); const path = require('path');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const fake = `
window.supabase = { createClient() {
  const role = sessionStorage.getItem('role') || 'head';
  const db = window.__db = {
    users: [{ id: 'U1', name: 'Керівник Т' }, { id: 'U2', name: 'Учасник А' }, { id: 'U3', name: 'Учасник Б' }, { id: 'U4', name: 'Новий В' }],
    dv_members: [{ unit_id: 1, user_id: 'U1', role: 'head', active: true }, { unit_id: 1, user_id: 'U2', role: 'member', active: true }, { unit_id: 1, user_id: 'U3', role: 'member', active: true }],
    dv_categories: [{ id: 1, unit_id: 1, title: 'Звіти', is_block: true, active: true, sort: 1 }, { id: 2, unit_id: 1, title: 'Інше', is_block: true, active: true, sort: 2 }],
    dv_settings: [{ unit_id: 1, key: 'remind_time', value: '16:00' }, { unit_id: 1, key: 'work_days', value: '1,2,3,4,5' }, { unit_id: 1, key: 'back_days', value: '2' }],
    dv_units: [{ id: 1, name: 'Команда', active: true }],
    dv_tasks: [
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
      if (n === 'dv_me') return ok([{ id: me, name: nm(me), role: isBoss() ? 'manager' : 'member', can_create: isBoss() }]);
      if (n === 'dv_my_units') return ok([{ id: 1, name: 'Команда', active: true, role: isBoss() ? 'head' : 'member' }]);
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
        return ok(db.dv_tasks.filter((t) => rt.some((x) => x.task_id === t.id) || (t.status === 'active' && (t.assignee_id === a.p_user || (t.assignee_id === null && t.kind === 'standing')) && t.date_from <= a.p_day))
          .map((t) => { const x = rt.find((y) => y.task_id === t.id) || {}; return { task_id: t.id, title: t.title, description: t.description, category_id: t.category_id, priority: t.priority, repeat: t.repeat, overdue: t.repeat === 'none' && t.date_from < a.p_day, result: x.result || null, note: x.note || null, moved_to: x.moved_to || null, for_all: t.assignee_id === null, date_from: t.date_from, early: t.repeat === 'none' && t.date_from > a.p_day }; })); }
      if (n === 'dv_report_save') { let rep = db.dv_reports.find((r) => r.user_id === me && r.day === a.p_day); if (!rep) { rep = { id: ++db.seq, unit_id: a.p_unit, user_id: me, day: a.p_day, status: 'draft' }; db.dv_reports.push(rep); }
        a.p_results.forEach((x) => { if (x.result !== 'done' && (x.note || '').trim().length < 3) throw 0; });
        a.p_blocks.forEach((b) => { const ex = db.dv_report_blocks.find((x) => x.report_id === rep.id && x.category_id === b.category_id); if (ex) Object.assign(ex, { text: b.text, links: b.links }); else db.dv_report_blocks.push({ report_id: rep.id, category_id: b.category_id, text: b.text, links: b.links }); });
        a.p_results.forEach((x) => { const ex = db.dv_report_tasks.find((y) => y.report_id === rep.id && y.task_id === x.task_id); if (ex) Object.assign(ex, x); else db.dv_report_tasks.push({ report_id: rep.id, task_id: x.task_id, result: x.result, note: x.note, moved_to: x.moved_to }); });
        if (a.p_submit) { const need = db.dv_tasks.filter((t) => t.status === 'active' && (t.assignee_id === me || (t.assignee_id === null && t.kind === 'standing'))).filter((t) => t.date_from <= a.p_day).filter((t) => !db.dv_report_tasks.some((y) => y.report_id === rep.id && y.task_id === t.id)).length; if (need) return err('Вкажіть результат по всіх задачах дня (лишилось: ' + need + ')'); rep.status = 'submitted'; rep.submitted_at = new Date().toISOString(); }
        return ok(rep.id); }
      if (n === 'dv_report_comments') return ok(db.dv_comments.filter((c) => c.report_id === a.p_report).map((c) => ({ id: c.id, author_name: nm(c.author_id), body: c.body, created_at: '2026-12-11T10:00:00Z' })));
      if (n === 'dv_report_history') return ok([]);
      if (n === 'dv_analytics_tasks') return ok(db.dv_reports.flatMap((r) => db.dv_report_tasks.filter((x) => x.report_id === r.id).map((x) => ({ day: r.day, user_id: r.user_id, user_name: nm(r.user_id), task_id: x.task_id, title: (db.dv_tasks.find((t) => t.id === x.task_id) || {}).title, result: x.result, note: x.note, moved_to: x.moved_to }))).filter((x) => (!a.p_result || x.result === a.p_result || (a.p_result === 'bad' && (x.result === 'part' || x.result === 'no'))) && (!a.p_user || x.user_id === a.p_user)));
      if (n === 'dv_analytics_reports') return ok(db.dv_reports.filter((r) => (a.p_kind === 'submitted' ? r.status === 'submitted' : a.p_kind === 'draft' ? r.status === 'draft' : a.p_kind === 'late' ? r.status === 'submitted' && new Date(r.submitted_at).toLocaleDateString('sv') > r.day : false) && (!a.p_user || r.user_id === a.p_user)).map((r) => ({ day: r.day, user_id: r.user_id, user_name: nm(r.user_id), status: r.status, submitted_at: r.submitted_at, late_days: new Date(r.submitted_at).toLocaleDateString('sv') > r.day ? 1 : 0 })));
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
  // ---- керівник ----
  let p = await open('head');
  A((await p.getByRole('tab').allInnerTexts()).join('|') === 'Журнал|Аналітика|Задачі|Учасники|Налаштування|Огляд', 'керівник бачить 6 вкладок, першою — журнал');
  A((await p.locator('table.jt button.cell.ok, table.jt button.cell.late').count()) > 0, 'журнал: є клітинка «подано»');
  await p.locator('table.jt button.cell.ok, table.jt button.cell.late').first().click(); await p.waitForTimeout(500);
  A((await p.locator('body').innerText()).includes('Зустрівся з ГО «Альфа»') && await p.getByRole('link', { name: 'https://example.org/x' }).isVisible(), 'керівник відкриває доповідь учасника: текст і посилання');
  A((await p.locator('textarea[aria-label="Звіти"]').count()) === 0, 'керівник не може редагувати чужу доповідь');
  await p.getByRole('textbox', { name: 'Коментар до доповіді' }).fill('Дякую'); await p.getByRole('button', { name: 'Надіслати' }).click(); await p.waitForTimeout(400);
  A(await p.getByText('Дякую').isVisible(), 'керівник коментує доповідь');
  await p.getByRole('button', { name: 'До журналу' }).click(); await p.waitForTimeout(300);
  await tab(p, 'Аналітика');
  A((await p.locator('.mem').count()) === 2 && (await p.locator('.kpi .k').count()) === 5 && (await p.locator('body').innerText()).includes('Учасник А'), 'аналітика: 4 показники + картка кожного учасника');
  await p.locator('.kpi button.k', { hasText: 'задач виконано' }).click(); await p.waitForTimeout(500);
  A((await p.locator('.card.sub').innerText()).includes('Підготувати список') && (await p.locator('.card.sub').innerText()).includes('Учасник А'), 'аналітика: клік «задач виконано» показує, які саме задачі');
  await p.locator('.kpi button.k', { hasText: 'частково або не виконано' }).click(); await p.waitForTimeout(500);
  A((await p.locator('.card.sub').innerText()).includes('таких задач немає'), 'аналітика: «не виконано» порожньо — повідомлення');
  await p.locator('.mem button.res.done').first().click(); await p.waitForTimeout(500);
  A((await p.locator('.card.sub').innerText()).includes('Виконано · Учасник А'), 'аналітика: клік по числу учасника показує його задачі');
  await p.locator('.kpi button.k', { hasText: 'із запізненням' }).click(); await p.waitForTimeout(500);
  A((await p.locator('.card.sub').innerText()).includes('Доповіді із запізненням') && (await p.locator('.card.sub').innerText()).includes('Учасник А'), 'аналітика: клік «із запізненням» показує такі доповіді');
  await p.locator('.kpi button.k', { hasText: 'доповідей подано' }).click(); await p.waitForTimeout(500);
  A((await p.locator('.card.sub').innerText()).includes('Подані доповіді'), 'аналітика: клік «доповідей подано» показує список');
  await tab(p, 'Налаштування');
  await p.locator('input[type=time]').first().fill('15:30'); await p.getByRole('button', { name: 'Зберегти налаштування' }).click(); await p.waitForTimeout(500);
  A((await p.evaluate(() => window.__db.dv_settings.find((s) => s.key === 'remind_time').value)) === '15:30', 'час нагадування з хвилинами збережено (15:30)');
  await tab(p, 'Налаштування');
  await p.getByPlaceholder('Нова категорія').fill('Нова кат'); await p.getByRole('button', { name: 'Додати' }).click(); await p.waitForTimeout(400);
  A((await p.evaluate(() => window.__db.dv_categories.length)) === 3, 'категорію додано');
  await tab(p, 'Налаштування'); await p.locator('li.row', { has: p.locator('input[value="Нова кат"]') }).getByRole('button', { name: 'В архів' }).click(); await p.waitForTimeout(400);
  A((await p.evaluate(() => window.__db.dv_categories[2].active)) === false, 'категорія пішла в архів (не видалена)');
  await tab(p, 'Учасники');
  await p.selectOption('select[aria-label="Кого додати"]', 'U4'); await p.getByRole('button', { name: 'Додати', exact: true }).click(); await p.waitForTimeout(400);
  A((await p.evaluate(() => window.__db.dv_members.length)) === 4, 'учасника додано');
  await p.locator('li.row', { hasText: 'Керівник Т' }).getByRole('button', { name: 'Вимкнути' }).click(); await p.waitForTimeout(400);
  A(await p.getByText('має лишитися хоча б один керівник').isVisible(), 'останнього керівника вимкнути не можна');
  await tab(p, 'Задачі');
  A((await p.locator('details.task').count()) === 3, 'керівник бачить усі 3 активні задачі');
  await p.getByRole('button', { name: 'Нова задача' }).click();
  await p.fill('input[aria-label="Назва задачі"]', 'Щотижнева планерка'); await p.locator('select').filter({ hasText: 'Разово' }).selectOption('weekly');
  A(await p.getByText('День тижня').isVisible(), 'для щотижневого повтору з’являється вибір дня');
  await p.getByRole('button', { name: 'Створити' }).click(); await p.waitForTimeout(500);
  A((await p.evaluate(() => window.__db.dv_tasks.length)) === 4, 'нову задачу створено');
  await p.locator('details.task', { hasText: 'Підготувати список' }).locator('summary').click(); await p.waitForTimeout(400);
  await p.getByRole('button', { name: 'Перенести…' }).click(); await p.getByRole('button', { name: 'Перенести', exact: true }).click(); await p.waitForTimeout(300);
  A(await p.getByText('Вкажіть причину перенесення').isVisible(), 'перенесення без причини відхилено');
  await p.fill('input[aria-label="Причина"]', 'немає даних'); await p.locator('input[aria-label="Нова дата"]').fill(DAY(3));
  await p.getByRole('button', { name: 'Перенести', exact: true }).click(); await p.waitForTimeout(500);
  A((await p.evaluate(() => window.__db.dv_tasks[1].date_from)) === DAY(3), 'дату перенесено');
  await p.locator('details.task', { hasText: 'Підготувати список' }).locator('summary').click(); await p.waitForTimeout(400);
  A(await p.getByText('Причина: немає даних').isVisible(), 'причина перенесення видна в історії');
  await p.getByRole('button', { name: 'Передати…' }).click(); await p.locator('select[aria-label="Кому"]').selectOption('U3'); await p.fill('input[aria-label="Причина"]', 'відпустка'); await p.getByRole('button', { name: 'Передати', exact: true }).click(); await p.waitForTimeout(500);
  A((await p.evaluate(() => window.__db.dv_tasks[1].assignee_id)) === 'U3', 'задачу передано іншому виконавцю');
  await p.getByRole('button', { name: 'Дошка', exact: true }).click(); await p.waitForTimeout(600);
  A((await p.locator('.bcol').count()) === 4 && (await p.locator('.bcard select').count()) === 0, 'керівник бачить дошку лише для перегляду (без «Перемістити в…»)');
  await p.getByRole('button', { name: 'Список', exact: true }).click(); await p.waitForTimeout(400);
  await p.setViewportSize({ width: 390, height: 800 }); await p.waitForTimeout(200);
  A(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 4), 'на 390 px немає горизонтального скролу (керівник)');
  await p.context().close();
  // ---- учасник ----
  p = await open('member');
  A((await p.getByRole('tab').allInnerTexts()).join('|') === 'Доповідь|Журнал|Мої задачі|Огляд', 'учасник бачить «Доповідь», «Журнал», «Мої задачі», «Огляд»');
  A(await p.getByRole('heading', { name: /Задачі дня/ }).isVisible(), 'учасник одразу бачить доповідь дня із задачами');
  await p.getByRole('button', { name: 'Подати доповідь' }).click(); await p.waitForTimeout(400);
  A(await p.getByText('Вкажіть результат по всіх задачах дня').isVisible(), 'здача без результатів відхилена');
  for (const b of await p.getByRole('button', { name: 'Виконано', exact: true }).all()) await b.click();
  await p.locator('summary', { hasText: 'Звіти' }).click(); await p.locator('textarea[aria-label="Звіти"]').fill('Мій текст'); await p.locator('textarea[aria-label="Посилання: Звіти"]').fill('https://example.org/me');
  await p.getByRole('button', { name: 'Подати доповідь' }).click(); await p.waitForTimeout(500);
  A((await p.locator('.stamp').innerText()).includes('Подано'), 'доповідь подано: печатка «Подано»');
  A((await p.evaluate(() => window.__db.dv_report_blocks.some((b) => b.text === 'Мій текст' && b.links[0] === 'https://example.org/me'))), 'текст і посилання збережені');
  await tab(p, 'Журнал'); A((await p.locator('table.jt button.cell.ok, table.jt button.cell.late').count()) > 0, 'у журналі учасника є поданий день');
  await tab(p, 'Мої задачі');
  const txt = await p.locator('body').innerText();
  A(txt.includes('Підготувати список') && txt.includes('Щоденний звіт усім') && !txt.includes('Чужа задача Б'), 'учасник бачить своє й «для всіх», але не чуже');
  A(!(await p.getByRole('button', { name: 'Нова задача' }).count()) && (await p.getByRole('button', { name: 'Моя задача' }).count()) === 1, 'учасник не створює задачі іншим');
  await p.getByRole('button', { name: 'Моя задача' }).click(); await p.fill('input[aria-label="Назва задачі"]', 'Моя справа'); await p.getByRole('button', { name: 'Додати', exact: true }).click(); await p.waitForTimeout(500);
  A(await p.getByText('Моя справа').isVisible(), 'власну задачу додано');
  await p.locator('details.task', { hasText: 'Підготувати список' }).locator('summary').click(); await p.waitForTimeout(400);
  A(!(await p.getByRole('button', { name: 'Редагувати' }).count()), 'учасник не бачить «Редагувати»');
  A((await p.getByRole('button', { name: 'Перенести…' }).count()) === 1, 'виконавець може перенести свою разову задачу');
  A((await p.getByRole('button', { name: 'Не виконано', exact: true }).count()) === 0, 'майбутня задача: «Не виконано» недоступне (лише виконати зараз або перенести)');
  await p.locator('details.task', { hasText: 'Щоденний звіт усім' }).locator('summary').click(); await p.waitForTimeout(500);
  A((await p.locator('details.task', { hasText: 'Щоденний звіт усім' }).getByRole('button', { name: 'Виконано', exact: true }).count()) === 1, 'у картці задачі з плану сьогодні є кнопки результату');
  await p.getByRole('button', { name: 'Не виконано', exact: true }).click(); await p.getByRole('button', { name: 'Зберегти результат' }).click(); await p.waitForTimeout(300);
  A((await p.evaluate(() => window.__db.dv_report_tasks.filter((x) => x.result === 'no').length)) === 0, '«Не виконано» без пояснення не записується');
  await p.fill('input[aria-label="Пояснення"]', 'Чекаю документи'); await p.getByRole('button', { name: 'Зберегти результат' }).click(); await p.waitForTimeout(500);
  A((await p.evaluate(() => window.__db.dv_report_tasks.some((x) => x.result === 'no' && x.note === 'Чекаю документи'))), 'результат із поясненням записано в доповідь');
  await p.getByRole('button', { name: 'Дошка', exact: true }).click(); await p.waitForTimeout(600);
  A((await p.locator('.bcol').count()) === 4, 'дошка: 4 колонки');
  A((await p.getByRole('button', { name: 'Частково' }).count()) === 0, 'кнопки «Частково» більше немає');
  A((await p.locator('.bcol.bad .bcard', { hasText: 'Щоденний звіт усім' }).count()) === 1, 'картка з результатом «Не виконано» лежить у своїй колонці');
  await p.locator('.bcol.bad .bcard select').first().selectOption('done'); await p.waitForTimeout(600);
  A((await p.locator('.bcol.ok .bcard', { hasText: 'Щоденний звіт усім' }).count()) === 1, 'через «Перемістити в…» картка стала «Виконано»');
  await p.getByRole('button', { name: 'Список', exact: true }).click(); await p.waitForTimeout(400);
  // ---- повний цикл задачі: перенести → побачити на дошці → передумати → достроково виконати ----
  const T = (name) => p.locator('details.task', { hasText: name });
  const own = await p.evaluate(() => window.__db.dv_tasks.find((x) => x.title === 'Моя справа'));
  const todayS = await p.evaluate(() => new Date().toLocaleDateString('sv'));
  await T('Моя справа').locator('summary').click(); await p.waitForTimeout(500);
  A((await p.getByRole('button', { name: 'Перенесено', exact: true }).count()) === 1, 'у своїй задачі на сьогодні є вибір «Перенесено»');
  await p.getByRole('button', { name: 'Перенесено', exact: true }).click();
  await p.fill('input[aria-label="Пояснення"]', 'немає часу'); await p.getByRole('button', { name: 'Зберегти результат' }).click(); await p.waitForTimeout(600);
  A(await p.evaluate((id) => { const t = window.__db.dv_tasks.find((x) => x.id === id); const r = window.__db.dv_report_tasks.find((x) => x.task_id === id && x.result === 'moved'); return !!r && t.date_from > r.moved_from; }, own.id), 'перенесення записано в доповідь і дату задачі змінено');
  await p.getByRole('button', { name: 'Дошка', exact: true }).click(); await p.waitForTimeout(600);
  A((await p.locator('.bcol.sa .bcard', { hasText: 'Моя справа' }).count()) === 1, 'перенесена задача лежить у колонці «Перенесено» (а не зникла)');
  await p.getByRole('button', { name: 'Список', exact: true }).click(); await p.waitForTimeout(400);
  await T('Моя справа').locator('summary').click(); await p.waitForTimeout(500);
  A((await p.getByRole('button', { name: 'Виконано', exact: true }).count()) === 1 && (await p.locator('body').innerText()).includes('перенесено'), 'у перенесеної задачі лишається вибір результату з поточним станом');
  await p.getByRole('button', { name: 'Виконано', exact: true }).click(); await p.getByRole('button', { name: 'Зберегти результат' }).click(); await p.waitForTimeout(600);
  A(await p.evaluate((a) => window.__db.dv_tasks.find((x) => x.id === a.id).date_from === a.d, { id: own.id, d: own.date_from }), 'після «перенесено → виконано» дата задачі повернулась');
  await p.getByRole('button', { name: 'Дошка', exact: true }).click(); await p.waitForTimeout(600);
  A((await p.locator('.bcol.ok .bcard', { hasText: 'Моя справа' }).count()) === 1, 'задача тепер у колонці «Виконано»');
  await p.getByRole('button', { name: 'Список', exact: true }).click(); await p.waitForTimeout(400);
  await T('Підготувати список').locator('summary').click(); await p.waitForTimeout(500);
  A((await p.getByRole('button', { name: 'Виконано', exact: true }).count()) === 1, 'майбутню задачу можна виконати достроково');
  await p.getByRole('button', { name: 'Виконано', exact: true }).click(); await p.waitForTimeout(600);
  A(await p.evaluate(() => window.__db.dv_report_tasks.some((x) => x.result === 'done' && window.__db.dv_tasks.find((t) => t.id === x.task_id && t.title === 'Підготувати список'))), 'дострокове виконання записано');
  await p.getByRole('button', { name: 'Дошка', exact: true }).click(); await p.waitForTimeout(600);
  A((await p.locator('.bcol.ok .bcard', { hasText: 'Підготувати список' }).count()) === 1, 'виконана достроково задача — у колонці «Виконано»');
  await p.getByRole('button', { name: 'Список', exact: true }).click(); await p.waitForTimeout(400);
  // ---- повернення в роботу: клік по картці на дошці ----
  await p.getByRole('button', { name: 'Дошка', exact: true }).click(); await p.waitForTimeout(600);
  await p.locator('.bcol.ok .bcard', { hasText: 'Моя справа' }).click(); await p.waitForTimeout(700);
  A(await p.getByText('Картка задачі').isVisible(), 'клік по картці на дошці відкриває картку задачі');
  A((await p.getByRole('button', { name: 'Повернути в роботу' }).count()) >= 1, 'у картці є «Повернути в роботу»');
  await p.getByRole('button', { name: 'Повернути в роботу' }).first().click(); await p.waitForTimeout(700);
  A((await p.locator('.bcol.blue .bcard', { hasText: 'Моя справа' }).count()) === 1, 'після повернення задача знову в колонці «В роботі»');
  await p.locator('.bcol.blue .bcard', { hasText: 'Підготувати список' }).count();
  await p.locator('.bcol.ok .bcard', { hasText: 'Підготувати список' }).locator('select').selectOption('work'); await p.waitForTimeout(700);
  A((await p.locator('.bcol.blue .bcard', { hasText: 'Підготувати список' }).count()) === 1, '«Перемістити в… → В роботі» повертає виконану достроково задачу');
  await p.getByRole('button', { name: 'Список', exact: true }).click(); await p.waitForTimeout(400);
  await browser.close();
  console.log(errors.length ? '\nПОМИЛКИ:\n' + errors.join('\n') : '\nУсе гаразд, помилок консолі немає'); process.exit(errors.length ? 1 : 0);
})();
