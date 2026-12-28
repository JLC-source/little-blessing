// Runs once a day (see netlify.toml). Writes to families who ordered before the birth, to ask for
// the details the certificate needs. Sends nothing until the shop's email is set up (MAIL_URL).
const { esc, isoIn, token, setMetadata, ordersWith, send, mailReady, tellShop } = require('../lib/orders.js');

// No emails on Shabbat or Yom Tov (dates as kept outside Israel).
const YOM_TOV = ['Tishri 1', 'Tishri 2', 'Tishri 10', 'Tishri 15', 'Tishri 16', 'Tishri 22', 'Tishri 23', 'Nisan 15', 'Nisan 16', 'Nisan 21', 'Nisan 22', 'Sivan 6', 'Sivan 7'];
function restDay(now) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-u-ca-hebrew', { timeZone: 'America/New_York', month: 'long', day: 'numeric', weekday: 'short' }).formatToParts(now).map((x) => [x.type, x.value]));
  return p.weekday === 'Sat' || YOM_TOV.includes(`${p.month} ${p.day}`);
}

function letter(pi, site) {
  const link = `${site}/baby.html#o=${pi.id}&t=${token(pi.id)}`;
  const first = (pi.metadata.name || '').split(/\s+/)[0];
  const lines = [
    `Hello${first ? ' ' + first : ''},`,
    'A little while ago you requested a gift box from us. We hope it reached you safely.',
    'We are still keeping a letter in the Children’s Sefer Torah for you. When you are ready, send us the Jewish name and the birth date, and we will email you the certificate.',
  ];
  const after = 'There is no rush. On the same page you can tell us “not yet”, or ask us not to write again.';
  const bye = 'With warm wishes,';
  const p = (t) => `<p style="margin:0 0 16px">${t}</p>`;
  return {
    to: pi.metadata.email,
    id: ['followup', pi.id, pi.metadata.followup_on].join('|'),
    subject: 'A note from Rivka’s Blessings',
    text: [...lines, 'Open your page: ' + link, after, bye + '\nRivka’s Blessings'].join('\n\n') + '\n',
    html: `<div style="font:16px/1.55 Arial,sans-serif;color:#222;max-width:520px">${lines.map((t) => p(esc(t))).join('')}<p style="margin:24px 0"><a href="${esc(link)}" style="background:#A9476C;color:#fff;text-decoration:none;padding:14px 24px;border-radius:12px;display:inline-block">Open your page</a></p>${p(after)}${p(bye + '<br>Rivka’s Blessings')}</div>`,
  };
}

async function run(now = Date.now()) {
  if (!mailReady() || !process.env.STRIPE_SECRET_KEY || restDay(now)) return 0;
  // Details that arrived but whose email to the shop failed.
  if (process.env.ORDER_EMAIL_TO) {
    for (const pi of await ordersWith('born')) {
      if (pi.metadata.shop_told === 'no') await tellShop(pi).catch((e) => console.error('Certificate email failed for', pi.id, e.message));
    }
  }
  const today = isoIn(0, now);
  let sent = 0;
  for (const pi of await ordersWith('expected')) {
    const m = pi.metadata, count = Number(m.followups_sent || 0);
    if (!m.email || !m.followup_on || m.followup_on > today) continue;
    // Saved before sending, so a hiccup can never send the same family two emails in a row.
    // One reminder three weeks after the first email, then silence.
    try {
      await setMetadata(pi.id, { followups_sent: String(count + 1), followup_on: count ? '' : isoIn(21, now) });
      try { await send(letter(pi, process.env.URL)); sent++; } catch (e) {
        // No answer at all may mean it did go out, so only a clear refusal is tried again tomorrow.
        if (!/^Email not sent/.test(e.message)) throw e;
        await setMetadata(pi.id, { followups_sent: String(count), followup_on: m.followup_on });
        throw e;
      }
    } catch (e) { console.error('Follow-up failed for', pi.id, e.message); }
  }
  return sent;
}

exports.handler = async () => { await run(); return { statusCode: 200, body: 'ok' }; };
exports.run = run; exports.restDay = restDay; exports.letter = letter;
