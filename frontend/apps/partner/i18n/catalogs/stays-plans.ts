import type { Catalog, Locale } from "@vsolve/ui";

/**
 * `/stays` — the host's plan, the free property limit and featured slots
 * (`features/stays/view/plan-panel.tsx`, key prefix `stays.plans.`).
 */

const en: Catalog = {
  "stays.workspace.tabsLabel": "Stays page sections",
  "stays.workspace.tabProperties": "Properties",
  "stays.workspace.tabPlan": "Plan & featured",
  "stays.workspace.tabPayments": "Payments",
  "stays.payments.heading": "Your payments",
  "stays.payments.intro": "What you paid V Solve Hub for plans and featured slots. Rent from guests is paid to you directly and is not shown here.",
  "stays.payments.total": "Total paid {amount}",
  "stays.payments.emptyTitle": "No payments yet",
  "stays.payments.emptyBody": "When you buy a plan or a featured slot, the receipt shows here.",
  "stays.payments.slot": "Featured slot",
  "stays.payments.paidOn": "Paid {date}",
  "stays.payments.period": "{from} to {to}",
  "stays.payments.reference": "Ref {ref}",
  "stays.payments.refunded": "{amount} refunded",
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
  "stays.plans.benefit.current": "Your plan",
  "stays.plans.benefit.freePrice": "₹0",
  "stays.plans.benefit.paidPrice": "{price} for {days} days",
  "stays.plans.benefit.freeProperties": "Up to {n} properties live",
  "stays.plans.benefit.enquiries": "Guests unlock your contact, call you and send enquiries",
  "stays.plans.benefit.bookings": "Bookings, visits, walk-in guests and reviews",
  "stays.plans.benefit.noFeatured": "Listed in normal order in search",
  "stays.plans.benefit.unlimitedProperties": "As many properties live as you want",
  "stays.plans.benefit.moreProperties": "Up to {n} properties live",
  "stays.plans.benefit.featuredIncluded": "{n} featured slots included",
  "stays.plans.benefit.featuredWhat":
    "Featured properties show first in search with a Featured badge, so more guests see and call you",
  "stays.plans.benefit.everythingFree": "Everything in the free plan",
  "stays.plans.benefit.extraSlot": "Need more? Add a featured slot any time: {price} for {days} days.",
  "stays.plans.benefit.whenEnds":
    "When the plan ends you get a few days to renew. After that, properties above {n} are paused (not deleted) and featured slots stop.",
  "stays.plans.benefit.noAutoRenew": "No automatic charges: you pay only when you choose to renew.",
  "stays.plans.benefit.seeAll": "See what you get",
};

const te: Catalog = {
  "stays.workspace.tabsLabel": "స్టేస్ పేజీ విభాగాలు",
  "stays.workspace.tabProperties": "ప్రాపర్టీలు",
  "stays.workspace.tabPlan": "ప్లాన్, ఫీచర్డ్",
  "stays.workspace.tabPayments": "చెల్లింపులు",
  "stays.payments.heading": "మీ చెల్లింపులు",
  "stays.payments.intro": "ప్లాన్‌లు, ఫీచర్డ్ స్లాట్ల కోసం మీరు V Solve Hub కి చెల్లించినవి. అతిథుల అద్దె నేరుగా మీకే వస్తుంది, ఇక్కడ కనిపించదు.",
  "stays.payments.total": "మొత్తం చెల్లించింది {amount}",
  "stays.payments.emptyTitle": "ఇంకా చెల్లింపులు లేవు",
  "stays.payments.emptyBody": "మీరు ప్లాన్ లేదా ఫీచర్డ్ స్లాట్ కొన్నప్పుడు రసీదు ఇక్కడ కనిపిస్తుంది.",
  "stays.payments.slot": "ఫీచర్డ్ స్లాట్",
  "stays.payments.paidOn": "{date} న చెల్లించారు",
  "stays.payments.period": "{from} నుండి {to}",
  "stays.payments.reference": "రెఫ్ {ref}",
  "stays.payments.refunded": "{amount} రీఫండ్ అయింది",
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
  "stays.plans.benefit.current": "మీ ప్లాన్",
  "stays.plans.benefit.freePrice": "₹0",
  "stays.plans.benefit.paidPrice": "{days} రోజులకు {price}",
  "stays.plans.benefit.freeProperties": "గరిష్ఠంగా {n} ప్రాపర్టీలు లైవ్‌లో",
  "stays.plans.benefit.enquiries": "అతిథులు మీ కాంటాక్ట్ అన్‌లాక్ చేసి, ఫోన్ చేసి, ఎంక్వైరీలు పంపుతారు",
  "stays.plans.benefit.bookings": "బుకింగ్‌లు, విజిట్‌లు, నేరుగా వచ్చే అతిథులు, రివ్యూలు",
  "stays.plans.benefit.noFeatured": "సెర్చ్‌లో సాధారణ క్రమంలో కనిపిస్తుంది",
  "stays.plans.benefit.unlimitedProperties": "ఎన్ని ప్రాపర్టీలైనా లైవ్‌లో పెట్టవచ్చు",
  "stays.plans.benefit.moreProperties": "గరిష్ఠంగా {n} ప్రాపర్టీలు లైవ్‌లో",
  "stays.plans.benefit.featuredIncluded": "{n} ఫీచర్డ్ స్లాట్లు ఉచితంగా",
  "stays.plans.benefit.featuredWhat":
    "ఫీచర్డ్ ప్రాపర్టీలు Featured బ్యాడ్జ్‌తో సెర్చ్‌లో ముందు కనిపిస్తాయి, ఎక్కువ మంది అతిథులు చూసి ఫోన్ చేస్తారు",
  "stays.plans.benefit.everythingFree": "ఉచిత ప్లాన్‌లోని అన్నీ",
  "stays.plans.benefit.extraSlot": "ఇంకా కావాలా? ఎప్పుడైనా ఫీచర్డ్ స్లాట్ జోడించండి: {days} రోజులకు {price}.",
  "stays.plans.benefit.whenEnds":
    "ప్లాన్ ముగిసిన తర్వాత రెన్యూ చేయడానికి కొన్ని రోజులు ఉంటాయి. ఆ తర్వాత {n} కంటే ఎక్కువ ప్రాపర్టీలు పాజ్ అవుతాయి (డిలీట్ కావు), ఫీచర్డ్ స్లాట్లు ఆగిపోతాయి.",
  "stays.plans.benefit.noAutoRenew": "ఆటోమేటిక్ ఛార్జీలు లేవు: మీరు రెన్యూ చేసినప్పుడే చెల్లిస్తారు.",
  "stays.plans.benefit.seeAll": "మీకు ఏమి వస్తుందో చూడండి",
};

const hi: Catalog = {
  "stays.workspace.tabsLabel": "स्टे पेज के हिस्से",
  "stays.workspace.tabProperties": "प्रॉपर्टी",
  "stays.workspace.tabPlan": "प्लान और फ़ीचर्ड",
  "stays.workspace.tabPayments": "पेमेंट",
  "stays.payments.heading": "आपके पेमेंट",
  "stays.payments.intro": "प्लान और फ़ीचर्ड स्लॉट के लिए आपने V Solve Hub को जो दिया। मेहमानों का किराया सीधे आपको मिलता है, वह यहाँ नहीं दिखता।",
  "stays.payments.total": "कुल दिया {amount}",
  "stays.payments.emptyTitle": "अभी कोई पेमेंट नहीं",
  "stays.payments.emptyBody": "जब आप प्लान या फ़ीचर्ड स्लॉट ख़रीदेंगे, रसीद यहाँ दिखेगी।",
  "stays.payments.slot": "फ़ीचर्ड स्लॉट",
  "stays.payments.paidOn": "{date} को दिया",
  "stays.payments.period": "{from} से {to}",
  "stays.payments.reference": "रेफ़ {ref}",
  "stays.payments.refunded": "{amount} रिफ़ंड हुआ",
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
  "stays.plans.benefit.current": "आपका प्लान",
  "stays.plans.benefit.freePrice": "₹0",
  "stays.plans.benefit.paidPrice": "{days} दिनों के लिए {price}",
  "stays.plans.benefit.freeProperties": "ज़्यादा से ज़्यादा {n} प्रॉपर्टी लाइव",
  "stays.plans.benefit.enquiries": "मेहमान आपका कॉन्टैक्ट अनलॉक करके कॉल करते हैं और एन्क्वायरी भेजते हैं",
  "stays.plans.benefit.bookings": "बुकिंग, विज़िट, सीधे आने वाले मेहमान और रिव्यू",
  "stays.plans.benefit.noFeatured": "सर्च में सामान्य क्रम में दिखती है",
  "stays.plans.benefit.unlimitedProperties": "जितनी चाहें उतनी प्रॉपर्टी लाइव",
  "stays.plans.benefit.moreProperties": "ज़्यादा से ज़्यादा {n} प्रॉपर्टी लाइव",
  "stays.plans.benefit.featuredIncluded": "{n} फ़ीचर्ड स्लॉट शामिल",
  "stays.plans.benefit.featuredWhat":
    "फ़ीचर्ड प्रॉपर्टी Featured बैज के साथ सर्च में सबसे पहले दिखती हैं, ताकि ज़्यादा मेहमान देखें और कॉल करें",
  "stays.plans.benefit.everythingFree": "फ़्री प्लान की सारी सुविधाएँ",
  "stays.plans.benefit.extraSlot": "और चाहिए? कभी भी फ़ीचर्ड स्लॉट जोड़ें: {days} दिनों के लिए {price}।",
  "stays.plans.benefit.whenEnds":
    "प्लान ख़त्म होने पर रिन्यू करने के लिए कुछ दिन मिलते हैं। उसके बाद {n} से ज़्यादा प्रॉपर्टी पॉज़ हो जाती हैं (डिलीट नहीं) और फ़ीचर्ड स्लॉट बंद हो जाते हैं।",
  "stays.plans.benefit.noAutoRenew": "कोई अपने-आप चार्ज नहीं: आप तभी पैसे देते हैं जब रिन्यू करना चुनें।",
  "stays.plans.benefit.seeAll": "देखें आपको क्या मिलता है",
};

export const catalogsByLocale: Record<Locale, Catalog> = {
  "en-IN": en,
  "te-IN": te,
  "hi-IN": hi,
};
