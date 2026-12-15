// Weekly email to Maria (Natural Health Medicine): every post she made in the week before last
// (Monday–Sunday, so every post has been live at least 7 days at the Monday data refresh; Adelaide dates)
// on Instagram and Facebook, newest first, with the same columns as the dashboard table
// (outlier score = engagement ÷ that account's median engagement).
//
//   node maria-summary.mjs --preview   writes maria-summary-preview.html, sends nothing
//   node maria-summary.mjs             sends the email (needs GMAIL_SMTP_USER, GMAIL_SMTP_APP_PASSWORD, SUMMARY_TO)
// Addresses live in env / GitHub secrets only — this repo is public.
//
// Scoring, mapping and dedupe mirror index.html — keep them in sync.
import Papa from 'papaparse';
import nodemailer from 'nodemailer';
import { writeFileSync } from 'node:fs';

const ACCOUNTS = ['natural_health_medicine', 'naturalhealthmedicine']; // IG, FB
const CSV_URLS = [
  'https://docs.google.com/spreadsheets/d/e/2PACX-1vSrxfB_2zHHAthnBrGiyTvHp0Rg-zQ3lYCZZ02lO4cNtuDyk32B54IWCpUrNkMpRyJfA7ehXz8hpeG2/pub?output=csv',
  'https://docs.google.com/spreadsheets/d/e/2PACX-1vSrLbTQLJGNH9YAe2Cc3YAf_rfi0vylFGb7a00RwQVdimRO9J0vC7G3YvEoSRv_b-RDww_uk-Hvwudh/pub?output=csv',
];

// ── same logic as index.html ────────────────────────────────────────────────
const eng = r => (+r.likes || 0) + (+r.comments || 0) + (+r.shares || 0);
const median = a => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const tierOf = s => s >= 4 ? 'breakout' : s >= 2 ? 'replicable' : s >= 1.3 ? 'working' : 'normal';
// Dates: the scrape refreshes once a week (Sunday night → Monday) and re-reads the last 30 days of posts.
// The email covers the Mon–Sun week that ended 8 days before the most recent Monday, so even a Sunday post
// has had 7+ days to collect engagement. All dates are Adelaide dates (YYYY-MM-DD).
const adl = d => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Australia/Adelaide' });
const addDays = (ymd, k) => new Date(Date.parse(ymd + 'T00:00:00Z') + k * 86400000).toISOString().slice(0, 10);
function lastFullWeek() {
  const today = adl(Date.now());
  const lastMonday = addDays(today, -((new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7));
  return { start: addDays(lastMonday, -14), end: addDays(lastMonday, -8), refreshedTo: addDays(lastMonday, -1) };
}
const mapIG = r => ({ platform: 'instagram', account: r.ownerUsername || '', caption: (r.caption || '').slice(0, 200), url: r.url || '', timestamp: (r.timestamp || '').slice(0, 10), at: r.timestamp || '', likes: +r.likesCount || 0, comments: +r.commentsCount || 0, shares: 0 });
function fbAt(r) { if (r.time && /^\d{4}-\d{2}-\d{2}/.test(r.time)) return r.time; const ts = String(r.timestamp || ''); if (/^\d{10}$/.test(ts)) return new Date(+ts * 1000).toISOString(); if (/^\d{13}$/.test(ts)) return new Date(+ts).toISOString(); return ''; }
function fbDate(r) { if (r.time && /^\d{4}-\d{2}-\d{2}/.test(r.time)) return r.time.slice(0, 10); const ts = String(r.timestamp || ''); if (/^\d{10}$/.test(ts)) return new Date(+ts * 1000).toISOString().slice(0, 10); if (/^\d{13}$/.test(ts)) return new Date(+ts).toISOString().slice(0, 10); return ts.slice(0, 10); }
const mapFB = r => ({ platform: 'facebook', account: r.pageName || '', caption: (r.text || '').slice(0, 200), url: r.url || '', timestamp: fbDate(r), at: fbAt(r), likes: +r.likes || 0, comments: +r.comments || 0, shares: +r.shares || 0 });
const mapRow = r => 'ownerUsername' in r ? mapIG(r) : 'pageName' in r ? mapFB(r) : null;
function dedupe(rows) { const seen = new Map(); rows.forEach(r => { const k = (r.url || '').trim() || (r.account + '|' + r.caption + '|' + r.timestamp); const c = seen.get(k); if (!c || eng(r) > eng(c)) seen.set(k, r); }); return [...seen.values()]; }

async function load() {
  const out = [];
  for (const u of CSV_URLS) {
    const res = await fetch(u);
    if (!res.ok) throw new Error(`CSV fetch failed (${res.status})`);
    Papa.parse(await res.text(), { header: true, skipEmptyLines: true }).data.forEach(r => { const m = mapRow(r); if (m) out.push(m); });
  }
  return dedupe(out.map(r => ({ ...r, account: (r.account || '').trim() })).filter(r => r.account && r.account !== 'nan' && r.likes >= 0));
}

// ── email ───────────────────────────────────────────────────────────────────
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = x => { x = +x || 0; return x >= 1e6 ? (x / 1e6).toFixed(1) + 'M' : x >= 1000 ? (x / 1000).toFixed(1) + 'k' : '' + Math.round(x); };
// Dashboard pill colours, darkened for a white email background: [text, fill, border]
const PILL = { breakout: ['#C2185B', '#FFE3EC', '#F8B4CB'], replicable: ['#C75000', '#FFEEDD', '#FFC999'], working: ['#8A6D00', '#FFF6D6', '#F0DC8C'], normal: ['#555', '#F2F2F2', '#DDD'] };
const dmy = iso => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '';

function buildEmail(posts, week, correction) {
  const range = `${dmy(week.start)} – ${dmy(week.end)}`;
  const rows = posts.map(p => {
    const [fg, bg, bd] = PILL[p._tier];
    return `<tr>
      <td style="padding:10px 6px;border-bottom:1px solid #eee;font-size:13px;white-space:nowrap"><span style="display:inline-block;min-width:44px;text-align:center;padding:3px 8px;border-radius:12px;font-size:12px;font-weight:bold;color:${fg};background:${bg};border:1px solid ${bd}">${p._score.toFixed(1)}×</span></td>
      <td style="padding:10px 6px;border-bottom:1px solid #eee;font-size:13px">${esc(Array.from(p.caption).slice(0, 110).join('') || '(no caption)')}${Array.from(p.caption).length > 110 ? '…' : ''}<br><a href="${esc(p.url)}" style="color:#E65100;font-size:12px">View post</a></td>
      <td style="padding:10px 6px;border-bottom:1px solid #eee;font-size:13px;white-space:nowrap">${p.platform === 'instagram' ? 'Instagram' : 'Facebook'}</td>
      <td style="padding:10px 6px;border-bottom:1px solid #eee;font-size:13px;text-align:right">${num(p.likes)}</td>
      <td style="padding:10px 6px;border-bottom:1px solid #eee;font-size:13px;text-align:right">${num(p.comments)}</td>
      <td style="padding:10px 6px;border-bottom:1px solid #eee;font-size:13px;text-align:right;font-weight:bold">${num(p._eng)}</td>
      <td style="padding:10px 6px;border-bottom:1px solid #eee;font-size:13px;text-align:right;white-space:nowrap">${dmy(p._day)}</td>
    </tr>`;
  }).join('');

  const summary = posts.length
    ? `<p>Here's everything you posted from Monday ${dmy(week.start)} to Sunday ${dmy(week.end)}: <b>${posts.length}</b> post${posts.length === 1 ? '' : 's'} across Instagram and Facebook, newest first. Every post has been live for at least a week, so the numbers have had time to settle.</p>`
    : `<p>No new posts from your Instagram or Facebook were picked up for Monday ${dmy(week.start)} to Sunday ${dmy(week.end)}.</p>`;

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#f6f6f6;font-family:Arial,Helvetica,sans-serif;color:#222">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="760" cellpadding="0" cellspacing="0" style="max-width:760px;background:#fff;border-radius:8px">
    <tr><td style="padding:24px 24px 8px">
      <h2 style="margin:0 0 4px;font-size:20px">Your posts: ${range}</h2>
      <div style="color:#888;font-size:13px">Natural Health Medicine · Instagram and Facebook</div>
    </td></tr>
    <tr><td style="padding:8px 24px;font-size:14px;line-height:1.5">
      ${correction ? '<p style="background:#FFF6D6;border:1px solid #F0DC8C;border-radius:6px;padding:10px 12px"><b>Correction:</b> this replaces the email I sent earlier, which missed some of your posts.</p>' : ''}
      <p>Hi Maria,</p>
      ${summary}
    </td></tr>
    ${posts.length ? `<tr><td style="padding:0 16px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><th align="left" style="padding:8px 6px;font-size:10.5px;color:#888;text-transform:uppercase;white-space:nowrap">Outlier</th><th align="left" style="padding:8px 6px;font-size:10.5px;color:#888;text-transform:uppercase;white-space:nowrap">Hook / caption</th><th align="left" style="padding:8px 6px;font-size:10.5px;color:#888;text-transform:uppercase;white-space:nowrap">Platform</th><th align="right" style="padding:8px 6px;font-size:10.5px;color:#888;text-transform:uppercase;white-space:nowrap">Likes</th><th align="right" style="padding:8px 6px;font-size:10.5px;color:#888;text-transform:uppercase;white-space:nowrap">Comments</th><th align="right" style="padding:8px 6px;font-size:10.5px;color:#888;text-transform:uppercase;white-space:nowrap">Eng</th><th align="right" style="padding:8px 6px;font-size:10.5px;color:#888;text-transform:uppercase;white-space:nowrap">Posted</th></tr>
      ${rows}</table></td></tr>` : ''}
    <tr><td style="padding:8px 24px 24px;font-size:12.5px;line-height:1.5;color:#666">
      <p><b>Outlier</b> = the post's engagement divided by your usual (median) engagement on that account. 1× is a normal post for you; 2× is double. <b>Eng</b> = likes + comments + shares.</p>
      <p style="font-size:14px;color:#222">Rohan</p>
    </td></tr>
  </table></td></tr></table></body></html>`;

  return { subject: `${correction ? 'Correction: ' : ''}Your posts: ${range}`, html };
}

async function main() {
  const all = await load();
  const byAcct = {};
  all.forEach(r => (byAcct[r.account] = byAcct[r.account] || []).push(eng(r)));
  const mine = all.filter(r => ACCOUNTS.includes(r.account));
  if (!mine.length) throw new Error('No rows found for ' + ACCOUNTS.join(', ') + ' — check the account names in the scrape.');
  for (const r of mine) {
    r._eng = eng(r);
    r._score = r._eng / (median(byAcct[r.account]) || 1);
    r._tier = tierOf(r._score);
  }
  const week = lastFullWeek();
  // Guard: if the weekly refresh hasn't landed, the newest post anywhere will be well before the week's end.
  // Fail (GitHub emails the repo owner) rather than send Maria an incomplete week.
  const newest = all.map(r => r.at).filter(Boolean).map(adl).sort().at(-1) || '';
  if (newest < addDays(week.refreshedTo, -2)) throw new Error(`Data looks stale: newest post ${newest}, refresh should reach ${week.refreshedTo}. Not sending.`);
  mine.forEach(r => { r._day = r.at ? adl(r.at) : ''; });
  const posts = mine.filter(r => r._day >= week.start && r._day <= week.end)
    .sort((a, b) => (b.at || '').localeCompare(a.at || ''));

  const { subject, html } = buildEmail(posts, week, process.env.SUMMARY_CORRECTION === 'true');
  if (process.argv.includes('--preview')) {
    writeFileSync('maria-summary-preview.html', html);
    console.log(`Preview written: maria-summary-preview.html — ${posts.length} posts. Subject: ${subject}`);
    return;
  }
  const { GMAIL_SMTP_USER: user, GMAIL_SMTP_APP_PASSWORD: pass } = process.env;
  if (!user || !pass) throw new Error('GMAIL_SMTP_USER and GMAIL_SMTP_APP_PASSWORD must be set.');
  const to = process.env.SUMMARY_TO;
  if (!to) throw new Error('SUMMARY_TO must be set.');
  const t = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } });
  await t.sendMail({ from: `Rohan Smith <${user}>`, to, bcc: process.env.SUMMARY_BCC || undefined, subject, html });
  console.log(`Sent — ${posts.length} posts. Subject: ${subject}`);
}

main().catch(e => { console.error(e.message); process.exit(1); });
