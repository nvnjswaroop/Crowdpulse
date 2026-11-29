// JSON file store. ponytail: whole-file rewrite, no locking — fine for a demo
// with one writer; swap for SQLite/Mongo when there is real concurrency.
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.join(process.cwd(), 'data');
const FILE = path.join(DIR, 'db.json');

export function load() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); }
  catch { return { reports: [], issues: [], seq: 0, issueSeq: 0 }; }
}

export function save(state) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(state, null, 1));
}

export function reset() {
  save({ reports: [], issues: [], seq: 0, issueSeq: 0 });
}
