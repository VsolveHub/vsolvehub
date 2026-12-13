import type { Catalog, Locale } from "@vsolve/ui";

/**
 * `/stays` — the host's plan, the free property limit and featured slots
 * (`features/stays/view/plan-panel.tsx`, key prefix `stays.plans.`).
 */

const en: Catalog = {
  "stays.plans.freeName": "Free Host",
  "stays.plans.usageUnlimited": "{n} active properties · no limit",
  "stays.plans.usageLimited": "{n} of {limit} active properties",
  "stays.plans.grace": "Ended",
  "stays.plans.graceUntil":
    "Your plan ended. Everything stays live until {date}. Renew to keep it.",
  "stays.plans.renewsOn": "Ends on {date}",
  "stays.plans.renew": "Renew · {price}",
  "stays.plans.upgrade": "Upgrade · {price}/month",
  "stays.plans.growthPitch":
    "Growth Host: list unlimited properties and get {slots} featured slots that show first to guests.",
  "stays.plans.featuredHeading": "Featured properties",
  "stays.plans.buySlot": "Add a slot · {price} for {days} days",
  "stays.plans.featuredHelp":
    "A featured property shows first in search with a Featured badge. Pick one live property for each slot.",
  "stays.plans.noSlots": "No featured slots yet.",
  "stays.plans.slotIncluded": "Included in plan",
  "stays.plans.slotPaid": "Bought slot",
  "stays.plans.slotEnds": "ends {date}",
  "stays.plans.slotPick": "Property in this slot",
  "stays.plans.slotEmpty": "No property",
  "stays.plans.slotCooldown": "You can change this property after {date}.",
  "stays.plans.payFailed": "Payment could not start. Try again.",
  "stays.plans.payNotReady":
    "Payment is still getting ready. Try again in a moment.",
  "stays.plans.payPending":
    "Payment not completed, so nothing changed. If money left your account, it shows here in a few minutes.",
  "stays.plans.limitReached":
    "You've reached your free limit of active properties. Upgrade to Growth Host on Your properties, or pause another property first.",
  "stays.plans.unlocks30d":
    "{n} guests unlocked your contact in the last 30 days",
  "stays.plans.featuredBadge": "Featured",
  "stays.plans.addressLabel": "Full address",
  "stays.plans.addressHelp":
    "Guests see this only after they unlock your contact. Search shows just the area.",
};

const te: Catalog = {
  "stays.plans.freeName": "ఉచిత హోస్ట్",
  "stays.plans.usageUnlimited": "{n} యాక్టివ్ ప్రాపర్టీలు · పరిమితి లేదు",
  "stays.plans.usageLimited": "{limit} లో {n} యాక్టివ్ ప్రాపర్టీలు",
  "stays.plans.grace": "ముగిసింది",
  "stays.plans.graceUntil":
    "మీ ప్లాన్ ముగిసింది. {date} వరకు అన్నీ లైవ్‌లో ఉంటాయి. కొనసాగించడానికి రీన్యూ చేయండి.",
  "stays.plans.renewsOn": "{date} న ముగుస్తుంది",
  "stays.plans.renew": "రీన్యూ · {price}",
  "stays.plans.upgrade": "అప్‌గ్రేడ్ · {price}/నెల",
  "stays.plans.growthPitch":
    "గ్రోత్ హోస్ట్: అపరిమిత ప్రాపర్టీలు, అతిథులకు ముందుగా కనిపించే {slots} ఫీచర్డ్ స్లాట్‌లు.",
  "stays.plans.featuredHeading": "ఫీచర్డ్ ప్రాపర్టీలు",
  "stays.plans.buySlot": "స్లాట్ జోడించండి · {days} రోజులకు {price}",
  "stays.plans.featuredHelp":
    "ఫీచర్డ్ ప్రాపర్టీ సెర్చ్‌లో ముందుగా Featured బ్యాడ్జ్‌తో కనిపిస్తుంది. ప్రతి స్లాట్‌కు ఒక లైవ్ ప్రాపర్టీ ఎంచుకోండి.",
  "stays.plans.noSlots": "ఇంకా ఫీచర్డ్ స్లాట్‌లు లేవు.",
  "stays.plans.slotIncluded": "ప్లాన్‌లో భాగం",
  "stays.plans.slotPaid": "కొన్న స్లాట్",
  "stays.plans.slotEnds": "{date} న ముగుస్తుంది",
  "stays.plans.slotPick": "ఈ స్లాట్‌లోని ప్రాపర్టీ",
  "stays.plans.slotEmpty": "ప్రాపర్టీ లేదు",
  "stays.plans.slotCooldown": "{date} తర్వాత ఈ ప్రాపర్టీని మార్చవచ్చు.",
  "stays.plans.payFailed": "చెల్లింపు ప్రారంభం కాలేదు. మళ్లీ ప్రయత్నించండి.",
  "stays.plans.payNotReady": "చెల్లింపు ఇంకా సిద్ధమవుతోంది. కొద్దిసేపటి తర్వాత ప్రయత్నించండి.",
  "stays.plans.payPending":
    "చెల్లింపు పూర్తి కాలేదు, ఏదీ మారలేదు. మీ ఖాతా నుండి డబ్బు వెళ్లి ఉంటే, కొన్ని నిమిషాల్లో ఇక్కడ కనిపిస్తుంది.",
  "stays.plans.limitReached":
    "ఉచిత యాక్టివ్ ప్రాపర్టీల పరిమితి చేరుకున్నారు. మీ ప్రాపర్టీలు పేజీలో గ్రోత్ హోస్ట్‌కు అప్‌గ్రేడ్ చేయండి, లేదా మరో ప్రాపర్టీని పాజ్ చేయండి.",
  "stays.plans.unlocks30d": "గత 30 రోజుల్లో {n} మంది అతిథులు మీ కాంటాక్ట్ అన్‌లాక్ చేశారు",
  "stays.plans.featuredBadge": "ఫీచర్డ్",
  "stays.plans.addressLabel": "పూర్తి చిరునామా",
  "stays.plans.addressHelp":
    "అతిథులు మీ కాంటాక్ట్ అన్‌లాక్ చేసిన తర్వాతే ఇది చూస్తారు. సెర్చ్‌లో ఏరియా మాత్రమే కనిపిస్తుంది.",
};

const hi: Catalog = {
  "stays.plans.freeName": "फ़्री होस्ट",
  "stays.plans.usageUnlimited": "{n} एक्टिव प्रॉपर्टी · कोई सीमा नहीं",
  "stays.plans.usageLimited": "{limit} में से {n} एक्टिव प्रॉपर्टी",
  "stays.plans.grace": "ख़त्म",
  "stays.plans.graceUntil":
    "आपका प्लान ख़त्म हो गया। {date} तक सब लाइव रहेगा। जारी रखने के लिए रिन्यू करें।",
  "stays.plans.renewsOn": "{date} को ख़त्म होगा",
  "stays.plans.renew": "रिन्यू · {price}",
  "stays.plans.upgrade": "अपग्रेड · {price}/महीना",
  "stays.plans.growthPitch":
    "ग्रोथ होस्ट: अनलिमिटेड प्रॉपर्टी और {slots} फ़ीचर्ड स्लॉट जो मेहमानों को सबसे पहले दिखते हैं।",
  "stays.plans.featuredHeading": "फ़ीचर्ड प्रॉपर्टी",
  "stays.plans.buySlot": "स्लॉट जोड़ें · {days} दिन के लिए {price}",
  "stays.plans.featuredHelp":
    "फ़ीचर्ड प्रॉपर्टी सर्च में सबसे पहले Featured बैज के साथ दिखती है। हर स्लॉट के लिए एक लाइव प्रॉपर्टी चुनें।",
  "stays.plans.noSlots": "अभी कोई फ़ीचर्ड स्लॉट नहीं है।",
  "stays.plans.slotIncluded": "प्लान में शामिल",
  "stays.plans.slotPaid": "ख़रीदा गया स्लॉट",
  "stays.plans.slotEnds": "{date} को ख़त्म",
  "stays.plans.slotPick": "इस स्लॉट की प्रॉपर्टी",
  "stays.plans.slotEmpty": "कोई प्रॉपर्टी नहीं",
  "stays.plans.slotCooldown": "{date} के बाद आप यह प्रॉपर्टी बदल सकते हैं।",
  "stays.plans.payFailed": "पेमेंट शुरू नहीं हो सका। फिर से कोशिश करें।",
  "stays.plans.payNotReady": "पेमेंट अभी तैयार हो रहा है। थोड़ी देर बाद कोशिश करें।",
  "stays.plans.payPending":
    "पेमेंट पूरा नहीं हुआ, कुछ नहीं बदला। अगर पैसे कट गए हैं, तो कुछ मिनट में यहाँ दिखेगा।",
  "stays.plans.limitReached":
    "फ़्री एक्टिव प्रॉपर्टी की सीमा पूरी हो गई। आपकी प्रॉपर्टी पेज पर ग्रोथ होस्ट में अपग्रेड करें, या पहले कोई दूसरी प्रॉपर्टी रोकें।",
  "stays.plans.unlocks30d":
    "पिछले 30 दिनों में {n} मेहमानों ने आपका कॉन्टैक्ट अनलॉक किया",
  "stays.plans.featuredBadge": "फ़ीचर्ड",
  "stays.plans.addressLabel": "पूरा पता",
  "stays.plans.addressHelp":
    "मेहमान इसे आपका कॉन्टैक्ट अनलॉक करने के बाद ही देखते हैं। सर्च में सिर्फ़ इलाका दिखता है।",
};

export const catalogsByLocale: Record<Locale, Catalog> = {
  "en-IN": en,
  "te-IN": te,
  "hi-IN": hi,
};
