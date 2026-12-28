// Sends an email from the shop's Gmail, through the small script in google/send-mail.gs.
const mailUrl = () => (process.env.MAIL_URL || '').trim();
const mailReady = () => mailUrl().startsWith('https://script.google.com/');

// mail: { to, subject, text, html, replyTo, id }. "to" is one address or a list. An email with an
// id that already went out in the last six hours is not sent again.
async function send(mail) {
  const body = JSON.stringify({ ...mail, to: [].concat(mail.to).join(',') })
    .replace(/[^\x00-\x7f]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')); // plain ASCII, so Hebrew arrives intact
  const r = await fetch(mailUrl(), { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(25000) });
  // Google answers with a web page, not our "ok", when the script failed or isn't shared correctly.
  const answer = await r.json().catch(() => null);
  if (!answer || answer.ok !== true) throw new Error('Email not sent, Google answered ' + r.status);
}

module.exports = { send, mailReady };
