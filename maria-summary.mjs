// Weekly email to Maria (Natural Health Medicine): her own posts from the last 7 days,
// scored the same way as the dashboard (engagement ÷ that account's median engagement).
//
//   node maria-summary.mjs --preview   writes maria-summary-preview.html, sends nothing
//   node maria-summary.mjs             sends the email (needs GMAIL_SMTP_USER, GMAIL_SMTP_APP_PASSWORD, SUMMARY_TO)
// Addresses live in env / GitHub secrets only — this repo is public.
//
// Scoring, mapping, dedupe and the 7-day window mirror index.html — keep them in sync.
import Papa from 'papaparse';
import nodemailer from 'nodemailer';
import { writeFileSync } from 'node:fs';

const ACCOUNTS = ['natural_health_medicine', 'naturalhealthmedicine']; // IG, FB
const DASHBOARD = 'https://speaktothewind.github.io/ehn-competitor-lab/';
const CSV_URLS = [
  'https://docs.google.com/spreadsheets/d/e/2PACX-1vSrxfB_2zHHAthnBrGiyTvHp0Rg-zQ3lYCZZ02lO4cNtuDyk32B54IWCpUrNkMpRyJfA7ehXz8hpeG2/pub?output=csv',
  'https://docs.google.com/spreadsheets/d/e/2PACX-1vSrLbTQLJGNH9YAe2Cc3YAf_rfi0vylFGb7a00RwQVdimRO9J0vC7G3YvEoSRv_b-RDww_uk-Hvwudh/pub?output=csv',
];

// ── same logic as index.html ────────────────────────────────────────────────
const eng = r => (+r.likes || 0) + (+r.comments || 0) + (+r.shares || 0);
const median = a => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const tierOf = s => s >= 4 ? 'breakout' : s >= 2 ? 'replicable' : s >= 1.3 ? 'working' : 'normal';
const daysSincePost = t => t ? Math.floor((new Date() - new Date(t)) / 86400000) : null;
const mapIG = r => ({ platform: 'instagram', account: r.ownerUsername || '', caption: (r.caption || '').slice(0, 200), url: r.url || '', timestamp: (r.timestamp || '').slice(0, 10), likes: +r.likesCount || 0, comments: +r.commentsCount || 0, shares: 0, views: +r.videoViewCount || 0 });
function fbDate(r) { if (r.time && /^\d{4}-\d{2}-\d{2}/.test(r.time)) return r.time.slice(0, 10); const ts = String(r.timestamp || ''); if (/^\d{10}$/.test(ts)) return new Date(+ts * 1000).toISOString().slice(0, 10); if (/^\d{13}$/.test(ts)) return new Date(+ts).toISOString().slice(0, 10); return ts.slice(0, 10); }
const mapFB = r => ({ platform: 'facebook', account: r.pageName || '', caption: (r.text || '').slice(0, 200), url: r.url || '', timestamp: fbDate(r), likes: +r.likes || 0, comments: +r.comments || 0, shares: +r.shares || 0, views: +r.viewsCount || 0 });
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
const n = (x, w) => x + ' ' + w + (x === 1 ? '' : 's');
const dmy = iso => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '';
const TIER = { breakout: ['Breakout', '#C2185B', '#FCE4EC'], replicable: ['Strong', '#E65100', '#FFF3E0'], working: ['Above usual', '#2E7D32', '#E8F5E9'], normal: ['Usual', '#616161', '#F5F5F5'] };

function buildEmail(posts, medians) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Adelaide' }); // YYYY-MM-DD in Adelaide
  const counts = t => posts.filter(p => p._tier === t).length;
  const best = posts[0];
  const rows = posts.map(p => {
    const [label, fg, bg] = TIER[p._tier];
    return `<tr>
      <td style="padding:10px 8px;border-bottom:1px solid #eee;white-space:nowrap;font-size:13px">${dmy(p.timestamp)}<br><span style="color:#888">${p.platform === 'instagram' ? 'Instagram' : 'Facebook'}</span></td>
      <td style="padding:10px 8px;border-bottom:1px solid #eee;font-size:13px">${esc(Array.from(p.caption).slice(0, 120).join('') || '(no caption)')}${Array.from(p.caption).length > 120 ? '…' : ''}<br><a href="${esc(p.url)}" style="color:#E65100;font-size:12px">View post</a></td>
      <td style="padding:10px 8px;border-bottom:1px solid #eee;text-align:right;font-size:13px;white-space:nowrap">${n(p.likes, 'like')}<br>${n(p.comments, 'comment')}${p.shares ? '<br>' + n(p.shares, 'share') : ''}</td>
      <td style="padding:10px 8px;border-bottom:1px solid #eee;text-align:center;white-space:nowrap"><b style="font-size:15px">${p._score.toFixed(1)}×</b><br><span style="display:inline-block;margin-top:3px;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:bold;color:${fg};background:${bg}">${label}</span></td>
    </tr>`;
  }).join('');

  const summary = posts.length
    ? `<p>You posted <b>${posts.length}</b> time${posts.length === 1 ? '' : 's'} in the last 7 days. <b>${counts('breakout')}</b> ${counts('breakout') === 1 ? 'was a breakout' : 'were breakouts'} (4× your usual or more) and <b>${counts('replicable')}</b> ${counts('replicable') === 1 ? 'was' : 'were'} strong (2× or more).</p>
       <p>Your best post was on ${best.platform === 'instagram' ? 'Instagram' : 'Facebook'} on ${dmy(best.timestamp)}, at <b>${best._score.toFixed(1)}×</b> your usual engagement.</p>`
    : `<p>No new posts from your Instagram or Facebook were picked up in the last 7 days.</p>`;

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#f6f6f6;font-family:Arial,Helvetica,sans-serif;color:#222">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;background:#fff;border-radius:8px">
    <tr><td style="padding:24px 24px 8px">
      <h2 style="margin:0 0 4px;font-size:20px">Your social results: last 7 days</h2>
      <div style="color:#888;font-size:13px">Natural Health Medicine · week to ${dmy(today)}</div>
    </td></tr>
    <tr><td style="padding:8px 24px;font-size:14px;line-height:1.5">
      <p>Hi Maria,</p>
      ${summary}
    </td></tr>
    ${posts.length ? `<tr><td style="padding:0 16px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><th align="left" style="padding:8px;font-size:11px;color:#888;text-transform:uppercase">Posted</th><th align="left" style="padding:8px;font-size:11px;color:#888;text-transform:uppercase">Post</th><th align="right" style="padding:8px;font-size:11px;color:#888;text-transform:uppercase">Engagement</th><th style="padding:8px;font-size:11px;color:#888;text-transform:uppercase">vs usual</th></tr>
      ${rows}</table></td></tr>` : ''}
    <tr><td style="padding:8px 24px 24px;font-size:12.5px;line-height:1.5;color:#666">
      <p><b>How to read the score:</b> each post's likes + comments + shares, divided by your usual (median) for that account. 1× is a normal post for you. 2× means double your usual. 4× or more is a breakout. Your usual right now: Instagram ${Math.round(medians.instagram ?? 0)}, Facebook ${Math.round(medians.facebook ?? 0)}.</p>
      <p>See everything on the dashboard: <a href="${DASHBOARD}" style="color:#E65100">${DASHBOARD}</a> (search "natural" and click both cards).</p>
      <p>Rohan</p>
    </td></tr>
  </table></td></tr></table></body></html>`;

  return { subject: `Your social results: week to ${dmy(today)}`, html };
}

async function main() {
  const all = await load();
  const medians = {};
  const byAcct = {};
  all.forEach(r => (byAcct[r.account] = byAcct[r.account] || []).push(eng(r)));
  for (const r of all) {
    r._eng = eng(r);
    r._score = r._eng / (median(byAcct[r.account]) || 1);
    r._tier = tierOf(r._score);
  }
  const mine = all.filter(r => ACCOUNTS.includes(r.account));
  if (!mine.length) throw new Error('No rows found for ' + ACCOUNTS.join(', ') + ' — check the account names in the scrape.');
  mine.forEach(r => { medians[r.platform] = median(byAcct[r.account]); });
  const posts = mine.filter(r => { const d = daysSincePost(r.timestamp); return d !== null && d <= 7; }).sort((a, b) => b._score - a._score);

  const { subject, html } = buildEmail(posts, medians);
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
  await t.sendMail({ from: `Rohan Smith <${user}>`, to, subject, html });
  console.log(`Sent — ${posts.length} posts. Subject: ${subject}`);
}

main().catch(e => { console.error(e.message); process.exit(1); });
