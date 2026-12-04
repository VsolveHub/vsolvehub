import type { Catalog, Locale } from "@vsolve/mobile-ui";

/** `features/app-update/update-required.tsx` — the screen an outdated build shows instead of the app. */

const en: Catalog = {
  "appUpdate.title": "Update the app to keep getting jobs",
  "appUpdate.message":
    "This version is out of date and can't be used any more. Update from {store} to carry on with your jobs.",
  "appUpdate.reassurance": "Your jobs, earnings and documents stay as they are.",
  "appUpdate.thisVersion": "This version",
  "appUpdate.latestVersion": "Latest version",
  "appUpdate.update": "Update on {store}",
  "appUpdate.storeUnavailable": "{store} didn't open. Open {store} yourself and search for V Solve Hub Partner.",
  "appUpdate.website": "Use the partner website instead",
  "appUpdate.callSupport": "Need help? Call support",
};

const te: Catalog = {
  "appUpdate.title": "కొత్త పనులు వస్తూ ఉండాలంటే యాప్‌ని అప్‌డేట్ చేయండి",
  "appUpdate.message":
    "ఈ వెర్షన్ పాతది, ఇక పనిచేయదు. మీ పనులు కొనసాగించడానికి {store} నుండి అప్‌డేట్ చేయండి.",
  "appUpdate.reassurance": "మీ పనులు, సంపాదన, డాక్యుమెంట్లు అలాగే ఉంటాయి.",
  "appUpdate.thisVersion": "ఈ వెర్షన్",
  "appUpdate.latestVersion": "కొత్త వెర్షన్",
  "appUpdate.update": "{store}లో అప్‌డేట్ చేయండి",
  "appUpdate.storeUnavailable":
    "{store} ఓపెన్ కాలేదు. {store}ని మీరే ఓపెన్ చేసి V Solve Hub Partner అని సెర్చ్ చేయండి.",
  "appUpdate.website": "బదులుగా పార్ట్‌నర్ వెబ్‌సైట్ వాడండి",
  "appUpdate.callSupport": "సహాయం కావాలా? సపోర్ట్‌కి కాల్ చేయండి",
};

const hi: Catalog = {
  "appUpdate.title": "नए काम मिलते रहें, इसके लिए ऐप अपडेट करें",
  "appUpdate.message":
    "यह वर्शन पुराना हो गया है, अब नहीं चलेगा। अपने काम जारी रखने के लिए {store} से अपडेट करें।",
  "appUpdate.reassurance": "आपके काम, कमाई और डॉक्यूमेंट जैसे हैं वैसे ही रहेंगे।",
  "appUpdate.thisVersion": "यह वर्शन",
  "appUpdate.latestVersion": "नया वर्शन",
  "appUpdate.update": "{store} पर अपडेट करें",
  "appUpdate.storeUnavailable": "{store} नहीं खुल पाया। खुद {store} खोलें और V Solve Hub Partner सर्च करें।",
  "appUpdate.website": "इसकी जगह पार्टनर वेबसाइट इस्तेमाल करें",
  "appUpdate.callSupport": "मदद चाहिए? सपोर्ट को कॉल करें",
};

export const catalogsByLocale: Record<Locale, Catalog> = {
  "en-IN": en,
  "te-IN": te,
  "hi-IN": hi,
};
