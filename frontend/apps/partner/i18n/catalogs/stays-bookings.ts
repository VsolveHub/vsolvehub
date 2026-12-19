import type { Catalog, Locale } from "@vsolve/ui";

/**
 * Dated bookings: the Booked and Past tabs, "+ Add booking", the room, bed and date fields every
 * booking asks for, and each room's booked dates (`features/stays/view/stay-bookings-list.tsx`,
 * `booking-fields.tsx`, `room-booking-lines.tsx`; key prefix `stays.booking.`).
 */

const en: Catalog = {
  "stays.bookings.tabCurrent": "Current and upcoming",
  "stays.bookings.tabPast": "Past stays",
  "stays.bookings.paidHeading": "Paid online reservations",
  "stays.enquiryStatus.completed": "Stay completed",
  "stays.enquiryStatus.noShow": "Didn't move in",
  "stays.enquiries.filter.past": "Past stays",
  "stays.roomChoice.optionBookedNow": "{number} · {name} (booked today)",
  "stays.plans.stripLabel": "Your plan",
  "stays.booking.bed": "Bed {letter}",
  "stays.booking.bedLabel": "Bed",
  "stays.booking.wholeRoom": "Whole room (all beds)",
  "stays.booking.bedHelp": {
    one: "This room has {count} bed.",
    other: "This room has {count} beds. Book one bed per tenant, or the whole room for a group.",
  },
  "stays.booking.moveIn": "Move-in",
  "stays.booking.moveOut": "Move-out",
  "stays.booking.moveOutMonthlyHelp": "Leave empty if the tenant has no end date yet.",
  "stays.booking.openEnded": "No move-out date yet",
  "stays.booking.phaseUpcoming": "Moving in",
  "stays.booking.phaseOngoing": "Staying now",
  "stays.booking.extend": "Extend stay",
  "stays.booking.setMoveOut": "Set move-out",
  "stays.booking.complete": "Complete stay",
  "stays.booking.noShow": "Didn't move in",
  "stays.booking.cancel": "Cancel booking",
  "stays.booking.fromEnquiry": "From enquiry",
  "stays.booking.fromVisit": "From visit",
  "stays.booking.fromManual": "Added by you",
  "stays.booking.dates": "{from} to {to}",
  "stays.booking.datesOpen": "From {from} · no move-out date",
  "stays.booking.needsDates": "Set the real move-out date for this booking.",
  "stays.booking.needsDatesShort": "set dates",
  "stays.booking.more": { one: "+{count} more booking", other: "+{count} more bookings" },
  "stays.booking.add": "Add booking",
  "stays.booking.emptyCurrent": "No current bookings",
  "stays.booking.emptyPast": "No past stays yet",
  "stays.booking.emptyDescription":
    "Bookings from enquiries, visits and guests you add yourself show here with their dates.",
  "stays.booking.confirm.extend": "Choose {name}'s new move-out date for {room}.",
  "stays.booking.confirm.set_move_out":
    "Choose when {name} moves out of {room}. Leave it empty to keep the stay open.",
  "stays.booking.confirm.complete":
    "{name} has moved out of {room}. The room is free for new guests from today.",
  "stays.booking.confirm.cancel": "Cancel {name}'s booking of {room}? The dates become free.",
  "stays.booking.confirm.no_show":
    "{name} never moved in to {room}? The room is free from today.",
  "stays.booking.addTitle": "Add a booking",
  "stays.booking.addBody":
    "For a guest who came to the property, called you, or booked somewhere else. They don't need an account.",
  "stays.booking.addConfirm": "Save booking",
  "stays.booking.property": "Property",
  "stays.booking.guestName": "Guest name",
  "stays.booking.guestPhone": "Guest mobile number",
  "stays.booking.note": "Note",
  "stays.booking.paymentOutside":
    "Money you collect from this guest stays between you and them. The room stops showing free online for these dates.",
  "stays.booking.releaseTitle": "Guest moved out?",
  "stays.booking.releaseBody":
    "Their stay is completed and the room is free for new guests from today. Bookings for later dates stay.",
};

const te: Catalog = {
  "stays.bookings.tabCurrent": "ప్రస్తుత, రాబోయేవి",
  "stays.bookings.tabPast": "గత బసలు",
  "stays.bookings.paidHeading": "ఆన్‌లైన్‌లో చెల్లించిన రిజర్వేషన్లు",
  "stays.enquiryStatus.completed": "బస పూర్తయింది",
  "stays.enquiryStatus.noShow": "రాలేదు",
  "stays.enquiries.filter.past": "గత బసలు",
  "stays.roomChoice.optionBookedNow": "{number} · {name} (ఈరోజు బుక్ అయింది)",
  "stays.plans.stripLabel": "మీ ప్లాన్",
  "stays.booking.bed": "బెడ్ {letter}",
  "stays.booking.bedLabel": "బెడ్",
  "stays.booking.wholeRoom": "మొత్తం గది (అన్ని బెడ్‌లు)",
  "stays.booking.bedHelp": {
    one: "ఈ గదిలో {count} బెడ్ ఉంది.",
    other: "ఈ గదిలో {count} బెడ్‌లు ఉన్నాయి. ఒక్కో అద్దెదారుకి ఒక బెడ్, లేదా గుంపుకి మొత్తం గది బుక్ చేయండి.",
  },
  "stays.booking.moveIn": "చేరే తేదీ",
  "stays.booking.moveOut": "ఖాళీ చేసే తేదీ",
  "stays.booking.moveOutMonthlyHelp": "అద్దెదారుకి ఇంకా ముగింపు తేదీ లేకపోతే ఖాళీగా వదలండి.",
  "stays.booking.openEnded": "ఇంకా ఖాళీ చేసే తేదీ లేదు",
  "stays.booking.phaseUpcoming": "చేరబోతున్నారు",
  "stays.booking.phaseOngoing": "ఇప్పుడు ఉంటున్నారు",
  "stays.booking.extend": "బస పొడిగించండి",
  "stays.booking.setMoveOut": "ఖాళీ చేసే తేదీ పెట్టండి",
  "stays.booking.complete": "బస పూర్తి చేయండి",
  "stays.booking.noShow": "రాలేదు",
  "stays.booking.cancel": "బుకింగ్ రద్దు చేయండి",
  "stays.booking.fromEnquiry": "ఎంక్వైరీ నుండి",
  "stays.booking.fromVisit": "విజిట్ నుండి",
  "stays.booking.fromManual": "మీరు జోడించారు",
  "stays.booking.dates": "{from} నుండి {to}",
  "stays.booking.datesOpen": "{from} నుండి · ఖాళీ చేసే తేదీ లేదు",
  "stays.booking.needsDates": "ఈ బుకింగ్‌కి అసలు ఖాళీ చేసే తేదీ పెట్టండి.",
  "stays.booking.needsDatesShort": "తేదీలు పెట్టండి",
  "stays.booking.more": { one: "+{count} ఇంకో బుకింగ్", other: "+{count} ఇంకా బుకింగ్‌లు" },
  "stays.booking.add": "బుకింగ్ జోడించండి",
  "stays.booking.emptyCurrent": "ప్రస్తుత బుకింగ్‌లు లేవు",
  "stays.booking.emptyPast": "ఇంకా గత బసలు లేవు",
  "stays.booking.emptyDescription":
    "ఎంక్వైరీలు, విజిట్‌లు, మీరే జోడించిన అతిథుల బుకింగ్‌లు వాటి తేదీలతో ఇక్కడ కనిపిస్తాయి.",
  "stays.booking.confirm.extend": "{room} లో {name} కొత్త ఖాళీ చేసే తేదీ ఎంచుకోండి.",
  "stays.booking.confirm.set_move_out":
    "{name} {room} ఎప్పుడు ఖాళీ చేస్తారో ఎంచుకోండి. బస తెరిచి ఉంచాలంటే ఖాళీగా వదలండి.",
  "stays.booking.confirm.complete":
    "{name} {room} ఖాళీ చేశారు. ఈరోజు నుండి గది కొత్త అతిథులకు అందుబాటులో ఉంటుంది.",
  "stays.booking.confirm.cancel": "{room} కి {name} బుకింగ్ రద్దు చేయాలా? ఆ తేదీలు ఖాళీ అవుతాయి.",
  "stays.booking.confirm.no_show": "{name} {room} లో చేరలేదా? ఈరోజు నుండి గది ఖాళీ.",
  "stays.booking.addTitle": "బుకింగ్ జోడించండి",
  "stays.booking.addBody":
    "ప్రాపర్టీకి నేరుగా వచ్చిన, ఫోన్ చేసిన, లేదా వేరే చోట బుక్ చేసిన అతిథి కోసం. వారికి అకౌంట్ అవసరం లేదు.",
  "stays.booking.addConfirm": "బుకింగ్ సేవ్ చేయండి",
  "stays.booking.property": "ప్రాపర్టీ",
  "stays.booking.guestName": "అతిథి పేరు",
  "stays.booking.guestPhone": "అతిథి మొబైల్ నంబర్",
  "stays.booking.note": "నోట్",
  "stays.booking.paymentOutside":
    "ఈ అతిథి నుండి మీరు తీసుకునే డబ్బు మీ ఇద్దరి మధ్యే ఉంటుంది. ఈ తేదీలకు గది ఆన్‌లైన్‌లో ఖాళీగా కనిపించదు.",
  "stays.booking.releaseTitle": "అతిథి ఖాళీ చేశారా?",
  "stays.booking.releaseBody":
    "వారి బస పూర్తవుతుంది, ఈరోజు నుండి గది కొత్త అతిథులకు ఖాళీ. తర్వాతి తేదీల బుకింగ్‌లు అలాగే ఉంటాయి.",
};

const hi: Catalog = {
  "stays.bookings.tabCurrent": "मौजूदा और आने वाली",
  "stays.bookings.tabPast": "पिछले स्टे",
  "stays.bookings.paidHeading": "ऑनलाइन पेड रिज़र्वेशन",
  "stays.enquiryStatus.completed": "स्टे पूरा हुआ",
  "stays.enquiryStatus.noShow": "नहीं आए",
  "stays.enquiries.filter.past": "पिछले स्टे",
  "stays.roomChoice.optionBookedNow": "{number} · {name} (आज बुक है)",
  "stays.plans.stripLabel": "आपका प्लान",
  "stays.booking.bed": "बेड {letter}",
  "stays.booking.bedLabel": "बेड",
  "stays.booking.wholeRoom": "पूरा कमरा (सभी बेड)",
  "stays.booking.bedHelp": {
    one: "इस कमरे में {count} बेड है।",
    other: "इस कमरे में {count} बेड हैं। हर किरायेदार के लिए एक बेड, या ग्रुप के लिए पूरा कमरा बुक करें।",
  },
  "stays.booking.moveIn": "शिफ़्ट होने की तारीख़",
  "stays.booking.moveOut": "खाली करने की तारीख़",
  "stays.booking.moveOutMonthlyHelp": "अगर किरायेदार की अभी कोई आख़िरी तारीख़ नहीं है तो खाली छोड़ें।",
  "stays.booking.openEnded": "अभी खाली करने की तारीख़ नहीं",
  "stays.booking.phaseUpcoming": "आने वाले हैं",
  "stays.booking.phaseOngoing": "अभी रह रहे हैं",
  "stays.booking.extend": "स्टे बढ़ाएँ",
  "stays.booking.setMoveOut": "खाली करने की तारीख़ डालें",
  "stays.booking.complete": "स्टे पूरा करें",
  "stays.booking.noShow": "नहीं आए",
  "stays.booking.cancel": "बुकिंग रद्द करें",
  "stays.booking.fromEnquiry": "एन्क्वायरी से",
  "stays.booking.fromVisit": "विज़िट से",
  "stays.booking.fromManual": "आपने जोड़ा",
  "stays.booking.dates": "{from} से {to}",
  "stays.booking.datesOpen": "{from} से · खाली करने की तारीख़ नहीं",
  "stays.booking.needsDates": "इस बुकिंग की असली खाली करने की तारीख़ डालें।",
  "stays.booking.needsDatesShort": "तारीख़ डालें",
  "stays.booking.more": { one: "+{count} और बुकिंग", other: "+{count} और बुकिंग" },
  "stays.booking.add": "बुकिंग जोड़ें",
  "stays.booking.emptyCurrent": "कोई मौजूदा बुकिंग नहीं",
  "stays.booking.emptyPast": "अभी कोई पिछला स्टे नहीं",
  "stays.booking.emptyDescription":
    "एन्क्वायरी, विज़िट और आपके ख़ुद जोड़े मेहमानों की बुकिंग उनकी तारीख़ों के साथ यहाँ दिखती हैं।",
  "stays.booking.confirm.extend": "{room} में {name} की नई खाली करने की तारीख़ चुनें।",
  "stays.booking.confirm.set_move_out":
    "{name} {room} कब खाली करेंगे, चुनें। स्टे खुला रखने के लिए खाली छोड़ें।",
  "stays.booking.confirm.complete":
    "{name} ने {room} खाली कर दिया। आज से कमरा नए मेहमानों के लिए खाली है।",
  "stays.booking.confirm.cancel": "{room} की {name} की बुकिंग रद्द करें? ये तारीख़ें खाली हो जाएँगी।",
  "stays.booking.confirm.no_show": "{name} {room} में नहीं आए? आज से कमरा खाली है।",
  "stays.booking.addTitle": "बुकिंग जोड़ें",
  "stays.booking.addBody":
    "उस मेहमान के लिए जो प्रॉपर्टी पर आए, फ़ोन किया, या कहीं और बुक किया। उन्हें अकाउंट की ज़रूरत नहीं।",
  "stays.booking.addConfirm": "बुकिंग सेव करें",
  "stays.booking.property": "प्रॉपर्टी",
  "stays.booking.guestName": "मेहमान का नाम",
  "stays.booking.guestPhone": "मेहमान का मोबाइल नंबर",
  "stays.booking.note": "नोट",
  "stays.booking.paymentOutside":
    "इस मेहमान से लिया पैसा आपके और उनके बीच रहता है। इन तारीख़ों पर कमरा ऑनलाइन खाली नहीं दिखेगा।",
  "stays.booking.releaseTitle": "मेहमान ने कमरा खाली कर दिया?",
  "stays.booking.releaseBody":
    "उनका स्टे पूरा होगा और आज से कमरा नए मेहमानों के लिए खाली है। आगे की तारीख़ों की बुकिंग बनी रहेंगी।",
};

export const catalogsByLocale: Record<Locale, Catalog> = {
  "en-IN": en,
  "te-IN": te,
  "hi-IN": hi,
};
