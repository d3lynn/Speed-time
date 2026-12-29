// Updates data.json, the encrypted schedule. No secrets live in this file.
// On GitHub: CLEANING_CONFIG (a repo secret) holds the calendar links, everyone's keys and the alert topic.
//   Logs there are public, so this prints no units, dates or links in that mode.
// By hand: CLEANING_KEYS=key1,key2 node cleaning/update.mjs unit1.json unit2.json unit10.json
//   Each input is a Google Calendar list_events result.
// Add --early=UNIT when a guest has left early and the calendar hasn't caught up.
import {webcrypto as wc} from 'node:crypto';
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
const FILE = new URL('data.json', import.meta.url), UNITS = [1, 2, 10];
const cfg = process.env.CLEANING_CONFIG ? JSON.parse(Buffer.from(process.env.CLEANING_CONFIG.trim(), 'base64').toString('utf8')) : null;
const keys = (cfg ? cfg.keys.join() : process.env.CLEANING_KEYS || '').split(',').map(k => k.trim()).filter(Boolean);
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
if (!cfg && files.length !== 3) throw new Error('Give three calendar files');
// Airbnb's own feed is fresher than Google's copy, so a Google run never overrides a recent Airbnb one.
if (!cfg && prev.src === 'airbnb' && Date.now() - Date.parse(prev.checked) < 6 * 36e5) { console.log('NO CHANGE: GitHub is handling updates'); process.exit(0); }
const wait = ms => new Promise(ok => setTimeout(ok, ms));
async function feed(url) {
  for (let n = 0; ; n++) try {
    const res = await fetch(url, {headers: {'user-agent': 'Mozilla/5.0 (calendar sync)', accept: 'text/calendar'}, signal: AbortSignal.timeout(20000)});
    const t = await res.text();
    if (!res.ok || !t.includes('BEGIN:VCALENDAR') || !t.includes('END:VCALENDAR')) throw new Error('status ' + res.status);
    const day = (e, name) => (e.match(new RegExp(`^${name}[^:\\r\\n]*:(\\d{4})(\\d\\d)(\\d\\d)`, 'm')) || []).slice(1).join('-');
    return t.replace(/\r?\n[ \t]/g, '').split('BEGIN:VEVENT').slice(1).filter(e => /^SUMMARY[^:\r\n]*:\s*Reserved/mi.test(e))
      .map(e => [day(e, 'DTSTART'), day(e, 'DTEND')]).filter(s => s[0] && s[1]).sort();
  } catch (e) { if (n > 2) throw e; await wait(5000 * (n + 1)); }
}
const stop = why => {
  const hours = (Date.now() - Date.parse(prev.checked)) / 36e5;
  console.log(why); // one bad read is normal; only a long gap should fail and email the owner
  process.exit(hours > 6 ? 1 : 0);
};
let feeds;
if (cfg) try {
  const all = () => Promise.all(UNITS.map(unit => feed(cfg.feeds[unit])));
  feeds = await all(); await wait(+process.env.CLEANING_WAIT || 15000);
  if (JSON.stringify(feeds) !== JSON.stringify(await all())) stop('Two reads disagreed. Trying again next time.');
} catch { stop('Could not read the calendars.'); }
const cleans = [], note = [];
let removed = prev.removed.filter(r => r.out >= today);
// Guests who left early: {unit, from, was, out}. Kept until the old checkout day passes, in case the calendar lags.
const early = (prev.early || []).filter(e => e.was >= today);
const told = (process.argv.find(a => a.startsWith('--early=')) || '').slice(8);
const tomorrow = new Date(Date.parse(today + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
const leftEarly = (unit, from, was) => {
  if (early.some(e => e.unit === unit && e.from === from)) return;
  early.push({unit, from, was, out: hour < 18 ? today : tomorrow, at});
  note.push(`LEFT EARLY unit ${unit}, was ${was}`);
};
UNITS.forEach((unit, i) => {
  const d = cfg ? {} : JSON.parse(readFileSync(files[i], 'utf8'));
  if (!cfg && (!d.summary || d.nextPageToken)) throw new Error(`Unit ${unit}: incomplete read`);
  const stays = cfg ? feeds[i] : (d.events || []).filter(e => e.status !== 'cancelled' && /^\s*reserved/i.test(e.summary || '') && e.start?.date && e.end?.date).map(e => [e.start.date, e.end.date]);
  const mine = prev.cleans.filter(c => c.unit === unit && c.out >= today);
  if (!stays.length && mine.length > 1) { if (cfg) stop('A calendar came back empty.'); throw new Error(`Unit ${unit}: calendar came back empty`); }
  if (told === String(unit)) {
    const now = stays.find(s => s[0] < today && s[1] > today);
    if (!now) throw new Error(`Unit ${unit}: nobody is staying there now`);
    leftEarly(unit, ...now);
  }
  // A stay under way that got shorter or vanished means the guest is gone and the unit needs a clean.
  for (const c of mine) if (!c.early && c.from && c.from < today && c.out > today) {
    const s = stays.find(x => x[0] === c.from);
    if (!s || s[1] <= today) leftEarly(unit, c.from, c.out);
  }
  const gone = early.filter(e => e.unit === unit), live = stays.filter(s => !gone.some(e => e.from === s[0]));
  for (const e of gone) if (e.out >= today && !live.some(s => s[1] === e.out)) cleans.push({unit, from: e.from, out: e.out, arrive: live.some(s => s[0] === e.out), at: e.at, early: true});
  for (const [from, out] of live) {
    if (out < today) continue;
    const was = mine.find(c => c.out === out && !c.early);
    if (!was && out === today && hour >= 15) continue;
    if (!was && !first) { note.push(`NEW unit ${unit} ${out}`); removed = removed.filter(r => r.unit !== unit || r.out !== out); }
    cleans.push({unit, from, out, arrive: live.some(s => s[0] === out), at: was ? was.at || 0 : first ? 0 : at});
  }
  for (const c of mine) if (!c.early && !cleans.some(n => n.unit === unit && n.out === c.out) && !gone.some(e => e.was === c.out)) {
    if (c.out === today) cleans.push(c); // never drop today's cleaning
    else { removed.push({unit, out: c.out, at}); note.push(`CANCELED unit ${unit} ${c.out}`); }
  }
});
cleans.sort((a, b) => a.out < b.out ? -1 : a.out > b.out ? 1 : a.unit - b.unit);
const same = JSON.stringify([cleans, removed, early]) === JSON.stringify([prev.cleans.filter(c => c.out >= today), prev.removed, prev.early || []]);
const publish = !same || (cfg && prev.src !== 'airbnb') || Date.now() - Date.parse(prev.checked) > 3 * 36e5 || process.argv.includes('--force');
if (publish) {
  const text = JSON.stringify({checked: new Date().toISOString(), staleHours: 12, src: cfg ? 'airbnb' : 'google', who: process.env.CLEANING_WHO || prev.who || '', cleans, removed, early});
  const pad = Buffer.from(text.padEnd(Math.ceil(text.length / 8192) * 8192)); // hides how many bookings there are
  const inner = wc.getRandomValues(new Uint8Array(16)), box = await enc(inner, pad);
  box.keys = [];
  for (const k of keys) box.keys.push(await enc(un(k), inner));
  writeFileSync(FILE, JSON.stringify(box) + '\n');
}
// Phone alerts go to a file outside the repo. The workflow sends them after the push works.
if (cfg?.topic && process.env.ALERT_FILE && (note.length || prev.src !== 'airbnb')) {
  const say = o => o === today ? 'today' : new Date(o + 'T12:00:00Z').toLocaleDateString('en-US', {timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric'});
  const lines = note.map(n => {
    const [, kind, unit, d] = n.match(/^(NEW|CANCELED|LEFT EARLY) unit (\d+),?(?: was)? (\S+)$/);
    if (kind !== 'LEFT EARLY') return `${kind === 'NEW' ? 'New cleaning' : 'Canceled'}: Unit ${unit}, ${say(d)}.`;
    const e = early.find(x => x.unit === +unit && x.was === d);
    return `Clean Unit ${unit} ${say(e.out)}, not ${say(d)}. The guest left early.`;
  });
  if (prev.src !== 'airbnb') lines.unshift('Cleaning alerts are on. You will get a message here when the schedule changes.');
  const soon = early.some(e => e.at === at) || cleans.some(c => c.at === at && c.out <= tomorrow) || removed.some(r => r.at === at && r.out <= tomorrow);
  const night = hour < 7 || hour >= 21;
  writeFileSync(process.env.ALERT_FILE, JSON.stringify({topic: cfg.topic, title: early.some(e => e.at === at) ? 'A guest left early' : 'Cleaning schedule changed',
    message: lines.join('\n'), priority: night ? 2 : soon ? 5 : 3}));
}
console.log(publish ? 'PUBLISH' : 'NO CHANGE', ...(cfg ? [] : [cleans.length, 'cleanings;', note.join('; ') || 'nothing new']));
