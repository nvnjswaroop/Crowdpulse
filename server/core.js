// CrowdPulse core — analyze → cluster → score. No DB, no deps.
// ponytail: TF-IDF is recomputed per request over every report. O(n²) but n≈50
// for a demo. Swap in an inverted index if this ever sees real traffic.
import crypto from 'node:crypto';
import assert from 'node:assert/strict';

export const RADIUS_M = 400;
const WINDOW_H = 72;
const JOIN_AT = 0.5;
const W = { reporter: 0.45, text: 0.25, geo: 0.15, recency: 0.15 };
const SALT = process.env.DEVICE_SALT || 'crowdpulse-dev-salt';

export const CATEGORIES = ['garbage', 'water', 'streetlight', 'road', 'drainage', 'other'];

// Native words are matched as-is; `en` doubles as the normalization vocabulary
// so a Telugu "చెత్త" report and an English "waste" report share tokens.
const LEX = {
  garbage: { en: ['garbage', 'trash', 'waste', 'litter', 'dump', 'rubbish', 'dustbin', 'stink', 'smell', 'sweep'],
             nat: ['kachra', 'kooda', 'kuda', 'कचरा', 'कूड़ा', 'गंदगी', 'చెత్త', 'కుప్ప'] },
  water: { en: ['water', 'supply', 'tap', 'pipe', 'pipeline', 'leak', 'shortage', 'pressure', 'borewell', 'tank'],
           nat: ['pani', 'paani', 'neellu', 'neeru', 'पानी', 'नल', 'నీరు', 'నీళ్లు'] },
  streetlight: { en: ['streetlight', 'lamp', 'dark', 'bulb', 'pole', 'electricity', 'light'],
                 nat: ['batti', 'बत्ती', 'लाइट', 'దీపం', 'లైట్', 'విద్యుత్'] },
  road: { en: ['road', 'pothole', 'asphalt', 'crack', 'damaged', 'speed', 'breaker'],
          nat: ['sadak', 'gaddha', 'सड़क', 'गड्ढा', 'రోడ్డు', 'గుంత'] },
  drainage: { en: ['drain', 'drainage', 'sewer', 'sewage', 'gutter', 'overflow', 'stagnant', 'mosquito', 'manhole'],
              nat: ['naali', 'nali', 'नाली', 'सीवर', 'మురుగు', 'కాలువ'] },
};

const STOP = new Set(('the a an is are was were be been am to of in on at for and or not no with this that it ' +
  'its there here please sir madam very too also have has had do does did from near since past few days day ' +
  'hai hain koi nahi hua huaa').split(' '));

export function tokenize(s) {
  // \p{M} matters: Indic viramas and vowel signs are combining marks, not letters.
  // Dropping them shredded "చెత్త" and "कचरा" into single-character tokens.
  return String(s).toLowerCase().normalize('NFC')
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
    .split(/\s+/)
    .filter(t => t.length > 2 && !STOP.has(t));
}

function vectors(docs) { // [{id, toks}] -> Map(id -> Map(term -> weight))
  const df = new Map();
  for (const d of docs) for (const t of new Set(d.toks)) df.set(t, (df.get(t) || 0) + 1);
  const N = docs.length || 1;
  const out = new Map();
  for (const d of docs) {
    const tf = new Map();
    for (const t of d.toks) tf.set(t, (tf.get(t) || 0) + 1);
    const v = new Map();
    for (const [t, c] of tf) v.set(t, (1 + Math.log(c)) * (Math.log((N + 1) / ((df.get(t) || 0) + 1)) + 1));
    out.set(d.id, v);
  }
  return out;
}

const norm = v => Math.sqrt([...v.values()].reduce((s, x) => s + x * x, 0));
function cos(a, b) {
  if (!a || !b) return 0;
  let dot = 0;
  for (const [t, x] of a) { const y = b.get(t); if (y) dot += x * y; }
  const d = norm(a) * norm(b);
  return d ? dot / d : 0;
}
function centroidOf(vecs) {
  const c = new Map();
  for (const v of vecs) for (const [t, x] of v) c.set(t, (c.get(t) || 0) + x);
  return c;
}
export function haversine(a, b, c, d) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (c - a) * rad, dLng = (d - b) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a * rad) * Math.cos(c * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const hoursBetween = (isoA, isoB) => Math.abs(Date.parse(isoB) - Date.parse(isoA)) / 36e5;

// ~100 m of location blur, and device IDs are stored hashed, never raw.
const blur = x => Math.round(x * 1000) / 1000;
export const hashDevice = id => crypto.createHash('sha256').update(SALT + '|' + id).digest('hex').slice(0, 16);

export function analyzeRules(text) {
  const toks = tokenize(text);
  let best = { cat: 'other', hits: [] };
  for (const [cat, { en, nat }] of Object.entries(LEX)) {
    const words = [...en, ...nat];
    const hits = toks.filter(t => words.some(w => t === w || (w.length > 4 && t.startsWith(w))));
    if (hits.length > best.hits.length) best = { cat, hits };
  }
  // englishText keeps the real tokens (plus the category) instead of injecting a
  // whole synonym list — textSim then reflects actual lexical overlap, not a
  // constant, so the confidence breakdown means something.
  return {
    category: best.cat,
    englishText: [best.cat, ...toks].join(' ').trim(),
    keywords: [...new Set(best.hits)].slice(0, 8),
    urgency: best.hits.length >= 3 ? 'high' : best.hits.length ? 'normal' : 'low',
    aiMode: 'rules',
  };
}

async function analyzeLLM(text) {
  const res = await fetch(process.env.LLM_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.LLM_API_KEY || ''}` },
    body: JSON.stringify({
      model: process.env.LLM_MODEL || 'gpt-4o-mini',
      temperature: 0,
      messages: [
        { role: 'system', content: 'You normalize citizen complaint transcripts. Reply with JSON only, no prose, no code fences: ' +
            '{"category":"garbage|water|streetlight|road|drainage|other","englishText":"<=20 word English translation",' +
            '"keywords":["english","keywords"],"urgency":"low|normal|high"}' },
        { role: 'user', content: text },
      ],
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error('llm ' + res.status);
  const data = await res.json();
  const j = JSON.parse(String(data.choices?.[0]?.message?.content || '').replace(/```json|```/g, '').trim());
  return {
    category: CATEGORIES.includes(j.category) ? j.category : 'other',
    englishText: String(j.englishText || text).slice(0, 300),
    keywords: (Array.isArray(j.keywords) ? j.keywords : []).slice(0, 8).map(String),
    urgency: j.urgency || 'normal',
    aiMode: 'live',
  };
}

export async function analyze(text) {
  if ((process.env.AI_MODE || 'rules').toLowerCase() === 'live' && process.env.LLM_URL) {
    try { return await analyzeLLM(text); } catch { /* any failure: rules still answers */ }
  }
  return analyzeRules(text);
}

export const fresh = () => ({ reports: [], issues: [], seq: 0, issueSeq: 0 });

const toksOf = r => tokenize(r.englishText + ' ' + (r.keywords || []).join(' '));

export async function ingest(state, input) {
  const at = input.at || new Date().toISOString();
  const lat = blur(+input.lat), lng = blur(+input.lng);
  const a = await analyze(input.text);
  const report = {
    id: 'r' + (++state.seq), text: String(input.text).slice(0, 1000), lang: input.lang || 'en-IN',
    deviceId: hashDevice(input.deviceId), lat, lng, createdAt: at, ...a, issueId: null,
  };

  const docs = [...state.reports.map(r => ({ id: r.id, toks: toksOf(r) })), { id: '__new', toks: toksOf(report) }];
  const V = vectors(docs);
  const newV = V.get('__new');

  let best = null;
  for (const iss of state.issues) {
    if (iss.category !== report.category || iss.status === 'resolved') continue;
    const d = haversine(lat, lng, iss.centroid.lat, iss.centroid.lng);
    if (d > RADIUS_M) continue;
    const ageH = hoursBetween(iss.lastReportAt, at);
    if (ageH > WINDOW_H) continue;
    const members = state.reports.filter(r => r.issueId === iss.id).map(r => V.get(r.id)).filter(Boolean);
    const sim = cos(newV, centroidOf(members));
    const score = 0.4 * sim + 0.4 * (1 - d / RADIUS_M) + 0.2 * (1 - ageH / WINDOW_H);
    if (score >= JOIN_AT && (!best || score > best.score)) best = { iss, score };
  }

  if (best) {
    const iss = best.iss, n = iss.reportIds.length;
    iss.reportIds.push(report.id);
    report.issueId = iss.id;
    iss.centroid = { lat: (iss.centroid.lat * n + lat) / (n + 1), lng: (iss.centroid.lng * n + lng) / (n + 1) };
    iss.lastReportAt = at;
  } else {
    const iss = {
      id: 'i' + (++state.issueSeq), category: report.category, status: 'open',
      recurring: false, recurringOf: null,
      centroid: { lat, lng }, reportIds: [report.id], createdAt: at, lastReportAt: at,
    };
    report.issueId = iss.id;
    const old = state.issues.find(o => o.status === 'resolved' && o.category === iss.category &&
      haversine(lat, lng, o.centroid.lat, o.centroid.lng) <= RADIUS_M);
    if (old) { iss.recurring = true; iss.recurringOf = old.id; }
    state.issues.push(iss);
  }

  state.reports.push(report);
  return { report, issueId: report.issueId, joined: !!best, matchScore: best ? +best.score.toFixed(3) : null };
}

const band = c => (c < 40 ? 'Low' : c <= 70 ? 'Medium' : 'High');

function dayCounts(reports, now, days = 7) {
  const out = Array(days).fill(0);
  for (const r of reports) {
    const age = now - Date.parse(r.createdAt);
    const d = Math.floor(age / 864e5);
    if (d >= 0 && d < days) out[days - 1 - d] += 1;
  }
  return out;
}

function scored(state, V, now) {
  const byIssue = new Map();
  for (const r of state.reports) {
    if (!byIssue.has(r.issueId)) byIssue.set(r.issueId, []);
    byIssue.get(r.issueId).push(r);
  }
  return state.issues.map(iss => {
    const reps = byIssue.get(iss.id) || [];
    const devices = new Set(reps.map(r => r.deviceId));
    const c = centroidOf(reps.map(r => V.get(r.id)).filter(Boolean));
    // One report has nothing to agree with — reporting 1.0 here (cosine to its own
    // centroid) would make every lone report look confident. 0 keeps it honest.
    const sims = reps.length > 1 ? reps.map(r => cos(V.get(r.id), c)) : [0];
    const dists = reps.map(r => haversine(r.lat, r.lng, iss.centroid.lat, iss.centroid.lng));
    const parts = {
      reporterScore: 1 - Math.exp(-devices.size / 4),
      avgTextSim: sims.reduce((a, b) => a + b, 0) / (sims.length || 1),
      geoTightness: 1 - Math.min(dists.reduce((a, b) => a + b, 0) / (dists.length || 1) / 300, 1),
      recency: Math.exp(-hoursBetween(iss.lastReportAt, new Date(now).toISOString()) / 48),
    };
    // floor, not round: a confidence score should err low, never up
    const confidence = Math.floor(100 * (W.reporter * parts.reporterScore + W.text * parts.avgTextSim +
      W.geo * parts.geoTightness + W.recency * parts.recency));
    const in24 = reps.filter(r => now - Date.parse(r.createdAt) < 864e5).length;
    const prev24 = reps.filter(r => { const a = now - Date.parse(r.createdAt); return a >= 864e5 && a < 1.728e8; }).length;
    return {
      id: iss.id, category: iss.category, status: iss.status, recurring: iss.recurring,
      recurringOf: iss.recurringOf, centroid: iss.centroid, createdAt: iss.createdAt, lastReportAt: iss.lastReportAt,
      reportCount: reps.length, uniqueReporters: devices.size,
      confidence, band: band(confidence), parts, weights: W,
      emerging: in24 >= 5 && (in24 + 1) / (prev24 + 1) >= 3 && devices.size >= 4,
      last24h: in24, prev24h: prev24, ratio: +((in24 + 1) / (prev24 + 1)).toFixed(1),
      trend: dayCounts(reps, now), sample: reps[0]?.text || '',
      _reps: reps,
    };
  });
}

export function scoredIssues(state, now = Date.now()) {
  const V = vectors(state.reports.map(r => ({ id: r.id, toks: toksOf(r) })));
  return scored(state, V, now)
    .map(({ _reps, ...rest }) => rest)
    .sort((a, b) => (b.emerging - a.emerging) || (b.confidence - a.confidence));
}

export function issueDetail(state, id, now = Date.now()) {
  const V = vectors(state.reports.map(r => ({ id: r.id, toks: toksOf(r) })));
  const iss = scored(state, V, now).find(i => i.id === id);
  if (!iss) return null;
  const { _reps, ...rest } = iss;
  const c = centroidOf(_reps.map(r => V.get(r.id)).filter(Boolean));
  return {
    ...rest,
    reports: _reps.map(r => ({
      id: r.id, text: r.text, lang: r.lang, englishText: r.englishText, keywords: r.keywords,
      createdAt: r.createdAt, device: r.deviceId.slice(0, 6), aiMode: r.aiMode,
      sim: +cos(V.get(r.id), c).toFixed(2),
      dist: Math.round(haversine(r.lat, r.lng, iss.centroid.lat, iss.centroid.lng)),
    })).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)),
  };
}

export function stats(state, now = Date.now()) {
  return {
    totalReports: state.reports.length,
    last24h: state.reports.filter(r => now - Date.parse(r.createdAt) < 864e5).length,
    devices: new Set(state.reports.map(r => r.deviceId)).size,
    openIssues: state.issues.filter(i => i.status !== 'resolved').length,
    verified: state.issues.filter(i => i.status === 'verified').length,
    aiMode: (process.env.AI_MODE || 'rules').toLowerCase(),
  };
}

// ---- self-check: node server/core.js -------------------------------------
export async function demo() {
  const PIN = { lat: 15.9041, lng: 80.4674 };
  assert.equal(tokenize('చెత్త కుప్ప').length, 2, 'Telugu tokens must survive tokenization');
  assert.equal(tokenize('कचरा पड़ा').length, 2, 'Devanagari tokens must survive tokenization');
  const st = fresh();
  const five = [
    'There is a big pile of garbage near the school gate and it smells terrible',
    'Kachra pada hua hai market ke paas, koi utha nahi raha',
    'చెత్త కుప్ప రోడ్డు పక్కన పడేసి ఉంది',
    'Dustbin overflowing behind the bus stop for three days',
    'People are dumping waste on the empty plot next to the temple',
  ];
  for (const [i, text] of five.entries()) {
    await ingest(st, { text, ...PIN, deviceId: 'dev-' + i, at: new Date(Date.now() - (5 - i) * 6e4).toISOString() });
  }
  const g = st.issues.filter(i => i.category === 'garbage');
  assert.equal(g.length, 1, 'five garbage sentences must be one issue');
  assert.equal(g[0].reportIds.length, 5);

  // different category at the same pin must NOT join
  await ingest(st, { text: 'No water supply in our street since two days', ...PIN, deviceId: 'dev-z' });
  assert.equal(st.issues.length, 2, 'water must not join garbage');
  assert.equal(st.issues[1].category, 'water');

  const v = scoredIssues(st).find(i => i.id === st.issues[0].id);
  assert.ok(v.confidence >= 0 && v.confidence <= 100);
  assert.equal(v.uniqueReporters, 5);
  assert.equal(v.band, band(v.confidence));

  // water ramp over 24h -> emerging
  const st2 = fresh();
  for (let i = 0; i < 18; i++) {
    await ingest(st2, { text: 'Water supply not coming, pipeline problem', ...PIN,
      deviceId: 'd' + (i % 6), at: new Date(Date.now() - (23 - i) * 36e5).toISOString() });
  }
  const w = scoredIssues(st2)[0];
  assert.equal(w.reportCount, 18);
  assert.equal(w.uniqueReporters, 6);
  assert.equal(w.emerging, true, '18 reports in 24h with none the day before is emerging');
  assert.ok(w.ratio >= 3);

  // recurring: resolved issue 5 days old, same spot, same category
  const st3 = fresh();
  await ingest(st3, { text: 'garbage dump on the corner', ...PIN, deviceId: 'a', at: new Date(Date.now() - 5 * 864e5).toISOString() });
  st3.issues[0].status = 'resolved';
  await ingest(st3, { text: 'garbage again at the corner', ...PIN, deviceId: 'b' });
  assert.equal(st3.issues[1].recurring, true, 'reappearance near a resolved issue is recurring');

  // privacy: coordinates blurred, device hashed
  const rep = st.reports[0];
  assert.equal(rep.lat, blur(PIN.lat));
  assert.equal(rep.deviceId.length, 16);
  assert.notEqual(rep.deviceId, 'dev-0');

  // live mode must degrade, not die
  process.env.AI_MODE = 'live';
  process.env.LLM_URL = 'http://127.0.0.1:1/nope';
  const fallback = await analyze('garbage everywhere');
  delete process.env.AI_MODE; delete process.env.LLM_URL;
  assert.equal(fallback.aiMode, 'rules', 'llm failure falls back to rules');

  console.log('core: all checks passed');
  console.log(`  five demo sentences -> 1 issue · confidence ${v.confidence} (${v.band})`);
  console.log(`  water ramp -> emerging=${w.emerging ?? w.emerging}, ratio ${w.ratio}x, ${w.uniqueReporters} devices`);
}

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('/core.js')) {
  demo().catch(e => { console.error(e); process.exit(1); });
}
