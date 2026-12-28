"""The offer cards the partner app draws (`apps.mobile.offer_cards`, partner app 1.5.3).

The server writes every string on a card. These pin the wording the canvas designs show, the
privacy rules (no address on a ride card, only tap answers on an enquiry) and the size bound.
"""

from datetime import date, datetime
from zoneinfo import ZoneInfo

from apps.mobile import offer_cards

IST = ZoneInfo("Asia/Kolkata")
#: Monday 28 December 2026, 8 PM in Hyderabad.
NOW = datetime(2026, 12, 28, 20, 0, tzinfo=IST)


def test_money_reads_like_the_app() -> None:
    assert offer_cards.money(600000) == "₹6,000"
    assert offer_cards.money(6320) == "₹63.20"
    assert offer_cards.money(1234567800) == "₹1,23,45,678"


def test_budget_bands() -> None:
    assert offer_cards.budget_band(20000000, 35000000) == "₹2 \u2013 3.5 lakh"
    assert offer_cards.budget_band(20000000, None) == "From ₹2 lakh"
    assert offer_cards.budget_band(None, 8000000) == "Up to ₹80,000"
    assert offer_cards.budget_band(4000000, 15000000) == "₹40,000 \u2013 ₹1.5 lakh"
    assert offer_cards.budget_band(None, None) == ""


def test_durations() -> None:
    assert offer_cards.duration(45) == "45 min"
    assert offer_cards.duration(60) == "1 hour"
    assert offer_cards.duration(90) == "90 min"
    assert offer_cards.duration(180) == "3 hours"
    assert offer_cards.duration(150) == "2 h 30 min"
    assert offer_cards.duration(0) == ""


def test_a_visit_card() -> None:
    card = offer_cards.visit_card(
        service="Interior fit-out project",
        area="Financial District, Nanakramguda",
        starts_at=datetime(2026, 12, 29, 9, 0, tzinfo=IST),
        duration_minutes=60,
        earning_paise=6320,
        tags=["Office fit-out", "2 floors", "Glass partitions", "Lighting"],
        now=NOW,
    )

    assert card["v"] == 1
    assert card["kind"] == "visit"
    assert card["label"] == "New visit offer"
    assert card["chip"] == "VISIT OFFER"
    assert card["amount"] == "₹63.20"
    assert card["amount_label"] == "You earn"
    assert card["rows"] == [
        {"icon": "doc", "text": "Interior fit-out project"},
        {"icon": "pin", "text": "Financial District, Nanakramguda"},
        {"icon": "cal", "text": "Tomorrow · 9:00 AM · 1 hour"},
    ]
    assert card["tags"] == ["Office fit-out", "2 floors", "Glass partitions"]
    assert card["compact"][0] == {
        "icon": "pin",
        "text": "Interior fit-out project · Financial District, Nanakramguda",
    }


def test_an_enquiry_card() -> None:
    card = offer_cards.enquiry_card(
        service="Modular kitchen",
        area="Kondapur",
        starts_at=datetime(2027, 1, 4, 10, 0, tzinfo=IST),
        finish_by=date(2027, 1, 30),
        budget_min_paise=20000000,
        budget_max_paise=35000000,
        materials="PARTNER_TURNKEY",
        tags=["L-shaped kitchen", "Laminate finish"],
        now=NOW,
    )

    assert card["kind"] == "enquiry"
    assert card["chip"] == "QUOTE REQUEST"
    assert card["title"] == "Modular kitchen"
    assert card["highlight_label"] == "Budget"
    assert card["highlight"] == "₹2 \u2013 3.5 lakh"
    assert card["rows"] == [
        {"icon": "pin", "text": "Kondapur"},
        {"icon": "cal", "text": "Mon 4 Jan \u2013 Sat 30 Jan"},
        {"icon": "tool", "text": "You supply materials"},
    ]
    assert card["compact"] == [
        {"icon": "rupee", "text": "Budget ₹2 \u2013 3.5 lakh"},
        {"icon": "pin", "text": "Kondapur · from Mon 4 Jan"},
    ]


def test_an_enquiry_without_a_budget_leads_with_who_buys_materials() -> None:
    card = offer_cards.enquiry_card(
        service="Bathroom renovation",
        area="Kondapur",
        starts_at=None,
        finish_by=None,
        budget_min_paise=None,
        budget_max_paise=None,
        materials="CUSTOMER_PROCURES",
        tags=[],
        now=NOW,
    )

    assert "highlight" not in card
    assert "tags" not in card
    assert card["compact"][0] == {"icon": "tool", "text": "Customer buys materials"}


def test_a_booked_job_card() -> None:
    card = offer_cards.job_card(
        instant=False,
        lines=[("Ceiling fan installation", 2), ("Switchboard repair", 1)],
        area="Gachibowli",
        starts_at=datetime(2026, 12, 30, 11, 0, tzinfo=IST),
        duration_minutes=90,
        gross_paise=53000,
        fee_paise=8000,
        now=NOW,
    )

    assert card["kind"] == "job"
    assert card["amount"] == "₹450"
    assert card["amount_note"] == "₹530 job · ₹80 fee"
    assert card["lines"] == [
        {"text": "Ceiling fan installation", "value": "\u00d7 2"},
        {"text": "Switchboard repair", "value": "\u00d7 1"},
    ]
    assert card["rows"][0] == {"icon": "cal", "text": "Wed 30 Dec · 11:00 AM · 90 min"}
    assert card["compact"] == [
        {"icon": "tool", "text": "Ceiling fan installation + 1 more"},
        {"icon": "pin", "text": "Gachibowli · Wed 30 Dec, 11 AM"},
    ]


def test_a_long_job_lists_three_lines_at_most() -> None:
    card = offer_cards.job_card(
        instant=False,
        lines=[("A", 1), ("B", 1), ("C", 1), ("D", 1), ("E", 1)],
        area="Gachibowli",
        starts_at=None,
        duration_minutes=None,
        gross_paise=10000,
        fee_paise=0,
        now=NOW,
    )

    assert [line["text"] for line in card["lines"]] == ["A", "B", "+ 3 more"]
    assert "value" not in card["lines"][2]
    assert "amount_note" not in card


def test_an_instant_job_card() -> None:
    card = offer_cards.job_card(
        instant=True,
        lines=[("Split AC service", 1)],
        area="Madhapur",
        starts_at=NOW,
        duration_minutes=45,
        gross_paise=45000,
        fee_paise=7000,
        now=NOW,
    )

    assert card["kind"] == "instant"
    assert card["label"] == "New Instant job"
    assert card["chip"] == "INSTANT · NOW"
    assert card["amount"] == "₹380"
    assert card["title"] == "Split AC service"
    assert card["rows"] == [
        {"icon": "pin", "text": "Madhapur"},
        {"icon": "clock", "text": "About 45 min"},
    ]


def test_a_crew_card() -> None:
    card = offer_cards.crew_card(
        total_paise=600000,
        day_paise=300000,
        headcount=3,
        days=2,
        mix=[("Helper", 2, 0), ("Mason", 0, 1)],
        starts_at=datetime(2026, 12, 31, 8, 0, tzinfo=IST),
        area="Kukatpally",
        roster_size=5,
        now=NOW,
    )

    assert card["kind"] == "crew"
    assert card["amount"] == "₹6,000"
    assert card["amount_note"] == "₹3,000 a day"
    assert card["lines"] == [
        {"text": "Helper", "value": "2 men"},
        {"text": "Mason", "value": "1 woman"},
    ]
    assert card["rows"][0] == {"icon": "cal", "text": "Thu 31 Dec · 8 AM · 2 days"}
    assert card["ready"] == "5 verified crew ready"
    assert card["compact"][0] == {"icon": "users", "text": "3 people · 2 days"}


def test_a_crew_card_without_a_split_says_the_size() -> None:
    card = offer_cards.crew_card(
        total_paise=300000,
        day_paise=300000,
        headcount=4,
        days=1,
        mix=[],
        starts_at=None,
        area="",
        roster_size=0,
        now=NOW,
    )

    assert card["lines"] == [{"text": "Crew", "value": "4 people"}]
    assert "amount_note" not in card
    assert "ready" not in card


def test_a_ride_card_shows_no_address() -> None:
    card = offer_cards.ride_card(
        kind="RIDE",
        vehicle="Bike",
        fare_paise=8600,
        pickup_distance_m=1200,
        trip_distance_m=5400,
        trip_duration_s=1080,
        now=NOW,
    )

    assert card["kind"] == "ride"
    assert card["chip"] == "NEW RIDE"
    assert card["chip_short"] == "RIDE · BIKE"
    assert card["vehicle"] == "BIKE"
    assert card["amount"] == "₹86"
    assert card["amount_note"] == "Cash or UPI"
    assert card["rows"] == [
        {"icon": "pickup", "text": "Pickup", "sub": "1.2 km away"},
        {"icon": "drop", "text": "Drop", "sub": "5.4 km · 18 min"},
    ]
    assert card["compact"] == [
        {"icon": "pickup", "text": "1.2 km to pickup"},
        {"icon": "drop", "text": "5.4 km trip · 18 min"},
    ]


def test_a_parcel_card() -> None:
    card = offer_cards.ride_card(
        kind="PARCEL",
        vehicle="Bike",
        fare_paise=6400,
        pickup_distance_m=800,
        trip_distance_m=3100,
        trip_duration_s=600,
        now=NOW,
        collect_at="PICKUP",
        pickup_meet="DOOR",
        drop_meet="CURB",
    )

    assert card["kind"] == "parcel"
    assert card["chip"] == "PICK UP & DROP"
    assert card["amount_note"] == "Collect at pickup"
    assert card["rows"] == [
        {"icon": "pickup", "text": "Pickup", "sub": "0.8 km away · meet at door"},
        {"icon": "drop", "text": "Drop", "sub": "3.1 km · meet at curb"},
    ]


def test_a_rental_card() -> None:
    card = offer_cards.ride_card(
        kind="RENTAL",
        vehicle="Cab",
        fare_paise=145000,
        pickup_distance_m=2000,
        trip_distance_m=0,
        trip_duration_s=0,
        now=NOW,
        rental_hours=4,
        rental_km=40,
        pickup_at=datetime(2026, 12, 28, 21, 30, tzinfo=IST),
    )

    assert card["kind"] == "rental"
    assert card["label"] == "New rental request"
    assert card["chip"] == "TAXI RENTAL · CAB"
    assert card["highlight"] == "4 h · 40 km"
    assert card["amount"] == "₹1,450"
    assert card["rows"][1] == {"icon": "clock", "text": "Today 9:30 PM"}
    assert card["compact"][0] == {"icon": "clock", "text": "4 hours · 40 km"}


def test_an_outstation_card() -> None:
    card = offer_cards.ride_card(
        kind="OUTSTATION",
        vehicle="SUV",
        fare_paise=780000,
        pickup_distance_m=3500,
        trip_distance_m=148400,
        trip_duration_s=10800,
        now=NOW,
        pickup_at=datetime(2027, 1, 2, 6, 0, tzinfo=IST),
        round_trip=True,
        return_at=datetime(2027, 1, 3, 20, 0, tzinfo=IST),
    )

    assert card["kind"] == "outstation"
    assert card["label"] == "New outstation trip"
    assert card["chip"] == "OUTSTATION · ROUND TRIP"
    assert card["highlight"] == "148 km trip"
    assert card["highlight_sub"] == "SUV · round trip"
    assert card["rows"][0] == {
        "icon": "cal",
        "text": "Sat 2 Jan, 6 AM",
        "sub": "Back Sun 3 Jan, 8 PM",
    }


def test_a_card_too_large_for_a_push_is_left_off() -> None:
    context: dict[str, object] = {}
    card = offer_cards.visit_card(
        service="x" * 2000,
        area="Kondapur",
        starts_at=None,
        duration_minutes=None,
        earning_paise=100,
        tags=[],
        now=NOW,
    )

    offer_cards.attach_card(context, card)

    assert "card" not in context
