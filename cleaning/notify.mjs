// Sends the alert that update.mjs saved, if there is one. Prints nothing about it, because logs are public.
import {existsSync, readFileSync} from 'node:fs';
const file = process.env.ALERT_FILE;
if (!file || !existsSync(file)) { console.log('No alert'); process.exit(0); }
for (let n = 0; n < 4; n++) {
  try {
    const res = await fetch(process.env.ALERT_URL || 'https://ntfy.sh/', {method: 'POST', body: readFileSync(file, 'utf8'), signal: AbortSignal.timeout(15000)});
    if (res.ok) { console.log('Alert sent'); process.exit(0); }
  } catch {}
  await new Promise(ok => setTimeout(ok, 5000 * (n + 1)));
}
console.log('Alert failed'); process.exit(1);
