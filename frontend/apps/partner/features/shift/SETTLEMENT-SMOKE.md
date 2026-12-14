# Settlement card — owner verification

Built; visual and test verification pending. Agents do not run tests under the
repository's owner-run rule.

1. Open a customer-confirmed day with approved extras at 320px, 390px, 768px and
   desktop widths. Extra-work titles wrap, amounts align and buttons stay usable.
2. Check the payment amount matches `settlement.amount_paise`. The wage subtotal
   is that recorded total minus recorded extras; it is not a fresh attendance
   price calculation. Approved details have no repeated status badges.
3. Check an unapproved or declined extra appears under Other extra requests
   and does not change the collection total. Only amendments with `applied_at`
   belong to the applied-details list.
4. Share the payment link. It must use the published link and recorded amount.
   Confirm receipt on one side only: the card must say it is waiting for the
   other party. After both confirm, collection actions disappear.
5. Block the amendment read. Its retry is visible while the recorded settlement
   amount and payment controls stay available. Check the null-settlement and
   no-payment-link states without inventing an amount or UPI address.
6. Check Request additional work and Report a problem still open their existing
   controls. Repeat key labels in English, Telugu and Hindi.
7. From a completed-job summary, tap View day details or anywhere in its day
   card. Both open `/work/jobs/{jobId}/days/{stageId}` for that exact day.
   A supervisor-only payment confirmation stays pending; only SETTLED says
   Paid. Check multiple day cards at mobile and desktop widths, including a
   cancelled day and one without a recorded amount. Support follows the summary
   without a viewport-height gap.

8. With an approved Services account, open a day from both an active job and
   a completed job. At 1024px and 1440px check that the day and crew names are
   visible, with attendance and settlement details when recorded. Check the
   back link returns to the same job. Crew changes, sharing a payment link,
   confirming receipt and requesting extras should be unavailable in this view.
   Open the crew URL directly and follow View day details back to that day.
   At 390px and 1023px check that the usual permitted actions are available.
   Resize across 1024px in both directions and check the view changes.

Run from `frontend`:

```powershell
pnpm exec vitest run settlement-phase.test.tsx settlement-extras.test.ts
```
