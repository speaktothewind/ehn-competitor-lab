// Starts Maria's weekly email (GitHub workflow maria-summary.yml) at 3:00pm Adelaide every Monday.
// GitHub's own cron ran 1–16 hours late, so Cloudflare's cron is the trigger instead.
// Two UTC crons cover daylight saving (04:30 UTC = 3pm ACDT, 05:30 UTC = 3pm ACST);
// only the one that lands on 3pm Adelaide sends. Any other cron (used for testing) sends to the test address.
// Secret: GITHUB_TOKEN — fine-grained token, this repo only, Actions: read and write.
const REAL_CRONS = ['30 4 * * 1', '30 5 * * 1'];
const WORKFLOW = 'https://api.github.com/repos/speaktothewind/ehn-competitor-lab/actions/workflows/maria-summary.yml/dispatches';

export default {
  async scheduled(event, env) {
    const real = REAL_CRONS.includes(event.cron);
    if (real) {
      const hour = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Adelaide', hour: 'numeric', hourCycle: 'h23' }).format(new Date(event.scheduledTime));
      if (Number(hour) !== 15) return console.log(`Skip: ${hour}:30 in Adelaide, not 3pm.`);
    }
    const res = await fetch(WORKFLOW, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'maria-email-timer' },
      body: JSON.stringify({ ref: 'main', inputs: { test: String(!real), correction: 'false' } }),
    });
    if (res.status !== 204) throw new Error(`GitHub said ${res.status}: ${await res.text()}`);
    console.log(`Started the email workflow (${real ? 'to Maria' : 'test address'}).`);
  },
};
