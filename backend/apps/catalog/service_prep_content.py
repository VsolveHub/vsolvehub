"""What a customer reads under "The professional brings" and "Please keep ready", per service.

`manage.py apply_service_prep` writes this content: the tools go into each priced option's active
`A1VariantConfiguration.required_equipment`, the keep-ready items become `CUSTOMER_PROVIDES`
service policies. Rules the content follows, and that `validate_content()` enforces:

1. **Tools are a promise and an instruction.** The customer sees them before booking, and the same
   list is copied into the partner's job offer as its requirements. So list only what a real
   partner of that trade brings, judged four ways:
   - *Portable:* it comes with them on a two-wheeler, in a kit bag. A ladder, stool, ironing board
     or lawn mower is the customer's, under "Please keep ready"; `validate_content()` refuses one.
   - *Universal:* every vetted partner of the trade owns it, not only the best equipped. No
     thermal cameras, electronic gas detectors or laptops where a phone does the job.
   - *Consistent:* it matches the service's live "Included" and "Not included" lines. A machine
     appears only where the service itself is the machine (deep cleaning, sofa shampooing, marble
     polishing, mosquito fogging) or the page promises it (a "portable tester").
   - *Honest:* no brand promise ("Salon-grade products", as the pages say "professional-grade"),
     no part or material the customer pays for, nothing a shop does at its bench.
2. **Keep-ready lists only what the customer controls:** access, power, water, space, papers, a
   part they bought, a decision (sizes, ideas). Never something the professional brings.
3. **Short noun phrases, read at a glance.** Each label sits beside its icon in a checklist, two
   columns on a phone and one with large text, and always shows in full. Short labels keep it to
   one or two lines there: at most 22 characters, words of at most 11 letters (a word that long
   still fits a phone column), about 12 characters a line. No full stops. At most five tools and
   four keep-ready items.
4. **One spelling per item.** A label used in more than one place is a constant below.
5. **Nothing is invented to fill a section.** A cook brings no tools, so that section stays
   hidden. Job listings, stays and rentals are not visits and get nothing.

How a service finds its content: an exact slug in `SERVICE_OVERRIDES`, else its trade default in
`SUBCATEGORY_DEFAULTS` keyed by (category slug, subcategory slug), else nothing. An override
replaces the whole entry, tools and keep-ready together.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Final


@dataclass(frozen=True)
class Prep:
    """The two lists one service shows. Either may be empty; the section then stays hidden."""

    tools: tuple[str, ...] = ()
    keep_ready: tuple[str, ...] = ()


#: Categories whose pages are not a professional's visit, so they have no service sheet: job
#: listings, stays and rentals (the same three `seed_process_step_images` leaves out).
EXCLUDED_CATEGORIES: Final[frozenset[str]] = frozenset(
    {"career-jobs", "rental-services", "rooms-pg-hostel-hotels"}
)

MAX_TOOLS: Final = 5
MAX_KEEP_READY: Final = 4
MAX_LABEL_LENGTH: Final = 22
MAX_WORD_LENGTH: Final = 11
#: Roughly how many characters a phone column holds per line, and how many lines a label may use.
TILE_LINE_LENGTH: Final = 12
TILE_MAX_LINES: Final = 2

# --- Keep-ready labels used in more than one place -------------------------------------------

POWER = "Power socket nearby"
LADDER = "Ladder or stool"
IRONING_TABLE = "Table to iron on"
#: A gardener on a two-wheeler cannot bring a mower; they use yours or cut by hand.
MOWER = "Lawn mower, if any"
RUNNING_WATER = "Running water"
WATER_TAP = "Water tap nearby"
CLEAR_AREA = "Clear work area"
CLEAR_WALL = "Clear wall area"
FLOOR_BELOW = "Clear floor below"
FLOOR_CLEARED = "Floor cleared"
MCB = "MCB board access"
MAIN_VALVE = "Main valve access"
NEW_PART = "New part, if bought"
FITTINGS = "Fittings, if bought"
NEW_FITTING = "New fitting, if bought"
NEW_LOCK = "New lock, if bought"
DEVICES = "Devices, if bought"
ALL_PARTS = "All parts & manual"
COUNTER = "Counter cleared"
WIFI = "WiFi name & password"
JOBS = "List of jobs"
ISSUES = "List of issues"
ISSUE_PHOTOS = "Photos of the issue"
WORK_PHOTOS = "Photos of the work"
AREA_PHOTOS = "Photos of the area"
PLAN_PHOTOS = "Floor plan or photos"
POINTS = "List of points"
MATERIALS = "Materials on site"
SITE_CONTACT = "Site contact person"
BUDGET = "Your budget range"
IDEAS = "Design ideas"
SIZES = "Room sizes, if known"
OPENING_SIZES = "Sizes, if known"
WARRANTY = "Warranty card, if any"
ALL_ROOMS = "Access to all rooms"
TOWELS = "Two clean towels"
SEATING = "Well-lit seating"
WASHED_FACE = "Freshly washed face"
BATHROOM = "Bathroom access"
ALLERGIES = "Allergy details"
OUTFIT = "Outfit & jewellery"
REFERENCE_PHOTOS = "Reference photos"
REFERENCE_VIDEOS = "Reference videos"
EVENT = "Event date & venue"
VENUE = "Venue & timings"
VENUE_POWER = "Power supply at venue"
VENUE_PERMISSION = "Venue permission"
SCHEDULE = "Schedule of the day"
EVENT_SCHEDULE = "Event schedule"
NAMES = "Names to mention"
GUESTS = "Guest count"
LOCATION_IDEA = "Location idea"
PRODUCTS = "Products ready"
PROPERTY_CLEANED = "Property cleaned"
SCRIPT = "Script or idea"
STYLE = "Style references"
WORK_LOCATION = "Work location"
SHIFT = "Shift timings"
DUTIES = "List of duties"
DRESS_CODE = "Dress code, if any"
ITEMS = "List of items"
LIFT_PARKING = "Lift & parking info"
NEW_ADDRESS = "New address"
DOCTOR = "Doctor's contacts"
MEDICINES = "Medicine schedule"
LEASH = "Pet's leash"
LEASH_COLLAR = "Pet's leash & collar"
TREATS = "Pet's treats"
ON_LEASH = "Pet on a leash"
VACCINATION_CARD = "Vaccination card"
KIDS_PETS = "Kids & pets away"
FOOD_PACKED = "Food packed away"
BED_LINEN = "Bed linen removed"
DRYING_SPACE = "Drying space"
GARDEN = "Garden access"
TANK = "Tank access"
DRAIN_COVER = "Drain cover access"
ROOF = "Roof access"
DEVICE_CHARGER = "Device & charger"
LOGIN = "Login password"
BACKED_UP = "Data backed up"
PHONE_CHARGER = "Phone & charger"
LOCK_CODE = "Screen lock code"
OWNER_ID = "Owner's ID proof"
SPACE_BELOW_AC = "Clear space below AC"
AC_SOCKET = "AC power socket"
PUMP_AREA = "Pump area access"
CYLINDER = "Gas cylinder access"

# --- Tool kits shared by a trade -------------------------------------------------------------

ELECTRICAL: Final = ("Screwdriver set", "Voltage tester", "Combination pliers")
PLUMBING: Final = ("Pipe wrench", "Adjustable spanner")
CARPENTRY: Final = ("Drill", "Screwdriver set", "Measuring tape", "Hammer", "Spirit level")
HYGIENE: Final = ("Disposable sheets", "Sanitiser")
#: The live beauty pages promise "professional-grade products", not a brand.
SALON_PRODUCTS: Final = "Salon-grade products"
TROWEL: Final = "Hand trowel"
GRASS_SHEARS: Final = "Grass shears"

# --- Trade defaults: (category slug, subcategory slug) -> Prep -------------------------------

SUBCATEGORY_DEFAULTS: Final[dict[tuple[str, str], Prep]] = {
    # AC services
    ("ac-services", "ac-install-shifting"): Prep(
        tools=("Drill", "Spirit level", "Vacuum pump", "Gauge manifold"),
        keep_ready=("AC unit & stand", AC_SOCKET, CLEAR_WALL, LADDER),
    ),
    ("ac-services", "ac-projects"): Prep(keep_ready=(PLAN_PHOTOS, "Area in sq ft", BUDGET)),
    ("ac-services", "ac-repair-gas"): Prep(
        tools=("Gauge manifold", "Multimeter", "Screwdriver set"),
        keep_ready=(SPACE_BELOW_AC, POWER, "AC warranty card", LADDER),
    ),
    ("ac-services", "ac-service-cleaning"): Prep(
        tools=("Jet pump", "Coil cleaner", "Screwdriver set"),
        keep_ready=(SPACE_BELOW_AC, POWER, WATER_TAP, LADDER),
    ),
    # Beautician
    ("beautician", "advanced-skin-care"): Prep(
        tools=("Skin care kit", *HYGIENE),
        keep_ready=(POWER, TOWELS, ALLERGIES),
    ),
    ("beautician", "bleach-detan"): Prep(
        tools=(SALON_PRODUCTS, "Spatula & bowl", *HYGIENE),
        keep_ready=(TOWELS, SEATING),
    ),
    ("beautician", "body-care"): Prep(
        tools=(SALON_PRODUCTS, "Massage oil", *HYGIENE),
        keep_ready=(TOWELS, "Bed or mat space", BATHROOM),
    ),
    ("beautician", "bridal-events"): Prep(keep_ready=(EVENT, OUTFIT, REFERENCE_PHOTOS)),
    ("beautician", "face-care"): Prep(
        tools=("Facial kit", *HYGIENE),
        keep_ready=(POWER, TOWELS),
    ),
    ("beautician", "hair-services"): Prep(
        tools=("Scissors & combs", "Salon cape", "Hair dryer", "Sanitiser"),
        keep_ready=(SEATING, "Washed, dry hair"),
    ),
    ("beautician", "makeup"): Prep(
        tools=("Makeup kit", "Brushes & sponges", "Sanitiser"),
        keep_ready=(WASHED_FACE, OUTFIT, SEATING),
    ),
    ("beautician", "manicure-pedicure"): Prep(
        tools=("Manicure kit", "Nail tools", "Sanitiser"),
        keep_ready=("Warm water", TOWELS, SEATING),
    ),
    ("beautician", "mehendi"): Prep(
        tools=("Mehendi cones", "Design catalogue"),
        keep_ready=("Hands washed & dry", IDEAS, SEATING),
    ),
    ("beautician", "threading"): Prep(
        tools=("Cotton thread", "Tweezers", "Sanitiser"),
        keep_ready=(SEATING, WASHED_FACE),
    ),
    ("beautician", "waxing"): Prep(
        tools=("Wax heater", "Wax & strips", *HYGIENE),
        keep_ready=(POWER, TOWELS),
    ),
    # Construction
    ("construction", "architect"): Prep(
        keep_ready=("Plot size & location", "Land documents", IDEAS),
    ),
    ("construction", "civil-engineer"): Prep(
        keep_ready=("Plot size & location", "Approved plan, if any", BUDGET),
    ),
    ("construction", "construction-labour"): Prep(
        keep_ready=(MATERIALS, SITE_CONTACT, "Drinking water"),
    ),
    ("construction", "demolition"): Prep(keep_ready=(AREA_PHOTOS, "Permission, if needed")),
    ("construction", "false-ceiling-worker"): Prep(keep_ready=(SIZES, IDEAS)),
    ("construction", "glass-aluminium-worker"): Prep(keep_ready=(OPENING_SIZES, AREA_PHOTOS)),
    ("construction", "interior-fit-outs"): Prep(keep_ready=(PLAN_PHOTOS, BUDGET, IDEAS)),
    ("construction", "project-manager"): Prep(
        keep_ready=("Approved plan, if any", BUDGET, "Target timeline"),
    ),
    ("construction", "quantity-surveyor"): Prep(keep_ready=("Drawings & plans", "Material specs")),
    ("construction", "site-supervisor"): Prep(keep_ready=("Drawings & BOQ", SITE_CONTACT)),
    ("construction", "tiling-flooring"): Prep(keep_ready=(SIZES, AREA_PHOTOS)),
    ("construction", "upvc-worker"): Prep(keep_ready=(OPENING_SIZES, AREA_PHOTOS)),
    ("construction", "waterproofing"): Prep(keep_ready=("Photos of leak spots", "Terrace access")),
    # Electrician
    ("electrician", "consultation"): Prep(keep_ready=(ISSUES, ISSUE_PHOTOS)),
    ("electrician", "doorbell-security"): Prep(
        tools=("Screwdriver set", "Voltage tester", "Drill"),
        keep_ready=("Doorbell, if bought", POWER),
    ),
    ("electrician", "fans"): Prep(
        tools=(*ELECTRICAL, "Drill"),
        keep_ready=("New fan, if bought", MCB, FLOOR_BELOW, LADDER),
    ),
    ("electrician", "hire-by-the-day"): Prep(keep_ready=(JOBS, MATERIALS, MCB)),
    ("electrician", "lighting"): Prep(
        tools=(*ELECTRICAL, "Drill"),
        keep_ready=("New light, if bought", MCB, FLOOR_BELOW, LADDER),
    ),
    ("electrician", "mcb-fuse-inverter"): Prep(
        tools=("Screwdriver set", "Voltage tester", "Multimeter", "Combination pliers", "Drill"),
        keep_ready=(MCB, "New unit, if bought", CLEAR_WALL),
    ),
    ("electrician", "motors-pumps"): Prep(
        tools=("Screwdriver set", "Voltage tester", "Multimeter", "Spanner set"),
        keep_ready=(PUMP_AREA, MCB, NEW_PART),
    ),
    ("electrician", "power-problems"): Prep(
        tools=("Multimeter", "Clamp meter", "Voltage tester", "Screwdriver set"),
        keep_ready=(MCB, "Faulty points noted"),
    ),
    ("electrician", "renovation-projects"): Prep(
        keep_ready=(PLAN_PHOTOS, POINTS, "Materials, if bought"),
    ),
    ("electrician", "switch-socket"): Prep(
        tools=(*ELECTRICAL, "Drill"),
        keep_ready=(MCB, NEW_PART, CLEAR_WALL),
    ),
    # Events
    ("events", "album-printing"): Prep(keep_ready=("Selected photos", "Size & style choice")),
    ("events", "dj-sound"): Prep(keep_ready=(VENUE, VENUE_POWER, "Song list, if any")),
    ("events", "entertainment-services"): Prep(keep_ready=(VENUE, GUESTS, "Stage or space")),
    ("events", "event-management"): Prep(keep_ready=(EVENT, GUESTS, BUDGET)),
    ("events", "event-services"): Prep(keep_ready=(GUESTS, "Menu ideas", VENUE)),
    ("events", "event-staff"): Prep(keep_ready=(VENUE, "Staff roles needed", DRESS_CODE)),
    # The cook works on your groceries, gas and vessels (the seed's "Not included").
    ("events", "event-cooks"): Prep(
        keep_ready=(EVENT, "Menu & guest count", "Groceries & masalas", "Gas, stove & vessels")
    ),
    ("events", "lighting-decor"): Prep(keep_ready=(VENUE, "Theme or photos", VENUE_POWER)),
    ("events", "photo-editing"): Prep(keep_ready=("Original photo files", STYLE)),
    ("events", "photography"): Prep(keep_ready=(EVENT, SCHEDULE, "Must-have shots")),
    ("events", "video-editing"): Prep(keep_ready=("Raw video files", STYLE, "Music choice")),
    ("events", "videography"): Prep(keep_ready=(EVENT, SCHEDULE, "Must-have moments")),
    # Home services
    ("home-services", "borewell-services"): Prep(
        keep_ready=("Bore depth, if known", "Motor details", "Vehicle access"),
    ),
    ("home-services", "chimney-exhaust"): Prep(
        tools=("Degreasing chemical", "Screwdriver set", "Scrub brushes", "Plastic sheets"),
        keep_ready=(COUNTER, POWER, RUNNING_WATER, LADDER),
    ),
    ("home-services", "elder-care"): Prep(keep_ready=(MEDICINES, DOCTOR, "Daily routine")),
    ("home-services", "gardening"): Prep(
        tools=("Pruning shears", TROWEL, "Garden gloves", "Waste bags"),
        keep_ready=(GARDEN, WATER_TAP),
    ),
    ("home-services", "hire-by-the-day"): Prep(
        keep_ready=("Paint & materials", "Rooms cleared", "Water & power"),
    ),
    ("home-services", "home-cleaning"): Prep(
        tools=("Vacuum cleaner", "Cleaning chemicals", "Mops & buckets", "Microfibre cloths"),
        keep_ready=(RUNNING_WATER, POWER, "Valuables put away"),
    ),
    ("home-services", "home-inspection"): Prep(
        tools=("Moisture meter", "Voltage tester", "Torch"),
        keep_ready=(ALL_ROOMS, "Property papers"),
    ),
    ("home-services", "home-maintenance"): Prep(
        tools=("Drill", "Screwdriver set", "Voltage tester", "Pipe wrench"),
        keep_ready=(JOBS, "Parts, if bought", LADDER),
    ),
    ("home-services", "home-organization"): Prep(
        tools=("Measuring tape", "Microfibre cloths"),
        keep_ready=("Storage boxes", "Decide what to keep"),
    ),
    ("home-services", "home-shifting"): Prep(keep_ready=(ITEMS, NEW_ADDRESS, LIFT_PARKING)),
    ("home-services", "laundry-services"): Prep(keep_ready=("Clothes sorted",)),
    ("home-services", "maid-services"): Prep(keep_ready=(DUTIES, "Cleaning supplies")),
    ("home-services", "pest-control"): Prep(
        tools=("Sprayer pump", "Gel bait gun", "Safety mask"),
        keep_ready=(FOOD_PACKED, KIDS_PETS, "Shelves emptied"),
    ),
    ("home-services", "renovation-projects"): Prep(
        keep_ready=("Rooms to paint", "Shade ideas", "Photos of walls"),
    ),
    ("home-services", "septic-tank-services"): Prep(
        tools=("Suction tanker", "Suction pipes", "Safety gear"),
        keep_ready=("Tank lid access", "Tanker parking"),
    ),
    ("home-services", "sofa-carpet-cleaning"): Prep(
        tools=("Shampoo machine", "Wet vacuum", "Fabric cleaner", "Soft brushes"),
        keep_ready=(POWER, RUNNING_WATER, DRYING_SPACE),
    ),
    ("home-services", "storage-services"): Prep(
        keep_ready=(ITEMS, "Pickup address", "Storage duration"),
    ),
    ("home-services", "swimming-pool-services"): Prep(
        tools=("Water test kit",),
        keep_ready=("Pool area access", "Pump room access", "Pool cleaning kit"),
    ),
    ("home-services", "water-tank-cleaning"): Prep(
        tools=("Submersible pump", "Jet washer", "Wet vacuum", "Safety gear"),
        keep_ready=(TANK, "Water stored for use"),
    ),
    # Manpower (day hire)
    ("manpower", "cleaning-maintenance-staff"): Prep(
        keep_ready=(WORK_LOCATION, SHIFT, "Cleaning supplies"),
    ),
    ("manpower", "drivers-transport-staff"): Prep(
        keep_ready=("Vehicle & papers", "Route & timings"),
    ),
    ("manpower", "event-catering-staff"): Prep(keep_ready=(VENUE, DUTIES, DRESS_CODE)),
    ("manpower", "industrial-support-staff"): Prep(
        keep_ready=(WORK_LOCATION, SHIFT, "Safety gear on site"),
    ),
    ("manpower", "logistics-handling"): Prep(keep_ready=(WORK_LOCATION, SHIFT, ITEMS)),
    ("manpower", "office-support-staff"): Prep(keep_ready=("Office address", SHIFT, DUTIES)),
    ("manpower", "retail-support-staff"): Prep(keep_ready=("Store address", SHIFT, DRESS_CODE)),
    ("manpower", "security-staff"): Prep(keep_ready=(WORK_LOCATION, SHIFT, "Duties at the post")),
    # Pet services
    ("pet-services", "pet-grooming"): Prep(
        tools=("Grooming kit", "Pet shampoo", "Pet dryer", "Nail clipper"),
        keep_ready=("Bath area & water", LEASH, TREATS),
    ),
    ("pet-services", "pet-photography"): Prep(
        tools=("Camera & lenses", "Lighting kit"),
        keep_ready=("Pet's toys & treats", "Shoot spot decided"),
    ),
    ("pet-services", "pet-sitting"): Prep(
        keep_ready=("Food & feeding plan", "Vet's contact", "Leash & toys"),
    ),
    ("pet-services", "pet-training"): Prep(
        tools=("Training leash", "Clicker", "Training treats"),
        keep_ready=(LEASH_COLLAR, "Favourite treats"),
    ),
    ("pet-services", "pet-walking"): Prep(
        tools=("Poop bags", "Spare leash", "Water bottle"),
        keep_ready=(LEASH_COLLAR, "Walk route & timing"),
    ),
    ("pet-services", "veterinary"): Prep(
        tools=("Stethoscope", "Thermometer", "Vet medical kit"),
        keep_ready=(VACCINATION_CARD, "Medical records", ON_LEASH),
    ),
    # Plumber
    ("plumber", "bathroom-fittings"): Prep(
        tools=(*PLUMBING, "Drill", "Spirit level"),
        keep_ready=(NEW_FITTING, MAIN_VALVE, "Bathroom cleared"),
    ),
    ("plumber", "blockage-drainage"): Prep(
        tools=("Drain auger", "Plunger", "Rubber gloves", "Torch"),
        keep_ready=(DRAIN_COVER, "Clear path to drain"),
    ),
    ("plumber", "consultation"): Prep(keep_ready=(ISSUES, ISSUE_PHOTOS)),
    ("plumber", "hire-by-the-day"): Prep(keep_ready=(JOBS, MATERIALS, MAIN_VALVE)),
    ("plumber", "leaks-pressure"): Prep(
        tools=(*PLUMBING, "Pipe cutter"),
        keep_ready=(MAIN_VALVE, "Leak area cleared"),
    ),
    ("plumber", "renovation-projects"): Prep(keep_ready=(PLAN_PHOTOS, FITTINGS, MAIN_VALVE)),
    ("plumber", "tanks-motors"): Prep(
        tools=(*PLUMBING, "Pipe cutter", "Multimeter"),
        keep_ready=(TANK, MAIN_VALVE, NEW_PART),
    ),
    ("plumber", "taps-showers"): Prep(
        tools=(*PLUMBING, "Screwdriver set", "Drill"),
        keep_ready=(MAIN_VALVE, NEW_FITTING, "Bucket for water"),
    ),
    # Technician
    ("technician", "carpenter"): Prep(tools=CARPENTRY, keep_ready=(CLEAR_AREA, FITTINGS)),
    ("technician", "cctv-technician"): Prep(
        tools=("Drill", "Crimping tool", "Cable tester", "Screwdriver set"),
        keep_ready=("Camera spots decided", POWER, "Router access", LADDER),
    ),
    ("technician", "computer-technician"): Prep(
        tools=("Bootable USB drive",),
        keep_ready=(DEVICE_CHARGER, LOGIN, BACKED_UP),
    ),
    ("technician", "fire-safety-technician"): Prep(
        tools=("Drill", "Screwdriver set", "Measuring tape"),
        keep_ready=(CLEAR_WALL, "Floor plan, if any", LADDER),
    ),
    ("technician", "gas-stove-technician"): Prep(
        tools=("Spanner set", "Screwdriver set"),
        keep_ready=(CYLINDER, COUNTER),
    ),
    ("technician", "home-automation-technician"): Prep(
        tools=("Screwdriver set", "Voltage tester", "Drill"),
        keep_ready=(DEVICES, WIFI, POWER, LADDER),
    ),
    ("technician", "internet-technician"): Prep(
        tools=("Crimping tool", "LAN tester"),
        keep_ready=("Router & ISP details", WIFI, POWER),
    ),
    ("technician", "lift-technician"): Prep(
        keep_ready=("Lift make & model", "Last service report", "Machine room access"),
    ),
    ("technician", "locksmith"): Prep(
        tools=("Drill", "Chisel", "Screwdriver set", "Measuring tape"),
        keep_ready=(NEW_LOCK,),
    ),
    ("technician", "mobile-technician"): Prep(
        tools=("Screwdriver kit", "Opening tools", "Heat gun", "Multimeter"),
        keep_ready=(PHONE_CHARGER, LOCK_CODE, BACKED_UP),
    ),
    ("technician", "renovation-projects"): Prep(keep_ready=(SIZES, IDEAS, BUDGET)),
    ("technician", "ro-technician"): Prep(
        tools=("Spanner set", "Pipe cutter", "TDS meter"),
        keep_ready=("Water inlet access", POWER, "Clear space under sink"),
    ),
    ("technician", "solar-technician"): Prep(
        tools=("Multimeter", "Clamp meter", "Spanner set", "Screwdriver set"),
        keep_ready=(ROOF, "Inverter access"),
    ),
    ("technician", "watch-repair-services"): Prep(
        tools=("Case opener", "Spring bar tool", "Screwdriver set"),
        keep_ready=(WARRANTY,),
    ),
}

# --- Services whose job differs from their trade default: exact slug -> Prep ----------------

_BED_ASSEMBLY = Prep(
    tools=("Screwdriver set", "Allen key set", "Drill", "Hammer"),
    keep_ready=(CLEAR_AREA, ALL_PARTS),
)
_HAIR_STYLING = Prep(
    tools=("Hair dryer", "Round brush", "Flat iron", "Styling products"),
    keep_ready=(POWER, "Washed, dry hair"),
)
_HAIR_COLOUR = Prep(
    tools=("Colour bowl & brush", SALON_PRODUCTS, "Gloves", "Salon cape"),
    keep_ready=(POWER, "Old T-shirt to wear", BATHROOM),
)
_HAIR_TREATMENT = Prep(
    tools=(SALON_PRODUCTS, "Salon cape", "Sanitiser"),
    keep_ready=(POWER, BATHROOM, TOWELS),
)
_HAIR_CHEMICAL = Prep(
    tools=(SALON_PRODUCTS, "Flat iron", "Hair dryer", "Salon cape"),
    keep_ready=(POWER, BATHROOM, ALLERGIES),
)
_PEDICURE = Prep(
    tools=("Pedicure kit", "Foot spa tub", "Sanitiser"),
    keep_ready=("Warm water", TOWELS, SEATING),
)
_DEEP_CLEANING = Prep(
    tools=("Scrubbing machine", "Vacuum cleaner", "Cleaning chemicals", "Mops & buckets"),
    keep_ready=(RUNNING_WATER, POWER, "Valuables put away", LADDER),
)
_FLOOR_CLEANING = Prep(
    tools=("Scrubbing machine", "Cleaning chemicals", "Wet vacuum"),
    keep_ready=(RUNNING_WATER, POWER, FLOOR_CLEARED),
)
_OUTDOOR_CLEANING = Prep(
    tools=("Scrubbing machine", "Cleaning chemicals", "Mops & buckets", "Scrub brushes"),
    keep_ready=(RUNNING_WATER, "Plants moved aside"),
)
_GLASS_CLEANING = Prep(
    tools=("Glass squeegee", "Glass cleaner", "Microfibre cloths"),
    keep_ready=(RUNNING_WATER, "Window area cleared", LADDER),
)
_HARDWARE_REPAIR = Prep(
    tools=("Screwdriver set", "Anti-static strap", "Pry tools", "Multimeter"),
    keep_ready=(DEVICE_CHARGER, LOGIN, BACKED_UP),
)
_PARTS_UPGRADE = Prep(
    tools=("Screwdriver set", "Anti-static strap", "Pry tools"),
    keep_ready=(DEVICE_CHARGER, NEW_PART, BACKED_UP),
)
_SMART_LOCK = Prep(
    tools=("Drill", "Chisel", "Screwdriver set", "Measuring tape"),
    keep_ready=(NEW_LOCK, WIFI),
)
_PERSONAL_SHOOT = Prep(keep_ready=(LOCATION_IDEA, "Outfits ready", REFERENCE_PHOTOS))
_STORY_VIDEO = Prep(keep_ready=(SCRIPT, LOCATION_IDEA, REFERENCE_VIDEOS))
_PROPERTY_SHOOT = Prep(keep_ready=(PROPERTY_CLEANED, ALL_ROOMS))
_PRINTS = Prep(keep_ready=("High-res photos", "Frame size choice"))
_PROJECT_ESTIMATE = Prep(keep_ready=("Plot size & location", "Approved plan, if any", BUDGET))
_LIGHT_SHOW = Prep(keep_ready=(VENUE, VENUE_POWER))
_EFFECTS_SHOW = Prep(keep_ready=(VENUE, VENUE_POWER, VENUE_PERMISSION))
_HOST = Prep(keep_ready=(EVENT_SCHEDULE, NAMES))
_PET_QUICK_CARE = (LEASH, TREATS)
_SMART_WATCH = Prep(keep_ready=("Watch & charger", WARRANTY))
_WATCH_SERVICE = Prep(keep_ready=(WARRANTY,))
_CHILD_CARE = Prep(keep_ready=("Child's routine", "Emergency contacts", "Food & diapers"))
_WELDING = Prep(keep_ready=(MATERIALS, "Power supply on site", SITE_CONTACT))
_FRONT_DESK = Prep(keep_ready=("Office address", SHIFT, DRESS_CODE))

SERVICE_OVERRIDES: Final[dict[str, Prep]] = {
    # AC services
    "ac-window-installation": Prep(
        tools=("Drill", "Spirit level", "Screwdriver set", "Measuring tape"),
        keep_ready=(AC_SOCKET, "Window area cleared"),
    ),
    "ac-uninstallation": Prep(
        tools=("Gauge manifold", "Spanner set", "Screwdriver set"),
        keep_ready=(SPACE_BELOW_AC, "Outdoor unit access", LADDER),
    ),
    "ac-water-leakage-fix": Prep(
        tools=("Jet pump", "Screwdriver set", "Spirit level"),
        keep_ready=(SPACE_BELOW_AC, POWER, WATER_TAP, LADDER),
    ),
    # Beautician
    "beauty-hydra-facial": Prep(
        tools=("Hydra facial machine", *HYGIENE),
        keep_ready=(POWER, TOWELS, ALLERGIES),
    ),
    "beauty-chemical-peel": Prep(tools=("Peel kit", *HYGIENE), keep_ready=(TOWELS, ALLERGIES)),
    "beauty-body-massage": Prep(
        tools=("Massage oil", *HYGIENE),
        keep_ready=(TOWELS, "Bed or mat space"),
    ),
    "beauty-hair-styling": _HAIR_STYLING,
    "beauty-blow-dry": _HAIR_STYLING,
    "beauty-global-hair-color": _HAIR_COLOUR,
    "beauty-root-touch-up": _HAIR_COLOUR,
    "beauty-highlights": _HAIR_COLOUR,
    "beauty-balayage": _HAIR_COLOUR,
    "beauty-ombre": _HAIR_COLOUR,
    "beauty-hair-spa": _HAIR_TREATMENT,
    "beauty-dandruff-treatment": _HAIR_TREATMENT,
    "beauty-hair-fall-treatment": _HAIR_TREATMENT,
    "beauty-scalp-treatment": _HAIR_TREATMENT,
    "beauty-hair-smoothening": _HAIR_CHEMICAL,
    "beauty-hair-straightening": _HAIR_CHEMICAL,
    "beauty-keratin-treatment": _HAIR_CHEMICAL,
    "beauty-hair-botox-treatment": _HAIR_CHEMICAL,
    "beauty-hair-rebonding": _HAIR_CHEMICAL,
    "beauty-hair-extension": Prep(
        tools=("Hair extensions", "Flat iron", "Salon cape"),
        keep_ready=(POWER, SEATING),
    ),
    "beauty-airbrush-makeup": Prep(
        tools=("Airbrush machine", "Makeup kit", "Sanitiser"),
        keep_ready=(WASHED_FACE, OUTFIT, POWER),
    ),
    "beauty-basic-pedicure": _PEDICURE,
    "beauty-spa-pedicure": _PEDICURE,
    "beauty-foot-spa": _PEDICURE,
    "beauty-gel-nail-polish": Prep(
        tools=("UV nail lamp", "Gel polish kit", "Sanitiser"),
        keep_ready=(POWER, SEATING),
    ),
    "beauty-nail-art": Prep(
        tools=("Nail art kit", "Nail tools", "Sanitiser"),
        keep_ready=(SEATING, IDEAS),
    ),
    "beauty-leg-mehendi": Prep(
        tools=("Mehendi cones", "Design catalogue"),
        keep_ready=("Feet washed & dry", IDEAS, SEATING),
    ),
    # Construction
    "civil-site-inspection": Prep(
        tools=("Laser meter", "Crack gauge", "Moisture meter"),
        keep_ready=("Building plan, if any", "Access to all areas"),
    ),
    "construction-estimation-costing": _PROJECT_ESTIMATE,
    "construction-project-planning": _PROJECT_ESTIMATE,
    "building-plan-approval": Prep(
        keep_ready=("Land documents", "Tax receipts", "Plot size & location"),
    ),
    "structural-drawing": Prep(keep_ready=("Architect's plan", "Soil test, if done")),
    "welding-worker": _WELDING,
    "fabrication-worker": _WELDING,
    "construction-billing-support": Prep(keep_ready=("Contractor bills", "Work orders")),
    "tiling-flooring-work": Prep(keep_ready=(SIZES, "Tile choice, if made", AREA_PHOTOS)),
    # Electrician
    "electrician-fan-repair": Prep(
        tools=("Screwdriver set", "Voltage tester", "Multimeter"),
        keep_ready=(MCB, FLOOR_BELOW, LADDER),
    ),
    "electrician-fuse-replacement": Prep(
        tools=("Screwdriver set", "Voltage tester", "Multimeter", "Combination pliers"),
        keep_ready=(MCB, NEW_PART),
    ),
    "electrician-db-board-repair": Prep(
        tools=("Screwdriver set", "Voltage tester", "Multimeter", "Combination pliers"),
        keep_ready=(MCB, NEW_PART),
    ),
    "electrician-load-distribution-setup": Prep(
        tools=("Screwdriver set", "Voltage tester", "Multimeter", "Clamp meter"),
        keep_ready=(MCB, "List of appliances"),
    ),
    "electrician-inverter-installation": Prep(
        tools=("Screwdriver set", "Voltage tester", "Multimeter", "Drill"),
        keep_ready=("Inverter & battery", MCB, CLEAR_WALL),
    ),
    "electrician-ups-setup": Prep(
        tools=("Screwdriver set", "Voltage tester", "Multimeter"),
        keep_ready=("UPS & battery", MCB),
    ),
    "electrician-generator-connection": Prep(
        tools=("Screwdriver set", "Voltage tester", "Multimeter", "Spanner set"),
        keep_ready=("Generator access", MCB),
    ),
    "electrician-general-works": Prep(
        tools=(*ELECTRICAL, "Drill"),
        keep_ready=(JOBS, MCB, "Parts, if bought", LADDER),
    ),
    # Events
    "pre-wedding-shoot": _PERSONAL_SHOOT,
    "baby-shoot": _PERSONAL_SHOOT,
    "kids-photography": _PERSONAL_SHOOT,
    "maternity-shoot": _PERSONAL_SHOOT,
    "family-shoot": _PERSONAL_SHOOT,
    "portfolio-shoot": _PERSONAL_SHOOT,
    "product-photography": Prep(keep_ready=(PRODUCTS, REFERENCE_PHOTOS)),
    "food-photography": Prep(keep_ready=("Dishes ready", REFERENCE_PHOTOS)),
    "real-estate-photography": _PROPERTY_SHOOT,
    "pre-wedding-video": _STORY_VIDEO,
    "corporate-video-shoot": _STORY_VIDEO,
    "youtube-video-shoot": _STORY_VIDEO,
    "instagram-reels-shoot": _STORY_VIDEO,
    "short-film-shoot": _STORY_VIDEO,
    "documentary-video": _STORY_VIDEO,
    "promotional-video": _STORY_VIDEO,
    "cinematic-video-shoot": _STORY_VIDEO,
    "drone-videography": Prep(keep_ready=(EVENT, SCHEDULE, "Drone permission")),
    "real-estate-video": _PROPERTY_SHOOT,
    "product-video-shoot": Prep(keep_ready=(PRODUCTS, REFERENCE_VIDEOS)),
    "ai-photo-restoration": Prep(keep_ready=("Old photo scans",)),
    "subtitle-editing": Prep(keep_ready=("Raw video files", "Script, if any")),
    "photo-printing": Prep(keep_ready=("High-res photos", "Print sizes")),
    "frame-printing": _PRINTS,
    "canvas-printing": _PRINTS,
    "photo-book-design": Prep(keep_ready=("Selected photos", "Text or captions")),
    "lighting-setup": _LIGHT_SHOW,
    "dj-lights-setup": _LIGHT_SHOW,
    "led-wall-setup": _LIGHT_SHOW,
    "smoke-machine-setup": _EFFECTS_SHOW,
    "laser-show-setup": _EFFECTS_SHOW,
    "anchor-mc": _HOST,
    "anchor-host": _HOST,
    "kids-entertainment": Prep(keep_ready=(VENUE, "Number of kids", "Play space")),
    "fireworks-show": Prep(keep_ready=(VENUE_PERMISSION, "Open safe space", VENUE)),
    "game-organizer": Prep(keep_ready=(VENUE, GUESTS, "Play space")),
    "destination-wedding-planning": Prep(keep_ready=("Preferred places", GUESTS, BUDGET)),
    "event-coordination": Prep(keep_ready=(EVENT_SCHEDULE, "Vendor contacts")),
    "celebrity-management": Prep(keep_ready=(EVENT, BUDGET, "Event brief")),
    # Home services
    "borewell-motor-installation": Prep(
        keep_ready=("New motor, if bought", "Bore depth, if known", "Vehicle access"),
    ),
    "bedridden-patient-care": Prep(keep_ready=(MEDICINES, DOCTOR, "Medical supplies")),
    "babysitter": _CHILD_CARE,
    "nanny-service": _CHILD_CARE,
    "newborn-care": Prep(keep_ready=("Baby supplies", "Feeding routine", DOCTOR)),
    "garden-lawn-mowing": Prep(
        tools=(GRASS_SHEARS, "Garden gloves", "Waste bags"),
        keep_ready=(GARDEN, MOWER),
    ),
    "garden-plant-maintenance": Prep(
        tools=("Pruning shears", TROWEL, "Garden gloves"),
        keep_ready=(GARDEN, WATER_TAP),
    ),
    "garden-tree-trimming": Prep(
        tools=("Pruning saw", "Safety gloves"),
        keep_ready=(GARDEN, "Area below cleared", LADDER),
    ),
    "garden-landscape-maintenance": Prep(
        tools=("Pruning shears", GRASS_SHEARS, TROWEL, "Garden gloves"),
        keep_ready=(GARDEN, WATER_TAP, MOWER),
    ),
    "home-deep-cleaning": _DEEP_CLEANING,
    "home-move-in-cleaning": _DEEP_CLEANING,
    "home-move-out-cleaning": _DEEP_CLEANING,
    "home-villa-cleaning": _DEEP_CLEANING,
    "home-apartment-cleaning": _DEEP_CLEANING,
    "home-office-cleaning": _DEEP_CLEANING,
    "home-kitchen-deep-cleaning": Prep(
        tools=("Scrubbing machine", "Cleaning chemicals", "Scrub brushes", "Mops & buckets"),
        keep_ready=(RUNNING_WATER, POWER, "Cabinets emptied"),
    ),
    "home-bathroom-deep-cleaning": Prep(
        tools=("Scrubbing machine", "Cleaning chemicals", "Scrub brushes", "Mops & buckets"),
        keep_ready=(RUNNING_WATER, "Toiletries put away"),
    ),
    "home-balcony-cleaning": _OUTDOOR_CLEANING,
    "home-terrace-cleaning": _OUTDOOR_CLEANING,
    "home-window-cleaning": _GLASS_CLEANING,
    "home-glass-cleaning": _GLASS_CLEANING,
    "home-fan-cleaning": Prep(
        tools=("Microfibre cloths", "Cleaning chemicals"),
        keep_ready=(FLOOR_BELOW, LADDER),
    ),
    "home-wall-cleaning": Prep(
        tools=("Microfibre cloths", "Wall cleaner", "Sponges"),
        keep_ready=(RUNNING_WATER, "Frames taken down", LADDER),
    ),
    "home-floor-scrubbing": _FLOOR_CLEANING,
    "home-tile-cleaning": _FLOOR_CLEANING,
    "home-marble-polishing": Prep(
        tools=("Polishing machine", "Diamond pads", "Wet vacuum"),
        keep_ready=(RUNNING_WATER, POWER, FLOOR_CLEARED),
    ),
    "inspection-rental": Prep(
        tools=("Moisture meter", "Voltage tester", "Torch"),
        keep_ready=(ALL_ROOMS, "Rental agreement"),
    ),
    "home-maintenance-amc": Prep(keep_ready=("List of appliances", "Home size (BHK)")),
    "packing-service": Prep(keep_ready=(ITEMS, "Fragile items marked")),
    "unpacking-service": Prep(keep_ready=("Boxes labelled", "Where things go")),
    "loading-unloading": Prep(keep_ready=("Vehicle details", LIFT_PARKING)),
    "furniture-shifting": Prep(keep_ready=("List of furniture", NEW_ADDRESS, LIFT_PARKING)),
    "office-shifting": Prep(keep_ready=("Inventory list", "New office address", LIFT_PARKING)),
    "laundry-ironing": Prep(
        tools=("Steam iron",),
        keep_ready=("Clothes to iron", POWER, IRONING_TABLE),
    ),
    "laundry-steam-iron": Prep(
        tools=("Steam iron",),
        keep_ready=("Clothes to iron", POWER, IRONING_TABLE),
    ),
    "laundry-dry-cleaning": Prep(keep_ready=("Clothes sorted", "Stains pointed out")),
    "laundry-shoe-cleaning": Prep(
        tools=("Shoe cleaning kit", "Soft brushes"),
        keep_ready=("Shoes to clean",),
    ),
    "laundry-bag-cleaning": Prep(
        tools=("Leather cleaner", "Soft brushes"),
        keep_ready=("Bags emptied",),
    ),
    "part-time-maid": Prep(keep_ready=("Broom, mop & bucket", "Cleaning liquids")),
    "home-cook": Prep(keep_ready=("Groceries & veggies", "Gas & utensils", "Menu for the day")),
    "live-in-maid": Prep(keep_ready=(DUTIES, "Cleaning supplies", "Stay arrangement")),
    "pest-termite-control": Prep(
        tools=("Drill", "Sprayer pump", "Safety mask"),
        keep_ready=(KIDS_PETS, "Wall edges cleared"),
    ),
    "pest-bed-bug-control": Prep(
        tools=("Sprayer pump", "Safety mask", "Torch"),
        keep_ready=(BED_LINEN, KIDS_PETS),
    ),
    "pest-mosquito-control": Prep(
        tools=("Fogging machine", "Sprayer pump", "Safety mask"),
        keep_ready=(KIDS_PETS, "Windows closed"),
    ),
    "pest-rat-control": Prep(
        tools=("Rat traps", "Bait stations", "Safety gloves"),
        keep_ready=(FOOD_PACKED, KIDS_PETS),
    ),
    "septic-drain-cleaning": Prep(
        tools=("Drain rods", "Safety gear"),
        keep_ready=(DRAIN_COVER, WATER_TAP),
    ),
    "septic-sewer-line-cleaning": Prep(
        tools=("Drain rods", "Safety gear"),
        keep_ready=(DRAIN_COVER, WATER_TAP),
    ),
    "curtain-cleaning": Prep(
        tools=("Steam cleaner", "Wet vacuum"),
        keep_ready=(POWER, RUNNING_WATER, LADDER),
    ),
    "mattress-cleaning": Prep(
        tools=("Wet vacuum", "Fabric cleaner", "Steam cleaner"),
        keep_ready=(POWER, BED_LINEN, DRYING_SPACE),
    ),
    "pool-water-treatment": Prep(
        tools=("Water test kit",),
        keep_ready=("Pool area access", "Pump room access", "Pool cleaning kit"),
    ),
    "tank-overhead-cleaning": Prep(
        tools=("Submersible pump", "Jet washer", "Wet vacuum", "Safety gear"),
        keep_ready=(TANK, "Water stored for use", LADDER),
    ),
    # Manpower
    "maintenance-workers": Prep(keep_ready=(WORK_LOCATION, JOBS, MATERIALS)),
    "pest-control-helpers": Prep(keep_ready=(WORK_LOCATION, SHIFT)),
    "data-entry-operators": Prep(keep_ready=("Office address", "Computer & login", DUTIES)),
    "receptionists": _FRONT_DESK,
    "front-office-staff": _FRONT_DESK,
    "event-security-staff": Prep(keep_ready=(VENUE, GUESTS, "Entry rules")),
    "bouncers": Prep(keep_ready=(VENUE, "Entry rules")),
    # Pet services
    "pet-hair-trimming": Prep(tools=("Grooming kit", "Pet clippers"), keep_ready=_PET_QUICK_CARE),
    "pet-nail-clipping": Prep(tools=("Nail clipper", "Nail file"), keep_ready=_PET_QUICK_CARE),
    "pet-ear-cleaning": Prep(tools=("Ear cleaner", "Cotton pads"), keep_ready=_PET_QUICK_CARE),
    "pet-teeth-cleaning": Prep(
        tools=("Pet toothbrush", "Pet toothpaste"),
        keep_ready=_PET_QUICK_CARE,
    ),
    "vet-vaccination": Prep(
        tools=("Stethoscope", "Thermometer", "Vaccine cool box"),
        keep_ready=(VACCINATION_CARD, ON_LEASH),
    ),
    "vet-emergency-visit": Prep(
        tools=("Stethoscope", "Thermometer", "Vet medical kit"),
        keep_ready=("Medical records", ON_LEASH),
    ),
    "vet-deworming": Prep(
        tools=("Stethoscope", "Thermometer", "Vet medical kit"),
        keep_ready=(VACCINATION_CARD, ON_LEASH),
    ),
    # Plumber
    "wc-flush-repair": Prep(
        tools=(*PLUMBING, "Screwdriver set"),
        keep_ready=(MAIN_VALVE, NEW_PART),
    ),
    "plumber-general-check": Prep(
        tools=(*PLUMBING, "Pipe cutter"),
        keep_ready=(MAIN_VALVE, ISSUES),
    ),
    "plumber-tank-overflow-fix": Prep(
        tools=(*PLUMBING, "Pipe cutter"),
        keep_ready=(TANK, MAIN_VALVE),
    ),
    "plumber-bore-connection": Prep(
        tools=(*PLUMBING, "Pipe cutter", "Multimeter"),
        keep_ready=("Borewell access", MAIN_VALVE),
    ),
    "plumber-geyser-pipe-connection": Prep(
        tools=(*PLUMBING, "Pipe cutter", "Drill"),
        keep_ready=("Geyser, if bought", MAIN_VALVE, POWER, LADDER),
    ),
    "plumber-motor-installation": Prep(
        tools=(*PLUMBING, "Pipe cutter", "Multimeter"),
        keep_ready=("New motor, if bought", PUMP_AREA, MCB),
    ),
    "plumber-motor-repair": Prep(
        tools=(*PLUMBING, "Multimeter", "Screwdriver set"),
        keep_ready=(PUMP_AREA, MCB),
    ),
    "tap-repair": Prep(
        tools=(*PLUMBING, "Screwdriver set"),
        keep_ready=(MAIN_VALVE, "Bucket for water"),
    ),
    "plumber-shower-repair": Prep(
        tools=(*PLUMBING, "Screwdriver set"),
        keep_ready=(MAIN_VALVE, "Bucket for water"),
    ),
    # Technician
    "carpenter-bed-assembly": _BED_ASSEMBLY,
    "carpenter-table-assembly": _BED_ASSEMBLY,
    "carpenter-chair-assembly": _BED_ASSEMBLY,
    "carpenter-tv-unit-installation": Prep(tools=CARPENTRY, keep_ready=(CLEAR_WALL, ALL_PARTS)),
    "carpenter-modular-kitchen-installation": Prep(
        tools=CARPENTRY,
        keep_ready=(CLEAR_AREA, ALL_PARTS),
    ),
    "carpenter-cabinet-installation": Prep(
        tools=CARPENTRY, keep_ready=(CLEAR_WALL, ALL_PARTS, LADDER)
    ),
    "carpenter-shelf-installation": Prep(tools=CARPENTRY, keep_ready=(CLEAR_WALL, FITTINGS)),
    "carpenter-curtain-rod-installation": Prep(
        tools=CARPENTRY,
        keep_ready=(CLEAR_WALL, FITTINGS, LADDER),
    ),
    "carpenter-door-installation": Prep(
        tools=CARPENTRY,
        keep_ready=("Door & frame ready", CLEAR_AREA),
    ),
    "carpenter-lock-fitting": Prep(
        tools=("Drill", "Chisel", "Screwdriver set", "Measuring tape"),
        keep_ready=(NEW_LOCK,),
    ),
    "carpenter-glass-fixing": Prep(
        tools=("Glass cutter", "Measuring tape", "Silicone gun", "Screwdriver set"),
        keep_ready=("Glass, if bought", CLEAR_AREA),
    ),
    "wood-polishing": Prep(keep_ready=(WORK_PHOTOS, CLEAR_AREA)),
    "laminate-fixing": Prep(keep_ready=(WORK_PHOTOS, CLEAR_AREA)),
    "cctv-dvr-installation": Prep(
        tools=("Crimping tool", "Cable tester", "Screwdriver set"),
        keep_ready=(DEVICES, POWER, "Router access"),
    ),
    "cctv-nvr-installation": Prep(
        tools=("Crimping tool", "Cable tester", "Screwdriver set"),
        keep_ready=(DEVICES, POWER, "Router access"),
    ),
    "cctv-mobile-viewing-setup": Prep(
        keep_ready=(WIFI, "DVR/NVR access", "Your smartphone"),
    ),
    "cctv-camera-repair": Prep(
        tools=("Multimeter", "Cable tester", "Screwdriver set"),
        keep_ready=("DVR/NVR access", POWER, LADDER),
    ),
    "cctv-biometric-installation": Prep(
        tools=("Drill", "Screwdriver set", "Crimping tool", "Voltage tester"),
        keep_ready=(DEVICES, POWER, CLEAR_WALL),
    ),
    "cctv-video-door-phone-installation": Prep(
        tools=("Drill", "Screwdriver set", "Crimping tool", "Voltage tester"),
        keep_ready=(DEVICES, POWER, CLEAR_WALL),
    ),
    "full-cctv-setup": Prep(keep_ready=(PLAN_PHOTOS, "Number of cameras")),
    "cctv-wiring": Prep(keep_ready=(PLAN_PHOTOS, "Number of cameras")),
    "computer-ram-upgrade": _PARTS_UPGRADE,
    "computer-ssd-installation": _PARTS_UPGRADE,
    "computer-screen-replacement": _HARDWARE_REPAIR,
    "computer-keyboard-replacement": _HARDWARE_REPAIR,
    "computer-motherboard-repair": _HARDWARE_REPAIR,
    "computer-printer-setup": Prep(
        keep_ready=("Printer & cables", WIFI, POWER),
    ),
    "computer-data-recovery": Prep(
        tools=("Recovery software", "USB adapters"),
        keep_ready=(DEVICE_CHARGER, "Spare hard drive"),
    ),
    "fire-extinguisher-installation": Prep(
        tools=("Drill", "Screwdriver set", "Measuring tape"),
        keep_ready=("Units, if bought", CLEAR_WALL),
    ),
    "fire-extinguisher-refilling": Prep(
        keep_ready=("Cylinders to refill",),
    ),
    "fire-safety-inspection": Prep(
        tools=("Torch", "Measuring tape"),
        keep_ready=("Access to all floors", "Last service records"),
    ),
    "gas-leakage-fix": Prep(
        tools=("Spanner set", "Screwdriver set"),
        keep_ready=("Windows kept open", CYLINDER),
    ),
    "gas-pipeline-installation": Prep(
        tools=("Pipe cutter", "Drill", "Spanner set"),
        keep_ready=("Pipe route decided", CYLINDER),
    ),
    "gas-regulator-installation": Prep(
        tools=("Spanner set",),
        keep_ready=("Regulator, if bought", CYLINDER),
    ),
    "gas-burner-cleaning": Prep(
        tools=("Burner brushes", "Degreaser", "Spanner set"),
        keep_ready=("Stove cooled down", COUNTER),
    ),
    "gas-burner-replacement": Prep(
        tools=("Spanner set", "Screwdriver set"),
        keep_ready=("New burner, if bought", CYLINDER),
    ),
    "gas-auto-ignition-repair": Prep(
        tools=("Multimeter", "Screwdriver set", "Spanner set"),
        keep_ready=(CYLINDER, COUNTER),
    ),
    "automation-smart-switch-installation": Prep(
        tools=("Screwdriver set", "Voltage tester", "Combination pliers"),
        keep_ready=(DEVICES, WIFI, MCB),
    ),
    "automation-home-theatre-installation": Prep(
        tools=("Drill", "Screwdriver set", "Spirit level", "Cable tester"),
        keep_ready=(DEVICES, POWER, CLEAR_WALL),
    ),
    "automation-speaker-setup": Prep(
        tools=("Drill", "Screwdriver set", "Spirit level", "Cable tester"),
        keep_ready=(DEVICES, POWER, CLEAR_WALL),
    ),
    "automation-alexa-integration": Prep(keep_ready=(WIFI, "Devices & app login")),
    "automation-smart-curtain-setup": Prep(
        tools=("Screwdriver set", "Voltage tester", "Drill"),
        keep_ready=("Motor, if bought", WIFI, POWER, LADDER),
    ),
    "smart-home-setup": Prep(keep_ready=(PLAN_PHOTOS, WIFI, DEVICES)),
    "internet-access-point-installation": Prep(
        tools=("Drill", "Crimping tool", "LAN tester"),
        keep_ready=("Router & ISP details", WIFI, POWER, LADDER),
    ),
    "internet-range-extender-setup": Prep(
        tools=("Crimping tool", "LAN tester"),
        keep_ready=(WIFI, POWER),
    ),
    "lan-cable-wiring": Prep(keep_ready=(PLAN_PHOTOS, POINTS)),
    "elevator-installation": Prep(keep_ready=("Building plan", "Shaft size, if known")),
    "locksmith-lock-repair": Prep(
        tools=("Screwdriver set", "Lock pick set", "Lubricant spray"),
        keep_ready=("All keys you have",),
    ),
    "locksmith-key-duplication": Prep(
        keep_ready=("Original key",),
    ),
    "locksmith-door-unlock": Prep(
        tools=("Lock pick set", "Drill", "Screwdriver set"),
        keep_ready=(OWNER_ID, "Address proof"),
    ),
    "locksmith-car-lock-opening": Prep(
        tools=("Air wedge", "Long reach tool", "Lock pick set"),
        keep_ready=("Car papers (RC)", OWNER_ID),
    ),
    "locksmith-smart-lock-installation": _SMART_LOCK,
    "mobile-software-flashing": Prep(
        tools=("Laptop", "USB cable"),
        keep_ready=(PHONE_CHARGER, "Account password", BACKED_UP),
    ),
    "mobile-water-damage-repair": Prep(
        tools=("Screwdriver kit", "Opening tools", "Multimeter"),
        keep_ready=("Phone switched off", LOCK_CODE),
    ),
    "ro-installation": Prep(
        tools=("Drill", "Spanner set", "Pipe cutter", "TDS meter"),
        keep_ready=("New RO, if bought", "Water inlet access", POWER),
    ),
    "ro-filter-replacement": Prep(
        tools=("Spanner set", "TDS meter"),
        keep_ready=("Filter kit, if bought", "Clear space under sink"),
    ),
    "solar-panel-installation": Prep(keep_ready=("Roof photos", "Last 3 power bills", ROOF)),
    "solar-cleaning": Prep(
        tools=("Soft solar brush", "Squeegee"),
        keep_ready=(ROOF, "Water tap on roof"),
    ),
    "watch-strap-replacement": Prep(
        tools=("Spring bar tool", "Screwdriver set"),
        keep_ready=("New strap, if bought",),
    ),
    "watch-polishing": Prep(tools=("Polishing kit", "Microfibre cloths"), keep_ready=(WARRANTY,)),
    "watch-cleaning": Prep(
        tools=("Soft brushes", "Microfibre cloths", "Case opener"),
        keep_ready=(WARRANTY,),
    ),
    "watch-waterproof-testing": Prep(
        tools=("Pressure tester", "Case opener"),
        keep_ready=(WARRANTY,),
    ),
    "watch-dial-repair": _WATCH_SERVICE,
    "complete-watch-servicing": _WATCH_SERVICE,
    "smart-watch-repair": _SMART_WATCH,
    "smart-watch-display-replacement": _SMART_WATCH,
    "smart-watch-battery-replacement": _SMART_WATCH,
}


def prep_for(*, category: str, subcategory: str, slug: str) -> Prep | None:
    """The content one service shows, or None: an excluded category, or a trade with no entry."""
    if category in EXCLUDED_CATEGORIES:
        return None
    return SERVICE_OVERRIDES.get(slug) or SUBCATEGORY_DEFAULTS.get((category, subcategory))


def tile_lines(label: str, width: int = TILE_LINE_LENGTH) -> list[str]:
    """How a label wraps on its tile, word by word, at about `width` characters a line."""
    lines: list[str] = []
    for word in label.split():
        if lines and len(lines[-1]) + 1 + len(word) <= width:
            lines[-1] = f"{lines[-1]} {word}"
        else:
            lines.append(word)
    return lines


_LABEL_PATTERN: Final = re.compile(r"^[A-Z0-9][^.]*$")

#: Too big for a professional who comes on a two-wheeler. Never a tool; the customer keeps it ready.
_TOO_BIG_TO_CARRY: Final = re.compile(
    r"\b(ladders?|stools?|ironing boards?|lawn mowers?)\b", re.IGNORECASE
)


def label_problems(label: str) -> list[str]:
    """Why one label would not sit well on a tile; empty when it is fine."""
    problems: list[str] = []
    if label != label.strip() or "  " in label:
        problems.append("stray spaces")
    if not _LABEL_PATTERN.match(label):
        problems.append("must start with a capital or digit and have no full stop")
    if len(label) > MAX_LABEL_LENGTH:
        problems.append(f"longer than {MAX_LABEL_LENGTH} characters")
    if any(len(word) > MAX_WORD_LENGTH for word in label.split()):
        problems.append(f"a word longer than {MAX_WORD_LENGTH} characters")
    if len(tile_lines(label)) > TILE_MAX_LINES:
        problems.append(f"wraps to more than {TILE_MAX_LINES} lines")
    return problems


def _prep_problems(where: str, prep: Prep) -> list[str]:
    problems: list[str] = []
    # ("Steam iron") without its comma is a string, which would read as one tool per letter.
    for kind, items in (("tools", prep.tools), ("keep_ready", prep.keep_ready)):
        if not isinstance(items, tuple) or not all(isinstance(item, str) for item in items):
            return [f'{where}: {kind} must be a tuple of labels, like ("Drill",)']
    if not prep.tools and not prep.keep_ready:
        problems.append(f"{where}: empty entry")
    if len(prep.tools) > MAX_TOOLS:
        problems.append(f"{where}: more than {MAX_TOOLS} tools")
    if len(prep.keep_ready) > MAX_KEEP_READY:
        problems.append(f"{where}: more than {MAX_KEEP_READY} keep-ready items")
    for kind, items in (("tools", prep.tools), ("keep_ready", prep.keep_ready)):
        folded = [item.casefold() for item in items]
        if len(set(folded)) != len(folded):
            problems.append(f"{where}: repeated item in {kind}")
        problems.extend(
            f"{where}: {kind} {item!r} {problem}"
            for item in items
            for problem in label_problems(item)
        )
    problems.extend(
        f"{where}: tools {item!r} is too big to carry; it belongs in keep_ready"
        for item in prep.tools
        if _TOO_BIG_TO_CARRY.search(item)
    )
    shared = {item.casefold() for item in prep.tools} & {
        item.casefold() for item in prep.keep_ready
    }
    if shared:
        problems.append(f"{where}: in both lists: {sorted(shared)}")
    return problems


def validate_content() -> list[str]:
    """Every rule in the module docstring that code can check. Empty means the content is fine."""
    problems: list[str] = []
    for (category, subcategory), prep in SUBCATEGORY_DEFAULTS.items():
        if category in EXCLUDED_CATEGORIES:
            problems.append(f"{category}/{subcategory}: category is excluded")
        problems.extend(_prep_problems(f"{category}/{subcategory}", prep))
    for slug, prep in SERVICE_OVERRIDES.items():
        problems.extend(_prep_problems(slug, prep))
    return problems
