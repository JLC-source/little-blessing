// Runs in the shop's own Google account (script.google.com) and sends the site's emails from it.
// Deploy as a web app: "Execute as" Me, "Who has access" Anyone. The web app's address works like
// a password: whoever has it can send email from this account. Keep it only in Netlify, as MAIL_URL.
function doPost(e) {
  const mail = JSON.parse(e.postData.contents);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    // The site may ask again when an answer got lost. The same email goes out only once.
    const cache = CacheService.getScriptCache();
    if (!mail.id || !cache.get(mail.id)) {
      const message = { to: mail.to, subject: mail.subject, body: mail.text, htmlBody: mail.html, name: "Rivka's Blessings" };
      if (mail.replyTo) message.replyTo = mail.replyTo;
      MailApp.sendEmail(message);
      if (mail.id) cache.put(mail.id, 'sent', 21600); // 6 hours, the longest Google allows
    }
  } finally {
    lock.releaseLock();
  }
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}
