// Receives a family's answer from baby.html and saves it on their original order.
const { clean, isoIn, isDate, validToken, stripe, setMetadata, mailReady, tellShop } = require('../lib/orders.js');
const reply = (code, body) => ({ statusCode: code, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }, body: JSON.stringify(body) });

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return reply(405, { error: 'POST only' });
  if (!process.env.STRIPE_SECRET_KEY) return reply(503, { error: 'This page is not set up yet.' });
  let d;
  try { d = JSON.parse(event.body || '{}') || {}; } catch (e) { return reply(400, { error: 'Bad request' }); }
  const id = clean(d.order, 80);
  if (!/^pi_\w+$/.test(id) || !validToken(id, d.token)) return reply(403, { error: 'This link is not complete. Please open it again from our email, or just reply to that email.' });

  try {
    const pi = await stripe('payment_intents/' + id);
    const m = pi.metadata || {};
    if (m.source !== 'little-blessing-site' || pi.status !== 'succeeded' || !m.baby_status) return reply(404, { error: 'We could not find this order.' });

    if (d.answer === 'later' || d.answer === 'stop') {
      if (m.baby_status !== 'born') {
        await setMetadata(id, d.answer === 'stop'
          ? { baby_status: 'do not contact', followup_on: '' }
          : { baby_status: 'expected', followup_on: isoIn(21), followups_sent: '0' });
      }
      return reply(200, { ok: true });
    }
    if (d.answer !== 'born') return reply(400, { error: 'Bad request' });

    const name = clean(d.hebBaby, 80), dob = clean(d.dob, 10), baby = d.baby === 'boy' || d.baby === 'girl' ? d.baby : '';
    const missing = [];
    if (!baby) missing.push('boy or girl');
    if (!name) missing.push('the Jewish name');
    if (!isDate(dob) || dob > isoIn(1)) missing.push('the date of birth');
    if (missing.length) return reply(400, { error: 'Please add: ' + missing.join(', ') + '.' });

    const saved = await setMetadata(id, { baby_status: 'born', baby, baby_hebrew_name: name, baby_dob: dob, followup_on: '', shop_told: 'no' });
    // The details are safe on the order now. If this email fails, the daily run sends it again.
    if (mailReady() && process.env.ORDER_EMAIL_TO) await tellShop(saved).catch((e) => console.error('Certificate email failed for', id, e.code || e.name));
    return reply(200, { ok: true });
  } catch (e) {
    console.error('Baby details failed for', id, e.message);
    return reply(502, { error: 'Something went wrong on our side. Please try again, or reply to our email.' });
  }
};
