// Stripe calls this after every successful payment. If the payment is a gift order from this
// site, it emails the order to the addresses in ORDER_EMAIL_TO. Other payments in the same
// Stripe account are ignored.
const crypto = require('crypto');
const nodemailer = require('nodemailer');

const PAYMENT_LINK = 'plink_1UfWFjIUgwpOYcKFqxm9lRmF'; // the backup $1 payment link the page falls back to
const TOLERANCE = 300; // seconds a signed event stays valid

// Checks Stripe's signature, so nobody else can trigger these emails.
function verified(raw, header, secret, now = Date.now() / 1000) {
  const parts = String(header || '').split(',').map((p) => p.trim().split('='));
  const t = (parts.find(([k]) => k === 't') || [])[1];
  if (!t || !(Math.abs(now - Number(t)) <= TOLERANCE)) return false;
  const want = crypto.createHmac('sha256', secret).update(t + '.').update(raw).digest();
  return parts.some(([k, v]) => {
    if (k !== 'v1') return false;
    const got = Buffer.from(v || '', 'hex');
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  });
}

function address(ship) {
  const a = (ship && ship.address) || {};
  if (!a.line1) return '';
  return [ship.name, a.line1, a.line2, [a.city, [a.state, a.postal_code].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join('\n');
}

// Turns a Stripe event into one order, or null when it isn't a paid gift from this site.
function orderFrom(evt) {
  const o = (evt.data && evt.data.object) || {};
  if (evt.type === 'payment_intent.succeeded') {
    const m = o.metadata || {};
    if (m.source !== 'little-blessing-site') return null;
    return {
      id: o.id, payment: o.id, amount: o.amount_received, live: evt.livemode,
      baby: m.baby, babyName: m.baby_hebrew_name, motherName: m.mother_hebrew_name, dob: m.baby_dob,
      expected: m.baby_status === 'expected', color: m.gift_color, due: m.due_date,
      name: m.name, phone: m.phone, email: m.email || o.receipt_email, shipTo: address(o.shipping) || m.ship_to,
    };
  }
  if (evt.type === 'checkout.session.completed') {
    if (o.payment_link !== PAYMENT_LINK || o.payment_status !== 'paid') return null;
    const c = o.customer_details || {};
    const ship = (o.collected_information && o.collected_information.shipping_details) || o.shipping_details;
    const field = (re) => {
      const f = (o.custom_fields || []).find((x) => re.test((x.label && x.label.custom) || ''));
      return f && ((f.dropdown && f.dropdown.value) || (f.text && f.text.value));
    };
    return {
      id: o.id, payment: o.payment_intent, amount: o.amount_total, live: evt.livemode,
      baby: field(/boy or girl/i), babyName: field(/baby.*name/i), motherName: field(/parent.*name/i), dob: '',
      name: (ship && ship.name) || c.name, phone: c.phone, email: c.email, shipTo: address(ship),
    };
  }
  return null;
}

const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const longDate = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || '')
  ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' })
  : d);

function message(order, from, to) {
  const link = `https://dashboard.stripe.com/${order.live ? '' : 'test/'}payments/${order.payment}`;
  const babyRows = order.expected ? [
    ['Please note', 'Baby not born yet: ship the gift without the certificate'],
    ['Gift color', order.color],
    ['Due date', longDate(order.due)],
  ] : [
    ["Baby's Jewish name", order.babyName],
    ['Boy or girl', order.baby],
    ["Baby's date of birth", longDate(order.dob)],
  ];
  const rows = [
    ...babyRows,
    ["Mother's or parent's Jewish name", order.motherName],
    ['Deliver to', order.shipTo],
    ['Ordered by', order.name],
    ['Phone', order.phone],
    ['Email', order.email],
    ['Paid', '$' + ((order.amount || 0) / 100).toFixed(2)],
  ].map(([k, v]) => [k, v || 'Not given']);
  return {
    from: { name: "Rivka's Blessings", address: from },
    to,
    replyTo: order.email || undefined, // Reply goes to the family
    // Same id on a repeat delivery of the same order, so mail apps can recognise the duplicate.
    messageId: `<${order.id}@rivkas-blessings>`,
    subject: `${order.live ? '' : '[Test] '}${order.expected ? `New gift order, baby not born yet: ${order.name || 'no name given'}` : `New gift order: ${order.babyName || order.name || 'new baby'}`}`,
    text: rows.map(([k, v]) => `${k}: ${v.includes('\n') ? '\n' : ''}${v}`).join('\n\n') + `\n\nOpen the payment in Stripe: ${link}\n`,
    html: `<h2 style="font-family:Georgia,serif;font-weight:normal">New gift order</h2><table style="font-family:Arial,sans-serif;font-size:15px;border-collapse:collapse">${
      rows.map(([k, v]) => `<tr><td style="padding:8px 18px 8px 0;color:#666;vertical-align:top">${esc(k)}</td><td dir="auto" style="padding:8px 0">${esc(v).replace(/\n/g, '<br>')}</td></tr>`).join('')
    }</table><p style="font-family:Arial,sans-serif;font-size:14px"><a href="${esc(link)}">Open the payment in Stripe</a></p>`,
  };
}

const reply = (statusCode, body) => ({ statusCode, body });

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return reply(405, 'POST only');
  const { STRIPE_WEBHOOK_SECRET, GMAIL_USER, GMAIL_APP_PASSWORD, ORDER_EMAIL_TO } = process.env;
  // Any 5xx makes Stripe try again later, so an order isn't lost while something is broken.
  if (!STRIPE_WEBHOOK_SECRET || !GMAIL_USER || !GMAIL_APP_PASSWORD || !ORDER_EMAIL_TO) return reply(503, 'Order emails are not set up yet.');

  const raw = Buffer.from(event.body || '', event.isBase64Encoded ? 'base64' : 'utf8');
  if (!verified(raw, event.headers['stripe-signature'], STRIPE_WEBHOOK_SECRET.trim())) return reply(400, 'Bad signature');

  const order = orderFrom(JSON.parse(raw.toString('utf8')));
  if (!order) return reply(200, 'Not a gift order');

  const mail = nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true,
    auth: { user: GMAIL_USER.trim(), pass: GMAIL_APP_PASSWORD.replace(/\s/g, '') },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 8000,
  });
  try {
    await mail.sendMail(message(order, GMAIL_USER.trim(), ORDER_EMAIL_TO.split(',').map((x) => x.trim()).filter(Boolean)));
  } catch (e) {
    console.error('Order email failed for', order.id, e.code || e.name); // no family details in logs
    return reply(500, 'Email failed');
  }
  return reply(200, 'Sent');
};
