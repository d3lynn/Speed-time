// Updates data.json, the encrypted schedule. No secrets live in this file.
// CLEANING_KEYS=key1,key2 node cleaning/update.mjs unit1.json unit2.json unit10.json
// Each input is a Google Calendar list_events result. Each key opens the schedule for one person.
import {webcrypto as wc} from 'node:crypto';
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
const FILE = new URL('data.json', import.meta.url), UNITS = [1, 2, 10];
const keys = (process.env.CLEANING_KEYS || '').split(',').map(k => k.trim()).filter(Boolean);
if (!keys.length || keys.some(k => !/^[\w-]{22}$/.test(k))) throw new Error('CLEANING_KEYS is missing or wrong');
const un = t => Buffer.from(t, 'base64url'), imp = k => wc.subtle.importKey('raw', k, 'AES-GCM', false, ['encrypt', 'decrypt']);
const dec = async (k, x) => Buffer.from(await wc.subtle.decrypt({name: 'AES-GCM', iv: un(x.iv)}, await imp(k), un(x.ct)));
const enc = async (k, buf) => {
  const iv = wc.getRandomValues(new Uint8Array(12));
  return {iv: Buffer.from(iv).toString('base64url'), ct: Buffer.from(await wc.subtle.encrypt({name: 'AES-GCM', iv}, await imp(k), buf)).toString('base64url')};
};
async function read() {
  if (!existsSync(FILE)) return null;
  const box = JSON.parse(readFileSync(FILE, 'utf8'));
  for (const k of keys) for (const w of box.keys) {
    let inner;
    try { inner = await dec(un(k), w); } catch { continue; }
    return JSON.parse((await dec(inner, box)).toString('utf8'));
  }
  throw new Error('None of the keys open data.json');
}
const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: 'America/Denver', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit'}).formatToParts(new Date()).map(x => [x.type, x.value]));
const today = `${p.year}-${p.month}-${p.day}`, hour = +p.hour, at = Math.floor(Date.now() / 1000);
const files = process.argv.slice(2).filter(a => !a.startsWith('--')), old = await read(), first = !old, prev = old || {cleans: [], removed: [], checked: 0};
if (files.length !== 3) throw new Error('Give three calendar files');
const cleans = [], note = [];
let removed = prev.removed.filter(r => r.out >= today);
UNITS.forEach((unit, i) => {
  const d = JSON.parse(readFileSync(files[i], 'utf8'));
  if (!d.summary || d.nextPageToken) throw new Error(`Unit ${unit}: incomplete read`);
  const stays = (d.events || []).filter(e => e.status !== 'cancelled' && /^\s*reserved/i.test(e.summary || '') && e.start?.date && e.end?.date).map(e => [e.start.date, e.end.date]);
  const mine = prev.cleans.filter(c => c.unit === unit && c.out >= today);
  if (!stays.length && mine.length > 1) throw new Error(`Unit ${unit}: calendar came back empty`);
  const outs = new Set(stays.map(s => s[1]).filter(o => o >= today));
  for (const out of outs) {
    const was = mine.find(c => c.out === out);
    if (!was && out === today && hour >= 15) continue;
    if (!was && !first) { note.push(`NEW unit ${unit} ${out}`); removed = removed.filter(r => r.unit !== unit || r.out !== out); }
    cleans.push({unit, out, arrive: stays.some(s => s[0] === out), at: was ? was.at || 0 : first ? 0 : at});
  }
  for (const c of mine) if (!outs.has(c.out)) {
    if (c.out === today) cleans.push(c); // never drop today's cleaning
    else { removed.push({unit, out: c.out, at}); note.push(`CANCELED unit ${unit} ${c.out}`); }
  }
});
cleans.sort((a, b) => a.out < b.out ? -1 : a.out > b.out ? 1 : a.unit - b.unit);
const same = JSON.stringify([cleans, removed]) === JSON.stringify([prev.cleans.filter(c => c.out >= today), prev.removed]);
const publish = !same || Date.now() - Date.parse(prev.checked) > 3 * 36e5 || process.argv.includes('--force');
if (publish) {
  const text = JSON.stringify({checked: new Date().toISOString(), staleHours: 12, who: process.env.CLEANING_WHO || prev.who || '', cleans, removed});
  const pad = Buffer.from(text.padEnd(Math.ceil(text.length / 8192) * 8192)); // hides how many bookings there are
  const inner = wc.getRandomValues(new Uint8Array(16)), box = await enc(inner, pad);
  box.keys = [];
  for (const k of keys) box.keys.push(await enc(un(k), inner));
  writeFileSync(FILE, JSON.stringify(box) + '\n');
}
console.log(publish ? 'PUBLISH' : 'NO CHANGE', cleans.length, 'cleanings;', note.join('; ') || 'nothing new');
