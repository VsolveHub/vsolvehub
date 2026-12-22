"""The WhatsApp and SMS routing table (`notifications.channel_plan`).

The property this file protects: **a route can only ask for values its notice already carries,
and its text is something Meta and DLT will accept.** A route that names a value the notice does
not have would skip every message it was meant to send, silently, in production.
"""

import re

import pytest

from apps.mobile.push_templates import registered_push_template_codes
from apps.notifications.channel_plan import (
    DLT_MAX_VALUES,
    DLT_TAGS,
    LINK_VALUES,
    NOTICE_EXTRA_VALUES,
    PLAN,
    STATUS_LINK,
    LinkButton,
    Route,
    route_for,
    routes_for,
)
from apps.notifications.management.commands.channel_templates import (
    channel_routes,
    dlt_text,
    msg91_text,
    whatsapp_body,
)
from apps.notifications.models import NotificationIntent
from apps.notifications.templates_registry import _TEMPLATES, registered_template_codes

WHATSAPP = NotificationIntent.Channel.WHATSAPP
SMS = NotificationIntent.Channel.SMS

_PLACEHOLDER = re.compile(r"\{([a-z0-9_]+)\}")
_ENDS_WITH_A_VALUE = re.compile(r"\}[\s.!?,;:)\"']*$")

#: The split agreed in the notification channel plan, less `job_invite`, which Meta classed as
#: marketing (14 Nov 2026), plus the visit clock's five notices (1 Dec 2026), less
#: `m2_rate_card_exhausted`, which stays in the app (1 Dec 2026), plus the partner's
#: "Customer cancelled" (`m2_cancellation_executed_partner`, 21 Dec 2026).
WHATSAPP_ROUTES = 80
#: The five moments a booking must reach a phone without data — confirmed, on the way, arrived,
#: late, cancelled (and its no-show form) — plus the partner's side of each (1 Dec 2026).
SMS_ROUTES = 18
#: One SMS segment of plain GSM text. Longer is billed as two.
SMS_SEGMENT = 160
#: Realistic value lengths for the segment check; anything not named is 12 characters.
_TYPICAL_LENGTH = {
    "service": 18,
    "partner_name": 8,
    "when": 18,
    "time": 8,
    "tracking_code": 10,
    "refund_amount": 6,
    # The SMS-only values (`channel_plan.LINK_VALUES`): a whole link at its real length.
    "paid_amount": 6,
    "booking": len("AC service on Tue 2 Dec, 9:00 am"),
    "status_url": len("https://www.vsolvehub.com/t?c=K7Q2MX9A3P"),
    "receipt_url": len("https://www.vsolvehub.com/t?c=K7Q2MX9A3P&receipt=1"),
    "jobs_url": len("https://partner.vsolvehub.com/work/all"),
}

ALL_ROUTES = [(code, route) for code, routes in PLAN.items() for route in routes]
SMS_ROUTE_IDS = [code for code, route in ALL_ROUTES if route.channel == SMS]
WHATSAPP_ROUTE_IDS = [code for code, route in ALL_ROUTES if route.channel == WHATSAPP]


def _source_values(code: str) -> set[str]:
    """Every value the source notice is written with: its in-app copy's placeholders."""

    if code in registered_template_codes():
        title, body = _TEMPLATES[code]
        return set(_PLACEHOLDER.findall(f"{title} {body}")) | set(NOTICE_EXTRA_VALUES.get(code, ()))
    return set(NOTICE_EXTRA_VALUES.get(code, ()))  # a push-only notice: its documented values


def _values(route: Route) -> set[str]:
    values = set(route.variables)
    if route.button is not None:
        values.add(route.button.value)
    return values


def test_the_plan_has_the_agreed_split() -> None:
    channels = [route.channel for _code, route in ALL_ROUTES]

    assert channels.count(WHATSAPP) == WHATSAPP_ROUTES
    assert channels.count(SMS) == SMS_ROUTES


@pytest.mark.parametrize("code", sorted(PLAN))
def test_a_notice_has_at_most_one_route_per_channel(code: str) -> None:
    channels = [route.channel for route in routes_for(code)]

    assert channels
    assert len(channels) == len(set(channels))


@pytest.mark.parametrize("code", sorted(PLAN))
def test_every_route_is_a_notice_that_exists(code: str) -> None:
    assert code in registered_template_codes() or code in registered_push_template_codes()


@pytest.mark.parametrize("code", sorted(PLAN))
def test_every_route_asks_only_for_values_its_notice_carries(code: str) -> None:
    for route in routes_for(code):
        missing = _values(route) - _source_values(code) - set(LINK_VALUES)

        assert not missing, (
            f"{code} needs {sorted(missing)}, which its notice is never written with"
        )


@pytest.mark.parametrize("code", sorted(PLAN))
def test_every_text_starts_with_the_brand_and_not_a_value(code: str) -> None:
    # Meta refuses a template whose body starts with a variable.
    for route in routes_for(code):
        assert route.text.startswith("V Solve Hub: ")


@pytest.mark.parametrize("code", sorted(set(WHATSAPP_ROUTE_IDS)))
def test_no_whatsapp_text_ends_with_a_value(code: str) -> None:
    # Meta refuses a template whose body ends with a variable, and a value followed only by
    # punctuation ("... on {when}.") counts as ending with it: eight templates were refused so.
    # DLT has no such rule, which is why an SMS may end with its status link's code.
    route = route_for(code, WHATSAPP)

    assert route is not None
    assert not _ENDS_WITH_A_VALUE.search(route.text)


@pytest.mark.parametrize("code", sorted(set(SMS_ROUTE_IDS)))
def test_sms_texts_fit_one_dlt_template_and_one_segment(code: str) -> None:
    route = route_for(code, SMS)
    assert route is not None
    text = route.text

    assert "\n" not in text
    # Plain GSM text: a curly quote, a dash or ₹ would make it a Unicode SMS at twice the cost.
    assert text.isascii()
    typical = _PLACEHOLDER.sub(lambda match: "x" * _TYPICAL_LENGTH.get(match.group(1), 12), text)
    # Every SMS is one part, the payment receipt included (3 Dec 2026).
    assert len(typical) <= SMS_SEGMENT, f"{code} is {len(typical)} characters with typical values"
    # Airtel's three values per template, without a separate justification.
    assert len(route.variables) <= DLT_MAX_VALUES, f"{code} has {len(route.variables)} values"


@pytest.mark.parametrize("code", sorted(set(SMS_ROUTE_IDS)))
def test_every_booking_sms_carries_its_link(code: str) -> None:
    route = route_for(code, SMS)
    assert route is not None
    if code.startswith("customer_"):
        assert route.text.endswith(("{status_url}", "{receipt_url}"))
    if code.startswith("partner_"):
        assert route.text.endswith("{jobs_url}")


@pytest.mark.parametrize("code", sorted(set(SMS_ROUTE_IDS)))
def test_every_sms_value_has_a_specific_dlt_tag(code: str) -> None:
    # Airtel checks typed tags against the value; a free-text `{#var#}` is not used (1 Dec 2026).
    route = route_for(code, SMS)
    assert route is not None
    for value in route.variables:
        assert value in DLT_TAGS, f"{code} sends {value}, which has no specific DLT tag"
        assert dlt_text(route).count("{#var#}") == 0


def test_link_buttons_are_on_whatsapp_only_and_end_in_a_link_value() -> None:
    buttons = [(code, route) for code, route in ALL_ROUTES if route.button is not None]

    assert buttons
    for code, route in buttons:
        assert route.channel == WHATSAPP, code
        assert route.button is not None
        assert route.button.value in LINK_VALUES, code
        assert route.button.url_base.startswith("https://"), code


def test_customer_booking_messages_track_and_partner_ones_open_the_job() -> None:
    for code in (
        "customer_booking_confirmed",
        "customer_visit_late",
        "customer_booking_cancelled",
        "customer_visit_no_show",
        "customer_visit_work_submitted",
    ):
        route = route_for(code, WHATSAPP)
        assert route is not None and route.button is not None
        assert route.button.value == "tracking_code"
    for code in (
        "partner_booking_confirmed",
        "partner_visit_late",
        "partner_visit_confirm_tomorrow",
    ):
        route = route_for(code, WHATSAPP)
        assert route is not None and route.button is not None
        assert route.button.value == "target_id"


def test_a_notice_outside_the_plan_has_no_routes() -> None:
    assert routes_for("not_a_notice") == ()
    assert route_for("not_a_notice", SMS) is None


def test_no_crew_free_stays_in_the_app() -> None:
    """Owner, 1 Dec 2026: "no one free at this rate" goes to the app and push, never WhatsApp.

    With nobody in reach it fires milliseconds after booking, while the Customer is still looking
    at the screen that says so.
    """
    assert "m2_rate_card_exhausted" in registered_template_codes()
    assert routes_for("m2_rate_card_exhausted") == ()


def test_channel_routes_lists_every_route_on_one_channel() -> None:
    assert len(channel_routes(WHATSAPP)) == WHATSAPP_ROUTES
    assert len(channel_routes(SMS)) == SMS_ROUTES


def test_whatsapp_numbers_values_in_order_and_repeats_take_their_own_number() -> None:
    route = Route(WHATSAPP, "V Solve Hub: {a} and {b}, then {a}.")

    assert route.variables == ("a", "b", "a")
    assert whatsapp_body(route) == "V Solve Hub: {{1}} and {{2}}, then {{3}}."


def test_sms_text_converts_to_dlt_and_msg91_forms() -> None:
    route = Route(SMS, "V Solve Hub: {partner_name} comes at {time}. Track: {status_url}")

    assert (
        dlt_text(route) == "V Solve Hub: {#alphanumeric#} comes at {#alphanumeric#}. Track: {#url#}"
    )
    assert msg91_text(route) == (
        "V Solve Hub: ##partner_name## comes at ##time##. Track: ##status_url##"
    )


def test_a_button_does_not_change_the_body_numbering() -> None:
    route = Route(
        WHATSAPP,
        "V Solve Hub: {service} is booked.",
        button=LinkButton("Track booking", STATUS_LINK, "tracking_code"),
    )

    assert route.variables == ("service",)
    assert whatsapp_body(route) == "V Solve Hub: {{1}} is booked."
