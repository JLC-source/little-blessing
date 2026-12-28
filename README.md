# Rivka’s Blessings site

Static page plus three small Netlify functions:

- `netlify/functions/config.js` gives the page the Stripe publishable key.
- `netlify/functions/create-intent.js` creates the $1 payment and saves the address, phone, email, both Hebrew names, the baby's birth date and boy/girl on the payment (Stripe Dashboard > Payments > open a payment > Metadata).
- `netlify/functions/order-email.js` emails each paid gift order (names, birth date, address, phone). Stripe calls it; other payments in the Stripe account are ignored.

Checkout runs on the page: Apple Pay, Google Pay and Link through Stripe's Express Checkout, plus a card form. Delivery is limited to NY, NJ and CT, and the server checks this as well.

## Baby wasn't born yet

Parents can order before the birth. The payment then has `baby_status` = `expected`, no baby name or birth date, the chosen `gift_color`, and `due_date` if they gave one. The box ships right away without the certificate.

- `netlify/functions/baby-followup.js` runs daily. Two weeks after the due date (or four weeks after the order) it emails the parents a private link, and reminds them once three weeks later. It skips Shabbat and Yom Tov.
- `baby.html` is the page behind that link. Parents send the name and birth date, say "not yet" (we ask again in three weeks), or ask us not to write again.
- `netlify/functions/baby-details.js` saves the answer on the same payment (`baby_status` = `born` or `do not contact`) and emails the shop that a certificate is needed.

The follow-ups are sent like the order emails (`MAIL_URL`, `ORDER_EMAIL_TO`) and start once `MAIL_URL` is set. The Stripe key needs PaymentIntents: Write. Changing `STRIPE_SECRET_KEY` makes links that were already emailed stop working.

## Settings on Netlify (Site configuration > Environment variables)

- `STRIPE_SECRET_KEY` = sk_live_... (secret, never put it in the page)
- `STRIPE_PUBLISHABLE_KEY` = pk_live_...

For the order emails:

- `MAIL_URL` = https://script.google.com/macros/s/.../exec, the web app address of `google/send-mail.gs` (secret: whoever has it can send email from that Gmail account). Paste that file into a new project on script.google.com, signed in to the Gmail account that should send, then Deploy > New deployment > Web app, "Execute as" Me, "Who has access" Anyone. Gmail allows 100 recipients a day.
- `ORDER_EMAIL_TO` = who gets them, separated by commas
- `STRIPE_WEBHOOK_SECRET` = whsec_... from the webhook below (secret)

Redeploy after changing any of these.

## Stripe

Settings > Payment methods > Payment method domains: add the Netlify domain (rivkasblessings.netlify.app). That turns on Apple Pay and Google Pay there. The Apple Pay check file is already served by netlify.toml.

Webhook for the order emails: endpoint `https://rivkasblessings.netlify.app/api/order-email`, events `payment_intent.succeeded` and `checkout.session.completed`. It must be the address the site is on now: Stripe does not follow redirects, so change it if the site moves.

If the functions are not set up, the page falls back to the Stripe payment link.

## Address

The site is https://rivkasblessings.netlify.app. The old address, little-blessing.netlify.app, belongs to a second Netlify project (base directory `forward`) that only forwards old links.
