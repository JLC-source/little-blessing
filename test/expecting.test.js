const test = require('node:test');
const assert = require('node:assert');

let sent, failMail, orders;
const lib = require('../netlify/lib/orders.js');
const intent = require('../netlify/functions/create-intent.js').handler;
const details = require('../netlify/functions/baby-details.js').handler;
const { run, restDay } = require('../netlify/functions/baby-followup.js');

// A small stand-in for Stripe that keeps orders in memory, and for the script that sends email.
global.fetch = async (url, opt = {}) => {
  if (url === process.env.MAIL_URL) {
    if (failMail === 'timeout') throw new Error('The operation was aborted due to timeout');
    if (failMail) return { status: 500, json: async () => { throw new Error('a web page'); } };
    sent.push(JSON.parse(opt.body)); return { status: 200, json: async () => ({ ok: true }) };
  }
  const u = new URL(url), id = u.pathname.split('/')[3], ok = (j) => ({ ok: true, json: async () => structuredClone(j) });
  const meta = {};
  for (const [k, v] of new URLSearchParams(opt.body || '')) { const m = k.match(/^metadata\[(.+)\]$/); if (m) meta[m[1]] = v; }
  if (id === 'search') { const s = u.searchParams.get('query').match(/baby_status'\]:'([^']+)/)[1]; return ok({ data: Object.values(orders).filter((o) => o.metadata.baby_status === s), has_more: false }); }
  if (!id) { orders.pi_new = { id: 'pi_new', status: 'succeeded', metadata: meta }; return ok({ client_secret: 'cs' }); }
  if (!orders[id]) return { ok: false, status: 404, json: async () => ({ error: { code: 'missing' } }) };
  for (const [k, v] of Object.entries(meta)) { if (v === '') delete orders[id].metadata[k]; else orders[id].metadata[k] = v; }
  return ok(orders[id]);
};
test.beforeEach(() => {
  sent = []; failMail = false; orders = {};
  Object.assign(process.env, { STRIPE_SECRET_KEY: 'rk_example', MAIL_URL: 'https://script.google.com/macros/s/x/exec', ORDER_EMAIL_TO: 'shop@example.com', URL: 'https://site.example' });
});
const post = (h, b) => h({ httpMethod: 'POST', body: JSON.stringify(b) });
const base = { baby: 'boy', hebMother: 'Sarah', email: 'p@example.com', phone: '555', shipping: { name: 'Sample Parent', address: { line1: '1 Main', city: 'Brooklyn', state: 'NY', postal_code: '11213' } } };
const answer = (b) => post(details, { order: 'pi_new', token: lib.token('pi_new'), ...b });
const TUE = Date.parse('2027-01-26T15:00:00Z');
const open = (over) => { orders.pi_new = { id: 'pi_new', status: 'succeeded', metadata: { source: 'little-blessing-site', baby_status: 'expected', email: 'p@example.com', name: 'Sample Parent', followup_on: '2027-01-26', followups_sent: '0', ...over } }; return orders.pi_new.metadata; };

test('an ordinary order still needs the name and birth date', async () => {
  assert.equal((await post(intent, base)).statusCode, 400);
  assert.equal((await post(intent, { ...base, hebBaby: 'Moshe', dob: '2026-12-20' })).statusCode, 200);
  assert.equal(orders.pi_new.metadata.baby, 'boy');
  assert.equal(orders.pi_new.metadata.baby_status, undefined);
});
test('an order before the birth goes through and stays open', async () => {
  const due = lib.isoIn(40);
  assert.equal((await post(intent, { ...base, expecting: true, due })).statusCode, 200);
  const m = orders.pi_new.metadata;
  assert.deepEqual([m.baby_status, m.baby, m.gift_color, m.due_date, m.followup_on], ['expected', 'not born yet', 'blue', due, lib.isoIn(54)]);
  await post(intent, { ...base, expecting: true });
  assert.equal(orders.pi_new.metadata.followup_on, lib.isoIn(28));
  assert.equal((await post(intent, { ...base, expecting: true, email: '' })).statusCode, 400);
});
test('two emails at most, three weeks apart', async () => {
  const m = open();
  await run(TUE - 864e5); assert.equal(sent.length, 0);
  await run(TUE); await run(TUE); assert.equal(sent.length, 1);
  assert.equal(m.followup_on, '2027-02-16');
  await run(TUE + 21 * 864e5); await run(TUE + 60 * 864e5); assert.equal(sent.length, 2);
  assert.ok(sent[0].text.includes('https://site.example/baby.html#o=pi_new&t=' + lib.token('pi_new')));
  assert.ok(!/mazal tov|congrat/i.test(sent[0].text + sent[0].subject));
});
test('nothing is sent before email is set up, on Shabbat or on Yom Tov', async () => {
  open({ followup_on: '2027-01-01' });
  const url = process.env.MAIL_URL; process.env.MAIL_URL = ''; await run(TUE); process.env.MAIL_URL = url;
  await run(Date.parse('2027-01-30T15:00:00Z'));
  assert.equal(sent.length, 0);
  for (const d of ['2027-04-22', '2027-10-02', '2027-10-11', '2027-06-11']) assert.equal(restDay(Date.parse(d + 'T15:00:00Z')), true, d);
  assert.equal(restDay(Date.parse('2027-04-26T15:00:00Z')), false);
});
test('a failed email is tried again the next day', async () => {
  const m = open(); failMail = true; await run(TUE);
  assert.deepEqual([m.followup_on, m.followups_sent], ['2027-01-26', '0']);
  failMail = false; await run(TUE + 864e5); assert.equal(sent.length, 1);
});
test('an email that may have gone out is not repeated the next day', async () => {
  const m = open(); failMail = 'timeout'; await run(TUE); failMail = false; await run(TUE + 864e5);
  assert.equal(sent.length, 0); assert.equal(m.followup_on, '2027-02-16');
});
test('the details close the order and reach the shop', async () => {
  const m = open();
  assert.equal((await answer({ answer: 'born', baby: 'girl', hebBaby: 'Rivka', dob: '2030-01-01' })).statusCode, 400);
  failMail = true;
  assert.equal((await answer({ answer: 'born', baby: 'girl', hebBaby: 'Rivka', dob: '2026-12-20' })).statusCode, 200);
  assert.deepEqual([m.baby_status, m.baby_hebrew_name, m.followup_on, m.shop_told], ['born', 'Rivka', undefined, 'no']);
  failMail = false; await run(TUE); await run(TUE + 864e5);
  assert.equal(sent.length, 1); assert.ok(sent[0].subject.includes('Rivka')); assert.equal(m.shop_told, 'yes');
});
test('"not yet" asks again later and "stop" ends the emails', async () => {
  const m = open({ followups_sent: '1' });
  await answer({ answer: 'later' }); assert.deepEqual([m.followup_on, m.followups_sent], [lib.isoIn(21), '0']);
  await answer({ answer: 'stop' }); assert.equal(m.baby_status, 'do not contact');
  await run(TUE + 400 * 864e5); assert.equal(sent.length, 0);
});
test('a wrong link code is refused', async () => {
  const m = open();
  assert.equal((await answer({ answer: 'stop', token: 'nope' })).statusCode, 403);
  assert.equal(m.baby_status, 'expected');
});
