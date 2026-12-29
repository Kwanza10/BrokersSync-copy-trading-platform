'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const env = require('../src/config/env');
const db = require('../src/lib/db');
const { BAR_MS, STREAM, VERSION } = require('../src/services/reaRibbonPaper');

// In-memory SQL contract double. No database, credentials or external
// network is used by the CI suite. Actual PostgreSQL must be verified prior
// to production rollout; this exercises the real Express routes/store.
function makeDb() {
  let users = new Map(), bars = new Map(), controls = [];
  let save = null;
  let failUpdate = false;
  const clone = x => JSON.parse(JSON.stringify(x));
  const rows = (...rows) => ({ rows: rows.map(clone) });
  const query = async (sql, p = []) => {
    sql = sql.trim().replace(/\s+/g, ' ');
    if (sql === 'BEGIN') { save = [structuredClone(users), structuredClone(bars), structuredClone(controls)]; return rows(); }
    if (sql === 'COMMIT') { save = null; return rows(); }
    if (sql === 'ROLLBACK') { if (save) [users, bars, controls] = save; save = null; return rows(); }
    if (sql.startsWith('SET LOCAL')) return rows();
    if (sql.startsWith('INSERT INTO rea_ribbon_paper_streams')) {
      users.set(p[0], { user_id:p[0], token_hash:p[1], state:users.get(p[0])?.state || JSON.parse(p[2]) }); return rows();
    }
    if (sql.startsWith('SELECT token_hash IS NOT NULL')) {
      const u = users.get(p[0]); return u ? rows({ enabled: !!u.token_hash, state:u.state }) : rows();
    }
    if (sql.startsWith('SELECT user_id, state')) {
      const u = [...users.values()].find(u => u.token_hash === p[0]); return u ? rows({ user_id:u.user_id, state:u.state }) : rows();
    }
    if (sql.startsWith('SELECT state FROM')) {
      const u = users.get(p[0]); return u ? rows({ state:u.state }) : rows();
    }
    if (sql.startsWith('SELECT payload FROM')) {
      const b = bars.get(p[0] + ':' + p[1]); return b ? rows({ payload:b.payload }) : rows();
    }
    if (sql.startsWith('INSERT INTO rea_ribbon_paper_bars')) {
      const key = p[0] + ':' + p[1];
      assert.ok(!bars.has(key));
      bars.set(key, { payload: JSON.parse(p[2]), events: JSON.parse(p[3]) }); return rows();
    }
    if (sql.startsWith('INSERT INTO rea_ribbon_paper_controls')) {
      controls.push(JSON.parse(p[1])); return rows();
    }
    if (sql.startsWith('UPDATE rea_ribbon_paper_streams SET token_hash = NULL')) {
      const u = users.get(p[0]); u.token_hash = null; u.state = JSON.parse(p[1]); return rows();
    }
    if (sql.startsWith('UPDATE rea_ribbon_paper_streams SET state=')) {
      if (failUpdate) { failUpdate = false; throw Error('synthetic database failure'); }
      users.get(p[0]).state = JSON.parse(p[1]); return rows();
    }
    throw Error('unexpected SQL');
  };
  return { query, connect: async () => ({ query, release() {} }), failNext: () => { failUpdate = true; },
    inspect: () => ({ users, bars, controls }) };
}

test('HTTP paper receiver: admin-only control, token auth, replay, rollback, pause and reissue', async t => {
  const previousSecret = env.jwtSecret;
  const previousQuery = db.query;
  const previousGetPool = db.getPool;
  const fake = makeDb();
  env.jwtSecret = 'test-secret-only-not-production-0123456789';
  db.query = fake.query;
  db.getPool = () => fake;
  const app = express();
  app.use(express.json());
  app.use('/api/rea-ribbon', require('../src/routes/rea-ribbon'));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    env.jwtSecret = previousSecret; db.query = previousQuery; db.getPool = previousGetPool;
  });
  const url = 'http://127.0.0.1:' + server.address().port + '/api/rea-ribbon';
  const admin = jwt.sign({ sub:'11111111-1111-4111-8111-111111111111', email: env.adminEmails[0] }, env.jwtSecret);
  const other = jwt.sign({ sub:'22222222-2222-4222-8222-222222222222', email: 'not-admin@example.invalid' }, env.jwtSecret);
  async function call(path, method = 'GET', body, token) {
    const res = await fetch(url + path, { method, headers:{ 'content-type':'application/json',
      ...(token ? { authorization:'Bearer ' + token } : {}) }, ...(body ? { body:JSON.stringify(body) } : {}) });
    return { code:res.status, body:await res.json() };
  }
  assert.equal((await call('/status')).code, 401);
  assert.equal((await call('/start', 'POST', {}, other)).code, 403);
  const initial = await call('/status', 'GET', null, admin);
  assert.equal(initial.body.health, 'PAUSED');
  const first = await call('/start', 'POST', {}, admin);
  assert.equal(first.code, 201); assert.equal(first.body.execution, false);
  const paperToken = first.body.paperToken;
  assert.match(paperToken, /^[a-f0-9]{64}$/);
  const now = Date.now();
  const bar = { version:VERSION, symbol:STREAM, minutes:5, confirmed:true, side:1,
    barCloseMs:Math.floor(now / BAR_MS) * BAR_MS, open:2000, high:2000.5, low:1999.5, close:2000, atr14:1, tickSize:0.01 };
  // Make arrival independent of the real clock's position inside a 5m bar.
  const dateNow = Date.now;
  Date.now = () => bar.barCloseMs + 1000;
  t.after(() => { Date.now = dateNow; });
  assert.equal((await call('/bar', 'POST', bar)).code, 401);
  assert.equal((await call('/bar', 'POST', {...bar, paperToken:'f'.repeat(64)})).code, 401);
  assert.equal((await call('/bar', 'POST', {...bar, paperToken, qty:1})).code, 400);
  assert.equal((await call('/bar', 'POST', {...bar, paperToken, barCloseMs:bar.barCloseMs + BAR_MS})).code, 400);
  fake.failNext();
  assert.equal((await call('/bar', 'POST', {...bar, paperToken})).code, 503);
  assert.equal(fake.inspect().bars.size, 0, 'failed state update rolls back ledger');
  const accepted = await call('/bar', 'POST', {...bar, paperToken});
  assert.equal(accepted.body.result, 'ACCEPTED'); assert.equal(accepted.body.execution, false);
  assert.equal((await call('/bar', 'POST', {...bar, paperToken})).body.result, 'DUPLICATE');
  assert.equal((await call('/bar', 'POST', {...bar, paperToken, side:-1})).code, 409);
  const status = (await call('/status', 'GET', null, admin)).body;
  assert.equal(status.state.bars, 1); assert.equal(status.state.pending.side, 1);
  assert.equal(status.state.position, null);
  assert.ok(!JSON.stringify(status).includes(paperToken));
  assert.ok(!JSON.stringify([...fake.inspect().bars.values()]).includes(paperToken));
  assert.ok(!JSON.stringify([...fake.inspect().users.values()]).includes(paperToken));
  assert.equal((await call('/pause', 'POST', {}, admin)).body.enabled, false);
  assert.equal((await call('/bar', 'POST', {...bar, paperToken})).code, 401);
  assert.equal((await call('/status', 'GET', null, admin)).body.state.cancelled, 1);
  assert.equal(fake.inspect().controls.length, 1);
  const rotated = (await call('/start', 'POST', {}, admin)).body.paperToken;
  assert.notEqual(rotated, paperToken);
  assert.equal((await call('/bar', 'POST', {...bar, paperToken:rotated})).body.result, 'DUPLICATE');
  assert.equal((await call('/status', 'GET', null, admin)).body.state.bars, 1);
  env.jwtSecret = 'dev-secret-change-me';
  const weakAdmin = jwt.sign({ sub:'11111111-1111-4111-8111-111111111111', email:env.adminEmails[0] }, env.jwtSecret);
  assert.equal((await call('/start', 'POST', {}, weakAdmin)).code, 503);
});
