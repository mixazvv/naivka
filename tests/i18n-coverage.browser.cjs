// Английский интерфейс: каждая русская строка из web/*.js должна переводиться словарём i18n/en.js.
// Короткие склейки («из», «на», «д») допустимы — они переводятся в составе полной фразы.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../web');

// Намеренно русские строки: название языка, ключевые слова поиска и маркеры в тексте правил.
const KEEP = new Set([
  'Русский', 'Язык · Language', 'автовыбор automatic auto',
  'По одному в строке или через запятую: домены, ссылки, IP-адреса и подсети, программы (.exe). Тип определяется сам. Строки [Напрямую], [Через сервер], [Через zapret], [Блокировать] меняют действие для следующих строк. «Через zapret» — только для доменов: сайт идёт напрямую, а zapret обходит блокировку.',
]);

function literals() {
  const out = new Map();
  for (const name of fs.readdirSync(root).filter(f => f.endsWith('.js') && f !== 'i18n.js')) {
    let src = fs.readFileSync(path.join(root, name), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const re = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
    for (let m; (m = re.exec(src));) {
      const raw = m[1] ?? m[2] ?? m[3];
      if (!/[А-Яа-яЁё]/.test(raw)) continue;
      const parts = m[3] !== undefined ? raw.split(/\$\{[^}]*\}/) : [raw];
      for (let p of parts) {
        p = p.replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\n/g, '\n');
        // Шаблоны поиска стран и ключевых слов («нидерланд|голланд|…») — не текст интерфейса.
        if (/[А-Яа-яЁё]/.test(p) && !p.includes('|') && !out.has(p)) out.set(p, name);
      }
    }
  }
  return out;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const file = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  let content = fs.readFileSync(file);
  if (file.endsWith('/app.js')) content = content.toString().replace(/\nboot\(\);\s*$/, '\n');
  res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' })[path.extname(file)] || 'application/octet-stream');
  res.end(content);
});

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined), args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.addInitScript(() => { localStorage.setItem('naivka-lang', 'en'); });
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    const all = literals();
    const result = await page.evaluate(list => list.map(s => [s, tr(s)]), [...all.keys()]);
    // Слово из трёх и больше русских букв, оставшееся после перевода, — пробел в словаре.
    const missing = result.filter(([ru, en]) => !KEEP.has(ru) && /[А-Яа-яЁё]{3,}/.test(en))
      .map(([ru, en]) => `${all.get(ru)}: ${JSON.stringify(ru)} → ${JSON.stringify(en)}`);
    assert.ok(all.size > 1500, 'collected interface strings: ' + all.size);
    assert.deepEqual(missing, [], 'untranslated interface strings:\n' + missing.join('\n'));
    // Общий образец не должен перебивать известную фразу целиком.
    assert.equal(await page.evaluate(() => tr('Добавить в сравнение: Server')), 'Add to comparison: Server');
    assert.equal(await page.evaluate(() => tr('Подробнее: Переходить на рабочий сервер')), 'Details: Switch to a working server');
    console.log(`English interface: ${all.size} strings translated: OK`);
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
