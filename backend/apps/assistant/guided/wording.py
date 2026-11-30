"""Every sentence the guided chat says, in one place.

Written for a customer on a phone: short, warm, plain words, one question at a time, and always a
next step. Nothing here states a price, time or status of its own: those come from the booking
tools and are passed in. Change wording here, not in the flow.
"""

# --- buttons ---------------------------------------------------------------------------------

PICK_TIME_BUTTON = "Pick a date & time"
ADD_ANOTHER = "Add another service"
REMOVE_A_SERVICE = "Remove a service"
KEEP_EVERYTHING = "Keep everything"
SOMETHING_ELSE = "Something else"
MAIN_MENU = "Main menu"
START_OVER = "Start over"
LOGGED_IN = "I've logged in"
ADDED_ADDRESS = "I've added a new address"
CHANGE_ADDRESS = "Use a different address"
ANOTHER_DAY = "Another day"
CHANGE_TIME = "Change the time"
CHECK_STATUS = "Check booking status"
CHECK_AGAIN = "Check again"
YES = "Yes"
NO = "No"
SKIP = "Skip"
DONE = "Done"
TODAY = "Today"
TOMORROW = "Tomorrow"
PARTS_OF_DAY = {"morning": "Morning", "afternoon": "Afternoon", "evening": "Evening"}
MY_BOOKINGS = "My bookings"
BROWSE_SERVICES = "Browse services"
#: The price card's own button. It sends these words back, so they are matched, not shown twice.
BOOK_IT = "Yes, book it"

# --- starting --------------------------------------------------------------------------------

WELCOME = "Hi! 👋 I can book a home service for you in just a few taps."
ASK_WHAT = "What do you need help with? Pick one below, or type something like “fan repair”."
RESTARTED = "No problem, let's start again."
SURE = "Sure!"
ADD_MORE = "Sure! What else would you like to add?"
HELLO_AGAIN = "Hi again! 👋 Let's carry on from where we were."
YOU_RE_WELCOME = "You're welcome! 😊 Is there anything else I can help you with?"

# --- finding a service -----------------------------------------------------------------------

PICK_SUBCATEGORY = "{title}: what do you need help with?"
PICK_SERVICE_IN = "{title}: which of these do you need?"
PICK_SERVICE = "Which of these do you need?"
FOUND_MANY = "Here's what I found."
NO_MATCH = (
    "Sorry, I couldn't find “{query}”. Try a simple word like “plumber” or “AC repair”, "
    "or pick a category below."
)
OPTIONS_INTRO = "{service} — here are your options:"
OPTION_LINE = "• {name}: {price}{each} · about {duration}"
EACH = " each"
ONE_OPTION = "{service}: {price}{each}, takes about {duration}."
INCLUDES = "Includes: {items}."
NOT_INCLUDED = "Not included: {items}."
WHICH_OPTION = "Which one would you like?"
BOOK_ON_PAGE = (
    "{service} has its own booking page, where you can tell us a little about the job. "
    "Tap below to open it."
)
NOT_BOOKABLE_NOW = "Sorry, {service} can't be booked right now. Would you like something else?"

# --- details ---------------------------------------------------------------------------------

HOW_MANY = "How many do you need? Tap a number or type one (up to {maximum})."
NUMBER_RANGE = "Please choose a number from {minimum} to {maximum}."
TYPE_ANSWER = "Just type your answer below."
PICK_ANY = "Pick all that apply, then tap “Done”."
PICK_ONE_MORE = "Got it. Anything else? Tap “Done” when you're finished."

# --- the booking (cart) ----------------------------------------------------------------------

ADDED = "Done! ✅ {item} is in your booking."
ALREADY_ADDED = "{item} is already in your booking."
REMOVED = "Removed."
CART_HEADER = "Your booking:"
CART_LINE = "• {item}: {price}"
FEES_NOTE = "Fees and GST are added at the end."
CART_NEXT = "Shall we pick a time?"
CART_EMPTY = "Your booking is empty right now."
WHICH_TO_REMOVE = "Which one should I remove?"

# --- signing in ------------------------------------------------------------------------------

LOGIN_NEEDED = (
    "To book, please log in first — it only takes a moment. I'll keep everything you've chosen."
)
STILL_SIGNED_OUT = "It looks like you're not logged in yet. Tap “Log in to continue” below."

# --- address ---------------------------------------------------------------------------------

WHERE = "Where should the professional come?"
NO_ADDRESS = (
    "Where should the professional come? You don't have a saved address yet — "
    "tap “Add an address”, then come back here."
)
USING_ADDRESS = "I'll send the professional to {label} ({area})."

# --- time ------------------------------------------------------------------------------------

WHEN = "Which day works for you?"
WHEN_VISIT = "Visit {number} of {total}, {visit}: which day works for you?"
NEXT_VISIT = "Got it. Now the next visit."
WHICH_PART = "What time of day suits you for {day}?"
PICK_TIME = "Pick an arrival time for {day}:"
TIME_NOT_FREE = "Sorry, that time isn't free. Here's what is:"
PART_NOTED = "{part} it is."
DAY_FULL = "Sorry, {day} has no free times left. Here are the days that do:"
PART_FULL = "Sorry, there's nothing free in the {part} that day. Here's what is:"
NO_TIMES = (
    "Sorry, no professional is free for this in the coming days. Please try again a little later."
)
TIMES_CHANGED = "Those times just changed. Let's pick again."

# --- price and booking -----------------------------------------------------------------------

QUOTE = (
    "Almost done! Here's your price for {when} at {address}. "
    "This price is held for {minutes} minutes. Shall I book it?"
)
PRICE_REFRESHED = "That price had expired, so here's an up-to-date one."
DECLINED = "No problem, nothing has been booked. You can change the time or start again."
BOOKED_LEAD = "Thank you! 🎉"
ONE_AT_A_TIME = (
    "Let's finish the booking already in progress first. Once it's paid and confirmed, "
    "you can book another one right here."
)
DUPLICATE = "You already have this service booked at that time. You can see it in My bookings."
NO_BOOKING_YET = "You haven't booked anything in this chat yet."

# --- help ------------------------------------------------------------------------------------

MANAGE = (
    "To cancel or change a booking, open it from My bookings. "
    "For refunds or anything else, write to us at support@vsolvehub.com."
)
HELP = (
    "I can help you book a home service right here. For anything else, our team is happy to "
    "help at support@vsolvehub.com."
)

# --- when something goes wrong ---------------------------------------------------------------

NOT_UNDERSTOOD = "Sorry, I didn't quite get that."
TAP_OPTION = "You can tap one of the options below."
SOMETHING_CHANGED = "Something changed while we were chatting, so let's pick that again."
NOT_AVAILABLE = "Sorry, that isn't available right now."
NO_PROFESSIONAL = "Sorry, no professional is free at that time. Please pick another time."
OUR_SIDE = (
    "Sorry, something went wrong on our side. Please try again in a moment, "
    "or book from the website."
)
