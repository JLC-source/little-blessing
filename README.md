# Rivka’s Blessings site

Static page plus two small Netlify functions:

- `netlify/functions/config.js` gives the page the Stripe publishable key.
- `netlify/functions/create-intent.js` creates the $1 payment and saves the address, phone, email, both Hebrew names, the baby's birth date and boy/girl on the payment (Stripe Dashboard > Payments > open a payment > Metadata).

Checkout runs on the page: Apple Pay, Google Pay and Link through Stripe's Express Checkout, plus a card form. Delivery is limited to NY, NJ and CT, and the server checks this as well.

## Baby wasn't born yet

Parents can order before the birth. The payment then has `baby_status` = `expected`, no baby name or birth date, the chosen `gift_color`, and `due_date` if they gave one. The box ships right away without the certificate.

- `netlify/functions/baby-followup.js` runs daily. Two weeks after the due date (or four weeks after the order) it emails the parents a private link, and reminds them once three weeks later. It skips Shabbat and Yom Tov.
- `baby.html` is the page behind that link. Parents send the name and birth date, say "not yet" (we ask again in three weeks), or ask us not to write again.
- `netlify/functions/baby-details.js` saves the answer on the same payment (`baby_status` = `born` or `do not contact`) and emails the shop that a certificate is needed.

The follow-ups use the Gmail settings and `ORDER_EMAIL_TO` from the order emails, and stay off until `FOLLOWUP_EMAILS` = `on`. The Stripe key needs PaymentIntents: Write. Changing `STRIPE_SECRET_KEY` makes links that were already emailed stop working.

## Settings on Netlify (Site configuration > Environment variables)

- `STRIPE_SECRET_KEY` = sk_live_... (secret, never put it in the page)
- `STRIPE_PUBLISHABLE_KEY` = pk_live_...

## Stripe

Settings > Payment methods > Payment method domains: add the Netlify domain (rivkasblessings.netlify.app). That turns on Apple Pay and Google Pay there. The Apple Pay check file is already served by netlify.toml.

If the functions are not set up, the page falls back to the Stripe payment link.

## Address

The site is https://rivkasblessings.netlify.app. The old address, little-blessing.netlify.app, belongs to a second Netlify project (base directory `forward`) that only forwards old links.
