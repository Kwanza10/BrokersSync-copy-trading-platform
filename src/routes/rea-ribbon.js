'use strict';
const express = require('express');
const env = require('../config/env');
const db = require('../lib/db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { makeStore } = require('../services/reaRibbonStore');
const { normalizeBar, MAX_DELAY_MS, STREAM, VERSION } = require('../services/reaRibbonPaper');

const router = express.Router();
// DB pool is resolved only on a request, not during app boot.
const store = makeStore({ connect: () => db.getPool().connect(), query: (...args) => db.query(...args) });
const strongAuth = () => typeof env.jwtSecret === 'string' && env.jwtSecret.length >= 32 &&
  !/^(dev-secret|replace_with|change-me)/i.test(env.jwtSecret);
const accountGuard = (req, res, next) => {
  if (!strongAuth()) return res.status(503).json({ error: 'Paper strategy requires a strong server JWT secret.' });
  if (typeof req.user.sub !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.user.sub))
    return res.status(403).json({ error: 'A persisted owner account is required.' });
  next();
};
const admin = [requireAuth, requireAdmin, accountGuard];
const safely = fn => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try { await fn(req, res); }
  catch (_) {
    // No incoming token, broker information or raw SQL errors in logs.
    res.status(503).json({ error: 'Paper strategy storage unavailable; no broker orders sent.' });
  }
};

router.get('/status', ...admin, safely(async (req, res) => {
  const { enabled, state } = await store.status(req.user.sub);
  const stale = state.lastBarCloseMs == null || Date.now() - state.lastBarCloseMs > 300000 + MAX_DELAY_MS;
  res.json({ mode: 'PAPER', execution: false, source: STREAM, version: VERSION,
    enabled, health: !enabled ? 'PAUSED' : stale ? 'WAITING_FOR_BAR' : 'RECEIVING',
    state, costs: 'gross-before-costs' });
}));
router.post('/start', ...admin, safely(async (req, res) => {
  const paperToken = await store.start(req.user.sub);
  res.status(201).json({ mode: 'PAPER', execution: false, paperToken });
}));
router.post('/pause', ...admin, safely(async (req, res) => {
  await store.pause(req.user.sub);
  res.json({ mode: 'PAPER', execution: false, enabled: false });
}));

// Dedicated paper ingestion. Never accepts brokerage auth, account IDs,
// order size, order instructions, or calls any broker/copy queue service.
router.post('/bar', safely(async (req, res) => {
  if (!strongAuth()) return res.status(503).json({ error: 'Paper strategy unavailable.' });
  const token = req.body && req.body.paperToken;
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token))
    return res.status(401).json({ error: 'Invalid paper feed token.' });
  const bar = normalizeBar(req.body);
  if (!bar) return res.status(400).json({ error: 'Invalid paper bar; standard OANDA:XAUUSD 5m confirmed bars only.' });
  const result = await store.ingest(token, bar);
  res.status(result.code).json({ mode: 'PAPER', execution: false, result: result.result });
}));

module.exports = router;
