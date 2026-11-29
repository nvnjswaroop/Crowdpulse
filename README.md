# CrowdPulse

**An early-warning system for civic problems, not another complaint box.**
Many voices, one issue — anonymous, voice-first, and honest about how sure it is.

Wispr hackathon round 2 · civic services track.

![dashboard](docs/dashboard.png)

Report page and the confidence breakdown: `docs/report.png`, `docs/issue-detail.png`.

Pitch deck: **`DECK.pdf`** (text source in `DECK.md`, print layout in `deck-print.html`).

---

## Run it with Docker (one command, no keys)

```bash
docker compose up --build      # then open http://localhost:3000
```

That is the whole setup. No `.env`, no API key, no database, no external service.
`AI_MODE=rules` is the default inside the container, so the app is fully working on
first boot; a model key is only needed if you deliberately switch to live analysis.
Reports persist in a named volume (`crowdpulse-data`).

---

## Run it (3 commands)

```bash
npm run setup      # installs server + web deps
npm run seed       # OPTIONAL: 46 demo reports -> 13 issues (a clean run starts empty)
npm run dev        # API on :4000, UI on http://localhost:5173
```

No database to install, no API key needed. Everything runs offline on
keyword rules; a single JSON file is the whole store. A fresh clone starts with
zero reports and zero devices — seeding is a separate, explicit step for demos.

Production single-process mode: `npm start` (builds the UI, serves it from :4000).

Self-check of the clustering/scoring logic: `npm test`.

---

## The demo (what the video shows)

Open http://localhost:5173, press **Report**, and dictate these one at a time
(the last two in Hindi / Telugu — switch the language chip first):

1. There is a big pile of garbage near the school gate and it smells terrible
2. Kachra pada hua hai market ke paas, koi utha nahi raha
3. చెత్త కుప్ప రోడ్డు పక్కన పడేసి ఉంది
4. Dustbin overflowing behind the bus stop for three days
5. People are dumping waste on the empty plot next to the temple

After each one, the banner reports how many **others** are already on that issue.
Five reports, three languages, one issue — no form, no account, no duplicate tickets.

Then open **Dashboard**: the water issue shows 25 reports from 14 devices, High
confidence, and an **EMERGING** flag at 3.2× the previous day. Click any issue for
the confidence breakdown, *why these were grouped*, and the 7-day trend.

> Re-run `npm run seed` right before recording — the emerging windows are relative
> to now, and an old seed looks empty.

---

## How Wispr Flow is used

Flow dictates into any text field, so the report box is a plain `<textarea>` and
Flow types into it directly. During the build, this README, the deck copy and the
prompts used to write the code were dictated with Flow. The in-app 🎙 button is
Chrome's Web Speech API, so the same app works for someone who does not have Flow
installed — Flow is the good path, not a dependency.

---

## How it works

```
transcript ──► analyze ──► cluster ──► score ──► dashboard
              (rules|LLM)  (leader)   (heuristics)
```

**Analyze.** One LLM call per report returns `{category, englishText, keywords,
urgency}`. If `AI_MODE=rules` (the default) or the call fails or times out, a
keyword normalizer covering English, Hindi and Telugu answers instead — an API
error can never kill the demo.

**Cluster.** Online leader clustering: a report joins the best open issue of the
same category within 400 m and 72 h, otherwise it opens a new one.

```
match = 0.4·textSim + 0.4·(1 − dist/400m) + 0.2·(1 − age/72h)     join if ≥ 0.5
```

`textSim` is TF-IDF cosine over `englishText` + keywords. The LLM does not do the
clustering — it is slow and non-deterministic.

**Score.** Four signals, weights visible in the UI:

```
reporterScore = 1 − exp(−uniqueReporters / 4)
geoTightness  = 1 − min(avgDistToCentroid / 300m, 1)
recency       = exp(−hoursSinceLastReport / 48)
confidence    = 100·(0.45·reporterScore + 0.25·avgTextSim + 0.15·geoTightness + 0.15·recency)
```

Band: `<40` Low · `40–70` Medium · `>70` High. `emerging` when a locality gets
≥5 reports in 24 h, ≥3× the day before, from ≥4 devices.

These are **heuristics, not probabilities**. The UI says "Medium confidence (58)",
never "confirmed". Only an admin can mark an issue Verified, and that is a human
decision the system does not make for itself.

**Recurring.** A new issue within 400 m of a previously *resolved* issue of the
same category is flagged recurring — memory the complaint box does not have.

---

## Privacy

No accounts. The device ID is random, kept in `localStorage`, and stored only as a
salted SHA-256 prefix — enough to count unique reporters and rate-limit, not enough
to identify anyone. Coordinates are blurred to 3 decimals (~110 m) before they touch
the database. The transcript is stored; the audio never is.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | liveness + counters |
| GET | `/api/issues` | scored issues, sorted emerging-first |
| GET | `/api/issues/:id` | detail: member reports, similarities, breakdown, trend |
| PATCH | `/api/issues/:id` | `{status: open\|verified\|resolved}` (admin) |
| POST | `/api/reports` | `{text, lat, lng, deviceId, lang}` → issue + `othersCount` |
| POST | `/api/__reload` | dev only: reload `data/db.json` after re-seeding |

If `ADMIN_TOKEN` is set, `PATCH` requires an `x-admin-token` header — otherwise the
admin buttons are open, which is fine for a demo and not for a public URL.

## Deploy on a 1 GB Ubuntu VM (Azure)

The app is one Node process and one JSON file, so a free 1 GB box is plenty.
Measured footprint: ~80 MB RSS idle, no database, no tile server.

```bash
# 0) one-time: swap, because a 1 GB box will OOM during `vite build` without it
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

# 1) node 20+
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs git

# 2) code + deps + build
git clone https://github.com/<you>/crowdpulse.git ~/crowdpulse
cd ~/crowdpulse && npm run setup && npm run build

# 3) run it as a service
sudo cp deploy/crowdpulse.service /etc/systemd/system/
sudo sed -i "s/ADMIN_TOKEN=change-me/ADMIN_TOKEN=$(openssl rand -hex 16)/" /etc/systemd/system/crowdpulse.service
sudo sed -i "s/DEVICE_SALT=change-me/DEVICE_SALT=$(openssl rand -hex 16)/" /etc/systemd/system/crowdpulse.service
sudo systemctl daemon-reload && sudo systemctl enable --now crowdpulse
curl -s localhost:4000/api/health
```

Then open port 4000 to the world: Azure portal → your VM → **Networking** →
Add inbound port rule → destination port `4000`, protocol TCP, source Any.
The app is now at `http://<vm-public-ip>:4000`.

Notes that matter on a small box:

- `MemoryMax=400M` in the unit stops a runaway from taking sshd down with it.
- The JSON store lives on the VM's disk, so it survives restarts — unlike a PaaS
  with an ephemeral filesystem. `data/` is gitignored: the app boots empty and
  stays empty until someone reports something. Nothing is fabricated at boot.
- No TLS. Fine for a hackathon link; put Caddy in front if you want https:// and a
  domain (2 MB of RAM, `caddy reverse-proxy --from your.domain --to :4000`).
- Re-seeding before a demo: `cd ~/crowdpulse && npm run seed && curl -X POST localhost:4000/api/__reload`.

## Map coverage

The basemap is OpenStreetMap raster tiles: every state, district and pin code in
India, no API key, no billing, no self-hosted tile server. The map opens on the
whole country and fits itself to wherever the data is — one town zooms to the town,
reports from six states show six states. Seeded data covers Bapatla in depth plus
Delhi, Mumbai, Kolkata, Guwahati and Chennai, so the national view is not empty.

If you want a self-hosted India basemap instead (offline demos, no tile policy):
MapLibre GL + a Protomaps PMTiles extract of India served as a static file from this
same Express app works well, and needs no tile server — but the extract is a
1–2 GB download and a MapLibre rewrite of `MapView`, so it is a day of work, not an
evening. The Leaflet + OSM path above answers "all of India" today.

## Hackathon rules (checked against hackos.scaler.com/wispr, 29 Nov 2026)

- Solo entry, five theme tracks, civic services is track 01 — matches.
- "Voice is the main way in, built hands-free with Wispr Flow": the report box is a
  plain textarea so Flow dictates straight into it, and this README, the deck and the
  build prompts were dictated with Flow. See *How Wispr Flow is used* above.
- Any Indian language: English, Hindi and Telugu ship in the rules normalizer and the
  dictation chip; adding a language is one entry in `LEX` (server/core.js).
- Rounds: Round 1 closes 29 Nov 23:59 IST. **Round 2 build is submitted 30 Nov 23:59**,
  one problem statement for everyone. One submission only.
- Round 2 build checklist (from the participant dashboard), point by point:

| Requirement | Where |
|---|---|
| Public GitHub project | github.com/nvnjswaroop/Crowdpulse |
| `docker-compose.yml`, one command | `docker compose up --build` — verified: builds, boots, serves on :3000 |
| Port exposes the app, not a default page | `3000:3000` → CrowdPulse UI (checked: title, JS asset, `/api/health` all 200) |
| Starts with no secret keys | verified. `AI_MODE=rules` is the default; no key is read unless you opt in |
| `.env.example` with placeholders, starts without `.env` | `.env.example` committed; container boots with no `.env` |
| ~300+ lines written during the hackathon | 1,228 lines across 8 source files, plus the self-check in `server/core.js` |
| Video ≤ 3 min, public or unlisted | to record — script in the original plan, 6 beats |
| Deck as PDF, text-first, covering problem/solution, users, dependencies, launch | `DECK.md` — six sections in exactly that order |

## Known limits

- One JSON file, whole-file rewrite, no locking. Fine for a demo; SQLite or Postgres
  when there is real concurrency.
- TF-IDF is recomputed per request (O(n²), n≈50). Swap for an index if it grows.
- A sentence that touches two domains ("drain water on the road") lands on the first
  matching category. Live mode with an LLM resolves this properly.
- Rate limit and rate-limit state are in memory and reset on restart.
