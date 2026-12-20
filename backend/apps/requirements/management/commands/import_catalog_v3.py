"""Add the Version 3 catalogue: Man Power & Support Staff and remaining Construction,
Technician and Home services.

Source of truth: ``exports/2026-11-15-catalog-pictures/V3-pictures.md`` and the live
production catalog API (24 new tiles, 13 A1 fixed-price visits, 54 A3 day-hire roles,
49 A5 quoted-on-site services, plus the Man Power category and Technician v2 icon).

    python manage.py import_catalog_v3            # preview, writes nothing
    python manage.py import_catalog_v3 --apply
"""

from __future__ import annotations

from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from urllib.parse import quote

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError, CommandParser
from django.db import transaction

from apps.catalog.icons import ServiceIconKey
from apps.catalog.models import (
    A1VariantConfiguration,
    Category,
    M2VariantConfiguration,
    Service,
    ServicePolicy,
    ServiceQuestion,
    ServiceQuestionOption,
    ServiceVariant,
    Subcategory,
)
from apps.locations.models import ServiceArea
from apps.partners.models import Skill
from apps.pricing.models import ServiceRate, TaskRate
from apps.requirements.management.commands.import_catalog_v2 import (
    _A3_CONFIG_NOT_COPIED,
    _CONFIG_NOT_COPIED,
    A3,
    A3_SIBLING,
    A5,
    A5_SIBLING,
    DURATION_CODE,
    HEADCOUNT_CODE,
    MEDIA_FALLBACK,
    PHOTO_ROOT,
    TILE_ROOT,
    WORK_TYPE_CODE,
    photo_is_live,
    slugify,
)
from apps.requirements.management.commands.import_catalog_v2 import (
    Command as V2Command,
)

A1 = ServiceVariant.BookingArchetype.A1_TASK_VISIT
SEED_RATE_EFFECTIVE_FROM = datetime(2026, 1, 1, tzinfo=UTC)
TECHNICIAN_V2_ICON_PATH = "catalog/tiles/technician-v2.jpg"
MANPOWER_ICON_PATH = "categories/manpower.png"
DAY_HIRE_GOOD_TO_KNOW = (
    "You pay the crew directly after each day. "
    "Vsolve charges only the booking fee shown before you confirm."
)
VISIT_GOOD_TO_KNOW = "Extra time or parts are charged only after your approval."

_SITE_INSPECTION_STEPS: tuple[tuple[str, str], ...] = (
    (
        "Site briefing",
        "Share the property location, concerns and inspection points with the engineer.",
    ),
    (
        "On-site inspection",
        "Structure, cracks, dampness and work quality are checked during the visit.",
    ),
    (
        "Measurements & notes",
        "Visible issues and key checks are recorded with photos in the app.",
    ),
    (
        "Findings walkthrough",
        "The engineer walks you through observations and immediate priorities.",
    ),
    (
        "Service completion sign-off",
        "Review the findings and uploaded photos before marking the visit complete.",
    ),
)

_COOK_STEPS: tuple[tuple[str, str], ...] = (
    (
        "Menu alignment",
        "Agree dishes, spice preferences and available groceries when the cook arrives.",
    ),
    (
        "Kitchen setup",
        "Utensils, stove and cooking surfaces are readied safely.",
    ),
    (
        "Meal preparation",
        "One home meal (lunch or dinner) is freshly prepared for the booked family size.",
    ),
    (
        "Kitchen tidy-up",
        "Counters, stove and prep area are wiped down once cooking finishes.",
    ),
    (
        "Service completion sign-off",
        "Check the dishes and kitchen area before closing the visit.",
    ),
)

_MAID_STEPS: tuple[tuple[str, str], ...] = (
    (
        "Task walkthrough",
        "Walk through the rooms together and agree priority chores for the booked hours.",
    ),
    (
        "Supplies check",
        "Household brooms, mops and cleaning supplies are set out before starting.",
    ),
    (
        "Chore execution",
        "Sweeping, mopping, dishes, dusting or folding are completed as directed.",
    ),
    (
        "Room check",
        "Walk through the completed rooms and utensils to flag anything missed.",
    ),
    (
        "Touch-up & sign-off",
        "Any quick touch-up is finished before the visit is marked complete.",
    ),
)

_SOLAR_CLEANING_STEPS: tuple[tuple[str, str], ...] = (
    (
        "Roof & array check",
        "Roof access, panel layout and isolation switch are checked before starting.",
    ),
    (
        "Safety preparation",
        "Electrical isolation is confirmed and non-abrasive brushes are readied.",
    ),
    (
        "Soft-brush wash",
        "Panels are washed gently to clear dust, leaves and bird droppings.",
    ),
    (
        "Rinse & wipe",
        "Residual dirt and frame edges are rinsed cleanly without scratching the glass.",
    ),
    (
        "Service completion sign-off",
        "Visual array check and restart review before the technician leaves.",
    ),
)

_SOLAR_MAINTENANCE_STEPS: tuple[tuple[str, str], ...] = (
    (
        "Array inspection",
        "Panels, mounting frames, wiring, inverter and earthing are checked.",
    ),
    (
        "Fault & part review",
        "Any loose connections or faulty spare parts are explained before extra costs.",
    ),
    (
        "Preventive servicing",
        "Loose terminals are tightened and routine system checks are completed.",
    ),
    (
        "Approved replacements",
        "Where spare parts are needed, replacements happen only after your approval.",
    ),
    (
        "Service completion sign-off",
        "System status and findings are reviewed with you before closing.",
    ),
)

_WATCH_STEPS: tuple[tuple[str, str], ...] = (
    (
        "Initial inspection",
        "Watch case, strap, movement symptoms or seals are examined carefully.",
    ),
    (
        "Work & cost approval",
        "Any needed cells, seals or spare parts are quoted clearly before fitting.",
    ),
    (
        "Bench setup",
        "Appropriate precision watch tools are used to avoid scratching case or dial.",
    ),
    (
        "Service execution",
        "The booked battery, strap, cleaning, testing or repair step is completed.",
    ),
    (
        "Service completion sign-off",
        "Timekeeping, fit and finish are verified together before handover.",
    ),
)

_DAY_HIRE_STEPS: tuple[tuple[str, str], ...] = (
    (
        "Choose crew & days",
        "Select the type of work, crew count and consecutive days needed.",
    ),
    (
        "Confirm booking",
        "Review what the shift covers and confirm with only the booking fee shown upfront.",
    ),
    (
        "Arrival & shift briefing",
        "The verified crew arrives for the 8-hour shift and aligns on your priorities.",
    ),
    (
        "On-site day work",
        "The crew completes the assigned tasks under your direction (with a 30-minute break).",
    ),
    (
        "Daily sign-off",
        "Review the day's work and pay the crew directly after each shift.",
    ),
)

_EVENT_PROJECT_STEPS: tuple[tuple[str, str], ...] = (
    (
        "Share event brief",
        "Request a consultation for your event date, venue and setup or media needs.",
    ),
    (
        "Consultation & site check",
        "A verified event specialist discusses requirements and checks venue logistics.",
    ),
    (
        "Written quote",
        "Receive an itemised quote in the app before any work or charges begin.",
    ),
    (
        "Event-day delivery",
        "The approved setup, catering or media team arrives on time and delivers as agreed.",
    ),
    (
        "Handover & completion",
        "Confirm final event wrap-up or deliverable timeline before closing the project.",
    ),
)

_BRIDAL_PROJECT_STEPS: tuple[tuple[str, str], ...] = (
    (
        "Share event brief",
        "Book a consultation with your event dates, venue and look preferences.",
    ),
    (
        "Artist consultation",
        "Discuss skin tone, outfit styling, look count and product preferences first.",
    ),
    (
        "Written quote",
        "Review an itemised package quote in the app before confirming or paying.",
    ),
    (
        "Session & event styling",
        "The artist arrives with sanitised brushes and products for the agreed look.",
    ),
    (
        "Touch-up & completion",
        "Final checks and touch-ups are completed before the artist signs off.",
    ),
)

_SITE_PROJECT_STEPS: tuple[tuple[str, str], ...] = (
    (
        "Request a visit",
        "Submit your location and project need to schedule an on-site visit.",
    ),
    (
        "Site inspection",
        "A verified specialist inspects conditions, measures scope and answers your questions.",
    ),
    (
        "Written quote",
        "Approve an itemised written quote in the app before any work starts.",
    ),
    (
        "Scheduled execution",
        "Work is delivered to the agreed specifications with no hidden charges.",
    ),
    (
        "Service completion sign-off",
        "Inspect the finished work with the specialist before closing the project.",
    ),
)


def _a1_process_steps(slug: str, skill_code: str) -> tuple[tuple[str, str], ...]:
    if slug == "civil-site-inspection":
        return _SITE_INSPECTION_STEPS
    if slug == "home-cook":
        return _COOK_STEPS
    if slug == "part-time-maid":
        return _MAID_STEPS
    if slug == "solar-cleaning":
        return _SOLAR_CLEANING_STEPS
    if skill_code == "solar-technician":
        return _SOLAR_MAINTENANCE_STEPS
    return _WATCH_STEPS


def _project_process_steps(category_slug: str) -> tuple[tuple[str, str], ...]:
    if category_slug == "events":
        return _EVENT_PROJECT_STEPS
    if category_slug == "beautician":
        return _BRIDAL_PROJECT_STEPS
    return _SITE_PROJECT_STEPS


_SCHEMA_KIND: dict[str, str] = {
    ServiceQuestion.Kind.SINGLE_CHOICE: "SELECT",
    ServiceQuestion.Kind.NUMBER: "INTEGER",
}

_A1_SKILL_META: dict[str, tuple[str, tuple[str, ...], tuple[str, ...]]] = {
    "civil-engineer": (
        "Civil Engineer",
        ("laser distance meter", "crack gauge", "moisture meter", "camera"),
        ("unsafe or collapsing structure", "no safe access to roof or basement"),
    ),
    "maid-services": (
        "Maid Services",
        ("basic kitchen or cleaning apron",),
        ("unsafe electrical or gas appliance", "deep chemical hazard"),
    ),
    "solar-technician": (
        "Solar Technician",
        ("insulated multimeter", "DC clamp meter", "soft solar brush", "safety harness"),
        ("fragile or wet pitched roof with no anchor", "damaged live DC cabling"),
    ),
    "watch-repair-services": (
        "Watch Repair & Services",
        ("case opener", "spring bar tool", "precision screwdrivers", "pressure tester"),
        ("cracked battery leakage", "severely corroded movement"),
    ),
}

_EXC_1: tuple[str, ...] = (
    "Machine work that needs a licence or certificate.",
    "Safety gear beyond basic gloves. You provide it.",
)
_EXC_2: tuple[str, ...] = (
    "Medical or nursing procedures such as injections, dressings or drips.",
    "Housework for the whole family.",
)
_EXC_3: tuple[str, ...] = ("Armed guarding with firearms.",)
_EXC_4: tuple[str, ...] = ("The vehicle, fuel, tolls and parking. You provide them.",)
_EXC_5: tuple[str, ...] = ("Running your shop unsupervised. Staff work under you or your manager.",)
_EXC_6: tuple[str, ...] = (
    "Food, drinks, crockery and decor.",
    "Serving liquor.",
)
_EXC_7: tuple[str, ...] = (
    "Labour, materials and tools. The supervisor oversees your crew and suppliers.",
)
_EXC_8: tuple[str, ...] = ("Computers, phones and office supplies. You provide them.",)
_EXC_9: tuple[str, ...] = (
    (
        "Cleaning chemicals and machines. You provide them, or the crew buys them with your "
        "approval."
    ),
)
_EXC_10: tuple[str, ...] = ("Vehicles, trolleys and packing material. You provide them.",)
_EXC_11: tuple[str, ...] = ("Cleaning products, groceries and gas. Use yours.",)


@dataclass(frozen=True)
class V3Tile:
    category_slug: str
    slug: str
    name: str
    picture: str
    display_order: int


@dataclass(frozen=True)
class V3TaskService:
    slug: str
    name: str
    category_slug: str
    subcategory_slug: str
    skill_code: str
    tax_category_code: str
    price_paise: int
    duration_minutes: int
    display_order: int
    photo: str
    short_description: str
    included: tuple[str, ...]
    excluded: tuple[str, ...]


@dataclass(frozen=True)
class V3DayService:
    slug: str
    name: str
    category_slug: str
    subcategory_slug: str
    people: str
    display_order: int
    photo: str
    short_description: str
    day_inclusion: str
    excluded: tuple[str, ...]
    tasks: tuple[str, ...]


@dataclass(frozen=True)
class V3ProjectService:
    slug: str
    name: str
    category_slug: str
    subcategory_slug: str
    variant_name: str
    display_order: int
    photo: str
    short_description: str


V3_TILES: tuple[V3Tile, ...] = (
    V3Tile("construction", "architect", "Architect", "construction-labour/architect.jpeg", 70),
    V3Tile(
        "construction",
        "civil-engineer",
        "Civil Engineer",
        "construction-labour/civil-engineer.jpeg",
        80,
    ),
    V3Tile(
        "construction",
        "quantity-surveyor",
        "Quantity Surveyor",
        "construction-labour/quantity-surveyor.jpeg",
        90,
    ),
    V3Tile(
        "construction",
        "site-supervisor",
        "Site Supervisor",
        "construction-labour/site-supervisor.jpeg",
        100,
    ),
    V3Tile(
        "construction",
        "project-manager",
        "Project Manager",
        "construction-labour/project-manager.jpeg",
        110,
    ),
    V3Tile(
        "construction",
        "false-ceiling-worker",
        "False Ceiling Worker",
        "construction-labour/false-ceiling-worker.jpeg",
        120,
    ),
    V3Tile(
        "construction",
        "glass-aluminium-worker",
        "Glass & Aluminium Worker",
        "construction-labour/glass-aluminium-worker.jpeg",
        130,
    ),
    V3Tile(
        "construction",
        "upvc-worker",
        "UPVC Worker",
        "construction-labour/upvc-worker.jpeg",
        140,
    ),
    V3Tile(
        "home-services",
        "borewell-services",
        "Borewell Services",
        "home-services/borewell-services.jpeg",
        105,
    ),
    V3Tile(
        "home-services",
        "home-shifting",
        "Home Shifting",
        "home-services/home-shifting.jpeg",
        115,
    ),
    V3Tile(
        "home-services",
        "storage-services",
        "Storage Services",
        "home-services/storage-services.jpeg",
        125,
    ),
    V3Tile("home-services", "elder-care", "Elder Care", "home-services/elder-care.jpeg", 135),
    V3Tile(
        "home-services",
        "maid-services",
        "Maid Services",
        "home-services/maid-services.jpeg",
        145,
    ),
    V3Tile(
        "manpower",
        "cleaning-maintenance-staff",
        "Cleaning & Maintenance Staff",
        "manpower/cleaning-maintenance-staff.jpeg",
        10,
    ),
    V3Tile(
        "manpower",
        "logistics-handling",
        "Logistics & Handling",
        "manpower/logistics-handling.jpeg",
        20,
    ),
    V3Tile(
        "manpower",
        "drivers-transport-staff",
        "Drivers & Transport Staff",
        "manpower/drivers-transport-staff.jpeg",
        30,
    ),
    V3Tile(
        "manpower",
        "office-support-staff",
        "Office Support Staff",
        "manpower/office-support-staff.jpeg",
        40,
    ),
    V3Tile("manpower", "security-staff", "Security Staff", "manpower/security-staff.jpeg", 50),
    V3Tile(
        "manpower",
        "retail-support-staff",
        "Retail Support Staff",
        "manpower/retail-support-staff.jpeg",
        60,
    ),
    V3Tile(
        "manpower",
        "industrial-support-staff",
        "Industrial Support Staff",
        "manpower/industrial-support-staff.jpeg",
        70,
    ),
    V3Tile(
        "manpower",
        "event-catering-staff",
        "Event & Catering Staff",
        "manpower/event-catering-staff.jpeg",
        80,
    ),
    V3Tile(
        "technician",
        "watch-repair-services",
        "Watch Repair & Services",
        "technician/watch-repair-services.jpeg",
        40,
    ),
    V3Tile(
        "technician",
        "solar-technician",
        "Solar Technician",
        "technician/solar-technician.jpeg",
        50,
    ),
    V3Tile(
        "technician",
        "lift-technician",
        "Lift Technician",
        "technician/lift-technician.jpeg",
        60,
    ),
)

V3_A1_SERVICES: tuple[V3TaskService, ...] = (
    V3TaskService(
        "civil-site-inspection",
        "Site Inspection",
        "construction",
        "civil-engineer",
        "civil-engineer",
        "technician-home-service",
        149900,
        120,
        10,
        "construction-labour/civil-engineer/site-inspection.jpeg",
        "A civil engineer inspects your site or building and explains the findings on site.",
        (
            "A visit of up to 2 hours by a civil engineer.",
            "Checks of the structure, cracks, dampness and the work quality you point out.",
            "Photos of what was checked, in the app.",
        ),
        (
            "Lab tests, drilling or core samples.",
            "Drawings and estimates, which are their own services.",
        ),
    ),
    V3TaskService(
        "home-cook",
        "Cook",
        "home-services",
        "maid-services",
        "maid-services",
        "home-care-service",
        29900,
        90,
        30,
        "home-services/maid-services/cook.jpeg",
        "A home cook prepares one meal for up to 4 people in your kitchen.",
        (
            "Cooking one meal (lunch or dinner) for up to 4 people.",
            "Basic kitchen clean-up after cooking.",
        ),
        ("Groceries and gas. Use yours.", "Serving at parties, which is Event & Catering Staff."),
    ),
    V3TaskService(
        "part-time-maid",
        "Part Time Maid",
        "home-services",
        "maid-services",
        "maid-services",
        "home-care-service",
        12900,
        60,
        20,
        "home-services/maid-services/part-time-maid.jpeg",
        (
            "A maid for the hours you choose: sweeping, mopping, dishes and dusting. Priced "
            "per hour."
        ),
        (
            "Sweeping, mopping, dishes, dusting or folding clothes, as you direct.",
            "Each one is one hour. Add more for a longer visit.",
        ),
        ("Cleaning products. Use yours.", "Deep cleaning, which is its own service."),
    ),
    V3TaskService(
        "solar-cleaning",
        "Solar Cleaning",
        "technician",
        "solar-technician",
        "solar-technician",
        "technician-home-service",
        59900,
        60,
        30,
        "technician/solar-technician/solar-cleaning.jpeg",
        (
            "Rooftop panels washed with soft water and non-abrasive brushes, up to 3 kW (about "
            "10 panels) per visit."
        ),
        (
            "Washing up to 10 panels with soft water and non-abrasive brushes.",
            "Removing dust, bird droppings and leaves.",
        ),
        ("Systems above 3 kW: add one more for each extra 3 kW.", "Roofs without safe access."),
    ),
    V3TaskService(
        "solar-maintenance",
        "Solar Maintenance",
        "technician",
        "solar-technician",
        "solar-technician",
        "technician-home-service",
        99900,
        90,
        20,
        "technician/solar-technician/solar-maintenance.jpeg",
        (
            "A health check of your rooftop solar system: panels, mounts, wiring, inverter and "
            "earthing. Up to 5 kW per visit."
        ),
        (
            "Checks of panels, mounts, wiring, inverter and earthing.",
            "Tightening loose connections.",
            "Your findings explained before the technician leaves.",
        ),
        (
            "Spare parts and inverter repairs, quoted first.",
            "Systems above 5 kW: add one more for each extra 5 kW.",
        ),
    ),
    V3TaskService(
        "watch-battery-replacement",
        "Battery Replacement",
        "technician",
        "watch-repair-services",
        "watch-repair-services",
        "technician-home-service",
        19900,
        30,
        10,
        "technician/watch-repair-services/battery-replacement.jpeg",
        "A new cell fitted in your quartz watch at your address, and the watch set and tested.",
        (
            "A standard quartz watch cell, fitted.",
            "Back case opened and closed with the right tools.",
            "Time set and the watch tested.",
        ),
        (
            "Smart watches, which are their own service.",
            "Seals or other parts, quoted first and fitted only if you approve.",
        ),
    ),
    V3TaskService(
        "watch-button-repair",
        "Button Repair",
        "technician",
        "watch-repair-services",
        "watch-repair-services",
        "technician-home-service",
        24900,
        30,
        100,
        "technician/watch-repair-services/button-repair.jpeg",
        "Stuck or loose pushers on chronograph and digital watches fixed.",
        (
            "Cleaning, refitting or replacing standard buttons.",
            "Testing every button before the technician leaves.",
        ),
        ("Branded parts, quoted first.",),
    ),
    V3TaskService(
        "watch-cleaning",
        "Watch Cleaning",
        "technician",
        "watch-repair-services",
        "watch-repair-services",
        "technician-home-service",
        29900,
        40,
        130,
        "technician/watch-repair-services/watch-cleaning.jpeg",
        "Case, bracelet or strap and glass cleaned of dirt and grime.",
        (
            "Cleaning the case, the bracelet or strap and the glass.",
            "A check of the cell and the seals.",
        ),
        ("Opening and cleaning the movement, which is part of Complete Watch Servicing.",),
    ),
    V3TaskService(
        "watch-crown-repair",
        "Crown Repair",
        "technician",
        "watch-repair-services",
        "watch-repair-services",
        "technician-home-service",
        34900,
        45,
        50,
        "technician/watch-repair-services/crown-repair.jpeg",
        "The crown and stem refitted or replaced so the watch winds and sets again.",
        (
            "Refitting or replacing a standard crown and stem.",
            "Testing that the watch sets and winds.",
        ),
        ("Branded or special crowns, quoted first.",),
    ),
    V3TaskService(
        "watch-glass-replacement",
        "Glass Replacement",
        "technician",
        "watch-repair-services",
        "watch-repair-services",
        "technician-home-service",
        39900,
        45,
        40,
        "technician/watch-repair-services/glass-replacement.jpeg",
        "Cracked or scratched watch glass replaced with a standard mineral glass.",
        (
            "A standard mineral glass, matched to your watch.",
            "Fitting and a dust check of the dial.",
        ),
        ("Sapphire or shaped glass, quoted first.",),
    ),
    V3TaskService(
        "watch-polishing",
        "Watch Polishing",
        "technician",
        "watch-repair-services",
        "watch-repair-services",
        "technician-home-service",
        44900,
        60,
        120,
        "technician/watch-repair-services/watch-polishing.jpeg",
        "Case and metal bracelet polished to remove light scratches.",
        ("Polishing the case and metal bracelet.", "Cleaning the glass."),
        ("Deep dents, re-plating or engraving.",),
    ),
    V3TaskService(
        "watch-strap-replacement",
        "Strap Replacement",
        "technician",
        "watch-repair-services",
        "watch-repair-services",
        "technician-home-service",
        14900,
        20,
        20,
        "technician/watch-repair-services/strap-replacement.jpeg",
        "Your new strap or bracelet fitted and sized at your address.",
        (
            "Fitting the strap or bracelet you choose.",
            "Bracelet links removed or added to fit your wrist.",
        ),
        ("The strap itself. Have one ready, or the technician quotes one for your approval.",),
    ),
    V3TaskService(
        "watch-waterproof-testing",
        "Waterproof Testing",
        "technician",
        "watch-repair-services",
        "watch-repair-services",
        "technician-home-service",
        19900,
        20,
        110,
        "technician/watch-repair-services/waterproof-testing.jpeg",
        "A pressure test that shows whether your watch is still water resistant.",
        ("A pressure test with a portable tester.", "The result explained to you."),
        ("New seals or gaskets, quoted first and fitted only if you approve.",),
    ),
)

V3_A3_SERVICES: tuple[V3DayService, ...] = (
    V3DayService(
        "assembly-line-helpers",
        "Assembly Line Helpers",
        "manpower",
        "industrial-support-staff",
        "Assembly line helpers",
        30,
        "manpower/industrial-support-staff/assembly-line-helpers.jpeg",
        (
            "Assembly line helpers by the day: Assembly line work, Fitting parts, Quality "
            "sorting and more."
        ),
        "One full working day per assembly line helper.",
        _EXC_1,
        ("Assembly line work", "Fitting parts", "Quality sorting", "Line feeding"),
    ),
    V3DayService(
        "babysitter",
        "Babysitter",
        "home-services",
        "elder-care",
        "Babysitters",
        40,
        "home-services/elder-care/babysitter.jpeg",
        (
            "Babysitters by the day: Child care at home, Feeding and naps, Play and homework "
            "help and more."
        ),
        "One full working day per babysitter.",
        _EXC_2,
        (
            "Child care at home",
            "Feeding and naps",
            "Play and homework help",
            "School pickup and drop",
        ),
    ),
    V3DayService(
        "bedridden-patient-care",
        "Bedridden Patient Care",
        "home-services",
        "elder-care",
        "Patient care attendants",
        30,
        "home-services/elder-care/bedridden-patient-care.jpeg",
        (
            "Patient care attendants by the day: Bed bath and hygiene, Turning and "
            "positioning, Feeding and medicine reminders and more."
        ),
        "One 12-hour working day per patient care attendant.",
        _EXC_2,
        (
            "Bed bath and hygiene",
            "Turning and positioning",
            "Feeding and medicine reminders",
            "Diaper and bedpan care",
        ),
    ),
    V3DayService(
        "bouncers",
        "Bouncers",
        "manpower",
        "security-staff",
        "Bouncers",
        20,
        "manpower/security-staff/bouncers.jpeg",
        "Bouncers by the day: Event crowd control, Entry and guest list, VIP escort and more.",
        "One full working day per bouncer.",
        _EXC_3,
        ("Event crowd control", "Entry and guest list", "VIP escort", "Venue security"),
    ),
    V3DayService(
        "bus-drivers",
        "Bus Drivers",
        "manpower",
        "drivers-transport-staff",
        "Bus drivers",
        40,
        "manpower/drivers-transport-staff/bus-drivers.jpeg",
        "Bus drivers by the day: Staff transport, School runs, Event guest transport and more.",
        "One full working day per bus driver.",
        _EXC_4,
        ("Staff transport", "School runs", "Event guest transport", "Tour driving"),
    ),
    V3DayService(
        "car-drivers",
        "Car Drivers",
        "manpower",
        "drivers-transport-staff",
        "Car drivers",
        10,
        "manpower/drivers-transport-staff/car-drivers.jpeg",
        "Car drivers by the day: City driving, Office commute, Airport runs and more.",
        "One full working day per car driver.",
        _EXC_4,
        ("City driving", "Office commute", "Airport runs", "Errands and shopping"),
    ),
    V3DayService(
        "cash-counter-assistants",
        "Cash Counter Assistants",
        "manpower",
        "retail-support-staff",
        "Cash counter assistants",
        40,
        "manpower/retail-support-staff/cash-counter-assistants.jpeg",
        (
            "Cash counter assistants by the day: Billing, Packing at the counter, Queue "
            "handling and more."
        ),
        "One full working day per cash counter assistant.",
        _EXC_5,
        ("Billing", "Packing at the counter", "Queue handling", "Counter upkeep"),
    ),
    V3DayService(
        "catering-boys",
        "Catering Boys",
        "manpower",
        "event-catering-staff",
        "Catering boys",
        10,
        "manpower/event-catering-staff/catering-boys.jpeg",
        "Catering boys by the day: Serving food, Buffet counter, Clearing tables and more.",
        "One full working day per catering boy.",
        _EXC_6,
        ("Serving food", "Buffet counter", "Clearing tables", "Water and drinks service"),
    ),
    V3DayService(
        "catering-girls",
        "Catering Girls",
        "manpower",
        "event-catering-staff",
        "Catering girls",
        20,
        "manpower/event-catering-staff/catering-girls.jpeg",
        "Catering girls by the day: Serving food, Buffet counter, Clearing tables and more.",
        "One full working day per catering girl.",
        _EXC_6,
        ("Serving food", "Buffet counter", "Clearing tables", "Water and drinks service"),
    ),
    V3DayService(
        "companion-care",
        "Companion Care",
        "home-services",
        "elder-care",
        "Companions",
        20,
        "home-services/elder-care/companion-care.jpeg",
        (
            "Companions by the day: Company and conversation, Walks and outings, Help with "
            "daily tasks and more."
        ),
        "One full working day per companion.",
        _EXC_2,
        (
            "Company and conversation",
            "Walks and outings",
            "Help with daily tasks",
            "Medicine reminders",
        ),
    ),
    V3DayService(
        "daily-site-supervision",
        "Daily Site Supervision",
        "construction",
        "site-supervisor",
        "Site supervisors",
        10,
        "construction-labour/site-supervisor/daily-site-supervision.jpeg",
        (
            "Site supervisors by the day: Daily work supervision, Labour attendance and "
            "progress, Material checks and more."
        ),
        "One full working day per site supervisor.",
        _EXC_7,
        (
            "Daily work supervision",
            "Labour attendance and progress",
            "Material checks",
            "Quality and safety checks",
        ),
    ),
    V3DayService(
        "data-entry-operators",
        "Data Entry Operators",
        "manpower",
        "office-support-staff",
        "Data entry operators",
        30,
        "manpower/office-support-staff/data-entry-operators.jpeg",
        (
            "Data entry operators by the day: Data entry, Typing and formatting, Spreadsheet "
            "updates and more."
        ),
        "One full working day per data entry operator.",
        _EXC_8,
        ("Data entry", "Typing and formatting", "Spreadsheet updates", "Scanning and records"),
    ),
    V3DayService(
        "decoration-helpers",
        "Decoration Helpers",
        "manpower",
        "event-catering-staff",
        "Decoration helpers",
        70,
        "manpower/event-catering-staff/decoration-helpers.jpeg",
        (
            "Decoration helpers by the day: Flower and decor setup, Lighting help, Backdrop "
            "setup and more."
        ),
        "One full working day per decoration helper.",
        _EXC_6,
        (
            "Flower and decor setup",
            "Lighting help",
            "Backdrop setup",
            "Clearing decor after the event",
        ),
    ),
    V3DayService(
        "deep-cleaning-teams",
        "Deep Cleaning Teams",
        "manpower",
        "cleaning-maintenance-staff",
        "Deep cleaning teams",
        40,
        "manpower/cleaning-maintenance-staff/deep-cleaning-teams.jpeg",
        (
            "Deep cleaning teams by the day: Office deep cleaning, Kitchen and pantry "
            "degreasing, Washroom descaling and more."
        ),
        "One full working day per deep cleaner.",
        _EXC_9,
        (
            "Office deep cleaning",
            "Kitchen and pantry degreasing",
            "Washroom descaling",
            "After-renovation cleaning",
        ),
    ),
    V3DayService(
        "delivery-helpers",
        "Delivery Helpers",
        "manpower",
        "logistics-handling",
        "Delivery helpers",
        40,
        "manpower/logistics-handling/delivery-helpers.jpeg",
        (
            "Delivery helpers by the day: Riding along on deliveries, Carrying goods to the "
            "door, Loading the vehicle and more."
        ),
        "One full working day per delivery helper.",
        _EXC_10,
        (
            "Riding along on deliveries",
            "Carrying goods to the door",
            "Loading the vehicle",
            "Collecting returns",
        ),
    ),
    V3DayService(
        "elder-care-attendant",
        "Elder Care Attendant",
        "home-services",
        "elder-care",
        "Elder care attendants",
        10,
        "home-services/elder-care/elder-care-attendant.jpeg",
        (
            "Elder care attendants by the day: Daily care and hygiene, Help with walking and "
            "moving, Meals and medicine reminders and more."
        ),
        "One 12-hour working day per elder care attendant.",
        _EXC_2,
        (
            "Daily care and hygiene",
            "Help with walking and moving",
            "Meals and medicine reminders",
            "Night support",
        ),
    ),
    V3DayService(
        "event-security-staff",
        "Event Security Staff",
        "manpower",
        "security-staff",
        "Event security staff",
        50,
        "manpower/security-staff/event-security-staff.jpeg",
        "Event security staff by the day: Entry checks, Crowd control, Parking control and more.",
        "One full working day per event security guard.",
        _EXC_3,
        ("Entry checks", "Crowd control", "Parking control", "Stage and VIP area"),
    ),
    V3DayService(
        "event-setup-staff",
        "Event Setup Staff",
        "manpower",
        "event-catering-staff",
        "Event setup staff",
        50,
        "manpower/event-catering-staff/event-setup-staff.jpeg",
        (
            "Event setup staff by the day: Chairs and tables setup, Stage and backdrop setup, "
            "Tent and shamiana help and more."
        ),
        "One full working day per setup crew member.",
        _EXC_6,
        (
            "Chairs and tables setup",
            "Stage and backdrop setup",
            "Tent and shamiana help",
            "Packing up after the event",
        ),
    ),
    V3DayService(
        "factory-helpers",
        "Factory Helpers",
        "manpower",
        "industrial-support-staff",
        "Factory helpers",
        10,
        "manpower/industrial-support-staff/factory-helpers.jpeg",
        (
            "Factory helpers by the day: Production floor help, Moving material, Cleaning "
            "machines and floor and more."
        ),
        "One full working day per factory helper.",
        _EXC_1,
        (
            "Production floor help",
            "Moving material",
            "Cleaning machines and floor",
            "Loading and unloading",
        ),
    ),
    V3DayService(
        "file-management-staff",
        "File Management Staff",
        "manpower",
        "office-support-staff",
        "File management staff",
        50,
        "manpower/office-support-staff/file-management-staff.jpeg",
        (
            "File management staff by the day: Filing and indexing, Record room upkeep, "
            "Scanning documents and more."
        ),
        "One full working day per file clerk.",
        _EXC_8,
        ("Filing and indexing", "Record room upkeep", "Scanning documents", "Finding files"),
    ),
    V3DayService(
        "front-office-staff",
        "Front Office Staff",
        "manpower",
        "office-support-staff",
        "Front office staff",
        60,
        "manpower/office-support-staff/front-office-staff.jpeg",
        (
            "Front office staff by the day: Front desk, Visitor handling, Calls and messages "
            "and more."
        ),
        "One full working day per front office executive.",
        _EXC_8,
        ("Front desk", "Visitor handling", "Calls and messages", "Courier desk"),
    ),
    V3DayService(
        "full-time-maid",
        "Full Time Maid",
        "home-services",
        "maid-services",
        "Full-time maids",
        10,
        "home-services/maid-services/full-time-maid.jpeg",
        "Full-time maids by the day: Sweeping and mopping, Dishes, Laundry and ironing and more.",
        "One 10-hour working day per maid.",
        _EXC_11,
        ("Sweeping and mopping", "Dishes", "Laundry and ironing", "Kitchen help", "Dusting"),
    ),
    V3DayService(
        "gate-security-staff",
        "Gate Security Staff",
        "manpower",
        "security-staff",
        "Gate security staff",
        40,
        "manpower/security-staff/gate-security-staff.jpeg",
        (
            "Gate security staff by the day: Gate entry checks, Visitor register, Vehicle "
            "checks and more."
        ),
        "One 12-hour working day per gate guard.",
        _EXC_3,
        ("Gate entry checks", "Visitor register", "Vehicle checks", "Delivery handling"),
    ),
    V3DayService(
        "housekeeping",
        "Housekeeping",
        "home-services",
        "maid-services",
        "Housekeepers",
        40,
        "home-services/maid-services/housekeeping.jpeg",
        (
            "Housekeepers by the day: Daily home cleaning, Laundry and ironing, Organising "
            "rooms and more."
        ),
        "One full working day per housekeeper.",
        _EXC_11,
        ("Daily home cleaning", "Laundry and ironing", "Organising rooms", "Kitchen cleaning"),
    ),
    V3DayService(
        "housekeeping-staff",
        "Housekeeping Staff",
        "manpower",
        "cleaning-maintenance-staff",
        "Housekeeping staff",
        10,
        "manpower/cleaning-maintenance-staff/housekeeping-staff.jpeg",
        (
            "Housekeeping staff by the day: Office or building cleaning, Washroom cleaning, "
            "Pantry upkeep and more."
        ),
        "One full working day per housekeeping staff member.",
        _EXC_9,
        ("Office or building cleaning", "Washroom cleaning", "Pantry upkeep", "Waste handling"),
    ),
    V3DayService(
        "janitors",
        "Janitors",
        "manpower",
        "cleaning-maintenance-staff",
        "Janitors",
        30,
        "manpower/cleaning-maintenance-staff/janitors.jpeg",
        "Janitors by the day: Floor mopping, Washroom upkeep, Waste collection and more.",
        "One full working day per janitor.",
        _EXC_9,
        ("Floor mopping", "Washroom upkeep", "Waste collection", "Common area cleaning"),
    ),
    V3DayService(
        "kitchen-helpers",
        "Kitchen Helpers",
        "manpower",
        "event-catering-staff",
        "Kitchen helpers",
        40,
        "manpower/event-catering-staff/kitchen-helpers.jpeg",
        (
            "Kitchen helpers by the day: Cutting and cleaning vegetables, Washing utensils, "
            "Kitchen cleaning and more."
        ),
        "One full working day per kitchen helper.",
        _EXC_6,
        (
            "Cutting and cleaning vegetables",
            "Washing utensils",
            "Kitchen cleaning",
            "Carrying supplies",
        ),
    ),
    V3DayService(
        "live-in-maid",
        "Live-in Maid",
        "home-services",
        "maid-services",
        "Live-in maids",
        50,
        "home-services/maid-services/live-in-maid.jpeg",
        "A maid who lives in and helps all day, booked by the day for as many days as you need.",
        "One 12-hour working day per live-in maid.",
        _EXC_11,
        ("All-day housework", "Cooking help", "Child or elder support", "Laundry"),
    ),
    V3DayService(
        "loading-staff",
        "Loading Staff",
        "manpower",
        "logistics-handling",
        "Loading staff",
        10,
        "manpower/logistics-handling/loading-staff.jpeg",
        "Loading staff by the day: Truck loading, Container loading, Stacking goods and more.",
        "One full working day per loader.",
        _EXC_10,
        ("Truck loading", "Container loading", "Stacking goods", "Shifting goods on site"),
    ),
    V3DayService(
        "maintenance-workers",
        "Maintenance Workers",
        "manpower",
        "cleaning-maintenance-staff",
        "Maintenance workers",
        50,
        "manpower/cleaning-maintenance-staff/maintenance-workers.jpeg",
        (
            "Maintenance workers by the day: Minor repairs, Fixture and fitting upkeep, "
            "Painting touch-ups and more."
        ),
        "One full working day per maintenance worker.",
        _EXC_9,
        ("Minor repairs", "Fixture and fitting upkeep", "Painting touch-ups", "Building upkeep"),
    ),
    V3DayService(
        "material-handling-staff",
        "Material Handling Staff",
        "manpower",
        "logistics-handling",
        "Material handling staff",
        60,
        "manpower/logistics-handling/material-handling-staff.jpeg",
        (
            "Material handling staff by the day: Moving material on site, Pallet and trolley "
            "work, Stacking and storage and more."
        ),
        "One full working day per material handler.",
        _EXC_10,
        (
            "Moving material on site",
            "Pallet and trolley work",
            "Stacking and storage",
            "Loading and unloading",
        ),
    ),
    V3DayService(
        "nanny-service",
        "Nanny Service",
        "home-services",
        "elder-care",
        "Nannies",
        60,
        "home-services/elder-care/nanny-service.jpeg",
        (
            "Nannies by the day: Full-day child care, Meals for the child, Play and learning "
            "and more."
        ),
        "One 10-hour working day per nanny.",
        _EXC_2,
        ("Full-day child care", "Meals for the child", "Play and learning", "Outings"),
    ),
    V3DayService(
        "newborn-care",
        "Newborn Care",
        "home-services",
        "elder-care",
        "Newborn care attendants",
        50,
        "home-services/elder-care/newborn-care.jpeg",
        (
            "Newborn care attendants by the day: Baby bathing and massage, Feeding support, "
            "Mother care after delivery and more."
        ),
        "One 12-hour working day per newborn care attendant.",
        _EXC_2,
        (
            "Baby bathing and massage",
            "Feeding support",
            "Mother care after delivery",
            "Night care",
        ),
    ),
    V3DayService(
        "office-assistants",
        "Office Assistants",
        "manpower",
        "office-support-staff",
        "Office assistants",
        20,
        "manpower/office-support-staff/office-assistants.jpeg",
        (
            "Office assistants by the day: Front desk help, Filing and photocopying, Courier "
            "and mail and more."
        ),
        "One full working day per office assistant.",
        _EXC_8,
        ("Front desk help", "Filing and photocopying", "Courier and mail", "Meeting room setup"),
    ),
    V3DayService(
        "office-boys",
        "Office Boys",
        "manpower",
        "office-support-staff",
        "Office boys",
        10,
        "manpower/office-support-staff/office-boys.jpeg",
        (
            "Office boys by the day: Tea and pantry service, Document runs, Office cleaning "
            "help and more."
        ),
        "One full working day per office boy.",
        _EXC_8,
        ("Tea and pantry service", "Document runs", "Office cleaning help", "Errands"),
    ),
    V3DayService(
        "office-cleaning-staff",
        "Office Cleaning Staff",
        "manpower",
        "cleaning-maintenance-staff",
        "Office cleaning staff",
        20,
        "manpower/cleaning-maintenance-staff/office-cleaning-staff.jpeg",
        (
            "Office cleaning staff by the day: Desk and floor cleaning, Washroom cleaning, "
            "Pantry cleaning and more."
        ),
        "One full working day per cleaner.",
        _EXC_9,
        (
            "Desk and floor cleaning",
            "Washroom cleaning",
            "Pantry cleaning",
            "Glass and window wiping",
        ),
    ),
    V3DayService(
        "packers-movers-staff",
        "Packers & Movers Staff",
        "manpower",
        "logistics-handling",
        "Packers & movers staff",
        30,
        "manpower/logistics-handling/packers-movers-staff.jpeg",
        (
            "Packers & movers staff by the day: Packing goods, Wrapping furniture, Loading and "
            "unloading and more."
        ),
        "One full working day per packer.",
        _EXC_10,
        (
            "Packing goods",
            "Wrapping furniture",
            "Loading and unloading",
            "Unpacking and arranging",
        ),
    ),
    V3DayService(
        "packing-staff",
        "Packing Staff",
        "manpower",
        "industrial-support-staff",
        "Packing staff",
        20,
        "manpower/industrial-support-staff/packing-staff.jpeg",
        "Packing staff by the day: Product packing, Labelling, Carton sealing and more.",
        "One full working day per packer.",
        _EXC_1,
        ("Product packing", "Labelling", "Carton sealing", "Dispatch help"),
    ),
    V3DayService(
        "permanent-drivers",
        "Permanent Drivers",
        "manpower",
        "drivers-transport-staff",
        "Permanent drivers",
        60,
        "manpower/drivers-transport-staff/permanent-drivers.jpeg",
        "A regular driver for daily duty, booked by the day for as many days as you need.",
        "One full working day per driver.",
        _EXC_4,
        ("Daily family driving", "Office commute", "School pickup and drop", "Errands"),
    ),
    V3DayService(
        "pest-control-helpers",
        "Pest Control Helpers",
        "manpower",
        "cleaning-maintenance-staff",
        "Pest control helpers",
        60,
        "manpower/cleaning-maintenance-staff/pest-control-helpers.jpeg",
        (
            "Pest control helpers by the day: Spraying support, Moving furniture for "
            "treatment, Cleaning after treatment and more."
        ),
        "One full working day per pest control helper.",
        _EXC_9,
        (
            "Spraying support",
            "Moving furniture for treatment",
            "Cleaning after treatment",
            "Setting traps and baits",
        ),
    ),
    V3DayService(
        "production-helpers",
        "Production Helpers",
        "manpower",
        "industrial-support-staff",
        "Production helpers",
        40,
        "manpower/industrial-support-staff/production-helpers.jpeg",
        (
            "Production helpers by the day: Machine feeding, Sorting and counting, Moving "
            "finished goods and more."
        ),
        "One full working day per production helper.",
        _EXC_1,
        ("Machine feeding", "Sorting and counting", "Moving finished goods", "Floor upkeep"),
    ),
    V3DayService(
        "receptionists",
        "Receptionists",
        "manpower",
        "office-support-staff",
        "Receptionists",
        40,
        "manpower/office-support-staff/receptionists.jpeg",
        (
            "Receptionists by the day: Greeting visitors, Answering calls, Visitor register "
            "and more."
        ),
        "One full working day per receptionist.",
        _EXC_8,
        ("Greeting visitors", "Answering calls", "Visitor register", "Appointments"),
    ),
    V3DayService(
        "sales-boys",
        "Sales Boys",
        "manpower",
        "retail-support-staff",
        "Sales boys",
        10,
        "manpower/retail-support-staff/sales-boys.jpeg",
        "Sales boys by the day: Helping customers, Product display, Stock arranging and more.",
        "One full working day per salesman.",
        _EXC_5,
        ("Helping customers", "Product display", "Stock arranging", "Billing help"),
    ),
    V3DayService(
        "sales-girls",
        "Sales Girls",
        "manpower",
        "retail-support-staff",
        "Sales girls",
        20,
        "manpower/retail-support-staff/sales-girls.jpeg",
        "Sales girls by the day: Helping customers, Product display, Stock arranging and more.",
        "One full working day per saleswoman.",
        _EXC_5,
        ("Helping customers", "Product display", "Stock arranging", "Billing help"),
    ),
    V3DayService(
        "security-guards",
        "Security Guards",
        "manpower",
        "security-staff",
        "Security guards",
        10,
        "manpower/security-staff/security-guards.jpeg",
        (
            "Security guards by the day: Building security, Shop or office security, Night "
            "patrol and more."
        ),
        "One 12-hour working day per security guard.",
        _EXC_3,
        (
            "Building security",
            "Shop or office security",
            "Night patrol",
            "Visitor and vehicle checks",
        ),
    ),
    V3DayService(
        "serving-staff",
        "Serving Staff",
        "manpower",
        "event-catering-staff",
        "Serving staff",
        60,
        "manpower/event-catering-staff/serving-staff.jpeg",
        "Serving staff by the day: Buffet serving, Welcome drinks, Snacks service and more.",
        "One full working day per server.",
        _EXC_6,
        ("Buffet serving", "Welcome drinks", "Snacks service", "Clearing"),
    ),
    V3DayService(
        "store-helpers",
        "Store Helpers",
        "manpower",
        "retail-support-staff",
        "Store helpers",
        30,
        "manpower/retail-support-staff/store-helpers.jpeg",
        (
            "Store helpers by the day: Stock arranging, Unpacking deliveries, Store cleaning "
            "and more."
        ),
        "One full working day per store helper.",
        _EXC_5,
        (
            "Stock arranging",
            "Unpacking deliveries",
            "Store cleaning",
            "Carrying goods for customers",
        ),
    ),
    V3DayService(
        "tempo-drivers",
        "Tempo Drivers",
        "manpower",
        "drivers-transport-staff",
        "Tempo drivers",
        30,
        "manpower/drivers-transport-staff/tempo-drivers.jpeg",
        (
            "Tempo drivers by the day: Local goods delivery, Shifting runs, Shop supply runs "
            "and more."
        ),
        "One full working day per tempo driver.",
        _EXC_4,
        ("Local goods delivery", "Shifting runs", "Shop supply runs", "Event material runs"),
    ),
    V3DayService(
        "temporary-drivers",
        "Temporary Drivers",
        "manpower",
        "drivers-transport-staff",
        "Temporary drivers",
        50,
        "manpower/drivers-transport-staff/temporary-drivers.jpeg",
        (
            "Temporary drivers by the day: Cover for your regular driver, Outstation trips, "
            "Event days and more."
        ),
        "One full working day per driver.",
        _EXC_4,
        ("Cover for your regular driver", "Outstation trips", "Event days", "Short-term driving"),
    ),
    V3DayService(
        "truck-drivers",
        "Truck Drivers",
        "manpower",
        "drivers-transport-staff",
        "Truck drivers",
        20,
        "manpower/drivers-transport-staff/truck-drivers.jpeg",
        (
            "Truck drivers by the day: City deliveries, Goods transport, Construction material "
            "runs and more."
        ),
        "One full working day per truck driver.",
        _EXC_4,
        (
            "City deliveries",
            "Goods transport",
            "Construction material runs",
            "Warehouse shuttles",
        ),
    ),
    V3DayService(
        "unloading-staff",
        "Unloading Staff",
        "manpower",
        "logistics-handling",
        "Unloading staff",
        20,
        "manpower/logistics-handling/unloading-staff.jpeg",
        (
            "Unloading staff by the day: Truck unloading, Container unloading, Sorting and "
            "stacking and more."
        ),
        "One full working day per unloading helper.",
        _EXC_10,
        (
            "Truck unloading",
            "Container unloading",
            "Sorting and stacking",
            "Moving goods to storage",
        ),
    ),
    V3DayService(
        "waiters",
        "Waiters",
        "manpower",
        "event-catering-staff",
        "Waiters",
        30,
        "manpower/event-catering-staff/waiters.jpeg",
        "Waiters by the day: Table service, Taking orders, Serving drinks and more.",
        "One full working day per waiter.",
        _EXC_6,
        ("Table service", "Taking orders", "Serving drinks", "Clearing tables"),
    ),
    V3DayService(
        "warehouse-helpers",
        "Warehouse Helpers",
        "manpower",
        "logistics-handling",
        "Warehouse helpers",
        50,
        "manpower/logistics-handling/warehouse-helpers.jpeg",
        (
            "Warehouse helpers by the day: Picking and packing, Stacking and sorting, Stock "
            "counting and more."
        ),
        "One full working day per warehouse helper.",
        _EXC_10,
        (
            "Picking and packing",
            "Stacking and sorting",
            "Stock counting",
            "Loading and unloading",
        ),
    ),
    V3DayService(
        "watchmen",
        "Watchmen",
        "manpower",
        "security-staff",
        "Watchmen",
        30,
        "manpower/security-staff/watchmen.jpeg",
        "Watchmen by the day: Night watch, Site or godown watch, Gate watch and more.",
        "One 12-hour working day per watchman.",
        _EXC_3,
        ("Night watch", "Site or godown watch", "Gate watch", "Apartment watch"),
    ),
)

V3_A5_SERVICES: tuple[V3ProjectService, ...] = (
    V3ProjectService(
        "2d-floor-plan",
        "2D Floor Plan",
        "construction",
        "architect",
        "Quoted after a site visit",
        30,
        "construction-labour/architect/2d-floor-plan.jpeg",
        (
            "Typically ₹2\u20135 per sq ft of built-up area; the architect visits first and "
            "quotes in writing."
        ),
    ),
    V3ProjectService(
        "3d-elevation",
        "3D Elevation",
        "construction",
        "architect",
        "Quoted after a site visit",
        40,
        "construction-labour/architect/3d-elevation.jpeg",
        (
            "Typically ₹5,000\u201315,000 per elevation; the architect visits first and quotes "
            "in writing."
        ),
    ),
    V3ProjectService(
        "3d-interior-design",
        "3D Interior Design",
        "construction",
        "interior-fit-outs",
        "Quoted after a site visit",
        60,
        "construction-labour/interior-designer/3d-interior-design.jpeg",
        "Typically ₹2,500\u20135,000 per room; the designer visits first and quotes in writing.",
    ),
    V3ProjectService(
        "acp-cladding",
        "ACP Cladding",
        "construction",
        "glass-aluminium-worker",
        "Quoted after a site visit",
        30,
        "construction-labour/glass-aluminium-worker/acp-cladding.jpeg",
        (
            "Typically ₹200\u2013400 per sq ft, fitted; the fabricator visits first and quotes "
            "in writing."
        ),
    ),
    V3ProjectService(
        "aluminium-partition",
        "Aluminium Partition",
        "construction",
        "glass-aluminium-worker",
        "Quoted after a site visit",
        20,
        "construction-labour/glass-aluminium-worker/aluminium-partition.jpeg",
        (
            "Typically ₹200\u2013400 per sq ft, fitted; the fabricator visits first and quotes "
            "in writing."
        ),
    ),
    V3ProjectService(
        "boq-preparation",
        "BOQ Preparation",
        "construction",
        "quantity-surveyor",
        "Quoted after a site visit",
        10,
        "construction-labour/quantity-surveyor/boq-preparation.jpeg",
        (
            "Typically ₹2\u20135 per sq ft of built-up area; the quantity surveyor visits "
            "first and quotes in writing."
        ),
    ),
    V3ProjectService(
        "borewell-cleaning",
        "Borewell Cleaning",
        "home-services",
        "borewell-services",
        "Quoted after a site visit",
        10,
        "home-services/borewell-services/borewell-cleaning.jpeg",
        (
            "Typically ₹3,000\u201310,000 per borewell; the borewell technician visits first "
            "and quotes in writing."
        ),
    ),
    V3ProjectService(
        "borewell-motor-installation",
        "Borewell Motor Installation",
        "home-services",
        "borewell-services",
        "Quoted after a site visit",
        30,
        "home-services/borewell-services/borewell-motor-installation.jpeg",
        (
            "Typically ₹2,000\u20136,000 per motor, motor and pipes extra; the borewell "
            "technician visits first and quotes in writing."
        ),
    ),
    V3ProjectService(
        "borewell-repair",
        "Borewell Repair",
        "home-services",
        "borewell-services",
        "Quoted after a site visit",
        20,
        "home-services/borewell-services/borewell-repair.jpeg",
        (
            "Typically ₹2,000\u201315,000 per repair; the borewell technician visits first and "
            "quotes in writing."
        ),
    ),
    V3ProjectService(
        "building-plan-approval",
        "Building Plan Approval",
        "construction",
        "architect",
        "Quoted after a site visit",
        20,
        "construction-labour/architect/building-plan-approval.jpeg",
        (
            "Typically ₹15,000\u201340,000 per approval, government fees extra; the architect "
            "visits first and quotes in writing."
        ),
    ),
    V3ProjectService(
        "complete-watch-servicing",
        "Complete Watch Servicing",
        "technician",
        "watch-repair-services",
        "Quoted after inspection",
        60,
        "technician/watch-repair-services/complete-watch-servicing.jpeg",
        (
            "Typically ₹800\u20133,000 per watch; the watch technician visits first and quotes "
            "in writing."
        ),
    ),
    V3ProjectService(
        "construction-billing-support",
        "Billing Support",
        "construction",
        "quantity-surveyor",
        "Quoted after a site visit",
        30,
        "construction-labour/quantity-surveyor/billing-support.jpeg",
        (
            "Typically ₹5,000\u201320,000 per project; the quantity surveyor visits first and "
            "quotes in writing."
        ),
    ),
    V3ProjectService(
        "construction-estimation-costing",
        "Estimation & Costing",
        "construction",
        "civil-engineer",
        "Quoted after a site visit",
        20,
        "construction-labour/civil-engineer/estimation-costing.jpeg",
        (
            "Typically ₹3,000\u201315,000 per project; the civil engineer visits first and "
            "quotes in writing."
        ),
    ),
    V3ProjectService(
        "construction-project-planning",
        "Project Planning",
        "construction",
        "civil-engineer",
        "Quoted after a site visit",
        30,
        "construction-labour/civil-engineer/project-planning.jpeg",
        (
            "Typically ₹10,000\u201350,000 per project; the civil engineer visits first and "
            "quotes in writing."
        ),
    ),
    V3ProjectService(
        "elevator-installation",
        "Elevator Installation",
        "technician",
        "lift-technician",
        "Quoted after inspection",
        10,
        "technician/lift-technician/elevator-installation.jpeg",
        (
            "Typically ₹4,00,000\u201315,00,000 per lift; the lift technician visits first and "
            "quotes in writing."
        ),
    ),
    V3ProjectService(
        "epoxy-flooring",
        "Epoxy Flooring",
        "construction",
        "tiling-flooring",
        "Quoted after a site visit",
        30,
        "construction-labour/flooring-worker/epoxy-flooring.jpeg",
        (
            "Typically ₹80\u2013200 per sq ft, laid; the flooring installer visits first and "
            "quotes in writing."
        ),
    ),
    V3ProjectService(
        "false-ceiling-design",
        "False Ceiling Design",
        "construction",
        "interior-fit-outs",
        "Quoted after a site visit",
        50,
        "construction-labour/interior-designer/false-ceiling-design.jpeg",
        "Typically ₹80\u2013150 per sq ft; the designer visits first and quotes in writing.",
    ),
    V3ProjectService(
        "furniture-shifting",
        "Furniture Shifting",
        "home-services",
        "home-shifting",
        "Quoted after a survey",
        50,
        "home-services/home-shifting/furniture-shifting.jpeg",
        "Typically ₹800\u20134,000 per move; the mover visits first and quotes in writing.",
    ),
    V3ProjectService(
        "gypsum-ceiling",
        "Gypsum Ceiling",
        "construction",
        "false-ceiling-worker",
        "Quoted after a site visit",
        10,
        "construction-labour/false-ceiling-worker/gypsum-ceiling.jpeg",
        (
            "Typically ₹75\u2013130 per sq ft; the ceiling installer visits first and quotes "
            "in writing."
        ),
    ),
    V3ProjectService(
        "home-interior-design",
        "Home Interior Design",
        "construction",
        "interior-fit-outs",
        "Quoted after a site visit",
        10,
        "construction-labour/interior-designer/home-interior-design.jpeg",
        (
            "Typically ₹1,000\u20132,000 per sq ft, design and execution; the designer visits "
            "first and quotes in writing."
        ),
    ),
    V3ProjectService(
        "home-maintenance-amc",
        "Annual Home Maintenance Contract (AMC)",
        "home-services",
        "home-maintenance",
        "Quoted after an inspection",
        12,
        "home-services/home-maintenance/annual-home-maintenance-contract-amc.jpeg",
        (
            "Typically ₹2,999\u20139,999 per year; the technician visits first and quotes in "
            "writing."
        ),
    ),
    V3ProjectService(
        "house-plan",
        "House Plan",
        "construction",
        "architect",
        "Quoted after a site visit",
        10,
        "construction-labour/architect/house-plan.jpeg",
        (
            "Typically ₹5\u201312 per sq ft of built-up area; the architect visits first and "
            "quotes in writing."
        ),
    ),
    V3ProjectService(
        "house-shifting",
        "House Shifting",
        "home-services",
        "home-shifting",
        "Quoted after a survey",
        10,
        "home-services/home-shifting/house-shifting.jpeg",
        (
            "Typically ₹4,000\u201312,000 within the city; the mover visits first and quotes "
            "in writing."
        ),
    ),
    V3ProjectService(
        "household-storage",
        "Household Storage",
        "home-services",
        "storage-services",
        "Quoted after a survey",
        10,
        "home-services/storage-services/household-storage.jpeg",
        (
            "Typically ₹999\u20135,999 per month; the storage partner visits first and quotes "
            "in writing."
        ),
    ),
    V3ProjectService(
        "lift-repair",
        "Lift Repair",
        "technician",
        "lift-technician",
        "Quoted after inspection",
        20,
        "technician/lift-technician/lift-repair.jpeg",
        (
            "Typically ₹1,500\u201320,000 per repair; the lift technician visits first and "
            "quotes in writing."
        ),
    ),
    V3ProjectService(
        "loading-unloading",
        "Loading & Unloading",
        "home-services",
        "home-shifting",
        "Quoted after a survey",
        40,
        "home-services/home-shifting/loading-unloading.jpeg",
        "Typically ₹1,000\u20133,000 per move; the mover visits first and quotes in writing.",
    ),
    V3ProjectService(
        "modular-kitchen-design",
        "Modular Kitchen Design",
        "construction",
        "interior-fit-outs",
        "Quoted after a site visit",
        30,
        "construction-labour/interior-designer/modular-kitchen-design.jpeg",
        (
            "Typically ₹1,200\u20132,200 per sq ft of cabinets; the designer visits first and "
            "quotes in writing."
        ),
    ),
    V3ProjectService(
        "office-interior-design",
        "Office Interior Design",
        "construction",
        "interior-fit-outs",
        "Quoted after a site visit",
        20,
        "construction-labour/interior-designer/office-interior-design.jpeg",
        (
            "Typically ₹900\u20131,800 per sq ft, design and execution; the designer visits "
            "first and quotes in writing."
        ),
    ),
    V3ProjectService(
        "office-shifting",
        "Office Shifting",
        "home-services",
        "home-shifting",
        "Quoted after a survey",
        60,
        "home-services/home-shifting/office-shifting.jpeg",
        "Typically ₹10,000\u201350,000 per office; the mover visits first and quotes in writing.",
    ),
    V3ProjectService(
        "office-storage",
        "Office Storage",
        "home-services",
        "storage-services",
        "Quoted after a survey",
        20,
        "home-services/storage-services/office-storage.jpeg",
        (
            "Typically ₹1,500\u20138,000 per month; the storage partner visits first and "
            "quotes in writing."
        ),
    ),
    V3ProjectService(
        "packing-service",
        "Packing Service",
        "home-services",
        "home-shifting",
        "Quoted after a survey",
        20,
        "home-services/home-shifting/packing-service.jpeg",
        "Typically ₹1,500\u20135,000 per home; the mover visits first and quotes in writing.",
    ),
    V3ProjectService(
        "pop-ceiling",
        "POP Ceiling",
        "construction",
        "false-ceiling-worker",
        "Quoted after a site visit",
        20,
        "construction-labour/false-ceiling-worker/pop-ceiling.jpeg",
        (
            "Typically ₹60\u2013110 per sq ft; the ceiling installer visits first and quotes "
            "in writing."
        ),
    ),
    V3ProjectService(
        "pvc-ceiling",
        "PVC Ceiling",
        "construction",
        "false-ceiling-worker",
        "Quoted after a site visit",
        30,
        "construction-labour/false-ceiling-worker/pvc-ceiling.jpeg",
        (
            "Typically ₹70\u2013140 per sq ft; the ceiling installer visits first and quotes "
            "in writing."
        ),
    ),
    V3ProjectService(
        "quantity-estimation",
        "Quantity Estimation",
        "construction",
        "quantity-surveyor",
        "Quoted after a site visit",
        20,
        "construction-labour/quantity-surveyor/quantity-estimation.jpeg",
        (
            "Typically ₹2\u20134 per sq ft of built-up area; the quantity surveyor visits "
            "first and quotes in writing."
        ),
    ),
    V3ProjectService(
        "smart-watch-battery-replacement",
        "Smart Watch Battery Replacement",
        "technician",
        "watch-repair-services",
        "Quoted after inspection",
        90,
        "technician/watch-repair-services/smart-watch-battery-replacement.jpeg",
        (
            "Typically ₹800\u20133,500 per watch; the watch technician visits first and quotes "
            "in writing."
        ),
    ),
    V3ProjectService(
        "smart-watch-display-replacement",
        "Smart Watch Display Replacement",
        "technician",
        "watch-repair-services",
        "Quoted after inspection",
        80,
        "technician/watch-repair-services/smart-watch-display-replacement.jpeg",
        (
            "Typically ₹1,500\u20136,000 per watch; the watch technician visits first and "
            "quotes in writing."
        ),
    ),
    V3ProjectService(
        "smart-watch-repair",
        "Smart Watch Repair",
        "technician",
        "watch-repair-services",
        "Quoted after inspection",
        70,
        "technician/watch-repair-services/smart-watch-repair.jpeg",
        (
            "Typically ₹500\u20133,000 per watch; the watch technician visits first and quotes "
            "in writing."
        ),
    ),
    V3ProjectService(
        "solar-panel-installation",
        "Solar Panel Installation",
        "technician",
        "solar-technician",
        "Quoted after a site visit",
        10,
        "technician/solar-technician/solar-panel-installation.jpeg",
        (
            "Typically ₹45,000\u201365,000 per kW before subsidy; the solar technician visits "
            "first and quotes in writing."
        ),
    ),
    V3ProjectService(
        "structural-drawing",
        "Structural Drawing",
        "construction",
        "architect",
        "Quoted after a site visit",
        50,
        "construction-labour/architect/structural-drawing.jpeg",
        (
            "Typically ₹5\u201312 per sq ft of built-up area; the architect visits first and "
            "quotes in writing."
        ),
    ),
    V3ProjectService(
        "toughened-glass",
        "Toughened Glass",
        "construction",
        "glass-aluminium-worker",
        "Quoted after a site visit",
        10,
        "construction-labour/glass-aluminium-worker/toughened-glass.jpeg",
        (
            "Typically ₹250\u2013450 per sq ft, fitted; the fabricator visits first and quotes "
            "in writing."
        ),
    ),
    V3ProjectService(
        "turnkey-project-management",
        "Turnkey Project Management",
        "construction",
        "project-manager",
        "Quoted after a site visit",
        10,
        "construction-labour/project-manager/turnkey-project-management.jpeg",
        (
            "Typically 3\u20136% of the project cost; the project manager visits first and "
            "quotes in writing."
        ),
    ),
    V3ProjectService(
        "unpacking-service",
        "Unpacking Service",
        "home-services",
        "home-shifting",
        "Quoted after a survey",
        30,
        "home-services/home-shifting/unpacking-service.jpeg",
        "Typically ₹1,000\u20133,000 per home; the mover visits first and quotes in writing.",
    ),
    V3ProjectService(
        "upvc-doors",
        "UPVC Doors",
        "construction",
        "upvc-worker",
        "Quoted after a site visit",
        10,
        "construction-labour/upvc-worker/upvc-doors.jpeg",
        (
            "Typically ₹450\u2013800 per sq ft, fitted; the installer visits first and quotes "
            "in writing."
        ),
    ),
    V3ProjectService(
        "upvc-windows",
        "UPVC Windows",
        "construction",
        "upvc-worker",
        "Quoted after a site visit",
        20,
        "construction-labour/upvc-worker/upvc-windows.jpeg",
        (
            "Typically ₹350\u2013650 per sq ft, fitted; the installer visits first and quotes "
            "in writing."
        ),
    ),
    V3ProjectService(
        "vinyl-flooring",
        "Vinyl Flooring",
        "construction",
        "tiling-flooring",
        "Quoted after a site visit",
        20,
        "construction-labour/flooring-worker/vinyl-flooring.jpeg",
        (
            "Typically ₹60\u2013150 per sq ft, laid; the flooring installer visits first and "
            "quotes in writing."
        ),
    ),
    V3ProjectService(
        "wardrobe-design",
        "Wardrobe Design",
        "construction",
        "interior-fit-outs",
        "Quoted after a site visit",
        40,
        "construction-labour/interior-designer/wardrobe-design.jpeg",
        (
            "Typically ₹900\u20131,800 per sq ft of wardrobe; the designer visits first and "
            "quotes in writing."
        ),
    ),
    V3ProjectService(
        "warehouse-storage",
        "Warehouse Storage",
        "home-services",
        "storage-services",
        "Quoted after a survey",
        30,
        "home-services/storage-services/warehouse-storage.jpeg",
        (
            "Typically ₹18\u201335 per sq ft per month; the storage partner visits first and "
            "quotes in writing."
        ),
    ),
    V3ProjectService(
        "watch-dial-repair",
        "Dial Repair",
        "technician",
        "watch-repair-services",
        "Quoted after inspection",
        30,
        "technician/watch-repair-services/dial-repair.jpeg",
        (
            "Typically ₹400\u20131,500 per watch; the watch technician visits first and quotes "
            "in writing."
        ),
    ),
    V3ProjectService(
        "wooden-flooring",
        "Wooden Flooring",
        "construction",
        "tiling-flooring",
        "Quoted after a site visit",
        10,
        "construction-labour/flooring-worker/wooden-flooring.jpeg",
        (
            "Typically ₹150\u2013400 per sq ft, laid; the flooring installer visits first and "
            "quotes in writing."
        ),
    ),
)


def _day_questions(row: V3DayService) -> tuple[tuple[str, str, str, bool, int | None, str], ...]:
    return (
        (
            WORK_TYPE_CODE,
            "What will they be doing?",
            ServiceQuestion.Kind.SINGLE_CHOICE,
            True,
            None,
            "",
        ),
        (HEADCOUNT_CODE, row.people, ServiceQuestion.Kind.NUMBER, True, 1, ""),
        (DURATION_CODE, "Days", ServiceQuestion.Kind.NUMBER, True, 1, "Consecutive working days."),
    )


def _day_question_schema(row: V3DayService) -> dict[str, object]:
    questions: list[dict[str, object]] = []
    for code, prompt, kind, required, minimum, _help in _day_questions(row):
        question: dict[str, object] = {
            "code": code,
            "label": prompt,
            "kind": _SCHEMA_KIND[kind],
            "required": required,
        }
        if minimum is not None:
            question["minimum"] = minimum
        if code == WORK_TYPE_CODE:
            question["options"] = [
                {"code": slugify(task), "label": task, "description": ""} for task in row.tasks
            ]
        questions.append(question)
    return {"questions": questions}


class Command(BaseCommand):
    help = (
        "Add Version 3 catalog "
        "(Man Power & Support Staff + remaining Construction/Technician/Home)."
    )

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument(
            "--apply", action="store_true", help="Write the changes; without it, only preview."
        )

    def handle(self, *_args: Any, **options: Any) -> None:
        apply = bool(options["apply"])
        media = (str(settings.R2_PUBLIC_BASE_URL) or MEDIA_FALLBACK).rstrip("/")
        self._live: dict[str, bool] = {}
        self._warm_photo_cache(media=media)
        with transaction.atomic():
            counts = self._import(media=media)
            if not apply:
                transaction.set_rollback(True)
        self._summary(counts=counts, apply=apply)

    def _url(self, media: str, root: str, path: str) -> str:
        return f"{media}/{quote(root)}/{quote(path)}"

    def _warm_photo_cache(self, *, media: str) -> None:
        urls: list[str] = [
            f"{media}/{quote(TECHNICIAN_V2_ICON_PATH)}",
            self._url(media, PHOTO_ROOT, MANPOWER_ICON_PATH),
            *(self._url(media, TILE_ROOT, t.picture) for t in V3_TILES),
            *(self._url(media, PHOTO_ROOT, s.photo) for s in V3_A1_SERVICES),
            *(self._url(media, PHOTO_ROOT, s.photo) for s in V3_A3_SERVICES),
            *(self._url(media, PHOTO_ROOT, s.photo) for s in V3_A5_SERVICES),
        ]
        with ThreadPoolExecutor(max_workers=12) as pool:
            for url, live in zip(urls, pool.map(photo_is_live, urls), strict=True):
                self._live[url] = live

    def _photo(self, url: str) -> str:
        if url not in self._live:
            self._live[url] = photo_is_live(url)
        return url if self._live[url] else ""

    def _import(self, *, media: str) -> dict[str, int]:
        a3_sibling = V2Command._sibling(A3_SIBLING, A3)
        a5_sibling = V2Command._sibling(A5_SIBLING, A5)
        m1_areas = list(
            ServiceArea.objects.filter(
                slug__in=("hyderabad-500032", "kukatpally-500072"), is_active=True
            )
        )
        self._missing_photos: list[str] = []
        counts = {
            "tiles": 0,
            "a1": 0,
            "a3": 0,
            "a5": 0,
            "photos_linked": 0,
            "process_backfilled": 0,
        }

        manpower_icon = self._photo(self._url(media, PHOTO_ROOT, MANPOWER_ICON_PATH))
        Category.objects.update_or_create(
            slug="manpower",
            defaults={
                "name": "Man Power & Support Staff",
                "description": (
                    "Support staff by the day for homes, offices, shops, "
                    "factories, sites and events."
                ),
                "icon_key": "hard-hat",
                "image_url": manpower_icon,
                "display_order": 91,
                "is_active": True,
            },
        )
        if manpower_icon:
            counts["photos_linked"] += 1
        else:
            self._missing_photos.append(MANPOWER_ICON_PATH)

        tech_icon = self._photo(f"{media}/{quote(TECHNICIAN_V2_ICON_PATH)}")
        if tech_icon:
            Category.objects.filter(slug="technician").update(image_url=tech_icon)
            counts["photos_linked"] += 1

        categories = {c.slug: c for c in Category.objects.all()}
        for tile in V3_TILES:
            category = categories.get(tile.category_slug)
            if category is None:
                raise CommandError(f"Category {tile.category_slug!r} does not exist.")
            picture = self._photo(self._url(media, TILE_ROOT, tile.picture))
            if picture:
                counts["photos_linked"] += 1
            else:
                self._missing_photos.append(f"tile {tile.picture}")
            existing = Subcategory.objects.filter(category=category, slug=tile.slug).first()
            if existing is not None:
                existing.name = tile.name
                existing.display_order = tile.display_order
                existing.is_active = True
                if picture:
                    existing.image_url = picture
                existing.save(
                    update_fields=("name", "display_order", "is_active", "image_url", "updated_at")
                )
            else:
                Subcategory.objects.create(
                    category=category,
                    slug=tile.slug,
                    name=tile.name,
                    icon_key="",
                    image_url=picture,
                    display_order=tile.display_order,
                    is_active=True,
                )
            counts["tiles"] += 1

        subcats = {
            (s.category.slug, s.slug): s for s in Subcategory.objects.select_related("category")
        }
        self._import_a1(media=media, subcats=subcats, areas=m1_areas, counts=counts)
        self._import_a3(media=media, subcats=subcats, sibling=a3_sibling, counts=counts)
        self._import_a5(media=media, subcats=subcats, sibling=a5_sibling, counts=counts)
        self._backfill_missing_process_steps(counts=counts)
        return counts

    def _link_cover(
        self, *, service: Service, photo_rel: str, media: str, counts: dict[str, int]
    ) -> str:
        url = self._photo(self._url(media, PHOTO_ROOT, photo_rel))
        if url:
            V2Command._set_cover(service=service, url=url)
            counts["photos_linked"] += 1
        else:
            self._missing_photos.append(photo_rel)
        return url

    @staticmethod
    def _upsert_v3_service(
        *,
        slug: str,
        name: str,
        subcategory: Subcategory,
        icon_key: str,
        short_description: str,
        display_order: int,
    ) -> Service:
        authored = {
            "subcategory": subcategory,
            "name": name,
            "icon_key": icon_key,
            "short_description": short_description,
            "description": short_description,
            "display_order": display_order,
            "status": Service.Status.ACTIVE,
        }
        service, _ = Service.objects.update_or_create(
            slug=slug,
            defaults=authored,
        )
        return service

    @staticmethod
    def _write_policies(
        *,
        service: Service,
        included: tuple[str, ...],
        excluded: tuple[str, ...],
        good_to_know: str,
        process: tuple[tuple[str, str], ...] = (),
    ) -> None:
        ServicePolicy.objects.filter(service=service, kind__in=ServicePolicy.SEEDED_KINDS).update(
            is_active=False
        )
        rows = [
            *((ServicePolicy.Kind.INCLUDED, "", text) for text in included),
            *((ServicePolicy.Kind.EXCLUDED, "", text) for text in excluded),
            (ServicePolicy.Kind.GOOD_TO_KNOW, "", good_to_know),
            *((ServicePolicy.Kind.PROCESS, title, text) for title, text in process),
        ]
        orders: dict[str, int] = {}
        for kind, title, text in rows:
            orders[kind] = orders.get(kind, 0) + 1
            ServicePolicy.objects.update_or_create(
                service=service,
                kind=kind,
                display_order=orders[kind],
                defaults={"title": title, "text": text, "is_active": True},
            )

    def _import_a1(
        self,
        *,
        media: str,
        subcats: dict[tuple[str, str], Subcategory],
        areas: list[ServiceArea],
        counts: dict[str, int],
    ) -> None:
        for row in V3_A1_SERVICES:
            sub = subcats[(row.category_slug, row.subcategory_slug)]
            service = self._upsert_v3_service(
                slug=row.slug,
                name=row.name,
                subcategory=sub,
                icon_key=ServiceIconKey.SERVICE,
                short_description=row.short_description,
                display_order=row.display_order,
            )
            photo = self._link_cover(
                service=service, photo_rel=row.photo, media=media, counts=counts
            )
            skill_name, equipment, unsafe = _A1_SKILL_META[row.skill_code]
            Skill.objects.update_or_create(
                code=row.skill_code,
                defaults={"name": skill_name, "is_active": True},
            )
            existing_var = ServiceVariant.objects.filter(service=service, code="standard").first()
            variant, _ = ServiceVariant.objects.update_or_create(
                service=service,
                code="standard",
                defaults={
                    "name": "Standard service",
                    "description": row.short_description,
                    "image_url": photo
                    or (existing_var.image_url if existing_var is not None else ""),
                    "pricing_strategy": ServiceVariant.PricingStrategy.FIXED,
                    "booking_archetype": A1,
                    "minimum_duration_minutes": row.duration_minutes,
                    "recommended_duration_minutes": row.duration_minutes,
                    "duration_increment_minutes": row.duration_minutes,
                    "maximum_duration_minutes": row.duration_minutes,
                    "required_skill_code": row.skill_code,
                    "tax_category_code": row.tax_category_code,
                    "is_active": True,
                },
            )
            ServiceRate.objects.update_or_create(
                variant=variant,
                effective_from=SEED_RATE_EFFECTIVE_FROM,
                defaults={
                    "amount_paise": row.price_paise,
                    "currency": "INR",
                    "effective_to": None,
                    "is_active": True,
                },
            )
            TaskRate.objects.update_or_create(
                variant=variant,
                task_code=row.slug,
                effective_from=SEED_RATE_EFFECTIVE_FROM,
                defaults={
                    "unit_price_paise": row.price_paise,
                    "base_duration_minutes": 10,
                    "marginal_duration_minutes": row.duration_minutes,
                    "currency": "INR",
                    "effective_to": None,
                    "is_active": True,
                },
            )
            configuration = {
                "status": A1VariantConfiguration.Status.ACTIVE,
                "scope_schema": {
                    "version": 1,
                    "questions": [
                        {"code": "quantity", "kind": "INTEGER", "required": True, "minimum": 1},
                    ],
                },
                "out_of_scope_rules": list(unsafe),
                "evidence_policy": {
                    "before_photos_required": True,
                    "after_photos_required": True,
                    "completion_checklist_required": True,
                },
            }
            # The tools only on create: after that they belong to `apply_service_prep` and
            # Operations, and a re-import must not rewrite them.
            A1VariantConfiguration.objects.update_or_create(
                variant=variant,
                version=1,
                defaults=configuration,
                create_defaults={**configuration, "required_equipment": list(equipment)},
            )
            self._write_policies(
                service=service,
                included=row.included,
                excluded=row.excluded,
                good_to_know=VISIT_GOOD_TO_KNOW,
                process=_a1_process_steps(row.slug, row.skill_code),
            )
            V2Command._sell_in(variant=variant, areas=areas)
            counts["a1"] += 1

    def _import_a3(
        self,
        *,
        media: str,
        subcats: dict[tuple[str, str], Subcategory],
        sibling: Any,
        counts: dict[str, int],
    ) -> None:
        for row in V3_A3_SERVICES:
            sub = subcats[(row.category_slug, row.subcategory_slug)]
            service = self._upsert_v3_service(
                slug=row.slug,
                name=row.name,
                subcategory=sub,
                icon_key=ServiceIconKey.WORKFORCE,
                short_description=row.short_description,
                display_order=row.display_order,
            )
            skill, _ = Skill.objects.update_or_create(
                code=row.slug,
                defaults={
                    "name": row.name,
                    "description": row.short_description,
                    "is_active": True,
                },
            )
            photo = self._link_cover(
                service=service, photo_rel=row.photo, media=media, counts=counts
            )
            existing_var = ServiceVariant.objects.filter(service=service, code="standard").first()
            variant, _ = ServiceVariant.objects.update_or_create(
                service=service,
                code="standard",
                defaults={
                    "name": f"{row.people} by the day",
                    "description": "",
                    "pricing_strategy": sibling.variant.pricing_strategy,
                    "booking_archetype": A3,
                    "minimum_duration_minutes": sibling.variant.minimum_duration_minutes,
                    "recommended_duration_minutes": sibling.variant.recommended_duration_minutes,
                    "duration_increment_minutes": sibling.variant.duration_increment_minutes,
                    "maximum_duration_minutes": sibling.variant.maximum_duration_minutes,
                    "required_skill_code": row.slug,
                    "tax_category_code": sibling.variant.tax_category_code,
                    "image_url": photo
                    or (existing_var.image_url if existing_var is not None else ""),
                    "display_order": sibling.variant.display_order,
                    "is_active": True,
                },
            )
            self._write_day_questions(variant=variant, row=row)
            M2VariantConfiguration.objects.update_or_create(
                variant=variant,
                version=1,
                defaults={
                    **V2Command._copied_configuration(sibling.configuration, _A3_CONFIG_NOT_COPIED),
                    "status": M2VariantConfiguration.Status.ACTIVE,
                    "question_schema": _day_question_schema(row),
                    "a3_preset_question_schema": {"questions": []},
                    "wage_floor_skill": skill,
                    "pricing_skill_code": "",
                },
            )
            self._write_policies(
                service=service,
                included=(
                    row.day_inclusion,
                    f"The work you pick when you book: {self._joined(row.tasks)}.",
                ),
                excluded=row.excluded,
                good_to_know=DAY_HIRE_GOOD_TO_KNOW,
                process=_DAY_HIRE_STEPS,
            )
            V2Command._sell_in(variant=variant, areas=sibling.areas)
            counts["a3"] += 1

    @staticmethod
    def _joined(items: tuple[str, ...]) -> str:
        if len(items) == 1:
            return items[0]
        return f"{', '.join(items[:-1])} and {items[-1]}"

    @staticmethod
    def _write_day_questions(*, variant: ServiceVariant, row: V3DayService) -> None:
        questions = _day_questions(row)
        ServiceQuestion.objects.filter(variant=variant, is_active=True).exclude(
            code__in=[code for code, *_ in questions]
        ).update(is_active=False)
        for order, (code, prompt, kind, required, minimum, help_text) in enumerate(
            questions, start=1
        ):
            question, _ = ServiceQuestion.objects.update_or_create(
                variant=variant,
                code=code,
                defaults={
                    "prompt": prompt,
                    "help_text": help_text,
                    "kind": kind,
                    "is_required": required,
                    "validation_rules": {"minimum": minimum} if minimum is not None else {},
                    "display_order": order,
                    "is_active": True,
                },
            )
            if code != WORK_TYPE_CODE:
                continue
            authored = [slugify(task) for task in row.tasks]
            ServiceQuestionOption.objects.filter(question=question).exclude(
                code__in=authored
            ).update(is_active=False)
            for option_order, task in enumerate(row.tasks, start=1):
                ServiceQuestionOption.objects.update_or_create(
                    question=question,
                    code=slugify(task),
                    defaults={
                        "label": task,
                        "description": "",
                        "display_order": option_order,
                        "is_active": True,
                    },
                )

    def _import_a5(
        self,
        *,
        media: str,
        subcats: dict[tuple[str, str], Subcategory],
        sibling: Any,
        counts: dict[str, int],
    ) -> None:
        for row in V3_A5_SERVICES:
            sub = subcats[(row.category_slug, row.subcategory_slug)]
            service = self._upsert_v3_service(
                slug=row.slug,
                name=row.name,
                subcategory=sub,
                icon_key=ServiceIconKey.CUSTOM_PROJECT,
                short_description=row.short_description,
                display_order=row.display_order,
            )
            Skill.objects.update_or_create(
                code=row.slug,
                defaults={
                    "name": row.name,
                    "description": row.short_description,
                    "is_active": True,
                },
            )
            photo = self._link_cover(
                service=service, photo_rel=row.photo, media=media, counts=counts
            )
            existing_var = ServiceVariant.objects.filter(service=service, code="standard").first()
            variant, _ = ServiceVariant.objects.update_or_create(
                service=service,
                code="standard",
                defaults={
                    "name": row.variant_name,
                    "description": "",
                    "pricing_strategy": sibling.variant.pricing_strategy,
                    "booking_archetype": A5,
                    "minimum_duration_minutes": sibling.variant.minimum_duration_minutes,
                    "recommended_duration_minutes": sibling.variant.recommended_duration_minutes,
                    "duration_increment_minutes": sibling.variant.duration_increment_minutes,
                    "maximum_duration_minutes": sibling.variant.maximum_duration_minutes,
                    "required_skill_code": row.slug,
                    "tax_category_code": sibling.variant.tax_category_code,
                    "image_url": photo
                    or (existing_var.image_url if existing_var is not None else ""),
                    "display_order": sibling.variant.display_order,
                    "is_active": True,
                },
            )
            M2VariantConfiguration.objects.update_or_create(
                variant=variant,
                version=1,
                defaults={
                    **V2Command._copied_configuration(sibling.configuration, _CONFIG_NOT_COPIED),
                    "status": M2VariantConfiguration.Status.ACTIVE,
                    "question_schema": {"questions": []},
                    "pricing_skill_code": "",
                },
            )
            self._write_policies(
                service=service,
                included=(
                    "A visit first, to see what you need and answer your questions.",
                    "A written quote in the app before any work starts.",
                ),
                excluded=(),
                good_to_know=VISIT_GOOD_TO_KNOW,
                process=_project_process_steps(row.category_slug),
            )
            V2Command._sell_in(variant=variant, areas=sibling.areas)
            counts["a5"] += 1

    @staticmethod
    def _backfill_missing_process_steps(*, counts: dict[str, int]) -> None:
        has_process = set(
            ServicePolicy.objects.filter(
                kind=ServicePolicy.Kind.PROCESS, is_active=True
            ).values_list("service_id", flat=True)
        )
        services = (
            Service.objects.filter(
                status=Service.Status.ACTIVE,
                subcategory__is_active=True,
                subcategory__category__is_active=True,
            )
            .exclude(id__in=has_process)
            .select_related("subcategory__category")
            .prefetch_related("variants")
        )
        for service in services:
            archetype = (
                service.variants.filter(is_active=True)
                .values_list("booking_archetype", flat=True)
                .first()
            )
            if archetype == A3:
                steps = _DAY_HIRE_STEPS
            elif archetype == A5:
                steps = _project_process_steps(service.subcategory.category.slug)
            else:
                continue
            for order, (title, text) in enumerate(steps, start=1):
                ServicePolicy.objects.update_or_create(
                    service=service,
                    kind=ServicePolicy.Kind.PROCESS,
                    display_order=order,
                    defaults={"title": title, "text": text, "is_active": True},
                )
            counts["process_backfilled"] += 1

    def _summary(self, *, counts: dict[str, int], apply: bool) -> None:
        self.stdout.write(
            f"V3 tiles: {counts['tiles']} | A1: {counts['a1']} | "
            f"A3: {counts['a3']} | A5: {counts['a5']} | "
            f"photos linked: {counts['photos_linked']} | "
            f"process backfilled: {counts['process_backfilled']}"
        )
        if self._missing_photos:
            folders = Counter(p.rsplit("/", 1)[0] for p in self._missing_photos)
            summary = ", ".join(f"{k}/ ({v})" for k, v in sorted(folders.items()))
            self.stdout.write(self.style.WARNING(f"Missing on media domain: {summary}"))
        if apply:
            self.stdout.write(self.style.SUCCESS("Applied."))
        else:
            self.stdout.write(
                self.style.WARNING("Preview only: nothing was written. Re-run with --apply.")
            )
