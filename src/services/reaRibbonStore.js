'use strict';
const crypto = require('crypto');
const { newState, checkFresh, simulateBar } = require('./reaRibbonPaper');

const hash = token => crypto.createHash('sha256').update(token).digest('hex');
const sameBar = (a, b) => Object.keys(b).every(k => a[k] === b[k]) && Object.keys(a).length === Object.keys(b).length;

function makeStore(pool) {
  async function transaction(fn) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // TradingView has a short HTTP timeout. Abort lock/statement waits,
      // roll back, and let a fresh delivery retry instead of queuing work.
      await client.query("SET LOCAL lock_timeout = '1200ms'");
      await client.query("SET LOCAL statement_timeout = '1800ms'");
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      throw err;
    } finally { client.release(); }
  }
  async function start(userId) {
    const token = crypto.randomBytes(32).toString('hex');
    await pool.query(`
      INSERT INTO rea_ribbon_paper_streams(user_id, token_hash, state)
      VALUES ($1, $2, $3::jsonb)
      ON CONFLICT(user_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, updated_at = NOW()`,
      [userId, hash(token), JSON.stringify(newState())]);
    return token; // one-time display; hash only in database
  }
  async function pause(userId) {
    await transaction(async client => {
      const found = await client.query('SELECT state FROM rea_ribbon_paper_streams WHERE user_id = $1 FOR UPDATE', [userId]);
      if (!found.rows[0]) return;
      const state = { ...found.rows[0].state };
      const events = [{ type: 'FEED_PAUSED' }];
      if (state.pending) {
        events.push({ type: 'PENDING_CANCELLED_PAUSE', pending: state.pending });
        state.cancelled++;
        state.pending = null;
      }
      if (state.position) {
        events.push({ type: 'POSITION_UNRESOLVED_PAUSE', position: state.position });
        state.unresolved++;
        state.position = null;
      }
      state.lastEvents = events;
      await client.query('INSERT INTO rea_ribbon_paper_controls(user_id, events) VALUES ($1,$2::jsonb)', [userId, JSON.stringify(events)]);
      await client.query('UPDATE rea_ribbon_paper_streams SET token_hash = NULL, state=$2::jsonb, updated_at=NOW() WHERE user_id=$1',
        [userId, JSON.stringify(state)]);
    });
  }
  async function status(userId) {
    const result = await pool.query('SELECT token_hash IS NOT NULL AS enabled, state FROM rea_ribbon_paper_streams WHERE user_id = $1', [userId]);
    return result.rows[0] || { enabled: false, state: newState() };
  }
  async function ingest(token, bar, now = Date.now()) {
    return transaction(async client => {
      // Serialize every bar, including across processes. Token rotation and
      // pause write the same row and cannot race a committed state change.
      const lookup = await client.query('SELECT user_id, state FROM rea_ribbon_paper_streams WHERE token_hash = $1 FOR UPDATE', [hash(token)]);
      const stream = lookup.rows[0];
      if (!stream) return { code: 401, result: 'INVALID_PAPER_TOKEN' };
      const known = await client.query('SELECT payload FROM rea_ribbon_paper_bars WHERE user_id = $1 AND bar_close_ms = $2', [stream.user_id, bar.barCloseMs]);
      if (known.rows[0]) return sameBar(known.rows[0].payload, bar)
        ? { code: 200, result: 'DUPLICATE' } : { code: 409, result: 'CONFLICTING_BAR' };
      if (!checkFresh(bar, now)) return { code: 400, result: 'STALE_OR_FUTURE_BAR' };
      if (stream.state.lastBarCloseMs !== null && bar.barCloseMs <= stream.state.lastBarCloseMs)
        return { code: 409, result: 'OUT_OF_ORDER_BAR' };
      if (stream.state.tickSize !== null && stream.state.tickSize !== bar.tickSize)
        return { code: 409, result: 'TICK_SIZE_CHANGED' };
      const next = simulateBar(stream.state, bar);
      await client.query('INSERT INTO rea_ribbon_paper_bars(user_id, bar_close_ms, payload, events) VALUES ($1,$2,$3::jsonb,$4::jsonb)',
        [stream.user_id, bar.barCloseMs, JSON.stringify(bar), JSON.stringify(next.lastEvents)]);
      await client.query('UPDATE rea_ribbon_paper_streams SET state=$2::jsonb, updated_at=NOW() WHERE user_id=$1',
        [stream.user_id, JSON.stringify(next)]);
      return { code: 200, result: 'ACCEPTED', events: next.lastEvents };
    });
  }
  return { start, pause, status, ingest };
}
module.exports = { makeStore };
