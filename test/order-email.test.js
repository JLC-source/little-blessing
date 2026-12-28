const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SECRET = 'whsec_example';
let sent, fail, cache;
// The real Google script, run here with stand-ins for Google's services.
const google = vm.createContext({
  JSON,
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  CacheService: { getScriptCache: () => ({ get: (k) => cache[k] || null, put: (k, v) => { cache[k] = v; } }) },
  MailApp: { sendEmail: (m) => sent.push(m) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ setMimeType: () => t }) },
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../google/send-mail.gs'), 'utf8'), google);
global.fetch = async (url, o) => {
  assert.equal(url, process.env.MAIL_URL);
  assert.ok(/^[\x00-\x7f]*$/.test(o.body));
  return new Response(fail ? '<html>Sorry, unable to open the file</html>' : google.doPost({ postData: { contents: o.body } }));
};
const { handler } = require('../netlify/functions/order-email.js');

const env = { STRIPE_WEBHOOK_SECRET: SECRET, MAIL_URL: 'https://script.google.com/macros/s/example/exec', ORDER_EMAIL_TO: 'shop@example.com, owner@example.com' };
test.beforeEach(() => { sent = []; fail = false; cache = {}; Object.assign(process.env, env); });

function call(evt, { secret = SECRET, age = 0, base64 = false } = {}) {
  const body = JSON.stringify(evt);
  const t = Math.floor(Date.now() / 1000) - age;
  const v1 = crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  return handler({ httpMethod: 'POST', headers: { 'stripe-signature': `t=${t},v1=${v1}` }, body: base64 ? Buffer.from(body).toString('base64') : body, isBase64Encoded: base64 });
}
const gift = (over = {}) => ({
  type: 'payment_intent.succeeded', livemode: true,
  data: { object: { id: 'pi_1', amount_received: 100, metadata: { source: 'little-blessing-site', baby: 'girl', baby_hebrew_name: 'רבקה <b>', mother_hebrew_name: 'שרה', baby_dob: '2026-12-01', name: 'Sample Parent', phone: '555-0100', email: 'parent@example.com', ship_to: 'x' }, shipping: { name: 'Sample Parent', address: { line1: '1 Main St', city: 'Brooklyn', state: 'NY', postal_code: '11213' } }, ...over } },
});

test('a gift order is emailed to both addresses with its details', async () => {
  assert.equal((await call(gift(), { base64: true })).statusCode, 200);
  assert.equal(sent[0].to, 'shop@example.com,owner@example.com');
  assert.equal(sent[0].replyTo, 'parent@example.com');
  for (const s of ['רבקה', 'שרה', 'December 1, 2026', '1 Main St\nBrooklyn, NY 11213', '555-0100', '$1.00']) assert.ok(sent[0].body.includes(s), s);
  assert.ok(sent[0].htmlBody.includes('&lt;b&gt;'));
});
test('an order before the birth says so and leaves out the baby name and birth date', async () => {
  const m = { source: 'little-blessing-site', baby_status: 'expected', baby: 'not born yet', gift_color: 'pink', due_date: '2027-02-03', mother_hebrew_name: 'שרה', name: 'Sample Parent' };
  await call(gift({ metadata: m }));
  assert.equal(sent[0].subject, 'New gift order, baby not born yet: Sample Parent');
  for (const s of ['ship the gift without the certificate', 'Gift color: pink', 'Due date: February 3, 2027']) assert.ok(sent[0].body.includes(s), s);
  assert.ok(!/Baby's Jewish name|date of birth/.test(sent[0].body));
});
test('other payments in the Stripe account are ignored', async () => {
  assert.equal((await call(gift({ metadata: {} }))).statusCode, 200);
  assert.equal(sent.length, 0);
});
test('an order through the backup payment link is emailed', async () => {
  const f = (label, v) => ({ label: { custom: label }, text: { value: v } });
  const evt = (link) => ({ type: 'checkout.session.completed', livemode: true, data: { object: { id: 'cs_1', payment_intent: 'pi_2', payment_link: link, payment_status: 'paid', amount_total: 100, customer_details: { name: 'P', phone: '555', email: 'p@example.com' }, collected_information: { shipping_details: { name: 'P', address: { line1: '2 Main St', city: 'Brooklyn', state: 'NY', postal_code: '11213' } } }, custom_fields: [{ label: { custom: 'Boy or girl' }, dropdown: { value: 'boy' } }, f("Baby's Hebrew name", 'משה'), f("Parent's Hebrew name", 'לאה')] } } });
  await call(evt('plink_other'));
  assert.equal(sent.length, 0);
  await call(evt('plink_1UfWFjIUgwpOYcKFqxm9lRmF'));
  for (const s of ['משה', 'לאה', 'boy', '2 Main St']) assert.ok(sent[0].body.includes(s), s);
});
test('forged or old events are refused', async () => {
  assert.equal((await call(gift(), { secret: 'wrong' })).statusCode, 400);
  assert.equal((await call(gift(), { age: 3600 })).statusCode, 400);
  assert.equal(sent.length, 0);
});
test('Stripe is asked to retry when email fails or is not set up', async () => {
  fail = true;
  assert.equal((await call(gift())).statusCode, 500);
  delete process.env.MAIL_URL;
  assert.equal((await call(gift())).statusCode, 503);
});
test('the same payment reported twice is emailed once', async () => {
  await call(gift());
  await call(gift());
  assert.equal(sent.length, 1);
});
