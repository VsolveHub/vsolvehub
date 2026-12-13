# 0033 — Stays monetisation v1 (lean)

Status: **Built — owner verification pending** (backend, customer, partner and admin web; mobile apps not yet). This follows the client's final monetisation plan, cut down to
what v1 needs. Prices and limits are launch defaults and Ops can change them.

## 0. Scope

**In v1**
1. Customer contact unlock: 3 free contacts, then plans at ₹29 (1 contact), ₹99 (5 contacts,
   30 days) and ₹249 (20 contacts, 60 days).
2. Partner plans: Free Host (2 active properties) and Growth Host (₹499/month, unlimited
   properties, 2 featured slots).
3. Extra featured slot: ₹199 per slot per month.
4. Privacy: owner identity hidden on every surface until the customer unlocks.

**Cut from v1** (each can be added later without redoing anything)

| Client plan item | v1 handling |
|---|---|
| Pricing calculator UI | Plans page shows plain prices |
| Advanced analytics / dashboard, revenue analytics | One number per property: "unlocks in the last 30 days". Revenue uses the existing `ops/stays/money` summary with two new lines |
| "Partner chooses which 2 stay active" screen on downgrade | Keep the 2 oldest live properties. The partner can pause one and unpause another afterwards |
| Separate reports module | A "Wrong number" button on an unlocked contact flags that unlock. Ops sees flagged unlocks and taps **Replace credit** |
| Automatic detection of contact details in photos | Item on the moderation checklist (manual) |
| Configuring every value in admin | Prices, credits, validity and slot counts are plan rows, edited in the existing plan editor. Only 4 other settings (§4) |
| Priority support | Process only, no code |

## 1. Customer

**Flow:** Browse → **Contact Owner** → (sign in / verify phone if needed) →
- free contact or plan credit left → confirm sheet ("Use 1 of 3 free contacts") → contact shown
- nothing left → plans sheet → Razorpay → plan activated **and this property unlocked** → contact shown

| Before unlock | After unlock |
|---|---|
| Photos, room types, availability, prices, amenities, reviews, area name and area map | Plus: property name, owner name, phone, Call, WhatsApp, full address, exact pin, **Enquire**, **Schedule visit** |
| Generated title, e.g. "Boys PG in Gachibowli", and "Verified owner" | |

**Rules**
- An unlock is permanent per customer and property. Unlocking the same property again costs nothing.
- Free contacts: 3 per verified phone, lifetime. Paid credits expire with their plan.
- When the customer holds more than one plan, use the one that expires first.
- Limit: 20 new unlocks per day.
- No new unlocks on paused, removed or deleted properties. Contacts already unlocked stay in
  **My stays → Unlocked**.
- If payment fails, nothing is charged and nothing is unlocked. If Razorpay sends a callback
  twice, the plan is still activated only once.

## 2. Partner

- **Active property** = submitted or approved **and** live. Drafts, paused and archived properties
  don't count. One building is one property, however many rooms it has.
- Free Host: 2 active properties. Submitting or unpausing a 3rd opens the **Upgrade** sheet.
- Growth Host: unlimited properties and 2 included featured slots, for 30 days.
- Buying Growth while it's active or in grace **extends from the current end date**, so no days
  are lost.
- **Expiry:** ACTIVE → GRACE (7 days, everything keeps working) → EXPIRED.
  - On expiry, the included slots end. Live properties above 2 are paused, keeping the oldest
    two. No data is deleted.
  - Notifications go out 7, 3 and 1 days before the end, and on expiry.

### Featured slots
- Each slot is one row with an expiry date and at most one property assigned. A slot is either
  *included* (comes with Growth and ends with it) or *paid* (₹199, its own 30 days). Free Hosts
  can buy paid slots too.
- The partner assigns any of their live, approved properties to a slot. One property can be in
  only one slot. A slot can be reassigned once every 24 hours.
- If a property stops being eligible (paused, removed, rooms full), it leaves its slot and the
  slot is free to reassign.
- **Search:** featured properties come first only in the default sort, and only among properties
  that match the customer's filters. Their order rotates daily (random order seeded by the
  date). Sorting by price or rating ignores featuring, but the badge still shows.
- Included and paid slots rank the same.

## 3. Backend (`backend/apps/stay`)

### Models — 4 new, 2 extended
```text
StayContactPlan     code, name, price_paise, credits, validity_days, is_active, sort      # 3 rows seeded
StayContactPass     customer, plan, payment_attempt(1:1), unlock_property(null),
                    credits_total, credits_used, status(PENDING|ACTIVE|EXPIRED), starts_at, ends_at
StayContactUnlock   customer, property, source(FREE|PLAN), pass(null),
                    flagged_at, flag_reason, credit_replaced_at, created_at
                    UNIQUE(customer, property)
StayFeaturedSlot    host, source(INCLUDED|PAID), subscription(null), payment_attempt(null),
                    property(null), assigned_at, ends_at, status(ACTIVE|EXPIRED)
                    partial UNIQUE(property) WHERE status=ACTIVE
StaySubscriptionPlan  (exists)  + included_featured_slots
Property              (exists)  + address (private), public_title, public_slug
```
Plus a small settings row (singleton): `free_contacts=3`, `daily_unlock_limit=20`,
`free_property_limit=2`, `grace_days=7`.

New payment purposes: `A9_STAY_CONTACT_PLAN` and `A9_STAY_FEATURED_SLOT`.
`A9_STAY_SUBSCRIPTION` already exists.

### Services (atomic and idempotent; each one replaces or extends existing code)
- `unlock_contact(customer, property)`: lock the customer row. If already unlocked, return it.
  Otherwise use a free contact, else a plan credit, else raise `contact_plan_required`.
- `buy_contact_plan` / `on_contact_plan_captured`: activate the plan, then unlock
  `unlock_property`.
- `replace_unlock_credit(unlock)`: Ops action that gives the credit back.
- `assert_stay_subscription_capacity`: rewrite it so having no plan means the free limit, not a
  block.
- `start_stay_subscription_purchase` / `complete_…`: extend instead of replace. Create the 2
  included slots. Reopen behind a new flag instead of `STAY_ENQUIRY_ONLY_LAUNCH`.
- `expire_stay_subscriptions`: grace length comes from settings. On expiry, end included slots
  and pause live properties above the limit (today it pauses **all** of them).
- `buy_featured_slot`, `assign_featured_slot(slot, property)` with the 24-hour check.
- One daily Celery task: expire passes, slots and subscriptions; free slots whose property is no
  longer eligible; send the expiry notifications.
- Browse ranking: `annotate(is_featured=Exists(active slot))` and order by it in the default
  sort only.

### API
| Who | Endpoint | Change |
|---|---|---|
| Customer | `GET /stays`, `GET /stays/{key}` | Remove `host_name`, `host_phone`, `host_id`, real `title`. Add `public_title`, `is_featured` |
| Customer | `GET /stays/{id}/contact` | New. Auth required, `no-store`. Returns `unlock_state`, plus `contact` once unlocked |
| Customer | `POST /stays/{id}/unlock` | New. Returns 200, 409 `contact_plan_required`, 409 `phone_unverified` or 429 |
| Customer | `GET /stays/contact-plans`, `POST /me/stay-contact-plans {plan_id, property_id}` | New. Purchase uses the existing Razorpay handoff |
| Customer | `GET /me/stay-unlocks`, `POST /me/stay-unlocks/{id}/flag` | New |
| Customer | Enquire and visit create | Return 403 `contact_locked` when the property is not unlocked |
| Partner | `GET/POST /partner/stays/subscription` | Exists. Add `usage {properties, limit, slots}` |
| Partner | `GET/POST /partner/stays/featured-slots`, `POST …/{id}/assign` | New |
| Partner | Publish / unpause | 409 `plan_property_limit_reached` opens the Upgrade sheet |
| Ops | Contact plans CRUD, settings, unlock list + replace credit, subscriptions list | New, inside the existing Stays workspace |

### Privacy checklist (everything must be closed before switch-on)
1. The public serializers above. Enquiry, visit and reservation serializers keep `host_phone`,
   which is now only reachable after unlocking.
2. Slug: today it is built from the property name. Change it to `public_slug` and 301-redirect
   the old slugs.
3. SEO metadata in `frontend/apps/customer/app/(flow)/stays/[slug]/layout.tsx`, the sitemap and
   image alt text.
4. Text search must not match the real name.
5. Reject phone numbers, emails and links in descriptions, house rules and reviews (regex on save).
6. Messages to customers (notification templates) use the public title until unlock.
7. The AI assistant reads stays through the public serializer only.

## 4. Frontend

- **Customer web:** cards and detail page (public title, Featured badge); a contact block with
  locked and unlocked states, reusing `owner-contact.tsx`; a confirm sheet; a plans sheet;
  Enquire and Visit go through the gate; an **Unlocked** tab in `/stays/mine`.
- **Partner web:** a plan strip on the stays home; a Plans page with Growth and slot purchase;
  the Upgrade sheet; a featured-slot picker and "unlocks last 30 days" on the property card;
  expiry banners.
- **Ops:** add `included_featured_slots` to `stay-plans.tsx`; tabs for Contact Plans, Settings,
  Unlocks (with Replace credit) and Subscriptions.
- **Mobile (Mobile developer):** the same screens. Ship them before switch-on and raise the
  minimum app version through the existing app-version gate.

## 5. Build order

1. **Privacy** (§3 checklist), behind a switch. This closes the leak on every client at once.
2. **Customer unlock**: models, unlock, plans, Razorpay, My stays.
3. **Partner plans**: free limit, Growth, extend and expiry.
4. **Featured slots**: purchase, assign, ranking, daily task.
5. **Ops screens.**
6. **Release:** Razorpay test mode end-to-end on staging, then web plus mobile force-update, then
   switch on partner plans, then customer unlock.

## 6. Tests to write (the owner runs them)

- **Unlock:** free → credit → plan required; replay costs nothing; two unlocks at the same time
  deduct one credit; daily limit; ineligible property.
- **Payments:** capture activates the plan once and unlocks the property; replayed webhook does
  nothing; failed payment changes nothing.
- **Privacy:** no response contains the owner name, phone, real title or exact pin while locked;
  enquire and visit are blocked while locked.
- **Partner:** free-limit counting; buying Growth extends; grace; expiry pauses only the extras
  and ends included slots.
- **Slots:** one property per slot; 24-hour reassign; ineligible property releases its slot;
  ranking only in the default sort and only within filters.

## No launch migration

There are no live partners or guests yet (owner, 13 December 2026), so v1 has no launch command,
no legacy unlocks and no complimentary plans. Migration `stay.0032` only seeds the settings row,
the three contact plans and Growth Host, switches off the unused basic / pro / business plans, and
rebuilds slugs from the public title so the property name never appears in a URL.
