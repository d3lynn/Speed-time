// Builds weather/snow.json: Steamboat Resort report + nearby USDA SNOTEL stations.
// Runs hourly in GitHub Actions (see .github/workflows/snow.yml).
import fs from 'node:fs';
import { chromium } from 'playwright';

const OUT = new URL('../snow.json', import.meta.url);
const STATIONS = ['457:CO:SNTL', '825:CO:SNTL', '709:CO:SNTL']; // Dry Lake, Tower, Rabbit Ears

async function snotel(id) {
  const url = `https://wcc.sc.egov.usda.gov/reportGenerator/view_csv/customSingleStationReport/hourly/${id}%7Cid=%22%22%7Cname/-168,0/SNWD::value,WTEQ::value`;
  const txt = await (await fetch(url)).text();
  const name = (txt.match(/^#\s+(.+?)\s+\(\d+\)\s*$/m) || [])[1] || id;
  const num = v => (v === undefined || v.trim() === '' ? null : Number(v));
  const rows = txt.split('\n')
    .filter(l => /^\d{4}-\d\d-\d\d \d\d:\d\d,/.test(l))
    .map(l => { const [d, s, w] = l.split(','); return [d, num(s), num(w)]; });
  return { name, rows };
}

async function resort() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
      viewport: { width: 1280, height: 1600 },
    });
    await page.goto('https://www.steamboat.com/the-mountain/mountain-report', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => /mid-mountain base/i.test(document.body.innerText), null, { timeout: 45000 });
    await page.waitForTimeout(1500);
    const t = await page.evaluate(() => document.body.innerText);
    const n = re => { const m = t.match(re); return m ? Number(m[1]) : null; };
    const s = re => { const m = t.match(re); return m ? m[1].trim() : null; };
    const r = {
      mid: n(/mid[- ]mountain base is (\d+(?:\.\d+)?)/i) ?? n(/(\d+(?:\.\d+)?)\s*(?:in\s*)?(?:cm\s*)?\n+\s*mid-mountain base/i),
      summit: n(/summit base is (\d+(?:\.\d+)?)/i),
      new24: n(/last 24 hour:\s*(\d+(?:\.\d+)?)/i),
      new48: n(/last 48 hour:\s*(\d+(?:\.\d+)?)/i),
      new72: n(/(\d+(?:\.\d+)?)"?\s*\n+\s*3-day/i),
      season: n(/season total:\s*(\d+(?:\.\d+)?)/i),
      conditions: s(/conditions:\s*([^\n]+)/i),
      lifts: s(/(\d+\s*\/\s*\d+)\s*\n+\s*open lifts/i),
      trails: s(/(\d+\s*\/\s*\d+)\s*\n+\s*open trails/i),
      date: s(/((?:january|february|march|april|may|june|july|august|september|october|november|december) \d{1,2}, \d{4})\s*-/i),
    };
    return r;
  } finally { await browser.close(); }
}

const old = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
const out = { updated: null, resort: null, snotel: {} };
try { out.resort = await resort(); } catch (e) { console.error('resort failed:', e.message); out.resort = old.resort || null; if (out.resort) out.resort.stale = true; }
for (const id of STATIONS) {
  try { out.snotel[id] = await snotel(id); } catch (e) { console.error(id, 'failed:', e.message); out.snotel[id] = old.snotel?.[id] || null; }
}
console.log(JSON.stringify(out.resort), Object.entries(out.snotel).map(([k, v]) => `${k} ${v?.name} ${v?.rows?.length}`).join(' | '));
const same = JSON.stringify({ ...old, updated: null }) === JSON.stringify(out);
out.updated = new Date().toISOString();
if (!same || !old.updated || Date.now() - Date.parse(old.updated) > 6 * 3600e3) fs.writeFileSync(OUT, JSON.stringify(out));
