"""Which notices also go out on WhatsApp or SMS, and exactly what each one says.

## One table for the whole app

Every notice in the app is written once, through `request_notification`, as an in-app notice (or,
for a few, a push). `channel_router` copies a notice onto WhatsApp or SMS when, and only when, its
template code is a key here. Nothing else in the codebase decides which notices reach a phone, so
moving a notice between channels is an edit to this table and nothing more. The split was agreed
in the notification channel plan (WhatsApp for money, confirmations and decisions with a deadline;
SMS for the few that must land without data; everything else stays in-app and push).

## The text is the approved template

`Route.text` is the text submitted to Meta (WhatsApp) or registered on DLT (SMS), with `{name}`
for each value. It is written out here rather than derived from the in-app copy on purpose: an
approved template cannot change when somebody rewords a feed notice. `manage.py
channel_templates` prints every entry in the form each provider asks for.

- **No codes on WhatsApp.** A PIN or other code in a template makes Meta class it as an
  authentication message and refuse it as Utility (`rental_booking_confirmed` was refused so).
  The message says where the code is; the code itself stays in the app.
- **WhatsApp.** Each `{name}` becomes `{{1}}`, `{{2}}` … in order of appearance; a name that
  appears twice takes two numbers and is sent twice. Every text starts with "V Solve Hub:" because
  Meta refuses a template that starts with a value. Optional fragments of the in-app copy (a
  host's note, a reason) are left out: Meta refuses an empty value.
- **SMS.** Each `{name}` is one DLT variable (`{#var#}`), at most 30 characters, sent to MSG91
  under the same name. The MSG91 template id comes from `settings.MSG91_TEMPLATE_IDS`.

Every `{name}` must be a value the source notice already carries. `tests/notifications/
test_channel_plan.py` checks that against the in-app and push copy, so a route can never ask for
a value its notice does not have.
"""

import re
from dataclasses import dataclass
from typing import Final

from .models import NotificationIntent

__all__ = [
    "LINK_VALUES",
    "OPEN_JOB",
    "PARTNER_WORK_LINK",
    "PLAN",
    "STATUS_CTA",
    "STATUS_LINK",
    "TRACK_BOOKING",
    "LinkButton",
    "Route",
    "route_for",
    "routes_for",
]

WHATSAPP: Final[str] = NotificationIntent.Channel.WHATSAPP
SMS: Final[str] = NotificationIntent.Channel.SMS

_PLACEHOLDER = re.compile(r"\{([a-z0-9_]+)\}")


#: A booking's public status page; the code after it is `BookingGroup.tracking_code`. Written
#: into the SMS texts as it is registered on DLT, and whitelisted there as a URL.
STATUS_LINK: Final[str] = "https://www.vsolvehub.com/t?c="
#: A Partner's jobs, which the Partner app opens directly.
PARTNER_WORK_LINK: Final[str] = "https://partner.vsolvehub.com/work/all"
#: One job, which the Partner app opens directly; the booking id follows.
PARTNER_JOB_LINK: Final[str] = "https://partner.vsolvehub.com/work/jobs/"
#: Airtel registers a dynamic link by its fixed part, which must end in "?" (DLT, 2026): the code
#: goes in the query string, and `https://www.vsolvehub.com/t?` is the one customer CTA. The receipt
#: is the same page asked to lead with the receipt (`&receipt=1`), so it needs no CTA of its own.
#: The older `/t/<code>` form still opens, for links already sent.
STATUS_CTA: Final[str] = "https://www.vsolvehub.com/t?"

#: Values a route may ask for that are not in the notice's own copy, and where each comes from
#: (`channel_router._copy_context`).
LINK_VALUES: Final[dict[str, str]] = {
    "tracking_code": "the status-link code of the BOOKING_GROUP the notice targets",
    "target_id": "the Booking a partner booking notice targets",
    "status_url": "STATUS_LINK + tracking_code: the booking's status page",
    "receipt_url": "STATUS_LINK + tracking_code + &receipt=1: the status page, receipt first",
    "jobs_url": "PARTNER_WORK_LINK: the partner's jobs",
    "booking": "'<service> on <when>' (or 'visit on <when>' when that is longer than 40)",
}

#: Values a notice carries that its in-app copy does not show, which its channel copies may use.
#: A push-only notice has no in-app copy at all. An in-app copy must never start needing a value its
#: notices did not always carry: the feed renders stored notices with today's copy (1 Dec 2026, the
#: booking-confirmed amount took the customer feed down).
NOTICE_EXTRA_VALUES: Final[dict[str, tuple[str, ...]]] = {
    "partner_job_cancelled": ("service", "when"),
    "customer_booking_confirmed": ("paid_amount",),
    "customer_visit_arrived": ("service",),
}

#: The DLT variable tag of every SMS value (Airtel, 2026: the tag sits in the text, and `{#var#}`
#: is gone). `alphanumeric` takes letters, numbers and special characters up to 40 — a service, a
#: day and time, an amount like 2,500; `url` a whole registered link up to 120. Airtel allows three
#: values per template without a separate justification, so no SMS here uses more.
DLT_TAGS: Final[dict[str, str]] = {
    "partner_name": "alphanumeric",
    "service": "alphanumeric",
    "when": "alphanumeric",
    "time": "alphanumeric",
    "booking": "alphanumeric",
    "paid_amount": "alphanumeric",
    "refund_amount": "alphanumeric",
    "asset_title": "alphanumeric",
    "end_date": "alphanumeric",
    "status_url": "url",
    "receipt_url": "url",
    "jobs_url": "url",
}
#: Airtel's limit on values per template without a business justification.
DLT_MAX_VALUES: Final[int] = 3


@dataclass(frozen=True, slots=True)
class LinkButton:
    """A WhatsApp URL button whose link ends in one value: `url_base` + the notice's `value`."""

    label: str
    url_base: str
    #: The context key whose value completes the link.
    value: str


#: "Track booking" on every customer booking message: the booking's status page.
TRACK_BOOKING: Final[LinkButton] = LinkButton("Track booking", STATUS_LINK, "tracking_code")
#: "Open job" on every partner booking message: the job itself, in the Partner app.
OPEN_JOB: Final[LinkButton] = LinkButton("Open job", PARTNER_JOB_LINK, "target_id")


@dataclass(frozen=True, slots=True)
class Route:
    """One notice's copy on one more channel."""

    channel: str
    #: The approved template text, `{name}` for each value. See the module docstring.
    text: str
    #: WhatsApp only: the URL button the template was approved with, if any.
    button: LinkButton | None = None

    @property
    def variables(self) -> tuple[str, ...]:
        """The context keys the text needs, in order of appearance, repeats included."""

        return tuple(_PLACEHOLDER.findall(self.text))


#: template code -> the extra channels it goes out on (at most one route per channel). Grouped by
#: area; each comment says who receives it and its priority in the channel plan.
PLAN: Final[dict[str, tuple[Route, ...]]] = {
    # --- Jobs ------------------------------------------------------------------------------------
    # Job seeker · High priority
    "job_interview_invite": (
        Route(
            WHATSAPP,
            "V Solve Hub: Interview invitation: {job_title}\n\n{business_name} invited you for "
            "an interview on {when} ({mode}). Accept or ask for another time.",
        ),
    ),
    # Employer · Medium priority
    "job_interview_reschedule": (
        Route(
            WHATSAPP,
            "V Solve Hub: {candidate_name} asked for another time\n\nFor {job_title} on {when}. "
            "Propose a new time.",
        ),
    ),
    # --- M2 crews --------------------------------------------------------------------------------
    # Customer · High priority
    "m2_booking_fee_charged_customer": (
        Route(
            WHATSAPP,
            "V Solve Hub: Your crew is confirmed\n\n{partner_name} is booked. Pay the crew "
            "directly at the end of each day, at the published rate you agreed.",
        ),
    ),
    # Partner · High priority
    "m2_booking_fee_charged_partner": (
        Route(
            WHATSAPP,
            "V Solve Hub: The customer paid — this job is yours\n\nThe booking fee cleared, so "
            "this job is confirmed. Do not travel before the agreed day.",
        ),
    ),
    # Partner · Medium priority
    "m2_booking_fee_forfeited_partner": (
        Route(
            WHATSAPP,
            "V Solve Hub: {amount} travel compensation added\n\nThe customer cancelled late or "
            "did not show. Part of their booking fee is yours for the wasted trip; it lands in "
            "your earnings.",
        ),
    ),
    # Partner · High priority
    "m2_booking_fee_waived_partner": (
        Route(
            WHATSAPP,
            "V Solve Hub: Confirmed — this job is yours\n\nYou are the replacement crew on this "
            "job. There is no booking fee on a replacement, so nothing is waiting on the "
            "customer. The address is on the job page.",
        ),
    ),
    # Partner · High priority
    "m2_cash_demand_reported_partner": (
        Route(
            WHATSAPP,
            "V Solve Hub: A report was filed on this job\n\nThe customer reported being asked "
            "for money outside the published rate. Support will call you. Anything owed on this "
            "job is held until they have.",
        ),
    ),
    # Customer · High priority
    "m2_crew_offer_accepted": (
        Route(
            WHATSAPP,
            "V Solve Hub: A crew is holding your dates\n\n{partner_name} can send {headcount} "
            "for your job. They are holding the dates while you pay the booking fee — the hold "
            "does not last long.",
        ),
    ),
    # Customer · High priority
    "m2_crew_vendor_no_show": (
        Route(
            WHATSAPP,
            "V Solve Hub: Your crew did not arrive\n\nWe have refunded your booking fee in full "
            "and started looking for another crew at no extra cost.",
        ),
    ),
    # Partner · Medium priority
    "m2_crew_vendor_no_show_partner": (
        Route(
            WHATSAPP,
            "V Solve Hub: Reported as not arrived\n\nThe customer says your crew did not come. "
            "The job has gone to another lead and this is recorded against your standing. If "
            "that is wrong, support can look at it.",
        ),
    ),
    # Partner · High priority
    "m2_engagement_opened_partner_crew": (
        Route(
            WHATSAPP,
            "V Solve Hub: Confirmed — address unlocked\n\nThe customer paid the booking fee. "
            "Open the job for the address and their number, and name the crew for day one.",
        ),
    ),
    # `m2_rate_card_exhausted` ("no one free at this rate") is deliberately not here: owner, 1 Dec
    # 2026. With nobody in reach it fires milliseconds after the Customer books, while they are
    # still on the screen that says so, and a WhatsApp for it is noise. In-app and push only.
    # Partner · Medium priority
    "m2_shift_attendance_disputed_partner": (
        Route(
            WHATSAPP,
            "V Solve Hub: The customer disagrees with today's count\n\nToday's day is not "
            "agreed. Support will call both of you; nothing changes on the other days.",
        ),
    ),
    # Customer · Medium priority
    "m2_shift_shortfall": (
        Route(
            WHATSAPP,
            "V Solve Hub: Fewer workers arrived than agreed\n\n{workers_present} of "
            "{workers_expected} turned up. What you owe for the day has been adjusted to match "
            "what actually arrived.",
        ),
    ),
    # --- M2 projects -----------------------------------------------------------------------------
    # Customer + Partner · High priority
    "m2_safety_incident_reported": (
        Route(
            SMS,
            "V Solve Hub: A safety incident was reported on your job. Our team is on it and work "
            "may pause. Open the app for details.",
        ),
    ),
    # Customer + Partner · Medium priority
    "m2_amendment_authorized": (
        Route(
            WHATSAPP,
            "V Solve Hub: The scope and price changed\n\nA change to this job was authorised. "
            "The agreed amount has moved accordingly.",
        ),
    ),
    # Customer + Partner · High priority
    "m2_cancellation_evaluated": (
        Route(
            WHATSAPP,
            "V Solve Hub: A cancellation needs your answer\n\nThe other party asked to cancel "
            "this job. Confirm it or dispute it — if you do nothing, it goes ahead when the "
            "window closes.",
        ),
    ),
    # Customer + Partner · High priority
    "m2_cancellation_executed": (
        Route(
            WHATSAPP,
            "V Solve Hub: The cancellation went through\n\nThis job is cancelled. Any refund it "
            "earned has been issued.",
        ),
    ),
    # Partner · High priority
    "m2_cancellation_executed_partner": (
        Route(
            WHATSAPP,
            "V Solve Hub: Customer cancelled\n\nThe customer cancelled this job. Any visit fee you "
            "have already earned is safe.",
        ),
    ),
    # Customer · High priority
    "m2_engagement_capability_suspended": (
        Route(
            WHATSAPP,
            "V Solve Hub: We had to pause your professional\n\nThis vendor has been suspended. "
            "Anything you funded that nobody earned has been returned and we are arranging a "
            "replacement.",
        ),
    ),
    # Customer · High priority
    "m2_engagement_completing_customer": (
        Route(
            WHATSAPP,
            "V Solve Hub: The work is finished\n\n{partner_name} marked this job complete. "
            "Accept it or raise a problem — if you do nothing, it closes on its own when the "
            "window ends.",
        ),
    ),
    # Customer · High priority
    "m2_engagement_opened_customer": (
        Route(
            WHATSAPP,
            "V Solve Hub: Your job is live\n\nEverything is agreed with {partner_name} and the "
            "job is open.",
        ),
    ),
    # Partner · High priority
    "m2_engagement_opened_partner": (
        Route(
            WHATSAPP,
            "V Solve Hub: You won this job\n\nThe customer chose your quote and the job is open "
            "— there is nothing to confirm. You can start work as the agreed schedule allows.",
        ),
    ),
    # Customer · High priority
    "m2_engagement_redispatched": (
        Route(
            WHATSAPP,
            "V Solve Hub: We found you another professional\n\nThe previous vendor could not "
            "continue, so {partner_name} is taking this job on at the same rate. Nothing extra "
            "is charged.",
        ),
    ),
    # Customer · Medium priority
    "m2_project_delay_claimed": (
        Route(
            WHATSAPP,
            "V Solve Hub: {partner_name} asked for more time\n\nThey have claimed "
            "{extension_days} extra day(s) on this project. Accept it or dispute it on the job "
            "page.",
        ),
    ),
    # Customer · Medium priority
    "m2_project_handover_submitted": (
        Route(
            WHATSAPP,
            "V Solve Hub: Your deliverables are ready to review\n\n{partner_name} submitted "
            "{deliverables} for your approval. Review them on the job page.",
        ),
    ),
    # Customer · High priority
    "m2_project_terminated_customer": (
        Route(
            WHATSAPP,
            "V Solve Hub: This project was ended\n\nThe project is closed. Anything you funded "
            "that nobody had earned has been refunded.",
        ),
    ),
    # Partner · High priority
    "m2_project_terminated_partner": (
        Route(
            WHATSAPP,
            "V Solve Hub: This project was ended\n\nThe project is closed. Anything you had "
            "already earned stays yours.",
        ),
    ),
    # Customer · High priority
    "m2_project_transfer_proposed": (
        Route(
            WHATSAPP,
            "V Solve Hub: A replacement professional is proposed\n\nWe have found someone who "
            "can take this project over. Review the change before it goes ahead — nothing moves "
            "until you answer.",
        ),
    ),
    # Customer · Medium priority
    "m2_project_transferred_customer": (
        Route(
            WHATSAPP,
            "V Solve Hub: Your project moved to another professional\n\n{partner_name} has taken "
            "it over. Anything the previous vendor had not earned has been returned to you.",
        ),
    ),
    # Partner · Medium priority
    "m2_project_transferred_partner": (
        Route(
            WHATSAPP,
            "V Solve Hub: This project has been transferred\n\nIt has moved to another vendor. "
            "Nothing further is expected from you on it.",
        ),
    ),
    # Customer · High priority
    "m2_stage_awaiting_review": (
        Route(
            WHATSAPP,
            "V Solve Hub: Work is waiting for your review\n\n{partner_name} submitted work for "
            "your approval. If you do not answer, it is approved automatically when the review "
            "window closes and the money is released.",
        ),
    ),
    # Partner · High priority
    "m2_stage_disputed": (
        Route(
            WHATSAPP,
            "V Solve Hub: The customer raised a dispute\n\nWork on this job is disputed, so its "
            "payment is on hold until it is resolved.",
        ),
    ),
    # Partner · High priority
    "m2_visit_booked_partner": (
        Route(
            WHATSAPP,
            "V Solve Hub: The customer paid — your visit is confirmed\n\nThe exact address is "
            "now in your visit workspace. Do not travel before the visit time.",
        ),
    ),
    # Customer · High priority
    "m2_visit_plan_charged": (
        Route(
            WHATSAPP,
            "V Solve Hub: Your site visits are booked\n\nYour visit plan is paid and "
            "{visit_count} scheduled. Each professional will estimate on site.",
        ),
    ),
    # --- Partner account -------------------------------------------------------------------------
    # Partner · Medium priority
    "partner_account_offboarded": (
        Route(
            WHATSAPP,
            "V Solve Hub: Your partner account is closed\n\nYou will not get new work, and your "
            "listings are hidden. Contact support if you have questions.",
        ),
    ),
    # Partner · Medium priority
    "partner_account_reinstated": (
        Route(
            WHATSAPP,
            "V Solve Hub: Your partner account is active again\n\nYou can take work again, and "
            "your listings are back on the app.",
        ),
    ),
    # Partner · High priority
    "partner_account_suspended": (
        Route(
            WHATSAPP,
            "V Solve Hub: Your partner account is paused\n\nYou will not get new work, and your "
            "listings are hidden, until it is reinstated. Contact support to find out more.",
        ),
    ),
    # --- Partner onboarding ----------------------------------------------------------------------
    # Partner applicant · High priority
    "partner_application_approved": (
        Route(
            WHATSAPP,
            "V Solve Hub: You are approved\n\nYour Vsolve Hub partner account is active. Open "
            "the app to set up and start taking work.",
        ),
    ),
    # Partner applicant · High priority
    "partner_application_changes_required": (
        Route(
            WHATSAPP,
            "V Solve Hub: Changes needed on your application\n\nOperations asked for changes: "
            "“{reason}”. Open your application, fix them and send it again.",
        ),
    ),
    # Partner applicant · Medium priority
    "partner_application_declined": (
        Route(
            WHATSAPP,
            "V Solve Hub: Your application was not approved\n\nWe cannot approve your partner "
            "application. If you think this is a mistake, contact support.",
        ),
    ),
    # Partner applicant · High priority
    "partner_document_rejected": (
        Route(
            WHATSAPP,
            "V Solve Hub: Replace your {document}\n\n{reason}. Open your application to upload a "
            "new file.",
        ),
    ),
    # --- Rentals ---------------------------------------------------------------------------------
    # Customer · High priority
    "rental_out_for_delivery": (
        Route(
            SMS,
            "V Solve Hub: {asset_title} is out for delivery. Keep your handover PIN ready.",
        ),
    ),
    # Customer · High priority
    "rental_overdue_return_customer": (
        Route(
            SMS,
            "V Solve Hub: Your rental of {asset_title} was due back on {end_date}. Please return "
            "it to the owner as soon as you can.",
        ),
    ),
    # Owner · Medium priority
    "rental_admin_claim_decision_owner": (
        Route(
            WHATSAPP,
            "V Solve Hub: Damage claim decided\n\nAdmin approved ₹{approved_amount} from the "
            "deposit on {asset_title}. The amount has been credited to your earnings.",
        ),
    ),
    # Customer · High priority
    "rental_booking_cancelled_customer": (
        Route(
            WHATSAPP,
            "V Solve Hub: Rental booking cancelled\n\nYour booking for {asset_title} "
            "({start_date} to {end_date}) was cancelled. Anything you paid will be refunded.",
        ),
    ),
    # Owner · Medium priority
    "rental_booking_cancelled_owner": (
        Route(
            WHATSAPP,
            "V Solve Hub: Booking cancelled: {asset_title}\n\nThe booking for {asset_title} from "
            "{start_date} to {end_date} was cancelled. Those dates are free again.",
        ),
    ),
    # Customer · High priority
    "rental_booking_confirmed": (
        Route(
            WHATSAPP,
            "V Solve Hub: Booking confirmed\n\nYour rental of {asset_title} is confirmed from "
            "{start_date} to {end_date}. Open the app for the handover details.",
        ),
    ),
    # Customer · High priority
    "rental_claim_decided_customer": (
        Route(
            WHATSAPP,
            "V Solve Hub: Damage claim resolved\n\n₹{refund_amount} of your deposit on "
            "{asset_title} has been refunded. ₹{deducted_amount} was approved for damage.",
        ),
    ),
    # Customer · High priority
    "rental_claim_raised": (
        Route(
            WHATSAPP,
            "V Solve Hub: The owner reported damage\n\nThe owner of {asset_title} reported "
            "damage and is asking ₹{amount_asked} from your deposit. Our team will review it and "
            "let you know the decision.",
        ),
    ),
    # Customer · Medium priority
    "rental_claim_rejected_customer": (
        Route(
            WHATSAPP,
            "V Solve Hub: Damage claim turned down\n\nOur team reviewed the owner's claim on "
            "{asset_title} and turned it down. Your full deposit of ₹{deposit_amount} is being "
            "refunded.",
        ),
    ),
    # Customer · Medium priority
    "rental_delivery_declined": (
        Route(
            WHATSAPP,
            "V Solve Hub: Delivery not available\n\nThe owner can't deliver {asset_title}. You "
            "can switch to self pickup or cancel. Nothing has been charged.",
        ),
    ),
    # Customer · Medium priority
    "rental_delivery_quoted": (
        Route(
            WHATSAPP,
            "V Solve Hub: Delivery price received\n\nThe owner quoted ₹{quote_amount} to deliver "
            "{asset_title}. Accept it to pay and confirm, or turn it down.",
        ),
    ),
    # Owner · High priority
    "rental_delivery_requested": (
        Route(
            WHATSAPP,
            "V Solve Hub: Delivery requested: {asset_title}\n\nA customer wants {asset_title} "
            "delivered. Send your transport price before the request expires.",
        ),
    ),
    # Customer · Medium priority
    "rental_handed_over_customer": (
        Route(
            WHATSAPP,
            "V Solve Hub: Your rental has started\n\n{asset_title} has been handed over to you. "
            "Please return it by {end_date}. Open the app for the rental details.",
        ),
    ),
    # Owner · High priority
    "rental_new_booking": (
        Route(
            WHATSAPP,
            "V Solve Hub: New booking: {asset_title}\n\n{customer_name} booked {asset_title} "
            "from {start_date} to {end_date}. Check the booking for their contact details.",
        ),
    ),
    # Owner · High priority
    "rental_new_enquiry": (
        Route(
            WHATSAPP,
            "V Solve Hub: New rental enquiry\n\n{customer_name} wants to rent {asset_title} from "
            "{start_date} to {end_date}. Open the enquiry to call them.",
        ),
    ),
    # Owner · Medium priority
    "rental_overdue_return_owner": (
        Route(
            WHATSAPP,
            "V Solve Hub: Please confirm return\n\n{asset_title} was due back on {end_date}. Tap "
            "to confirm the return or report damage.",
        ),
    ),
    # Customer · Medium priority
    "rental_owner_not_available": (
        Route(
            WHATSAPP,
            "V Solve Hub: Owner is not available\n\nThe owner of {asset_title} is not available "
            "for your requested dates.",
        ),
    ),
    # Owner · High priority
    "rental_quote_paid": (
        Route(
            WHATSAPP,
            "V Solve Hub: Quote accepted — booking confirmed\n\n{customer_name} paid your quote "
            "for {asset_title}. Check the booking for details.",
        ),
    ),
    # Customer · High priority
    "rental_quote_received": (
        Route(
            WHATSAPP,
            "V Solve Hub: You've received a quote\n\nThe owner quoted ₹{total_amount} for "
            "{asset_title}. Tap to review and pay.",
        ),
    ),
    # Customer · High priority
    "rental_return_confirmed": (
        Route(
            WHATSAPP,
            "V Solve Hub: Return confirmed — deposit refunded\n\nThe owner confirmed the return "
            "of {asset_title}. Your deposit of ₹{deposit_amount} has been refunded.",
        ),
    ),
    # --- Service bookings ------------------------------------------------------------------------
    # The five moments a booking must reach a phone even without data go by SMS as well as
    # WhatsApp: confirmed, on the way, arrived, late, cancelled. Every customer copy carries the
    # booking's status link; every partner copy carries the way into the job.
    # Customer · High priority
    "customer_booking_confirmed": (
        Route(
            WHATSAPP,
            "V Solve Hub: Booking confirmed: {service}\n\nWe have received your payment of "
            "₹{paid_amount}. {partner_name} will visit on {when}. Track your booking with the "
            "button below.",
            button=TRACK_BOOKING,
        ),
        Route(
            SMS,
            "V Solve Hub: You're all set! Rs {paid_amount} paid for {booking}. Receipt + live "
            "updates: {receipt_url}",
        ),
    ),
    # Customer · High priority
    "customer_visit_en_route": (
        Route(
            SMS,
            "V Solve Hub: Heads up! {partner_name} is on the way for your {service}. Keep your "
            "phone close. Track live: {status_url}",
        ),
    ),
    # Customer · High priority
    "customer_visit_arrived": (
        Route(
            SMS,
            "V Solve Hub: {partner_name} has arrived for your {service}. Share your start code "
            "from the app to begin: {status_url}",
        ),
    ),
    # Customer · High priority
    "customer_visit_late": (
        Route(
            WHATSAPP,
            "V Solve Hub: {partner_name} is running late\n\nYour {service} visit has not started "
            "yet. You can wait, reschedule for free, or cancel for a full refund.",
            button=TRACK_BOOKING,
        ),
        Route(
            SMS,
            "V Solve Hub: {partner_name} is running late for your {time} visit. Wait, pick a "
            "new time free, or cancel with full refund: {status_url}",
        ),
    ),
    # Customer · High priority. The partner said how late they will be, still inside the visit.
    "customer_partner_running_late": (
        Route(
            WHATSAPP,
            "V Solve Hub: {partner_name} is running late\n\nThey will now reach you by {time} for "
            "your {service}. You can wait, pick a new time for free, or cancel for a full refund.",
            button=TRACK_BOOKING,
        ),
        Route(
            SMS,
            "V Solve Hub: {partner_name} is running late and will reach you by {time}. Wait, or "
            "pick a new time or cancel free: {status_url}",
        ),
    ),
    # Customer · High priority. The partner needs more time than the visit allows: will they wait?
    # The status link answers it in one tap, signed in or not (`carts.tracking`).
    "customer_more_time_request": (
        Route(
            WHATSAPP,
            "V Solve Hub: {partner_name} needs more time\n\nThey can reach you by {time} for your "
            "{service}. Tap below to allow it, or to pick a new time or cancel for free. Please "
            "answer soon.",
            button=TRACK_BOOKING,
        ),
        Route(
            SMS,
            "V Solve Hub: {partner_name} is running a bit late and can reach you by {time}. OK to "
            "wait? Tap to answer: {status_url}",
        ),
    ),
    # Customer · High priority. Handed back too late to find someone: the Customer chooses.
    "customer_partner_cant_come": (
        Route(
            WHATSAPP,
            "V Solve Hub: Your professional cannot come\n\nPick a new time for your {service} for "
            "free, or get a full refund. If we do not hear from you, we refund you in full "
            "automatically.",
            button=TRACK_BOOKING,
        ),
        Route(
            SMS,
            "V Solve Hub: So sorry! Your pro can't make it for {service}. Pick a new time for "
            "free or get a full refund: {status_url}",
        ),
    ),
    # Customer · High priority. A paid visit has a new professional (a hand-back, replaced).
    "customer_professional_changed": (
        Route(
            WHATSAPP,
            "V Solve Hub: Your professional has changed\n\n{partner_name} will now come for your "
            "{service} on {when}. Nothing else changes. Track your booking with the button below.",
            button=TRACK_BOOKING,
        ),
        Route(
            SMS,
            "V Solve Hub: Your professional has changed. {partner_name} will now come for your "
            "{service}. Track your booking: {status_url}",
        ),
    ),
    # Customer · High priority
    "customer_booking_cancelled": (
        Route(
            WHATSAPP,
            "V Solve Hub: Your {service} booking is cancelled\n\nA refund of ₹{refund_amount} has "
            "been started. It usually reaches you in 5-7 working days.",
            button=TRACK_BOOKING,
        ),
        Route(
            SMS,
            "V Solve Hub: Your {service} booking is cancelled. Rs {refund_amount} is on its way "
            "back to you in 5-7 working days: {status_url}",
        ),
    ),
    # Customer · High priority
    "customer_visit_no_show": (
        Route(
            WHATSAPP,
            "V Solve Hub: Sorry, your professional did not come\n\nYour {service} visit is "
            "cancelled and a full refund of ₹{refund_amount} has been started.",
            button=TRACK_BOOKING,
        ),
        Route(
            SMS,
            "V Solve Hub: Your pro didn't show up for {service}, and that's on us. Full refund of "
            "Rs {refund_amount} is on its way: {status_url}",
        ),
    ),
    # Customer · High priority
    "booking_downgraded_to_scheduled": (
        Route(
            WHATSAPP,
            "V Solve Hub: Instant booking moved to scheduled\n\nNo technician was available for "
            "immediate dispatch. Your booking #{booking_id} has been moved to our next available "
            "scheduled slot.",
        ),
    ),
    # Customer · High priority
    "customer_booking_unstaffable": (
        Route(
            WHATSAPP,
            "V Solve Hub: We could not find a professional\n\nOpen your booking to see your "
            "options.",
        ),
    ),
    # Customer · High priority
    "customer_visit_work_submitted": (
        Route(
            WHATSAPP,
            "V Solve Hub: Check the work and confirm\n\n{partner_name} has finished your "
            "{service}. Confirm it, or tell us if something is wrong.",
            button=TRACK_BOOKING,
        ),
    ),
    # Partner · High priority
    "partner_booking_confirmed": (
        Route(
            WHATSAPP,
            "V Solve Hub: Booking confirmed: {service}\n\n{when}. The customer has paid. Open "
            "the job for the details.",
            button=OPEN_JOB,
        ),
        Route(
            SMS,
            "V Solve Hub: New job! {service} on {when}. The customer has paid, so it's "
            "confirmed. See details: {jobs_url}",
        ),
    ),
    # Partner · High priority
    "partner_visit_confirm_tomorrow": (
        Route(
            WHATSAPP,
            "V Solve Hub: You have {service} tomorrow at {time}\n\nOpen the job and tell us if "
            "you will go. If you cannot, release it now so we can send someone else in time.",
            button=OPEN_JOB,
        ),
        Route(
            SMS,
            "V Solve Hub: You have {service} tomorrow at {time}. Going? Confirm now, or hand it "
            "back if you can't: {jobs_url}",
        ),
    ),
    # Partner · High priority
    "partner_visit_time_to_leave": (
        Route(
            SMS,
            "V Solve Hub: Time to leave for {service}. It starts at {time}. See the address and "
            "route: {jobs_url}",
        ),
    ),
    # Partner · High priority
    "partner_visit_late": (
        Route(
            WHATSAPP,
            "V Solve Hub: You are late for {service}\n\nThe visit was due at {time}. Start the "
            "trip now, or release the job so we can send someone else.",
            button=OPEN_JOB,
        ),
        Route(
            SMS,
            "V Solve Hub: You are late for {service} at {time}. Go now, or tell the customer how "
            "late you will be: {jobs_url}",
        ),
    ),
    # Partner · High priority
    "partner_job_cancelled": (
        Route(
            SMS,
            "V Solve Hub: Job cancelled: {service} on {when}. Please don't go. See your jobs: "
            "{jobs_url}",
        ),
    ),
    # --- Stays -----------------------------------------------------------------------------------
    # Guest · High priority
    "stay_enquiry_confirmed": (
        Route(
            WHATSAPP,
            "V Solve Hub: Your stay is booked\n\n{host_name} marked your enquiry for "
            "{property_title} as booked from {check_in}. Open the app for the stay details.",
        ),
    ),
    # Guest · Medium priority
    "stay_enquiry_declined": (
        Route(
            WHATSAPP,
            "V Solve Hub: {property_title} isn't available\n\n{host_name} can't host you from "
            "{check_in}. You can look for another stay in the app.",
        ),
    ),
    # Host · High priority
    "stay_enquiry_received": (
        Route(
            WHATSAPP,
            "V Solve Hub: New enquiry for {property_title}\n\n{guest_name} wants to stay from "
            "{check_in}. Open the enquiry to call them.",
        ),
    ),
    # Guest · Medium priority
    "stay_enquiry_responded": (
        Route(
            WHATSAPP,
            "V Solve Hub: Host responded to your enquiry for {property_title}\n\n{host_name} "
            'replied: "{response_text}" Open the enquiry in the app to answer.',
        ),
    ),
    # Guest · High priority
    "stay_visit_accepted": (
        Route(
            WHATSAPP,
            "V Solve Hub: Your visit has been accepted\n\n{host_name} accepted your visit to "
            "{property_title} on {visit_date}, {visit_time}. Open the app for the address and "
            "details.",
        ),
    ),
    # Host · Medium priority
    "stay_visit_cancelled": (
        Route(
            WHATSAPP,
            "V Solve Hub: A visit was cancelled\n\n{guest_name} cancelled their visit to "
            "{property_title} on {visit_date}, {visit_time}. Open the app for details.",
        ),
    ),
    # Guest · Medium priority
    "stay_visit_declined": (
        Route(
            WHATSAPP,
            "V Solve Hub: Schedule not accepted\n\nThe owner has not accepted your visit to "
            "{property_title} on {visit_date}. You can request another time in the app.",
        ),
    ),
    # Host · High priority
    "stay_visit_requested": (
        Route(
            WHATSAPP,
            "V Solve Hub: New visit request for {property_title}\n\n{guest_name} wants to visit "
            "on {visit_date}, {visit_time}. Accept or decline it.",
        ),
    ),
}


def routes_for(template_code: str) -> tuple[Route, ...]:
    """Every extra channel this notice goes out on; empty when it stays in-app and push."""

    return PLAN.get(template_code, ())


def route_for(template_code: str, channel: str) -> Route | None:
    """This notice's route on `channel`, or `None` when it does not go out there."""

    return next((route for route in routes_for(template_code) if route.channel == channel), None)
