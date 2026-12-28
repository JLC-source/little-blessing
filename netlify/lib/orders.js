// Shared by the functions that keep an order open until the baby is born.
const crypto = require('crypto');
const nodemailer = require('nodemailer');

const clean = (v, n = 120) => String(v == null ? '' : v).trim().slice(0, n);
const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const DAY = 864e5;
const isoIn = (days, from = Date.now()) => new Date(from + days * DAY).toISOString().slice(0, 10);

// A real calendar date written YYYY-MM-DD.
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;

// First follow-up: two weeks after the due date, or four weeks after the order when no due date was given.
const firstFollowUp = (due, now = Date.now()) => {
  if (!due) return isoIn(28, now);
  const day = isoIn(14, Date.parse(due)), soonest = isoIn(14, now);
  return day > soonest ? day : soonest;
};

// The private code in each family's link, so nobody can open or change another family's order.
const token = (id) => crypto.createHmac('sha256', process.env.STRIPE_SECRET_KEY).update('baby-details:' + id).digest('hex').slice(0, 40);
const validToken = (id, t) => {
  const a = Buffer.from(token(id)), b = Buffer.from(String(t || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

async function stripe(path, params) {
  const r = await fetch('https://api.stripe.com/v1/' + path, {
    method: params ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + process.env.STRIPE_SECRET_KEY, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params ? new URLSearchParams(params).toString() : undefined,
  });
  const j = await r.json();
  if (!r.ok) throw new Error('Stripe ' + r.status + ' ' + ((j.error && (j.error.code || j.error.type)) || ''));
  return j;
}
const setMetadata = (id, m) => stripe('payment_intents/' + id, Object.fromEntries(Object.entries(m).map(([k, v]) => [`metadata[${k}]`, v])));

// Paid gift orders from this site with the given baby_status.
async function ordersWith(status) {
  const query = `status:'succeeded' AND metadata['source']:'little-blessing-site' AND metadata['baby_status']:'${status}'`;
  const all = [];
  for (let page = ''; ;) {
    const j = await stripe('payment_intents/search?limit=100&query=' + encodeURIComponent(query) + (page ? '&page=' + encodeURIComponent(page) : ''));
    all.push(...j.data);
    if (!j.has_more) return all;
    page = j.next_page;
  }
}

function send(mail) {
  const user = process.env.GMAIL_USER.trim();
  return nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true,
    auth: { user, pass: process.env.GMAIL_APP_PASSWORD.replace(/\s/g, '') },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 8000,
  }).sendMail({ from: { name: "Rivka's Blessings", address: user }, ...mail });
}
const mailReady = () => !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);

// Tells the shop that a family sent the baby's details, so the certificate can be made.
// The order is marked only after the email went out, so the daily run can retry a failed one.
async function tellShop(pi) {
  const m = pi.metadata;
  const rows = [
    ["Baby's Jewish name", m.baby_hebrew_name], ['Boy or girl', m.baby], ["Baby's date of birth", m.baby_dob],
    ["Mother's Jewish name", m.mother_hebrew_name], ['Ordered by', m.name], ['Email the certificate to', m.email], ['Phone', m.phone],
  ].map(([k, v]) => [k, v || 'Not given']);
  await send({
    to: process.env.ORDER_EMAIL_TO.split(',').map((x) => x.trim()).filter(Boolean),
    replyTo: m.email || undefined,
    subject: `Baby is here, certificate needed: ${m.baby_hebrew_name}`,
    text: rows.map(([k, v]) => `${k}: ${v}`).join('\n\n') + `\n\nThe gift box was ordered earlier. Only the certificate is left to send.\n`,
    html: `<h2 style="font-family:Georgia,serif;font-weight:normal">Baby is here, certificate needed</h2><table style="font-family:Arial,sans-serif;font-size:15px;border-collapse:collapse">${
      rows.map(([k, v]) => `<tr><td style="padding:8px 18px 8px 0;color:#666">${esc(k)}</td><td dir="auto" style="padding:8px 0">${esc(v)}</td></tr>`).join('')
    }</table><p style="font-family:Arial,sans-serif;font-size:14px">The gift box was ordered earlier. Only the certificate is left to send.</p>`,
  });
  await setMetadata(pi.id, { shop_told: 'yes' });
}

module.exports = { clean, esc, isoIn, isDate, firstFollowUp, token, validToken, stripe, setMetadata, ordersWith, send, mailReady, tellShop };
