// CrowdPulse API. One process, one JSON file, one LLM call per report.
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { ingest, scoredIssues, issueDetail, stats, CATEGORIES, hashDevice } from './core.js';
import { load, save } from './store.js';

// tiny .env reader (no dotenv dep)
if (fs.existsSync('.env')) {
  for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '').trim();
  }
}

const app = express();
app.use(express.json({ limit: '16kb' }));

let state = load();

// ponytail: in-memory rate limit, resets on restart. Move to the store if it
// ever needs to survive a deploy.
const hits = new Map();
const allow = deviceId => {
  const now = Date.now();
  const list = (hits.get(deviceId) || []).filter(t => now - t < 36e5);
  if (list.length >= 10) return false;
  list.push(now);
  hits.set(deviceId, list);
  return true;
};

const bad = (res, msg) => res.status(400).json({ error: msg });
// ponytail: unset ADMIN_TOKEN = open PATCH (fine for a demo). Set it before
// exposing this on a public URL and anyone can no longer verify/resolve.
const isAdmin = req => !process.env.ADMIN_TOKEN || req.get('x-admin-token') === process.env.ADMIN_TOKEN;

app.get('/api/health', (_req, res) => res.json({ ok: true, ...stats(state) }));

// dev convenience: after `npm run seed`, reload from disk instead of restarting
app.post('/api/__reload', (_req, res) => { state = load(); res.json(stats(state)); });

app.get('/api/issues', (_req, res) => res.json({ issues: scoredIssues(state), stats: stats(state) }));

app.get('/api/issues/:id', (req, res) => {
  const d = issueDetail(state, req.params.id);
  return d ? res.json(d) : res.status(404).json({ error: 'no such issue' });
});

app.patch('/api/issues/:id', (req, res) => {
  if (!isAdmin(req)) return res.status(401).json({ error: 'admin token required' });
  const status = req.body?.status;
  if (!['open', 'verified', 'resolved'].includes(status)) return bad(res, 'status must be open|verified|resolved');
  const iss = state.issues.find(i => i.id === req.params.id);
  if (!iss) return res.status(404).json({ error: 'no such issue' });
  iss.status = status;
  iss.statusChangedAt = new Date().toISOString();
  save(state);
  res.json(issueDetail(state, iss.id));
});

app.post('/api/reports', async (req, res, next) => {
  try {
    const { text, lat, lng, deviceId, lang } = req.body || {};
    if (typeof text !== 'string' || text.trim().length < 3 || text.length > 1000) return bad(res, 'text must be 3-1000 characters');
    if (!Number.isFinite(+lat) || Math.abs(+lat) > 90) return bad(res, 'bad lat');
    if (!Number.isFinite(+lng) || Math.abs(+lng) > 180) return bad(res, 'bad lng');
    if (typeof deviceId !== 'string' || deviceId.length < 8 || deviceId.length > 100) return bad(res, 'deviceId required (8-100 chars)');
    if (!allow(deviceId)) return res.status(429).json({ error: 'too many reports from this device, try again later' });

    const out = await ingest(state, { text: text.trim(), lat: +lat, lng: +lng, deviceId, lang });
    save(state);
    const view = scoredIssues(state).find(i => i.id === out.issueId);
    res.json({
      ok: true, joined: out.joined, matchScore: out.matchScore,
      othersCount: Math.max(0, view.uniqueReporters - 1),
      issue: view,
      report: { id: out.report.id, category: out.report.category, englishText: out.report.englishText, aiMode: out.report.aiMode },
    });
  } catch (e) { next(e); }
});

// Serve the built frontend if it exists, so `npm start` is a single process.
const dist = path.join(process.cwd(), 'web', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'internal error' });
});

const port = +process.env.PORT || 4000;
app.listen(port, () => console.log(`CrowdPulse API on http://localhost:${port} · ${CATEGORIES.length} categories · AI_MODE=${process.env.AI_MODE || 'rules'}`));
