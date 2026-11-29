import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const HOME = { lat: 15.9041, lng: 80.4674 }; // demo default pin (Bapatla)
const INDIA = [22.9734, 78.6569];            // map opens on the whole country, then fits the data
const LANGS = [['en-IN', 'English'], ['hi-IN', 'हिन्दी'], ['te-IN', 'తెలుగు']];

const deviceId = () => {
  let d = localStorage.getItem('cp-device');
  if (!d) { d = crypto.randomUUID(); localStorage.setItem('cp-device', d); }
  return d;
};

const api = {
  async get(p) {
    const r = await fetch(p);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
    return j;
  },
  async send(method, p, body) {
    const r = await fetch(p, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
    return j;
  },
};

const ago = iso => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 6e4);
  if (m < 1) return 'just now';
  if (m < 60) return m + 'm ago';
  if (m < 1440) return Math.round(m / 60) + 'h ago';
  return Math.round(m / 1440) + 'd ago';
};

const colorOf = i => i.emerging ? 'amber' : i.status === 'resolved' ? 'grey'
  : i.confidence > 70 ? 'green' : i.confidence >= 40 ? 'yellow' : 'red';
const HEX = { amber: '#f59e0b', grey: '#64748b', green: '#22c55e', yellow: '#eab308', red: '#ef4444' };

function MapView({ issues = [], pin, onPick, onSelect, selectedId, height = 420 }) {
  const el = useRef(null), map = useRef(null), marks = useRef(null), pinMark = useRef(null);
  const fitted = useRef(false);
  const onPickRef = useRef(onPick), onSelectRef = useRef(onSelect);
  useEffect(() => { onPickRef.current = onPick; onSelectRef.current = onSelect; }, [onPick, onSelect]);

  useEffect(() => {
    if (map.current || !el.current) return;
    const m = L.map(el.current, { scrollWheelZoom: true }).setView(INDIA, 5);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors', maxZoom: 19,
    }).addTo(m);
    marks.current = L.layerGroup().addTo(m);
    pinMark.current = L.layerGroup().addTo(m);
    m.on('click', e => onPickRef.current && onPickRef.current({ lat: e.latlng.lat, lng: e.latlng.lng }));
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []);

  // First paint fits whatever the data covers: one town zooms to the town,
  // reports across states show the whole country. Does not re-fit while you pan.
  // animate:false on purpose — rAF is throttled in background tabs and in the
  // recorder, and a map frozen at the national view looks broken on video.
  useEffect(() => {
    if (!map.current || fitted.current || !issues.length) return;
    map.current.fitBounds(L.latLngBounds(issues.map(i => [i.centroid.lat, i.centroid.lng])).pad(0.3),
      { maxZoom: 13, animate: false });
    fitted.current = true;
  }, [issues]);

  // Selecting an issue jumps to it, so the list works from the national view.
  useEffect(() => {
    if (!map.current || !selectedId) return;
    const i = issues.find(x => x.id === selectedId);
    if (i) map.current.setView([i.centroid.lat, i.centroid.lng], Math.max(map.current.getZoom(), 13));
  }, [selectedId, issues]);

  // Report page: this map is about *your* pin, not the issue list — centre on it.
  useEffect(() => {
    if (map.current && pin && !issues.length) map.current.setView([pin.lat, pin.lng], 14);
  }, [pin, issues.length]);

  useEffect(() => {
    if (!map.current) return;
    marks.current.clearLayers();
    for (const i of issues) {
      const c = L.circle([i.centroid.lat, i.centroid.lng], {
        radius: 70 + Math.min(i.reportCount, 30) * 5, color: i.id === selectedId ? '#fff' : '#0b1220',
        weight: i.id === selectedId ? 2 : 1, fillColor: HEX[colorOf(i)], fillOpacity: i.id === selectedId ? 0.55 : 0.32,
      });
      c.bindTooltip(`${i.category} · ${i.reportCount} reports · ${i.band} ${i.confidence}`, { direction: 'top' });
      c.on('click', () => onSelectRef.current && onSelectRef.current(i.id));
      c.addTo(marks.current);
    }
  }, [issues, selectedId]);

  useEffect(() => {
    if (!map.current) return;
    pinMark.current.clearLayers();
    if (pin) L.circleMarker([pin.lat, pin.lng], { radius: 8, color: '#fff', weight: 2, fillColor: '#ef4444', fillOpacity: 1 }).addTo(pinMark.current);
  }, [pin]);

  return <div className="map" ref={el} style={{ height }} />;
}

function Bar({ label, value, weight }) {
  return (
    <div className="bar-row">
      <span className="bar-label">{label}<em>×{weight}</em></span>
      <div className="bar-track"><div className="bar-fill" style={{ width: `${Math.round(value * 100)}%` }} /></div>
      <span className="bar-value">{(value * 100).toFixed(0)}</span>
    </div>
  );
}

function IssueDetail({ id, onClose, onChanged }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    try { setD(await api.get('/api/issues/' + id)); } catch (e) { setErr(e.message); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const setStatus = async s => {
    try { setD(await api.send('PATCH', '/api/issues/' + id, { status: s })); onChanged(); }
    catch (e) { setErr(e.message); }
  };

  if (err) return <aside className="panel"><button className="x" onClick={onClose}>×</button><p className="err">{err}</p></aside>;
  if (!d) return <aside className="panel"><button className="x" onClick={onClose}>×</button><p className="muted">Loading…</p></aside>;

  return (
    <aside className="panel">
      <button className="x" onClick={onClose} aria-label="Close">×</button>
      <div className="row">
        <h2>{d.category}</h2>
        <span className={`pill ${d.status}`}>{d.status}</span>
        {d.recurring && <span className="pill recur">recurring</span>}
      </div>
      <p className="headline">
        <strong>{d.reportCount} reports</strong> from {d.uniqueReporters} devices · <strong>{d.band} confidence ({d.confidence})</strong>
        {d.ratio > 1 && <> · <strong>{d.ratio}×</strong> vs yesterday</>}
      </p>
      <p className="muted small">Heuristic score, not a probability. Only an admin can verify.</p>

      <h3>Why these were grouped</h3>
      <ul className="reports">
        {d.reports.map(r => (
          <li key={r.id}>
            <p>“{r.text}”</p>
            <div className="meta">
              <span>{r.lang}</span><span>device {r.device}</span><span>{ago(r.createdAt)}</span>
              <span>sim {r.sim}</span><span>{r.dist} m</span><span className="ai">{r.aiMode}</span>
            </div>
            {r.englishText && <p className="norm">→ {r.englishText}</p>}
          </li>
        ))}
      </ul>

      <h3>Confidence breakdown</h3>
      <Bar label="unique reporters" value={d.parts.reporterScore} weight={d.weights.reporter} />
      <Bar label="text similarity" value={d.parts.avgTextSim} weight={d.weights.text} />
      <Bar label="geo tightness" value={d.parts.geoTightness} weight={d.weights.geo} />
      <Bar label="recency" value={d.parts.recency} weight={d.weights.recency} />

      <h3>Last 7 days</h3>
      <div className="trend">
        {d.trend.map((n, k) => (
          <div key={k} className="trend-col" title={`${n} reports`}>
            <div className="trend-bar" style={{ height: `${Math.max(4, (n / Math.max(...d.trend, 1)) * 100)}%` }} />
            <span>{n}</span>
          </div>
        ))}
      </div>

      <div className="actions">
        <button onClick={() => setStatus('verified')} disabled={d.status === 'verified'}>Verify</button>
        <button onClick={() => setStatus('resolved')} disabled={d.status === 'resolved'}>Resolve</button>
        <button className="ghost" onClick={() => setStatus('open')} disabled={d.status === 'open'}>Reopen</button>
      </div>
    </aside>
  );
}

function ReportView({ issues, onSubmitted, goDashboard }) {
  const [text, setText] = useState('');
  const [lang, setLang] = useState('en-IN');
  const [pin, setPin] = useState(HOME);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [result, setResult] = useState(null);
  const [err, setErr] = useState('');
  const rec = useRef(null);
  const SR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

  const listen = () => {
    if (!SR) return;
    if (listening) { rec.current?.stop(); setListening(false); return; }
    const r = new SR();
    r.lang = lang; r.interimResults = true; r.continuous = false;
    r.onresult = e => {
      let out = '';
      for (let i = e.resultIndex; i < e.results.length; i++) out += e.results[i][0].transcript;
      acc += out;
      setText(t => (t ? t + ' ' : '') + out.trim() + ' ');
    };
    r.onerror = e => { setErr('mic: ' + e.error); setListening(false); };
    r.onend = () => setListening(false);
    rec.current = r;
    r.start();
    setListening(true);
    setErr('');
  };

  const submit = async e => {
    e.preventDefault();
    if (text.trim().length < 3) return setErr('Say or type a little more.');
    setBusy(true); setErr(''); setResult(null);
    try {
      const r = await api.send('POST', '/api/reports', { text: text.trim(), lat: pin.lat, lng: pin.lng, deviceId: deviceId(), lang });
      setResult(r);
      setText('');
      onSubmitted();
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  };

  return (
    <main className="report">
      <div className="card">
        <h1>Report an issue</h1>
        <p className="muted">Speak or type. No form, no account, no name.</p>

        <form onSubmit={submit}>
          <div className="langs" role="group" aria-label="Dictation language">
            {LANGS.map(([code, label]) => (
              <button type="button" key={code} className={lang === code ? 'chip on' : 'chip'} onClick={() => setLang(code)}>{label}</button>
            ))}
            <button type="button" className={listening ? 'mic on' : 'mic'} onClick={listen} disabled={!SR}
              title={SR ? 'Dictate' : 'This browser has no speech recognition — type instead'}>
              {listening ? '● listening…' : '🎙 speak'}
            </button>
          </div>

          <label htmlFor="txt" className="sr">Your report</label>
          <textarea id="txt" value={text} onChange={e => setText(e.target.value)} rows={4}
            placeholder="e.g. There is a big pile of garbage near the school gate and it smells terrible"
            aria-describedby="review" />
          <p id="review" className="muted small">Review and fix the transcript — this text is what gets analysed.</p>

          <div className="pinrow">
            <span className="muted small">Pin: {pin.lat.toFixed(4)}, {pin.lng.toFixed(4)} — tap the map to move it.</span>
            <button type="button" className="ghost small" onClick={() => navigator.geolocation?.getCurrentPosition(
              p => setPin({ lat: p.coords.latitude, lng: p.coords.longitude }),
              () => setErr('location denied — tap the map instead'))}>use my location</button>
          </div>
          <MapView pin={pin} onPick={setPin} height={200} />

          <button className="primary" disabled={busy}>{busy ? 'Sending…' : 'Send report'}</button>
        </form>

        {err && <p className="err" role="alert">{err}</p>}

        <div aria-live="polite">
          {result && (
            <div className={`result ${result.issue.emerging ? 'hot' : ''}`}>
              <p className="big">
                {result.othersCount > 0
                  ? <><strong>{result.othersCount} others</strong> reported this nearby</>
                  : <>You are the first to report this</>}
              </p>
              <p className="muted">
                {result.issue.category} · {result.issue.reportCount} reports from {result.issue.uniqueReporters} devices ·{' '}
                {result.issue.band} confidence ({result.issue.confidence}) · not verified
              </p>
              {result.report.englishText && <p className="norm">understood as: {result.report.englishText}</p>}
              <button className="ghost" onClick={goDashboard}>See it on the dashboard →</button>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

function Dashboard({ data, onSelect, selectedId }) {
  const { issues = [], stats = {} } = data || {};
  const emerging = issues.filter(i => i.emerging && i.status !== 'resolved');
  return (
    <>
      <section className="stats">
        <div><b>{stats.totalReports ?? 0}</b><span>reports</span></div>
        <div><b>{stats.last24h ?? 0}</b><span>last 24h</span></div>
        <div><b>{stats.devices ?? 0}</b><span>devices</span></div>
        <div><b>{stats.openIssues ?? 0}</b><span>open issues</span></div>
        <div><b>{stats.verified ?? 0}</b><span>verified</span></div>
        <div className="aimode"><b>{stats.aiMode ?? 'rules'}</b><span>analysis</span></div>
      </section>

      {emerging.length > 0 && (
        <div className="banner" role="status">
          <strong>Emerging:</strong>{' '}
          {emerging.map(i => `${i.category} — ${i.last24h} reports in 24h, ${i.ratio}× the day before`).join(' · ')}
        </div>
      )}

      <section className="dash">
        <MapView issues={issues} onSelect={onSelect} selectedId={selectedId} height={520} />
        <ol className="list">
          {issues.length === 0 && (
            <li className="empty" role="status">
              <strong>No reports yet.</strong>
              <p className="muted small">Open Report and say what is wrong — the first one starts an issue.</p>
            </li>
          )}
          {issues.map(i => (
            <li key={i.id} onClick={() => onSelect(i.id)} tabIndex={0} role="button"
              onKeyDown={e => e.key === 'Enter' && onSelect(i.id)} className={colorOf(i)}>
              <div className="row">
                <strong>{i.category}</strong>
                <span className={`pill ${i.status}`}>{i.status}</span>
                {i.recurring && <span className="pill recur">recurring</span>}
                {i.emerging && <span className="pill hot">emerging</span>}
              </div>
              <p className="muted small">
                {i.reportCount} reports from {i.uniqueReporters} devices · {i.band} confidence ({i.confidence}) · {ago(i.lastReportAt)}
              </p>
              <p className="sample">“{i.sample}”</p>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

export default function App() {
  const [tab, setTab] = useState('report');
  const [data, setData] = useState({ issues: [], stats: {} });
  const [sel, setSel] = useState(null);
  const [err, setErr] = useState('');

  const refresh = useCallback(async () => {
    try { setData(await api.get('/api/issues')); setErr(''); }
    catch (e) { setErr('API unreachable — is the server running? (' + e.message + ')'); }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 15000);
    return () => clearInterval(t);
  }, [refresh]);

  const issues = useMemo(() => data.issues || [], [data]);

  return (
    <div className="app">
      <header>
        <div className="brand"><span className="dot" /> CrowdPulse</div>
        <nav>
          <button className={tab === 'report' ? 'tab on' : 'tab'} onClick={() => setTab('report')}>Report</button>
          <button className={tab === 'dash' ? 'tab on' : 'tab'} onClick={() => setTab('dash')}>Dashboard</button>
        </nav>
        <span className="muted small">many voices → one issue</span>
      </header>

      {err && <p className="err top" role="alert">{err}</p>}

      {tab === 'report'
        ? <ReportView issues={issues} onSubmitted={refresh} goDashboard={() => setTab('dash')} />
        : <Dashboard data={data} onSelect={setSel} selectedId={sel} />}

      {sel && tab === 'dash' && <IssueDetail id={sel} onClose={() => setSel(null)} onChanged={refresh} />}
    </div>
  );
}
