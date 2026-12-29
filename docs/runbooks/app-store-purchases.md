# Apple in-app purchases: setup and support

**What this is.** On iPhone, Apple must take the payment for anything digital. These four are sold
through Apple there; Android, the website and all real-world services keep Razorpay.

| Sold | App | Type in App Store Connect |
|---|---|---|
| Stay owner plans | Partner | Non-Renewing Subscription |
| Featured slots | Partner | Consumable |
| Job-post plans | Partner | Non-Renewing Subscription |
| Owner-contact plans | Customer | Consumable |

Everything is off until `APP_STORE_PURCHASES_ENABLED=true` and the app's id is set. While it is
off, or while a product does not exist at Apple, iPhone shows no paid plan. It never falls back to
Razorpay.

## Set it up, in this order

1. **App Store Connect > Business:** accept the Paid Apps Agreement and complete the tax and bank
   forms. Nothing sells before this.
2. Deploy the backend and run its migrations (`commerce 0024`, `stay 0046`).
3. On the server, list the products to create, with ids, types and suggested prices:

   ```bash
   python manage.py app_store_products
   ```

   Create each one **with exactly that product id**; an id can never be reused or renamed. Add a
   name, a description, a price for India and a review screenshot.
4. For each app, under App Information, set both the production and sandbox **App Store Server
   Notifications (Version 2)** URLs:
   - Customer: `https://<api host>/api/v1/app-store/notifications/customer`
   - Partner: `https://<api host>/api/v1/app-store/notifications/partner`
5. Set the environment values and restart: `APP_STORE_PURCHASES_ENABLED=true`,
   `APP_STORE_CUSTOMER_APP_ID` and `APP_STORE_PARTNER_APP_ID` (the "Apple ID" number under App
   Information). No key or secret is needed: the server checks Apple's signature.
6. Submit the first in-app purchases together with the app version that sells them.

## Testing

TestFlight and App Review pay with Apple's free sandbox. The server accepts sandbox purchases only
from `OTP_REVIEW_PHONE_NUMBER` and the numbers in `APP_STORE_SANDBOX_PHONE_NUMBERS`; otherwise
anyone on TestFlight could get plans free. Those purchases are stored with provider
`apple_sandbox`. `APP_STORE_SANDBOX_OPEN=true` accepts everyone: **staging only**.

Test on a real iPhone: buy each kind; cancel; turn off the network right after paying, then reopen
the app; buy again after a plan ends; and refund one from the sandbox account.

## When a plan or price changes

- **New plan or period:** run `app_store_products` again and create the new product at Apple. Until
  then iPhone does not offer it.
- **New price:** change it at Apple too. iPhone always shows and charges Apple's price.

## Support

- **Paid but nothing happened:** ask them to open the app while online. It sends unfinished
  purchases again by itself; "Restore purchases" does the same. Do not ask them to pay again.
- **Refunds:** only Apple can give one (<https://reportaproblem.apple.com>). When Apple tells us, the
  plan or unused contacts end by themselves. Already unlocked contacts stay.
- **Financial exceptions** to handle by hand: `apple_second_charge` (one purchase charged twice) and
  `apple_refund_reversed` (Apple took a refund back, so the plan may need to be given again).

## Ask the accountant

Apple is the seller and sends the receipt, so **we issue no GST invoice for these sales**. Apple
keeps a commission and pays the rest to the company. Confirm how to book the commission and the
payout before turning this on.
