// Phone alerts through the browser's own push service (Apple, Google or Mozilla). No outside packages.
//   node cleaning/push.mjs register   picks up phones that tapped "Turn on alerts"
//   node cleaning/push.mjs send       sends the alert update.mjs saved, plus a hello to new phones
// Phones hand over their address encrypted, through a private mailbox topic. Everything saved here
// (subs.json) is encrypted with a key made from the CLEANING_CONFIG secret. Logs are public, so they say little.
import crypto from 'node:crypto';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const FILE = new URL('subs.json', import.meta.url), b64 = x => Buffer.from(x).toString('base64url'), un = x => Buffer.from(x, 'base64url');
const HOSTS = /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
export const idOf = endpoint => crypto.createHash('sha256').update(endpoint).digest('base64url').slice(0, 16);

const vaultKey = cfg => crypto.createHash('sha256').update('subs|' + cfg.topic + '|' + Object.values(cfg.feeds).join('|')).digest();
function open(key, x) {
  const raw = un(x.ct), d = crypto.createDecipheriv(key.length === 16 ? 'aes-128-gcm' : 'aes-256-gcm', key, un(x.iv));
  d.setAuthTag(raw.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(raw.subarray(0, -16)), d.final()]).toString('utf8'));
}
export function load(cfg) {
  if (existsSync(FILE)) return open(vaultKey(cfg), JSON.parse(readFileSync(FILE, 'utf8')));
  const {privateKey} = crypto.generateKeyPairSync('ec', {namedCurve: 'P-256'}), fresh = {jwk: privateKey.export({format: 'jwk'}), subs: []};
  save(cfg, fresh);
  return fresh;
}
function save(cfg, data) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', vaultKey(cfg), iv), text = JSON.stringify(data);
  const ct = Buffer.concat([c.update(text.padEnd(Math.ceil(text.length / 8192) * 8192)), c.final(), c.getAuthTag()]);
  writeFileSync(FILE, JSON.stringify({iv: b64(iv), ct: b64(ct)}) + '\n');
}
const pub = jwk => Buffer.concat([Buffer.from([4]), un(jwk.x), un(jwk.y)]);
// What the page needs to know. It goes inside the encrypted schedule.
export const info = cfg => { const d = load(cfg); return {key: b64(pub(d.jwk)), box: cfg.topic, on: d.subs.map(s => idOf(s.endpoint)).sort()}; };

// Message encryption: RFC 8291 and RFC 8188. Only the phone can read it.
export function seal(sub, text) {
  const e = crypto.createECDH('prime256v1'), mine = e.generateKeys(), theirs = un(sub.keys.p256dh), salt = crypto.randomBytes(16);
  const hk = (ikm, s, i, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, s, i, n));
  const ikm = hk(e.computeSecret(theirs), un(sub.keys.auth), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, mine]), 32);
  const c = crypto.createCipheriv('aes-128-gcm', hk(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), hk(ikm, salt, 'Content-Encoding: nonce\0', 12));
  const size = Buffer.alloc(4); size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([mine.length]), mine, c.update(text), c.update(Buffer.from([2])), c.final(), c.getAuthTag()]);
}
export function sign(jwk, endpoint, site) {
  const part = o => b64(JSON.stringify(o)), body = part({typ: 'JWT', alg: 'ES256'}) + '.' + part({aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: site});
  const sig = crypto.sign('sha256', Buffer.from(body), {key: crypto.createPrivateKey({key: jwk, format: 'jwk'}), dsaEncoding: 'ieee-p1363'});
  return `vapid t=${body}.${b64(sig)}, k=${b64(pub(jwk))}`;
}
async function deliver(data, sub, msg) {
  for (let n = 0; n < 3; n++) {
    try {
      const res = await fetch(sub.endpoint, {method: 'POST', body: seal(sub, JSON.stringify(msg)), signal: AbortSignal.timeout(15000), headers: {
        authorization: sign(data.jwk, sub.endpoint, 'https://d3lynn.github.io/Speed-time/cleaning/'), 'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream', ttl: '86400', urgency: msg.soon ? 'high' : 'normal'}});
      if (res.ok) return 'ok';
      if (res.status === 404 || res.status === 410) return 'gone';
      if (res.status < 500 && res.status !== 429) return 'refused ' + res.status;
    } catch {}
    await new Promise(ok => setTimeout(ok, 4000 * (n + 1)));
  }
  return 'failed';
}
const good = s => {
  if (process.env.PUSH_TEST === '1') return !!s?.keys;
  try { const u = new URL(s.endpoint); return u.protocol === 'https:' && HOSTS.test(u.hostname) && un(s.keys.p256dh).length === 65 && un(s.keys.auth).length === 16; } catch { return false; }
};

async function main() {
  const cfg = JSON.parse(Buffer.from(process.env.CLEANING_CONFIG.trim(), 'base64').toString('utf8')), data = load(cfg);
  const NEW = process.env.ALERT_FILE + '.new';
  if (process.argv[2] === 'register') {
    let lines = [];
    try {
      const res = await fetch(`${process.env.BOX_URL || 'https://ntfy.sh/'}${cfg.topic}/json?poll=1&since=12h`, {signal: AbortSignal.timeout(20000)});
      if (res.ok) lines = (await res.text()).trim().split('\n').slice(-200);
    } catch { console.log('Mailbox not reachable'); }
    const fresh = [];
    for (const l of lines) for (const k of cfg.keys) {
      let s; // only someone with a private link can write a message that opens here
      try { s = open(un(k), JSON.parse(JSON.parse(l).message)); } catch { continue; }
      if (good(s) && !data.subs.some(x => x.endpoint === s.endpoint) && data.subs.length < 20) {
        data.subs.push({endpoint: s.endpoint, keys: {p256dh: s.keys.p256dh, auth: s.keys.auth}, who: cfg.keys.indexOf(k)});
        fresh.push(idOf(s.endpoint));
      }
      break;
    }
    if (fresh.length) { save(cfg, data); writeFileSync(NEW, JSON.stringify(fresh)); }
    console.log(fresh.length ? 'New phone added' : 'No new phones');
    return;
  }
  const alert = existsSync(process.env.ALERT_FILE) ? JSON.parse(readFileSync(process.env.ALERT_FILE, 'utf8')) : null;
  const fresh = existsSync(NEW) ? JSON.parse(readFileSync(NEW, 'utf8')) : [], dead = [], result = [];
  for (const s of data.subs) {
    const msgs = [];
    if (fresh.includes(idOf(s.endpoint))) msgs.push({title: 'Alerts are on', body: 'You’ll get a message here when the cleaning schedule changes.', soon: true});
    if (alert) msgs.push(alert);
    for (const m of msgs) { const r = await deliver(data, s, m); result.push(r); if (r === 'gone') { dead.push(s); break; } }
  }
  if (dead.length) { data.subs = data.subs.filter(s => !dead.includes(s)); save(cfg, data); }
  console.log(result.length ? 'Alerts: ' + result.join(', ') : 'Nothing to send');
  if (result.length && !result.includes('ok') && !result.every(r => r === 'gone')) process.exit(1);
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
