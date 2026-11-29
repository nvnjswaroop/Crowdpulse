# CrowdPulse — deck

Text-first on purpose: the judging brief says the words are read, not the pictures.
Six slides; slides 4–6 map one-to-one to the three required sections.

---

## 1. CrowdPulse

**Many voices, one issue.**

Speak a civic problem in English, Hindi or Telugu. CrowdPulse groups it with the
neighbours already reporting the same thing, and tells a ward officer which
problems are *forming* — not which tickets are oldest.

---

## 2. Problem and solution

**The problem.** A broken streetlight, a garbage pile, a dry tap: each is reported
by one person, into a form nobody reads, and disappears. Municipal dashboards show
tickets. Nobody sees the pattern forming, so nothing gets fixed until it is a crisis.

**The solution.** Three things happen to every voice report:

- It is normalised into one issue per real-world problem. Five strangers, three
  languages, the same street, the same week → one issue that says *5 reports from
  5 devices*.
- It is scored honestly: `0.45·unique reporters + 0.25·text agreement +
  0.15·geo tightness + 0.15·recency`, shown as a breakdown, never as "confirmed".
- It is compared with that area's own baseline, so a jump from 2 reports a day to
  18 in 24 hours raises an **EMERGING** flag before anyone files a complaint by hand.

A resolved issue that reappears nearby is flagged **recurring** — memory a
complaint box does not have.

---

## 3. Who it is for

**Primary user:** the ward officer or municipal engineer who decides what gets fixed
this week. Today they work from ticket queues sorted by age. CrowdPulse sorts by
*what is changing*, which is the question they actually answer.

**Secondary user:** the citizen who will not fill a form — low literacy, a shared
smartphone, 22 scheduled languages. They speak; they never type.

**How many of them.** India has roughly 4,800 urban local bodies. Larger cities take
in thousands of civic complaints a month; a single ward takes in hundreds across a
handful of categories — exactly the volume this clustering is built for. The
addressable wedge is the ~100 million urban Indians who use a smartphone daily and
have never filed a municipal complaint.

---

## 4. What it depends on

| Dependency | What happens if it gets costly or stops |
|---|---|
| **Wispr Flow** (dictation) | Already optional. The same textarea accepts the browser's own Web Speech API, so the product works with Flow removed. The demo shows both. |
| **An LLM** (one call per report: category, English text, keywords) | Off by default. `AI_MODE=rules` runs a keyword normalizer in English/Hindi/Telugu with no network and no key — that is what the submitted container runs. Live mode is one switch, and any error or 8-second timeout falls back to rules, so a dead API cannot break the app. |
| **Map tiles** (OpenStreetMap) | No key, no billing. Fine at demo scale; a real deployment self-hosts a PMTiles extract of India or moves to a paid provider — a config change, not a rewrite. |
| **Storage** | One JSON file today, so the build starts with one command and no database. The store is one module with `load`/`save`; Postgres is a contained change behind those two functions. |
| **Hosting** | One Node process, ~80 MB RAM, a free 1 GB VM. Nothing needs a managed service. |

The honest summary: the only hard dependency is a Node runtime. Everything that
could cost money is off by default and degrades to a working app.

---

## 5. Launch plan

**Week 1 — one ward, one officer.** One ward in Bapatla (the demo town), onboard one
ward officer, run it as a shadow system beside their existing complaint register.
Success = the officer opens CrowdPulse before the register three mornings in a row.

**Weeks 2–4 — the citizen side without an app.** WhatsApp voice notes and a
missed-call line: a citizen speaks in their language, the same pipeline transcribes
and clusters. No install, no form, no data cost — that is how the next hundred users
arrive.

**Month 2 — prove the flag is right.** Measure precision on the emerging signal: of
the issues flagged EMERGING, how many did the ward actually treat as urgent? Publish
that number. A civic tool lives or dies on whether the alert is trusted.

**Month 3+ — the second city.** Only after one ward shows repeat use. Then a
municipal pilot priced per ward per month, with the data export the officer already
wants for their monthly report.

---

## 6. Links

- Code: github.com/nvnjswaroop/Crowdpulse — `docker compose up --build`, no keys needed
- Demo video: <YouTube link>
- Built voice-first with Wispr Flow: this deck, the README and the build prompts were dictated.
