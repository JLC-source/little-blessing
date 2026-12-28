# Rivka’s Blessings site

Static page plus three small Netlify functions:

- `netlify/functions/config.js` gives the page the Stripe publishable key.
- `netlify/functions/create-intent.js` creates the $1 payment and saves the address, phone, email, both Hebrew names, the baby's birth date and boy/girl on the payment (Stripe Dashboard > Payments > open a payment > Metadata).
- `netlify/functions/order-email.js` emails each paid gift order (names, birth date, address, phone). Stripe calls it; other payments in the Stripe account are ignored.

Checkout runs on the page: Apple Pay, Google Pay and Link through Stripe's Express Checkout, plus a card form. Delivery is limited to NY, NJ and CT, and the server checks this as well.

## Settings on Netlify (Site configuration > Environment variables)

- `STRIPE_SECRET_KEY` = sk_live_... (secret, never put it in the page)
- `STRIPE_PUBLISHABLE_KEY` = pk_live_...

For the order emails:

- `GMAIL_USER` = the Gmail address that sends them
- `GMAIL_APP_PASSWORD` = an app password for that Gmail account (secret; needs 2-Step Verification)
- `ORDER_EMAIL_TO` = who gets them, separated by commas
- `STRIPE_WEBHOOK_SECRET` = whsec_... from the webhook below (secret)

Redeploy after changing any of these.

## Stripe

Settings > Payment methods > Payment method domains: add the Netlify domain (for example little-blessing.netlify.app). That turns on Apple Pay and Google Pay there. The Apple Pay check file is already served by netlify.toml.

Webhook for the order emails: endpoint `https://rivkasblessings.netlify.app/api/order-email`, events `payment_intent.succeeded` and `checkout.session.completed`. It must be the address the site is on now: Stripe does not follow redirects, so change it if the site moves.

If the functions are not set up, the page falls back to the Stripe payment link.
