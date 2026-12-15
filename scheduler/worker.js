// Starts Maria's weekly email (GitHub workflow maria-summary.yml) at 3:00pm Adelaide every Monday.
// GitHub's own cron ran 1–16 hours late, so Cloudflare's cron is the trigger instead.
// Two UTC crons (wrangler.toml) cover daylight saving: 04:30 UTC = 3pm ACDT, 05:30 UTC = 3pm ACST.
// Write the day as MON, never 1: in Cloudflare cron, 1 = Sunday (that sent Maria's email on Sunday 13/12/2026).
// The Worker checks the real Adelaide day and hour itself and sends to Maria only on Monday at 3pm.
// Testing: deploy a temporary cron with `--var TEST_MODE:on`; any off-time run then sends to the test address.
// Secret: GITHUB_TOKEN — fine-grained token, this repo only, Actions: read and write.
const WORKFLOW = 'https://api.github.com/repos/speaktothewind/ehn-competitor-lab/actions/workflows/maria-summary.yml/dispatches';

export default {
  async scheduled(event, env) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Adelaide', weekday: 'short', hour: 'numeric', hourCycle: 'h23' })
      .formatToParts(new Date(event.scheduledTime)).map(p => [p.type, p.value]));
    const real = parts.weekday === 'Mon' && Number(parts.hour) === 15;
    if (!real && env.TEST_MODE !== 'on') return console.log(`Skip: ${parts.weekday} ${parts.hour}:xx in Adelaide, not Monday 3pm.`);
    const res = await fetch(WORKFLOW, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'maria-email-timer' },
      body: JSON.stringify({ ref: 'main', inputs: { test: String(!real), correction: 'false' } }),
    });
    if (res.status !== 204) throw new Error(`GitHub said ${res.status}: ${await res.text()}`);
    console.log(`Started the email workflow (${real ? 'to Maria' : 'test address'}).`);
  },
};
