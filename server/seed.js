// Seed a believable town. Timestamps are relative to NOW — re-run right before
// recording or the "emerging" windows look empty.
process.env.AI_MODE = 'rules'; // never burn 40 LLM calls (or 2 minutes) seeding
import { ingest, fresh, scoredIssues } from './core.js';
import { save } from './store.js';

const H = 36e5, now = Date.now();
const iso = h => new Date(now - h * H).toISOString();
const jitter = (base, m) => base + (Math.random() - 0.5) * (m / 111320); // metres -> degrees

const P = {
  water:    { lat: 15.9062, lng: 80.4690 },  // one locality, the ramp
  garbage1: { lat: 15.8985, lng: 80.4612 },  // ~900 m from the map centre, so live demo reports never join it
  garbage2: { lat: 15.9097, lng: 80.4721 },
  light1:   { lat: 15.9008, lng: 80.4702 },
  light2:   { lat: 15.9081, lng: 80.4633 },
  road1:    { lat: 15.9052, lng: 80.4668 },
  drain1:   { lat: 15.9033, lng: 80.4714 },
};

const state = fresh();
let dev = 0;
const device = () => 'seed-device-' + (dev++ % 14);

async function add(text, spot, h, lang = 'en-IN', spread = 40) {
  return ingest(state, {
    text, lang, deviceId: device(),
    lat: jitter(spot.lat, spread), lng: jitter(spot.lng, spread), at: iso(h),
  });
}

// --- recurring: a garbage issue was resolved five days ago, dumping starts again
// (created first, and 120h back, so today's reports open a NEW issue that gets flagged)
const RECUR = ['Waste piles up beside the school wall every week',
  'Nobody has collected the rubbish from the school wall for days',
  'Trash dumped at the school wall corner again'];
for (let i = 0; i < RECUR.length; i++) await add(RECUR[i], P.garbage1, 120 - i, 'en-IN', 25);
const recurringOf = state.issues[state.issues.length - 1].id;
state.issues[state.issues.length - 1].status = 'resolved';
state.issues[state.issues.length - 1].statusChangedAt = iso(96);

// --- water supply ramp: 2 -> 5 -> 18 over three days (25 reports, 14 devices)
const WATER = [
  'No water supply in our street since morning',
  'पानी नहीं आ रहा है, नल सूखा है',
  'నీళ్లు రావడం లేదు, ట్యాప్ ఖాళీగా ఉంది',
  'Water pressure is very low, tank is empty',
  'Pipeline leak near the water tank, supply stopped',
];
for (let i = 0; i < 2; i++) await add(WATER[i], P.water, 68 - i * 6, i ? 'hi-IN' : 'en-IN');
for (let i = 0; i < 5; i++) await add(WATER[(i + 1) % 5], P.water, 46 - i * 4, i === 1 ? 'te-IN' : 'en-IN');
for (let i = 0; i < 18; i++) await add(WATER[i % 5], P.water, 23 - i * 1.2, i % 4 === 0 ? 'te-IN' : 'en-IN');

// --- garbage: two neighbourhoods, five reports today
// Deliberately worded differently from the five live demo sentences in the README.
const GARBAGE = [
  'Waste dumped near the vegetable market, flies are everywhere',
  'कूड़ा उठाने वाला तीन दिन से नहीं आया, बदबू फैल रही है',
  'Garbage bins near the community hall have not been emptied',
  'Someone is throwing household waste into the storm drain',
  'చెత్త రోజుల తరబడి తీయలేదు, పక్కన పడేసి ఉంది',
];
for (let i = 0; i < 3; i++) await add(GARBAGE[i], P.garbage1, 9 - i * 2.5, i === 1 ? 'hi-IN' : 'en-IN');
for (let i = 3; i < 5; i++) await add(GARBAGE[i], P.garbage2, 5 - i, i === 4 ? 'te-IN' : 'en-IN');

// today: dumping restarts at that same corner -> new issue flagged recurring
await add('Garbage is piling up at the same corner again, it was cleaned last week', P.garbage1, 2, 'en-IN', 60);

// --- streetlights: two on one pole-line, one elsewhere
await add('Streetlight not working since three days, the whole lane is dark', P.light1, 30);
await add('Two streetlights are off near the community hall', P.light1, 27, 'en-IN', 70);
await add('बत्ती जल नहीं रही है, रात में अंधेरा रहता है', P.light2, 11, 'hi-IN');

// --- road + drainage, small and scattered
await add('Big pothole on the main road, two-wheelers are skidding', P.road1, 20);
await add('Road is damaged near the junction after the rains', P.road1, 19, 'en-IN', 55);
await add('Drain is overflowing and water is stagnant, mosquitoes breeding', P.drain1, 8);
await add('सीवर ओवरफ्लो हो रहा है, बदबू आ रही है', P.drain1, 6, 'hi-IN', 30);

// --- national spread: the same engine picks up reports anywhere in India
const CITIES = [
  { name: 'Delhi',    lat: 28.6139, lng: 77.2090 },
  { name: 'Mumbai',   lat: 19.0760, lng: 72.8777 },
  { name: 'Kolkata',  lat: 22.5726, lng: 88.3639 },
  { name: 'Guwahati', lat: 26.1445, lng: 91.7362 },
  { name: 'Chennai',  lat: 13.0827, lng: 80.2707 },
];
const NATIONAL = [
  'Streetlight not working near the market, the lane is dark and unsafe',
  'Drain is blocked and water is stagnant after the rain',
  'Garbage has not been collected from the ward for four days',
  'Water supply pipeline is leaking on the main road',
  'Big pothole near the bus depot, two-wheelers keep skidding',
];
for (const [i, c] of CITIES.entries()) await add(NATIONAL[i], c, 6 + i * 9, 'en-IN', 120);

save(state);

const view = scoredIssues(state);
console.log(`seeded ${state.reports.length} reports · ${state.issues.length} issues · ${new Set(state.reports.map(r => r.deviceId)).size} devices`);
for (const i of view) {
  console.log(`  ${i.id} ${i.category.padEnd(11)} ${String(i.reportCount).padStart(2)} reports/${String(i.uniqueReporters).padStart(2)} devices ` +
    `${i.band}(${i.confidence})${i.emerging ? ' EMERGING ' + i.ratio + 'x' : ''}${i.recurring ? ' RECURRING' : ''} [${i.status}]`);
}
