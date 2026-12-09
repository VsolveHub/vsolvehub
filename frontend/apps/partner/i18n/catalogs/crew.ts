import type { Catalog, Locale } from "@vsolve/ui";

/** `/me/crew` — the crew roster: screen, add and edit forms, gender field, removed people. */

const en: Catalog = {
  "crew.screen.title": "Your crew",
  "crew.screen.description":
    "The people you send to work. We check nobody is booked twice on the same day, including through another agency.",
  "crew.screen.unrecognisedCount": {
    other: "{count} people we cannot describe.",
    one: "{count} person we cannot describe.",
  },
  "crew.screen.unrecognisedBody":
    "Your app is older than this part of Vsolve, so we do not know whether they are on your roster. Update it, or contact support before you rely on this list for a shift.",
  "crew.toast.reinstated": "{name} is back on your roster.",
  "crew.toast.added": "{name} added to your roster.",
  "crew.toast.updated": "{name} updated.",

  "crew.roster.loading": "Loading your crew",
  "crew.roster.emptyTitle": "No one on your roster yet",
  "crew.roster.emptyDescription":
    "Add the people you send to work. We check nobody is double-booked on a day, including through another agency.",
  "crew.roster.addSomeone": "Add someone",
  "crew.roster.noSupervisorBold": "Nobody can report attendance.",
  "crew.roster.noSupervisorBody":
    "Mark at least one person as a supervisor — they are who confirms how many of your crew turned up each day.",
  "crew.roster.heading": "Your crew ({count})",
  "crew.roster.supervisorBadge": "Supervisor",
  "crew.roster.editDetails": "Edit details",
  "crew.roster.genderGap": {
    other: "{count} people have no man/woman recorded.",
    one: "One person has no man/woman recorded.",
  },
  "crew.roster.genderGapBody":
    "Customers booking event staff ask for a number of men and a number of women, and Vsolve can only count someone toward that once it is set. Open anyone below to add it.",

  "crew.problem.nameTooShort": "Add the name your team knows this person by.",
  "crew.problem.invalidPhone":
    "Enter a 10-digit mobile number. We use it to make sure nobody is double-booked.",

  "crew.form.title": "Add someone to your crew",
  "crew.form.nameLabel": "Name",
  "crew.form.nameDescription": "What your team calls them. Customers do not see it before a shift.",
  "crew.form.phoneLabel": "Mobile number",
  "crew.form.duplicateHintPrefix": "This looks like",
  "crew.form.duplicateHintSuffix":
    ", who is already on your roster. If it is someone else, carry on — we check the full number.",
  "crew.form.supervisorHelp":
    "Supervisors confirm how many of the crew turned up each day. You need at least one.",
  "crew.form.errorTitle": "We could not add them",
  "crew.form.submit": "Add to roster",
  "crew.form.adding": "Adding",

  "crew.edit.title": "Edit {name}",
  "crew.edit.nameRequired": "Give them a name your team will recognise.",
  "crew.edit.errorTitle": "We could not save these changes",
  "crew.edit.save": "Save changes",

  "crew.gender.notRecorded": "Not recorded",
  "crew.gender.man": "Man",
  "crew.gender.woman": "Woman",
  "crew.gender.other": "Other",
  "crew.gender.undisclosed": "Prefers not to say",
  "crew.gender.fieldLabel": "Man or woman",
  "crew.gender.fieldDescription":
    "Customers booking event staff ask for a number of men and a number of women. Vsolve can only count someone toward that once this is recorded.",


  "crew.toast.deleted": "Deleted from your list.",
  "crew.roster.removedSummary": "Removed people ({count})",
  "crew.roster.removedHint":
    "Add back puts them on your roster again, with their details. Delete removes them for good — only for people who never worked a day.",
  "crew.roster.remove": "Remove",
  "crew.roster.removing": "Removing",
  "crew.roster.removeConfirmTitle": "Remove {name}?",
  "crew.roster.removeConsequence":
    "They stop appearing when you pick crew for a day. Days they already worked are not affected, and you can add them back at any time.",
  "crew.roster.addBack": "Add back",
  "crew.roster.addingBack": "Adding back",
  "crew.roster.delete": "Delete",
  "crew.roster.deleting": "Deleting",
  "crew.roster.deleteConfirmTitle": "Delete {name} for good?",
  "crew.roster.deleteConsequence":
    "Their details are erased from your list. This cannot be undone.",
  "crew.roster.deleteHasHistory":
    "They worked a day for a customer, so they have to stay on this list.",
  "crew.form.phoneDigitsLabel": "Mobile number digits",
  "crew.form.phoneDescription":
    "10 digits, without +91. We use it to make sure nobody is booked twice on the same day.",
  "crew.form.phoneLockedNote":
    "The number cannot be changed. If it is wrong, remove this person and add the right one.",
  "crew.form.phoneProblem.empty": "Enter the 10-digit mobile number.",
  "crew.form.phoneProblem.tooShort": "A mobile number has 10 digits.",
  "crew.form.phoneProblem.badStart": "A mobile number starts with 6, 7, 8 or 9.",
  "crew.form.supervisorLabel": "Supervisor — can report attendance.",
};

const te: Catalog = {
  "crew.screen.title": "మీ సిబ్బంది",
  "crew.screen.description":
    "మీరు పనికి పంపే వ్యక్తులు. ఒకరే ఒక రోజు రెండుసార్లు బుక్ అవ్వకుండా చూస్తాం, మరో ఏజెన్సీ ద్వారా అయినా సరే.",
  "crew.screen.unrecognisedCount": {
    other: "మేము వివరించలేని {count} మంది.",
    one: "మేము వివరించలేని {count} వ్యక్తి.",
  },
  "crew.screen.unrecognisedBody":
    "మీ యాప్ Vsolve లోని ఈ భాగం కంటే పాతది, కాబట్టి వీరు మీ రోస్టర్‌లో ఉన్నారో లేదో మాకు తెలియదు. దాన్ని అప్‌డేట్ చేయండి, లేదా ఈ లిస్ట్‌ను షిఫ్ట్ కోసం వాడే ముందు సపోర్ట్‌ని సంప్రదించండి.",
  "crew.toast.reinstated": "{name} మళ్ళీ మీ రోస్టర్‌లోకి వచ్చారు.",
  "crew.toast.added": "{name} మీ రోస్టర్‌కు జోడించబడ్డారు.",
  "crew.toast.updated": "{name} అప్‌డేట్ చేయబడ్డారు.",

  "crew.roster.loading": "మీ సిబ్బంది లోడ్ అవుతున్నారు",
  "crew.roster.emptyTitle": "ఇంకా మీ రోస్టర్‌లో ఎవరూ లేరు",
  "crew.roster.emptyDescription":
    "మీరు పనికి పంపే వ్యక్తులను జోడించండి. ఒకరే ఒక రోజు రెండుసార్లు బుక్ అవ్వకుండా చూస్తాం, మరో ఏజెన్సీ ద్వారా అయినా సరే.",
  "crew.roster.addSomeone": "ఒకరిని జోడించండి",
  "crew.roster.noSupervisorBold": "ఎవరూ అటెండెన్స్ చెప్పలేరు.",
  "crew.roster.noSupervisorBody":
    "కనీసం ఒకరిని సూపర్‌వైజర్‌గా మార్క్ చేయండి — ప్రతి రోజు మీ సిబ్బందిలో ఎంతమంది వచ్చారో చెప్పేది వారే.",
  "crew.roster.heading": "మీ సిబ్బంది ({count})",
  "crew.roster.supervisorBadge": "సూపర్‌వైజర్",
  "crew.roster.editDetails": "వివరాలు సవరించండి",
  "crew.roster.genderGap": {
    other: "{count} మందికి స్త్రీ/పురుష వివరాలు నమోదు కాలేదు.",
    one: "ఒక వ్యక్తికి స్త్రీ/పురుష వివరాలు నమోదు కాలేదు.",
  },
  "crew.roster.genderGapBody":
    "ఈవెంట్ సిబ్బందిని బుక్ చేసే కస్టమర్లు కొంతమంది పురుషులు, కొంతమంది స్త్రీలు కావాలని అడుగుతారు, మరియు ఇది నమోదైతేనే Vsolve ఆ కౌంట్‌లో చేర్చగలదు. దిగువ ఎవరినైనా తెరిచి దాన్ని జోడించండి.",

  "crew.problem.nameTooShort": "మీ టీమ్ ఈ వ్యక్తిని పిలిచే పేరును జోడించండి.",
  "crew.problem.invalidPhone":
    "10 అంకెల మొబైల్ నంబర్ ఇవ్వండి. ఎవరూ డబుల్-బుక్ అవ్వకుండా చూడటానికి దీన్ని వాడుతాం.",

  "crew.form.title": "మీ సిబ్బందికి ఒకరిని జోడించండి",
  "crew.form.nameLabel": "పేరు",
  "crew.form.nameDescription": "మీ టీమ్ వారిని ఏ పేరుతో పిలుస్తుంది. షిఫ్ట్ ముందు కస్టమర్లకు ఇది కనిపించదు.",
  "crew.form.phoneLabel": "మొబైల్ నంబర్",
  "crew.form.duplicateHintPrefix": "ఇది",
  "crew.form.duplicateHintSuffix":
    " లా కనిపిస్తోంది, వారు ఇప్పటికే మీ రోస్టర్‌లో ఉన్నారు. వేరే వ్యక్తి అయితే, కొనసాగించండి — మేము పూర్తి నంబర్‌ని చెక్ చేస్తాం.",
  "crew.form.supervisorHelp":
    "సూపర్‌వైజర్లు ప్రతి రోజు సిబ్బందిలో ఎంతమంది వచ్చారో నిర్ధారిస్తారు. మీకు కనీసం ఒకరు కావాలి.",
  "crew.form.errorTitle": "వారిని జోడించలేకపోయాం",
  "crew.form.submit": "రోస్టర్‌కు జోడించండి",
  "crew.form.adding": "జోడిస్తోంది",

  "crew.edit.title": "{name}ని సవరించండి",
  "crew.edit.nameRequired": "మీ టీమ్ గుర్తించే పేరును వారికి ఇవ్వండి.",
  "crew.edit.errorTitle": "ఈ మార్పులను సేవ్ చేయలేకపోయాం",
  "crew.edit.save": "మార్పులను సేవ్ చేయండి",

  "crew.gender.notRecorded": "నమోదు కాలేదు",
  "crew.gender.man": "పురుషుడు",
  "crew.gender.woman": "స్త్రీ",
  "crew.gender.other": "ఇతరం",
  "crew.gender.undisclosed": "చెప్పదలచుకోలేదు",
  "crew.gender.fieldLabel": "పురుషుడు లేదా స్త్రీ",
  "crew.gender.fieldDescription":
    "ఈవెంట్ సిబ్బందిని బుక్ చేసే కస్టమర్లు కొంతమంది పురుషులు, కొంతమంది స్త్రీలు కావాలని అడుగుతారు. ఇది నమోదైతేనే Vsolve ఆ కౌంట్‌లో ఎవరినైనా చేర్చగలదు.",


  "crew.toast.deleted": "మీ జాబితా నుండి తుడిచివేశాం.",
  "crew.roster.removedSummary": "తొలగించిన వ్యక్తులు ({count})",
  "crew.roster.removedHint":
    "మళ్ళీ జోడిస్తే వారి వివరాలతో సహా వారు మీ జాబితాలోకి తిరిగి వస్తారు. తుడిచివేస్తే శాశ్వతంగా పోతారు — ఎప్పుడూ ఒక్క రోజు కూడా పని చేయని వారికి మాత్రమే.",
  "crew.roster.remove": "తొలగించండి",
  "crew.roster.removing": "తొలగిస్తోంది",
  "crew.roster.removeConfirmTitle": "{name}ని తొలగించాలా?",
  "crew.roster.removeConsequence":
    "ఒక రోజుకు సిబ్బందిని ఎంచుకునేటప్పుడు వారు కనిపించరు. ఇప్పటికే వారు పనిచేసిన రోజులపై ప్రభావం ఉండదు, ఎప్పుడైనా తిరిగి జోడించవచ్చు.",
  "crew.roster.addBack": "మళ్ళీ జోడించండి",
  "crew.roster.addingBack": "జోడిస్తోంది",
  "crew.roster.delete": "తుడిచివేయండి",
  "crew.roster.deleting": "తుడిచివేస్తోంది",
  "crew.roster.deleteConfirmTitle": "{name}ని శాశ్వతంగా తుడిచివేయాలా?",
  "crew.roster.deleteConsequence":
    "వారి వివరాలు మీ జాబితా నుండి పోతాయి. దీన్ని వెనక్కి తీసుకోలేరు.",
  "crew.roster.deleteHasHistory":
    "వారు ఒక కస్టమర్ కోసం ఒక రోజు పనిచేశారు, కాబట్టి వారు ఈ జాబితాలోనే ఉండాలి.",
  "crew.form.phoneDigitsLabel": "మొబైల్ నంబర్ అంకెలు",
  "crew.form.phoneDescription":
    "10 అంకెలు, +91 లేకుండా. ఒకే రోజు ఒకరిని రెండుసార్లు బుక్ చేయకుండా చూడటానికి దీన్ని వాడుతాం.",
  "crew.form.phoneLockedNote":
    "ఈ నంబర్ మార్చలేరు. తప్పుగా ఉంటే, ఈ వ్యక్తిని తొలగించి సరైన నంబర్ ఉన్నవారిని జోడించండి.",
  "crew.form.phoneProblem.empty": "10 అంకెల మొబైల్ నంబర్ రాయండి.",
  "crew.form.phoneProblem.tooShort": "మొబైల్ నంబర్‌లో 10 అంకెలు ఉంటాయి.",
  "crew.form.phoneProblem.badStart": "మొబైల్ నంబర్ 6, 7, 8 లేదా 9తో మొదలవుతుంది.",
  "crew.form.supervisorLabel": "సూపర్‌వైజర్ — అటెండెన్స్ చెప్పగలరు.",
};

const hi: Catalog = {
  "crew.screen.title": "आपकी टीम",
  "crew.screen.description":
    "वे लोग जिन्हें आप काम पर भेजते हैं। हम देखते हैं कि किसी को एक दिन में दो बार बुक न किया जाए, किसी दूसरी एजेंसी के ज़रिए भी नहीं।",
  "crew.screen.unrecognisedCount": {
    other: "{count} लोग जिन्हें हम बता नहीं सकते।",
    one: "{count} व्यक्ति जिसे हम बता नहीं सकते।",
  },
  "crew.screen.unrecognisedBody":
    "आपका ऐप Vsolve के इस हिस्से से पुराना है, इसलिए हमें नहीं पता कि वे आपकी टीम में हैं या नहीं। इसे अपडेट करें, या शिफ्ट के लिए इस लिस्ट पर भरोसा करने से पहले सपोर्ट से बात करें।",
  "crew.toast.reinstated": "{name} फिर से आपकी टीम में शामिल हो गए।",
  "crew.toast.added": "{name} आपकी टीम में जोड़े गए।",
  "crew.toast.updated": "{name} अपडेट कर दिए गए।",

  "crew.roster.loading": "आपकी टीम लोड हो रही है",
  "crew.roster.emptyTitle": "अभी आपकी टीम में कोई नहीं है",
  "crew.roster.emptyDescription":
    "जिन लोगों को आप काम पर भेजते हैं उन्हें जोड़ें। हम देखते हैं कि कोई एक दिन में दो बार बुक न हो, किसी दूसरी एजेंसी के ज़रिए भी नहीं।",
  "crew.roster.addSomeone": "किसी को जोड़ें",
  "crew.roster.noSupervisorBold": "कोई अटेंडेंस दर्ज नहीं कर सकता।",
  "crew.roster.noSupervisorBody":
    "कम से कम एक व्यक्ति को सुपरवाइज़र बनाएं — हर दिन कितने लोग आए यह बताने वाले वही होते हैं।",
  "crew.roster.heading": "आपकी टीम ({count})",
  "crew.roster.supervisorBadge": "सुपरवाइज़र",
  "crew.roster.editDetails": "जानकारी बदलें",
  "crew.roster.genderGap": {
    other: "{count} लोगों का स्त्री/पुरुष विवरण दर्ज नहीं है।",
    one: "एक व्यक्ति का स्त्री/पुरुष विवरण दर्ज नहीं है।",
  },
  "crew.roster.genderGapBody":
    "इवेंट स्टाफ बुक करने वाले कस्टमर कुछ पुरुष और कुछ महिलाएं मांगते हैं, और Vsolve किसी को तभी गिन सकता है जब यह दर्ज हो। नीचे किसी को भी खोलकर इसे जोड़ें।",

  "crew.problem.nameTooShort": "वह नाम जोड़ें जिससे आपकी टीम इस व्यक्ति को जानती है।",
  "crew.problem.invalidPhone":
    "10 अंकों का मोबाइल नंबर डालें। यह पक्का करने के लिए इस्तेमाल होता है कि कोई डबल-बुक न हो।",

  "crew.form.title": "अपनी टीम में किसी को जोड़ें",
  "crew.form.nameLabel": "नाम",
  "crew.form.nameDescription": "आपकी टीम उन्हें जिस नाम से बुलाती है। शिफ्ट से पहले कस्टमर को यह नहीं दिखता।",
  "crew.form.phoneLabel": "मोबाइल नंबर",
  "crew.form.duplicateHintPrefix": "यह",
  "crew.form.duplicateHintSuffix":
    " जैसा लग रहा है, जो पहले से आपकी टीम में हैं। अगर यह कोई और है, तो आगे बढ़ें — हम पूरा नंबर जाँचते हैं।",
  "crew.form.supervisorHelp":
    "सुपरवाइज़र हर दिन टीम में कितने लोग आए यह पुष्टि करते हैं। आपको कम से कम एक चाहिए।",
  "crew.form.errorTitle": "हम उन्हें जोड़ नहीं सके",
  "crew.form.submit": "टीम में जोड़ें",
  "crew.form.adding": "जोड़ा जा रहा है",

  "crew.edit.title": "{name} को बदलें",
  "crew.edit.nameRequired": "उन्हें वह नाम दें जिससे आपकी टीम उन्हें पहचानेगी।",
  "crew.edit.errorTitle": "हम ये बदलाव सेव नहीं कर सके",
  "crew.edit.save": "बदलाव सेव करें",

  "crew.gender.notRecorded": "दर्ज नहीं है",
  "crew.gender.man": "पुरुष",
  "crew.gender.woman": "महिला",
  "crew.gender.other": "अन्य",
  "crew.gender.undisclosed": "बताना नहीं चाहते",
  "crew.gender.fieldLabel": "पुरुष या महिला",
  "crew.gender.fieldDescription":
    "इवेंट स्टाफ बुक करने वाले कस्टमर कुछ पुरुष और कुछ महिलाएं मांगते हैं। यह दर्ज होने पर ही Vsolve किसी को उस गिनती में शामिल कर सकता है।",


  "crew.toast.deleted": "आपकी सूची से मिटा दिया।",
  "crew.roster.removedSummary": "हटाए गए लोग ({count})",
  "crew.roster.removedHint":
    "वापस जोड़ने पर वे अपनी जानकारी के साथ फिर आपकी सूची में आ जाते हैं। मिटाने पर वे हमेशा के लिए हट जाते हैं — सिर्फ़ उनके लिए जिन्होंने कभी एक दिन भी काम नहीं किया।",
  "crew.roster.remove": "हटाएँ",
  "crew.roster.removing": "हटा रहे हैं",
  "crew.roster.removeConfirmTitle": "{name} को हटाएँ?",
  "crew.roster.removeConsequence":
    "दिन के लिए क्रू चुनते समय वे दिखेंगे नहीं। जो दिन वे काम कर चुके हैं उन पर असर नहीं पड़ेगा, और आप उन्हें कभी भी वापस जोड़ सकते हैं।",
  "crew.roster.addBack": "वापस जोड़ें",
  "crew.roster.addingBack": "जोड़ रहे हैं",
  "crew.roster.delete": "मिटाएँ",
  "crew.roster.deleting": "मिटा रहे हैं",
  "crew.roster.deleteConfirmTitle": "{name} को हमेशा के लिए मिटाएँ?",
  "crew.roster.deleteConsequence":
    "उनकी जानकारी आपकी सूची से मिट जाएगी। इसे वापस नहीं किया जा सकता।",
  "crew.roster.deleteHasHistory":
    "उन्होंने किसी ग्राहक के लिए एक दिन काम किया है, इसलिए वे इस सूची में रहेंगे।",
  "crew.form.phoneDigitsLabel": "मोबाइल नंबर के अंक",
  "crew.form.phoneDescription":
    "10 अंक, +91 के बिना। इससे हम देखते हैं कि एक ही दिन किसी को दो बार बुक न किया जाए।",
  "crew.form.phoneLockedNote":
    "यह नंबर बदला नहीं जा सकता। गलत हो तो इस व्यक्ति को हटाकर सही नंबर वाले को जोड़ें।",
  "crew.form.phoneProblem.empty": "10 अंकों का मोबाइल नंबर लिखें।",
  "crew.form.phoneProblem.tooShort": "मोबाइल नंबर 10 अंकों का होता है।",
  "crew.form.phoneProblem.badStart": "मोबाइल नंबर 6, 7, 8 या 9 से शुरू होता है।",
  "crew.form.supervisorLabel": "सुपरवाइज़र — हाज़िरी बता सकते हैं।",
};

export const catalogsByLocale: Record<Locale, Catalog> = {
  "en-IN": en,
  "te-IN": te,
  "hi-IN": hi,
};
