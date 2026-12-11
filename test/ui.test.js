// Перевірка інтерфейсу з підміною supabase-js (без мережі): вхід, «немає доступу», створення підрозділу.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'); const path = require('path');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const fake = `
window.supabase = { createClient() {
  const st = window.__st = window.__st || { session: sessionStorage.getItem('fs') ? { user: { email: 'x@y' } } : null, units: [], nextId: 1, me: [{ id: 'U1', name: 'Тест Керівник', role: 'manager', can_create: true }] };
  const ok = (d) => Promise.resolve({ data: d, error: null });
  const table = (name) => { const b = { _n: name, select() { return b; }, eq() { return b; }, order() { return b; }, then(res, rej) { return ok(name === 'dv_categories' ? (st.cats || []) : name === 'dv_settings' ? [{ key: 'remind_time', value: '16:00' }, { key: 'work_days', value: '1,2,3,4,5' }] : [{ user_id: 'U1', role: 'head', active: true }]).then(res, rej); } }; return b; };
  return {
    auth: { getSession: () => ok({ session: st.session }), signInWithOAuth: () => { sessionStorage.setItem('fs', '1'); location.reload(); return ok({}); }, signOut: () => { sessionStorage.removeItem('fs'); st.session = null; window.__fire && window.__fire('SIGNED_OUT'); return ok({}); }, onAuthStateChange: (cb) => { window.__fire = (ev) => cb(ev, st.session); } },
    rpc: (n, a) => {
      if (n === 'dv_me') return ok(st.me);
      if (n === 'dv_my_units') return ok(st.units);
      if (n === 'dv_unit_people') return ok([]);
      if (n === 'dv_create_unit') { if (!a.p_name.trim()) return Promise.resolve({ data: null, error: { message: 'Вкажіть назву підрозділу' } }); const id = st.nextId++; st.units.push({ id, name: a.p_name, active: true, role: 'head' }); st.cats = a.p_template === 'blocks10' ? Array.from({ length: 11 }, (_, i) => ({ id: i, title: 'Блок ' + i, is_block: true, active: true, sort: i })) : []; return ok(id); }
      return ok(null);
    },
    from: table
  }; } };`;
(async () => {
  const browser = await chromium.launch(); const errors = []; const A = (c, m) => { if (!c) { errors.push('ASSERT: ' + m); console.log('✗', m); } else console.log('✓', m); };
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } }); const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await p.route('https://cdn.jsdelivr.net/**', (r) => r.fulfill({ contentType: 'text/javascript', body: fake }));
  await p.route('https://app.test/**', (r) => { const f = new URL(r.request().url()).pathname; const file = path.join(__dirname, '..', f === '/' ? 'index.html' : f); fs.existsSync(file) ? r.fulfill({ contentType: mime[path.extname(file)] || 'text/plain', body: fs.readFileSync(file) }) : r.fulfill({ status: 404, body: '' }); });
  await p.goto('https://app.test/'); await p.waitForTimeout(400);
  A(await p.getByText('Увійти через Google').isVisible(), 'без входу показано кнопку «Увійти через Google»');
  await p.getByText('Увійти через Google').click(); await p.waitForTimeout(700);
  A(await p.getByText('У вас ще немає підрозділів').isVisible(), 'після входу: порожній стан із пропозицією створити');
  await p.getByRole('button', { name: 'Новий підрозділ' }).click();
  await p.getByRole('button', { name: 'Створити' }).click(); await p.waitForTimeout(400);
  A(await p.getByText('Вкажіть назву підрозділу').isVisible(), 'порожня назва: показано помилку');
  await p.fill('input[aria-label="Назва підрозділу"]', 'Тестова команда'); await p.selectOption('select[aria-label="Категорії"]', 'blocks10');
  await p.getByRole('button', { name: 'Створити' }).click(); await p.waitForTimeout(800);
  A((await p.locator('select[aria-label="Підрозділ"] option:checked').innerText()) === 'Тестова команда', 'підрозділ створено й відкрито');
  await p.getByRole('tab', { name: 'Огляд' }).click(); await p.waitForTimeout(300);
  A((await p.locator('ul.plain li').count()) === 11, 'шаблон «10 блоків»: 11 категорій на екрані');
  A((await p.locator('body').innerText()).includes('Керівник'), 'роль «Керівник» показана');
  await p.screenshot({ path: '/tmp/dv_shell.png', fullPage: true });
  await p.setViewportSize({ width: 390, height: 800 }); await p.waitForTimeout(200);
  A(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 4), 'на 390 px немає горизонтального скролу');
  await p.getByRole('button', { name: 'Вийти' }).click(); await p.waitForTimeout(400);
  A(await p.getByText('Увійти через Google').isVisible(), 'після виходу знову екран входу');
  await browser.close();
  console.log(errors.length ? '\nПОМИЛКИ:\n' + errors.join('\n') : '\nУсе гаразд, помилок консолі немає'); process.exit(errors.length ? 1 : 0);
})();
