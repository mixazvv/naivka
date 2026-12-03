const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../web/app.js'), 'utf8');
const writes = [];
const adopted = [];
const S = { mixedPort: 2080 };
const env = vm.createContext({ S, setTimeout, clearTimeout, refreshState() {}, toast() {},
  SubscriptionsUI: { adopt(value) { adopted.push(value); } },
  api(path, body) { return new Promise((resolve, reject) => writes.push({ port: body.mixedPort, resolve, reject })); }
});
vm.runInContext(source.slice(source.indexOf('let saveTimer'), source.indexOf('// ---------- опрос')), env);
(async () => {
  env.save(); const first = env.saveNow();
  S.mixedPort++; env.save(); const second = env.saveNow();
  assert.equal(writes.length, 1, 'overlapping writes');
  writes[0].resolve('old');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(writes[1].port, 2081);
  assert.deepEqual(adopted, [], 'stale response adopted');
  writes[1].resolve('new');
  assert.equal(await first, true); assert.equal(await second, true);
  env.save(); const failed = env.saveNow(); writes[2].reject(Error('disk full'));
  assert.equal(await failed, false);
  const retry = env.saveNow(); assert.equal(writes.length, 4);
  writes[3].resolve('retried'); assert.equal(await retry, true);
})().catch(err => { console.error(err); process.exitCode = 1; });
