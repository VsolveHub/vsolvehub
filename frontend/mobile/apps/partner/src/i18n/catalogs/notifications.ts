import type { Catalog, Locale } from "@vsolve/mobile-ui";

/**
 * `features/notifications/**` (the bell, its panel, and the live booking
 * popups) and `features/presence/**` (going online/offline and its status
 * copy). Two domains in one file because the i18n stub for this slice is
 * singular — see `index.ts`, which merges every domain file regardless of
 * which one supplies a given key.
 */

const en: Catalog = {
  "notifications.whatsapp.heading": "WhatsApp and SMS",
  "notifications.whatsapp.hint": "Job confirmations, reminders and changes. Important ones also come by SMS.",
  "notifications.whatsapp.saveError": "We could not save that. Try again.",
  "notifications.whatsapp.cardTitle": "WhatsApp updates",
  "notifications.whatsapp.cardBody": "Confirmed jobs, payments and account decisions on your registered number.",
  "notifications.bell.ariaLabel.unknown": "Notifications",
  "notifications.bell.ariaLabel.none": "Notifications, nothing unread",
  "notifications.bell.ariaLabel.count": "Notifications, {count} unread",

  "notifications.panel.title": "Notifications",
  "notifications.panel.markAllRead": "Mark all read",
  "notifications.panel.markingAllRead": "Marking everything read",
  "notifications.panel.loading": "Loading your notifications",
  "notifications.panel.empty.title": "Nothing to read yet",
  "notifications.panel.empty.description":
    "Vsolve tells you here when a job is confirmed, when a customer answers, and when money moves. There is nothing you need to do.",
  "notifications.panel.truncated":
    "Only your most recent notices are shown here. Older ones stay on the job they belong to.",
  "notifications.row.unreadSr": "Unread. ",
  "notifications.row.clearTitle": "Clear notification",
  "notifications.row.clearAriaLabel": "Clear notification: {title}",
  "notifications.row.markRead": "Mark read",
  "notifications.row.markReadSr": ": {title}",
  "notifications.row.open": "Open",
  "notifications.row.openSr": ": {title}",
  "notifications.markReadRefusal.notFound.title": "That notice is no longer here",
  "notifications.markReadRefusal.notFound.message":
    "It was read somewhere else, or it has been cleared. Close and re-open this panel to see what is actually waiting.",
  "notifications.markReadRefusal.generic.title": "We could not mark that read",
  "notifications.markReadRefusal.generic.message":
    "Nothing has changed and the notice is still here. Try again in a moment.",

  "notifications.liveBooking.timer.label": "Time to respond",
  "notifications.liveBooking.timer.expired": "This window has closed. The job may have moved on.",
  "notifications.liveBooking.timer.running": "Accept or decline before the timer runs out.",
  "notifications.liveBooking.waitingCount":
    "{count} more waiting — answering this opens the next.",
  "notifications.liveBooking.decline": "Decline",
  "notifications.liveBooking.accept": "Accept",
  "notifications.liveBooking.accepting": "Accepting",
  "notifications.liveBooking.loadingServiceDetails": "Loading service details…",
  "notifications.liveBooking.service": "Service",

  "notifications.offerPopup.title": "New booking request",
  "notifications.offerPopup.description":
    "A customer just booked. Accept to take the job or decline to pass.",
  "notifications.offerPopup.actionNeeded.title": "Action needed now",
  "notifications.offerPopup.actionNeeded.message":
    "This offer expires soon. Another partner may take it if you wait.",
  "notifications.offerPopup.detailsUnavailable":
    "We could not load the service details. You can still accept or decline, or open Work to see the full booking.",
  "notifications.offerPopup.youReceive": "You receive (est.)",
  "notifications.offerPopup.updateError": "Could not update this offer",

  "notifications.fixedVisit.youReceive": "You receive",
  "notifications.fixedVisit.service": "Service",
  "notifications.fixedVisit.area": "Area",
  "notifications.fixedVisit.when": "When",
  "notifications.fixedVisit.onSite": "On site",
  "notifications.fixedVisit.durationMinutes": "{minutes} min",
  "notifications.fixedVisit.note":
    "The customer picked this time. Take it or pass — there is nothing to schedule.",

  "notifications.invitationPopup.description.fixedVisit":
    "A customer booked a visit time near you.",
  "notifications.invitationPopup.description.open":
    "A customer is waiting for your answer. Review the service and respond.",
  "notifications.invitationPopup.decline.fixedVisit": "Pass on this one",
  "notifications.invitationPopup.accepting.fixedVisit": "Taking it",
  "notifications.invitationPopup.accept.fixedVisit": "Take this visit",
  "notifications.invitationPopup.alert.title.fixedVisit": "First to take it gets it",
  "notifications.invitationPopup.alert.title.open": "New customer enquiry",
  "notifications.invitationPopup.alert.message.fixedVisit":
    "This visit was offered to other professionals too. Answer before the timer runs out.",
  "notifications.invitationPopup.alert.message.open":
    "Review the service below and accept to respond, or decline to release the slot.",
  "notifications.invitationPopup.aboutService": "About the service",
  "notifications.invitationPopup.detailsError.title": "Could not load full details",
  "notifications.invitationPopup.detailsError.message":
    "You can still accept or decline below. Open Work for the full enquiry if needed.",
  "notifications.invitationPopup.updateError.enquiry": "Could not update this enquiry",

  "presence.status.checking.label": "Checking",
  "presence.status.checking.detail": "Confirming whether you are still online.",
  "presence.status.offline.label": "Offline",
  "presence.status.offline.detail": "You will not be offered any jobs until you go online.",
  "presence.status.connecting.label": "Going online",
  "presence.status.connecting.detail":
    "Confirming your location with us. You are not receiving jobs yet.",
  "presence.status.online.label": "Online",
  "presence.status.online.detail": "You can be offered jobs in your area right now.",
  "presence.status.stale.label": "Connection lost",
  "presence.status.stale.detail":
    "We have not heard from your phone recently, so you may not be offered jobs. Check your signal.",
  "presence.status.locationDenied.label": "Location needed",
  "presence.status.locationDenied.detail":
    "We need your location to offer you nearby jobs. Allow location for this site, then go online again.",
  "presence.status.unknown.label": "Not sure",
  "presence.status.unknown.detail":
    "We could not confirm whether you are online. Do not rely on this — check again in a moment.",

  "presence.panel.heading": "Your availability",
  "presence.panel.consentNotice":
    "Accept the Partner agreements before going online — we record which version you agreed to alongside your location.",
  "presence.panel.areasError.title": "We could not load your areas",
  "presence.panel.areasError.message": "You are not online. Check your connection and try again.",
  "presence.panel.restoring": "Checking your last session…",
  "presence.panel.goOnline": "Go Online",
  "presence.panel.goingOnline": "Going online",
  "presence.panel.goOffline": "Go Offline",
  "presence.panel.goingOffline": "Going offline",
  "presence.panel.locationNote":
    "While you are online we keep a coarse location so we can offer you nearby work. It stops the moment you go offline.",

  "presence.driver.availabilityLabel": "Availability",
  "presence.driver.consentNotice": "Accept the Partner agreements before going online.",
  "presence.driver.goOfflineAria": "Go offline",
  "presence.driver.goOnlineAria": "Go online",
  "presence.driver.tapToGoOffline": "Tap to go offline",
  "presence.driver.tapToGoOnline": "Tap to go online",

  "presence.areas.more": "+{count} more",
  "presence.areas.dialogTitle": "Where you work",
  "presence.areas.dialogDescription": "When you are online, you get jobs from all these areas.",
  "presence.areas.needAnother": "Need another area? Talk to us and we will add it.",
  "presence.areas.none.title": "No working area yet",
  "presence.areas.none.message": "We will add your area when it opens. Then you can go online.",

  "presence.account.loading": "Loading your account…",
  "presence.paused.title": "No instant jobs until {date}",
  "presence.paused.body": "You missed booked jobs, so instant offers are paused for now. Jobs booked ahead still come to you.",
  "presence.state.checking.title": "Checking…",
  "presence.state.checking.detail": "Confirming whether you are still online.",
  "presence.state.connecting.title": "Going online…",
  "presence.state.connecting.detail": "Finding your location. You are not receiving jobs yet.",
  "presence.state.offline.title": "You're offline",
  "presence.state.offline.detail": "Go online to receive instant jobs.",
  "presence.state.missedOffers.title": "You're offline after two missed offers",
  "presence.state.missedOffers.detail": "Go online again when you are ready to take jobs.",
  "presence.state.sessionExpired.title": "Go online to receive jobs again",
  "presence.state.sessionExpired.detail": "Your last online session ended.",
  "presence.state.online.title": "🟢 You're online",
  "presence.state.online.detail": "Ready to receive instant jobs.",
  "presence.state.reconnecting.title": "Reconnecting…",
  "presence.state.reconnecting.detail": "Check your internet connection.",
  "presence.state.permissionMissing.title": "Allow location access to receive jobs",
  "presence.state.permissionMissing.detail": "Open settings and allow location for VSolveHub Partner.",
  "presence.state.gpsDisabled.title": "Turn on your phone's location",
  "presence.state.gpsDisabled.detail": "Instant jobs need your location. Turn it on in quick settings.",
  "presence.state.locationStale.title": "Refresh your location to receive jobs",
  "presence.state.locationStale.detail": "We have not had your location for a while. Keep location on and this app running.",
  "presence.state.dayOff.title": "Instant jobs are paused during your day off",
  "presence.state.dayOff.detail": "You stay online. Instant jobs start again on your next working day.",
  "presence.state.paused.title": "Instant jobs are paused",
  "presence.state.paused.detail": "Jobs booked ahead still come to you.",
  "presence.action.turnOnLocation": "Turn on location",
  "presence.panel.locating": "Finding your location",
  "presence.panel.startFailed.title": "Couldn't start location",
  "presence.panel.startFailed.message": "We could not keep your location on with the screen off, so you are still offline. Try again.",
  "presence.panel.startFailedOnline.message": "Location could not start in the background. Keep this screen open, or go offline and try again.",
  "presence.problem.denied.message": "Open settings and allow location for VSolveHub Partner, then tap Go Online again.",
  "presence.problem.off.title": "Location is turned off",
  "presence.problem.off.message": "Turn on location (GPS) in your phone’s quick settings, then tap Go Online again.",
  "presence.problem.notFound.title": "We could not find your location",
  "presence.problem.slow.message": "Your phone took too long to find you. Step near a window or outside and try again.",
  "presence.problem.unavailable.message": "Check that location is on for V Solve Hub Partner, then try again.",
  "presence.background.notificationTitle": "VSolveHub Partner",
  "presence.background.notificationBody": "You're online and available for instant jobs.",
};

const te: Catalog = {
  "notifications.whatsapp.heading": "WhatsApp మరియు SMS",
  "notifications.whatsapp.hint": "పని కన్ఫర్మేషన్లు, గుర్తుచేయడాలు, మార్పులు. ముఖ్యమైనవి SMSలో కూడా వస్తాయి.",
  "notifications.whatsapp.saveError": "సేవ్ కాలేదు. మళ్లీ ప్రయత్నించండి.",
  "notifications.whatsapp.cardTitle": "WhatsApp అప్‌డేట్‌లు",
  "notifications.whatsapp.cardBody": "కన్ఫర్మ్ అయిన పనులు, చెల్లింపులు మరియు అకౌంట్ నిర్ణయాలు మీ రిజిస్టర్ నంబర్‌కి వస్తాయి.",
  "notifications.bell.ariaLabel.unknown": "నోటిఫికేషన్లు",
  "notifications.bell.ariaLabel.none": "నోటిఫికేషన్లు, ఏదీ చదవనివి లేవు",
  "notifications.bell.ariaLabel.count": "నోటిఫికేషన్లు, {count} చదవనివి",

  "notifications.panel.title": "నోటిఫికేషన్లు",
  "notifications.panel.markAllRead": "అన్నీ చదివినట్లు చేయండి",
  "notifications.panel.markingAllRead": "అన్నింటినీ చదివినట్లు చేస్తోంది",
  "notifications.panel.loading": "మీ నోటిఫికేషన్లు లోడ్ అవుతున్నాయి",
  "notifications.panel.empty.title": "ఇంకా చదవడానికి ఏమీ లేదు",
  "notifications.panel.empty.description":
    "పని కన్ఫర్మ్ అయినప్పుడు, కస్టమర్ జవాబు ఇచ్చినప్పుడు, డబ్బు వచ్చినప్పుడు Vsolve ఇక్కడ చెప్తుంది. మీరు ఏమీ చేయక్కర్లేదు.",
  "notifications.panel.truncated":
    "ఇక్కడ మీ కొత్త నోటీసులు మాత్రమే కనిపిస్తాయి. పాతవి ఆ పని పేజీలోనే ఉంటాయి.",
  "notifications.row.unreadSr": "చదవలేదు. ",
  "notifications.row.clearTitle": "నోటిఫికేషన్ తీసివేయండి",
  "notifications.row.clearAriaLabel": "నోటిఫికేషన్ తీసివేయండి: {title}",
  "notifications.row.markRead": "చదివినట్లు చేయండి",
  "notifications.row.markReadSr": ": {title}",
  "notifications.row.open": "తెరవండి",
  "notifications.row.openSr": ": {title}",
  "notifications.markReadRefusal.notFound.title": "ఆ నోటీసు ఇక్కడ లేదు",
  "notifications.markReadRefusal.notFound.message":
    "అది వేరే చోట చదివారు, లేదా క్లియర్ అయింది. ఇప్పుడు ఏం ఉందో చూడటానికి ఈ ప్యానెల్ మూసి మళ్ళీ తెరవండి.",
  "notifications.markReadRefusal.generic.title": "మేము దాన్ని చదివినట్లు చేయలేకపోయాం",
  "notifications.markReadRefusal.generic.message":
    "ఏమీ మారలేదు, నోటీసు ఇంకా ఇక్కడే ఉంది. ఒక్క నిమిషంలో మళ్ళీ ప్రయత్నించండి.",

  "notifications.liveBooking.timer.label": "స్పందించడానికి సమయం",
  "notifications.liveBooking.timer.expired": "ఈ వ్యవధి ముగిసింది. పని ముందుకు వెళ్ళి ఉండవచ్చు.",
  "notifications.liveBooking.timer.running": "టైమర్ అయిపోయే లోపు ఒప్పుకోండి లేదా వద్దనండి.",
  "notifications.liveBooking.waitingCount":
    "{count} మరింత వేచి ఉన్నాయి — దీనికి సమాధానం ఇచ్చాక తర్వాతది తెరుచుకుంటుంది.",
  "notifications.liveBooking.decline": "వద్దు",
  "notifications.liveBooking.accept": "ఒప్పుకోండి",
  "notifications.liveBooking.accepting": "ఒప్పుకుంటోంది",
  "notifications.liveBooking.loadingServiceDetails": "సర్వీస్ వివరాలు లోడ్ అవుతున్నాయి…",
  "notifications.liveBooking.service": "సర్వీస్",

  "notifications.offerPopup.title": "కొత్త బుకింగ్ రిక్వెస్ట్",
  "notifications.offerPopup.description":
    "ఇప్పుడే ఒక కస్టమర్ బుక్ చేశారు. పని తీసుకోవాలంటే ఒప్పుకోండి, వద్దనుకుంటే వద్దు నొక్కండి.",
  "notifications.offerPopup.actionNeeded.title": "ఇప్పుడే చర్య అవసరం",
  "notifications.offerPopup.actionNeeded.message":
    "ఈ ఆఫర్ త్వరలో గడువు ముగుస్తుంది. మీరు వేచి ఉంటే మరో పార్ట్‌నర్ దీన్ని తీసుకోవచ్చు.",
  "notifications.offerPopup.detailsUnavailable":
    "సర్వీస్ వివరాలు లోడ్ కాలేదు. అయినా మీరు ఒప్పుకోవచ్చు లేదా వద్దనవచ్చు, లేదా పూర్తి బుకింగ్ చూడటానికి Work తెరవండి.",
  "notifications.offerPopup.youReceive": "మీకు వచ్చేది (అంచనా)",
  "notifications.offerPopup.updateError": "ఈ ఆఫర్‌ని అప్‌డేట్ చేయలేకపోయాం",

  "notifications.fixedVisit.youReceive": "మీకు వచ్చేది",
  "notifications.fixedVisit.service": "సర్వీస్",
  "notifications.fixedVisit.area": "ప్రాంతం",
  "notifications.fixedVisit.when": "ఎప్పుడు",
  "notifications.fixedVisit.onSite": "సైట్‌లో",
  "notifications.fixedVisit.durationMinutes": "{minutes} నిమి.",
  "notifications.fixedVisit.note":
    "కస్టమర్ ఈ సమయాన్ని ఎంచుకున్నారు. తీసుకోండి లేదా వదిలేయండి — షెడ్యూల్ చేయడానికి ఏమీ లేదు.",

  "notifications.invitationPopup.description.fixedVisit":
    "మీ దగ్గర్లో ఒక కస్టమర్ విజిట్ సమయాన్ని బుక్ చేశారు.",
  "notifications.invitationPopup.description.open":
    "ఒక కస్టమర్ మీ సమాధానం కోసం వేచి ఉన్నారు. సేవను చూసి స్పందించండి.",
  "notifications.invitationPopup.decline.fixedVisit": "ఈసారి వదిలేయండి",
  "notifications.invitationPopup.accepting.fixedVisit": "తీసుకుంటోంది",
  "notifications.invitationPopup.accept.fixedVisit": "ఈ విజిట్‌ని తీసుకోండి",
  "notifications.invitationPopup.alert.title.fixedVisit": "ముందుగా తీసుకున్నవారికే వస్తుంది",
  "notifications.invitationPopup.alert.title.open": "కొత్త కస్టమర్ ఎంక్వైరీ",
  "notifications.invitationPopup.alert.message.fixedVisit":
    "ఈ విజిట్‌ని ఇతర నిపుణులకు కూడా ఆఫర్ చేశారు. టైమర్ ముగిసేలోపు స్పందించండి.",
  "notifications.invitationPopup.alert.message.open":
    "కింద సర్వీస్ చూసి, స్పందించాలంటే ఒప్పుకోండి, లేదా స్లాట్ వదిలేయాలంటే వద్దనండి.",
  "notifications.invitationPopup.aboutService": "సర్వీస్ గురించి",
  "notifications.invitationPopup.detailsError.title": "పూర్తి వివరాలు లోడ్ చేయలేకపోయాం",
  "notifications.invitationPopup.detailsError.message":
    "అయినా మీరు కింద ఒప్పుకోవచ్చు లేదా వద్దనవచ్చు. కావాలంటే పూర్తి ఎంక్వైరీ కోసం Work తెరవండి.",
  "notifications.invitationPopup.updateError.enquiry": "ఈ ఎంక్వైరీని అప్‌డేట్ చేయలేకపోయాం",

  "presence.status.checking.label": "చూస్తున్నాం",
  "presence.status.checking.detail": "మీరు ఇంకా ఆన్‌లైన్‌లో ఉన్నారో లేదో చూస్తున్నాం.",
  "presence.status.offline.label": "ఆఫ్‌లైన్",
  "presence.status.offline.detail": "మీరు ఆన్‌లైన్‌కి వెళ్ళే వరకు మీకు ఏ పనులూ ఆఫర్ చేయబడవు.",
  "presence.status.connecting.label": "ఆన్‌లైన్‌కి వెళ్తోంది",
  "presence.status.connecting.detail":
    "మీ లొకేషన్ కన్ఫర్మ్ చేస్తున్నాం. మీకు ఇంకా పనులు రావడం లేదు.",
  "presence.status.online.label": "ఆన్‌లైన్",
  "presence.status.online.detail": "ఇప్పుడు మీ ప్రాంతంలో మీకు పనులు ఆఫర్ చేయవచ్చు.",
  "presence.status.stale.label": "కనెక్షన్ తెగిపోయింది",
  "presence.status.stale.detail":
    "కొంతసేపటి నుంచి మీ ఫోన్ నుంచి మాకు సిగ్నల్ రాలేదు, అందుకే మీకు పనులు రాకపోవచ్చు. మీ సిగ్నల్ చూసుకోండి.",
  "presence.status.locationDenied.label": "లోకేషన్ కావాలి",
  "presence.status.locationDenied.detail":
    "దగ్గర్లో పనులు ఆఫర్ చేయడానికి మీ లోకేషన్ కావాలి. ఈ సైట్ కోసం లోకేషన్‌ని అనుమతించి, మళ్ళీ ఆన్‌లైన్‌కి వెళ్ళండి.",
  "presence.status.unknown.label": "ఖచ్చితంగా తెలియదు",
  "presence.status.unknown.detail":
    "మీరు ఆన్‌లైన్‌లో ఉన్నారో లేదో కన్ఫర్మ్ కాలేదు. దీన్ని నమ్మకండి — కాసేపట్లో మళ్ళీ చూడండి.",

  "presence.panel.heading": "మీ లభ్యత",
  "presence.panel.consentNotice":
    "ఆన్‌లైన్‌కి వెళ్ళే ముందు పార్ట్‌నర్ అగ్రిమెంట్లు ఒప్పుకోండి — మీరు ఏ వెర్షన్ ఒప్పుకున్నారో మీ లొకేషన్‌తో పాటు రికార్డ్ చేస్తాం.",
  "presence.panel.areasError.title": "మేము మీ ప్రాంతాలను లోడ్ చేయలేకపోయాం",
  "presence.panel.areasError.message": "మీరు ఆన్‌లైన్‌లో లేరు. మీ కనెక్షన్‌ని చూసి మళ్ళీ ప్రయత్నించండి.",
  "presence.panel.restoring": "మీ చివరి సెషన్‌ని చూస్తున్నాం…",
  "presence.panel.goOnline": "ఆన్‌లైన్‌కి వెళ్ళండి",
  "presence.panel.goingOnline": "ఆన్‌లైన్‌కి వెళ్తోంది",
  "presence.panel.goOffline": "ఆఫ్‌లైన్‌కి వెళ్ళండి",
  "presence.panel.goingOffline": "ఆఫ్‌లైన్‌కి వెళ్తోంది",
  "presence.panel.locationNote":
    "మీరు ఆన్‌లైన్‌లో ఉన్నప్పుడు, దగ్గర్లో పని అందించడానికి మేము ఒక సాధారణ లోకేషన్‌ని ఉంచుతాం. మీరు ఆఫ్‌లైన్‌కి వెళ్ళిన వెంటనే అది ఆగిపోతుంది.",

  "presence.driver.availabilityLabel": "లభ్యత",
  "presence.driver.consentNotice": "ఆన్‌లైన్‌కి వెళ్ళే ముందు పార్ట్‌నర్ అగ్రిమెంట్లు ఒప్పుకోండి.",
  "presence.driver.goOfflineAria": "ఆఫ్‌లైన్‌కి వెళ్ళండి",
  "presence.driver.goOnlineAria": "ఆన్‌లైన్‌కి వెళ్ళండి",
  "presence.driver.tapToGoOffline": "ఆఫ్‌లైన్‌కి వెళ్ళడానికి నొక్కండి",
  "presence.driver.tapToGoOnline": "ఆన్‌లైన్‌కి వెళ్ళడానికి నొక్కండి",

  "presence.areas.more": "+ ఇంకా {count}",
  "presence.areas.dialogTitle": "మీరు పని చేసే ఏరియాలు",
  "presence.areas.dialogDescription": "మీరు ఆన్‌లైన్‌లో ఉన్నప్పుడు ఈ అన్ని ఏరియాల నుంచి మీకు పనులు వస్తాయి.",
  "presence.areas.needAnother": "ఇంకో ఏరియా కావాలా? మాతో మాట్లాడండి, మేము జోడిస్తాం.",
  "presence.areas.none.title": "ఇంకా పని ఏరియా లేదు",
  "presence.areas.none.message": "మీ ఏరియా మొదలైనప్పుడు మేము జోడిస్తాం. అప్పుడు మీరు ఆన్‌లైన్ అవ్వొచ్చు.",

  "presence.account.loading": "మీ అకౌంట్ లోడ్ అవుతోంది…",
  "presence.paused.title": "{date} వరకు ఇన్‌స్టంట్ పనులు రావు",
  "presence.paused.body": "మీరు బుక్ అయిన పనులకు వెళ్లలేదు, అందుకే ఇన్‌స్టంట్ ఆఫర్లు కొంతకాలం ఆపాము. ముందుగా బుక్ అయిన పనులు మాత్రం వస్తాయి.",
  "presence.state.checking.title": "చూస్తున్నాం…",
  "presence.state.checking.detail": "మీరు ఇంకా ఆన్‌లైన్‌లో ఉన్నారో లేదో చూస్తున్నాం.",
  "presence.state.connecting.title": "ఆన్‌లైన్‌కి వెళ్తోంది…",
  "presence.state.connecting.detail": "మీ లొకేషన్ చూస్తున్నాం. ఇంకా మీకు పనులు రావడం లేదు.",
  "presence.state.offline.title": "మీరు ఆఫ్‌లైన్‌లో ఉన్నారు",
  "presence.state.offline.detail": "తక్షణ పనులు పొందడానికి ఆన్‌లైన్‌కి వెళ్ళండి.",
  "presence.state.missedOffers.title": "రెండు ఆఫర్లు మిస్ అయ్యాయి, అందుకే మీరు ఆఫ్‌లైన్‌లో ఉన్నారు",
  "presence.state.missedOffers.detail": "పనులు తీసుకోవడానికి సిద్ధంగా ఉన్నప్పుడు మళ్ళీ ఆన్‌లైన్‌కి వెళ్ళండి.",
  "presence.state.sessionExpired.title": "మళ్ళీ పనులు పొందడానికి ఆన్‌లైన్‌కి వెళ్ళండి",
  "presence.state.sessionExpired.detail": "మీ చివరి ఆన్‌లైన్ సెషన్ ముగిసింది.",
  "presence.state.online.title": "🟢 మీరు ఆన్‌లైన్‌లో ఉన్నారు",
  "presence.state.online.detail": "తక్షణ పనులు పొందడానికి సిద్ధంగా ఉన్నారు.",
  "presence.state.reconnecting.title": "మళ్ళీ కనెక్ట్ అవుతోంది…",
  "presence.state.reconnecting.detail": "మీ ఇంటర్నెట్ కనెక్షన్ చూడండి.",
  "presence.state.permissionMissing.title": "పనులు పొందడానికి లొకేషన్ అనుమతి ఇవ్వండి",
  "presence.state.permissionMissing.detail": "సెట్టింగ్స్ తెరిచి VSolveHub Partnerకు లొకేషన్ అనుమతి ఇవ్వండి.",
  "presence.state.gpsDisabled.title": "మీ ఫోన్ లొకేషన్ ఆన్ చేయండి",
  "presence.state.gpsDisabled.detail": "తక్షణ పనులకు మీ లొకేషన్ కావాలి. క్విక్ సెట్టింగ్స్‌లో ఆన్ చేయండి.",
  "presence.state.locationStale.title": "పనులు పొందడానికి మీ లొకేషన్ రిఫ్రెష్ చేయండి",
  "presence.state.locationStale.detail": "కొంతసేపటి నుంచి మీ లొకేషన్ రాలేదు. లొకేషన్ ఆన్‌లో ఉంచి ఈ యాప్‌ను నడుస్తూ ఉంచండి.",
  "presence.state.dayOff.title": "మీ సెలవు రోజున తక్షణ పనులు ఆగుతాయి",
  "presence.state.dayOff.detail": "మీరు ఆన్‌లైన్‌లోనే ఉంటారు. మీ తదుపరి పని రోజున తక్షణ పనులు మళ్ళీ మొదలవుతాయి.",
  "presence.state.paused.title": "తక్షణ పనులు ఆగాయి",
  "presence.state.paused.detail": "ముందుగా బుక్ అయిన పనులు మాత్రం వస్తాయి.",
  "presence.action.turnOnLocation": "లొకేషన్ ఆన్ చేయండి",
  "presence.panel.locating": "మీ లొకేషన్ చూస్తున్నాం",
  "presence.panel.startFailed.title": "లొకేషన్ మొదలవ్వలేదు",
  "presence.panel.startFailed.message": "స్క్రీన్ ఆఫ్‌లో ఉన్నప్పుడు మీ లొకేషన్ ఆన్‌లో ఉంచలేకపోయాం, అందుకే మీరు ఇంకా ఆఫ్‌లైన్‌లో ఉన్నారు. మళ్ళీ ప్రయత్నించండి.",
  "presence.panel.startFailedOnline.message": "బ్యాక్‌గ్రౌండ్‌లో లొకేషన్ మొదలవ్వలేదు. ఈ స్క్రీన్ తెరిచి ఉంచండి, లేదా ఆఫ్‌లైన్‌కి వెళ్ళి మళ్ళీ ప్రయత్నించండి.",
  "presence.problem.denied.message": "సెట్టింగ్స్ తెరిచి VSolveHub Partnerకు లొకేషన్ అనుమతి ఇచ్చి, మళ్ళీ ఆన్‌లైన్‌కి వెళ్ళండి నొక్కండి.",
  "presence.problem.off.title": "లొకేషన్ ఆఫ్‌లో ఉంది",
  "presence.problem.off.message": "మీ ఫోన్ క్విక్ సెట్టింగ్స్‌లో లొకేషన్ (GPS) ఆన్ చేసి, మళ్ళీ ఆన్‌లైన్‌కి వెళ్ళండి నొక్కండి.",
  "presence.problem.notFound.title": "మీ లొకేషన్ కనిపించలేదు",
  "presence.problem.slow.message": "మీ ఫోన్‌కు లొకేషన్ దొరకడానికి చాలా సమయం పట్టింది. కిటికీ దగ్గరకు లేదా బయటకు వెళ్ళి మళ్ళీ ప్రయత్నించండి.",
  "presence.problem.unavailable.message": "V Solve Hub Partnerకు లొకేషన్ ఆన్‌లో ఉందో చూసి మళ్ళీ ప్రయత్నించండి.",
  "presence.background.notificationTitle": "VSolve Hub పార్ట్‌నర్",
  "presence.background.notificationBody": "మీరు ఆన్‌లైన్‌లో ఉన్నారు, తక్షణ పనులకు అందుబాటులో ఉన్నారు.",
};

const hi: Catalog = {
  "notifications.whatsapp.heading": "WhatsApp और SMS",
  "notifications.whatsapp.hint": "काम की पुष्टि, याद दिलाना और बदलाव। ज़रूरी बातें SMS पर भी आती हैं।",
  "notifications.whatsapp.saveError": "सेव नहीं हुआ। फिर से कोशिश करें।",
  "notifications.whatsapp.cardTitle": "WhatsApp अपडेट",
  "notifications.whatsapp.cardBody": "कन्फर्म हुए काम, भुगतान और अकाउंट के फ़ैसले आपके रजिस्टर्ड नंबर पर।",
  "notifications.bell.ariaLabel.unknown": "नोटिफ़िकेशन",
  "notifications.bell.ariaLabel.none": "नोटिफ़िकेशन, कोई नया नहीं",
  "notifications.bell.ariaLabel.count": "नोटिफ़िकेशन, {count} नए",

  "notifications.panel.title": "नोटिफ़िकेशन",
  "notifications.panel.markAllRead": "सभी को पढ़ा हुआ चिह्नित करें",
  "notifications.panel.markingAllRead": "सभी को पढ़ा हुआ चिह्नित किया जा रहा है",
  "notifications.panel.loading": "आपके नोटिफ़िकेशन लोड हो रहे हैं",
  "notifications.panel.empty.title": "अभी पढ़ने के लिए कुछ नहीं है",
  "notifications.panel.empty.description":
    "जब कोई काम कन्फर्म होता है, कस्टमर जवाब देता है, या पैसा आता है, तो Vsolve आपको यहां बताता है। आपको कुछ करने की ज़रूरत नहीं है।",
  "notifications.panel.truncated":
    "यहां सिर्फ़ आपके नए नोटिफ़िकेशन दिखते हैं। पुराने उसी काम के पेज पर रहते हैं।",
  "notifications.row.unreadSr": "अपठित। ",
  "notifications.row.clearTitle": "नोटिफ़िकेशन हटाएं",
  "notifications.row.clearAriaLabel": "नोटिफ़िकेशन हटाएं: {title}",
  "notifications.row.markRead": "पढ़ा हुआ चिह्नित करें",
  "notifications.row.markReadSr": ": {title}",
  "notifications.row.open": "खोलें",
  "notifications.row.openSr": ": {title}",
  "notifications.markReadRefusal.notFound.title": "वो नोटिफ़िकेशन अब यहां नहीं है",
  "notifications.markReadRefusal.notFound.message":
    "इसे कहीं और पढ़ा गया है, या हटा दिया गया है। अभी क्या इंतज़ार में है, यह देखने के लिए इस पैनल को बंद करें और फिर से खोलें।",
  "notifications.markReadRefusal.generic.title": "हम उसे पढ़ा हुआ चिह्नित नहीं कर सके",
  "notifications.markReadRefusal.generic.message":
    "कुछ नहीं बदला, नोटिफ़िकेशन अभी भी यहां है। थोड़ी देर में फिर कोशिश करें।",

  "notifications.liveBooking.timer.label": "जवाब देने का समय",
  "notifications.liveBooking.timer.expired": "यह विंडो बंद हो गई है। यह काम किसी और को मिल गया होगा।",
  "notifications.liveBooking.timer.running": "टाइमर खत्म होने से पहले मंज़ूर करें या मना करें।",
  "notifications.liveBooking.waitingCount":
    "{count} और इंतज़ार में हैं — इसका जवाब देने पर अगला खुलेगा।",
  "notifications.liveBooking.decline": "मना करें",
  "notifications.liveBooking.accept": "मंज़ूर करें",
  "notifications.liveBooking.accepting": "मंज़ूर किया जा रहा है",
  "notifications.liveBooking.loadingServiceDetails": "सर्विस की जानकारी लोड हो रही है…",
  "notifications.liveBooking.service": "सर्विस",

  "notifications.offerPopup.title": "नई बुकिंग रिक्वेस्ट",
  "notifications.offerPopup.description":
    "एक कस्टमर ने अभी बुक किया है। काम लेने के लिए मंज़ूर करें, या छोड़ने के लिए मना करें।",
  "notifications.offerPopup.actionNeeded.title": "अभी कार्रवाई ज़रूरी है",
  "notifications.offerPopup.actionNeeded.message":
    "यह ऑफ़र जल्द ही खत्म हो जाएगा। आपके इंतज़ार करने पर कोई और पार्टनर इसे ले सकता है।",
  "notifications.offerPopup.detailsUnavailable":
    "सर्विस की जानकारी लोड नहीं हो सकी। आप फिर भी मंज़ूर या मना कर सकते हैं, या पूरी बुकिंग देखने के लिए Work खोलें।",
  "notifications.offerPopup.youReceive": "आपको मिलेगा (अनुमानित)",
  "notifications.offerPopup.updateError": "इस ऑफ़र को अपडेट नहीं कर सके",

  "notifications.fixedVisit.youReceive": "आपको मिलेगा",
  "notifications.fixedVisit.service": "सर्विस",
  "notifications.fixedVisit.area": "क्षेत्र",
  "notifications.fixedVisit.when": "कब",
  "notifications.fixedVisit.onSite": "साइट पर",
  "notifications.fixedVisit.durationMinutes": "{minutes} मिनट",
  "notifications.fixedVisit.note":
    "कस्टमर ने यह समय चुना है। लें या छोड़ें — शेड्यूल करने को कुछ नहीं है।",

  "notifications.invitationPopup.description.fixedVisit":
    "आपके पास एक कस्टमर ने विज़िट का समय बुक किया है।",
  "notifications.invitationPopup.description.open":
    "एक कस्टमर आपके जवाब का इंतज़ार कर रहा है। सर्विस देखें और जवाब दें।",
  "notifications.invitationPopup.decline.fixedVisit": "इस बार छोड़ दें",
  "notifications.invitationPopup.accepting.fixedVisit": "लिया जा रहा है",
  "notifications.invitationPopup.accept.fixedVisit": "यह विज़िट लें",
  "notifications.invitationPopup.alert.title.fixedVisit": "जो पहले ले, उसे मिलेगा",
  "notifications.invitationPopup.alert.title.open": "नई कस्टमर पूछताछ",
  "notifications.invitationPopup.alert.message.fixedVisit":
    "यह विज़िट दूसरे पेशेवरों को भी ऑफ़र की गई है। टाइमर खत्म होने से पहले जवाब दें।",
  "notifications.invitationPopup.alert.message.open":
    "नीचे सर्विस देखें, जवाब देने के लिए मंज़ूर करें, या स्लॉट छोड़ने के लिए मना करें।",
  "notifications.invitationPopup.aboutService": "सर्विस के बारे में",
  "notifications.invitationPopup.detailsError.title": "पूरी जानकारी लोड नहीं हो सकी",
  "notifications.invitationPopup.detailsError.message":
    "आप फिर भी नीचे मंज़ूर या मना कर सकते हैं। ज़रूरत हो तो पूरी एन्क्वायरी के लिए Work खोलें।",
  "notifications.invitationPopup.updateError.enquiry": "इस पूछताछ को अपडेट नहीं कर सके",

  "presence.status.checking.label": "जांच रहे हैं",
  "presence.status.checking.detail": "देख रहे हैं कि आप अभी भी ऑनलाइन हैं या नहीं।",
  "presence.status.offline.label": "ऑफ़लाइन",
  "presence.status.offline.detail": "ऑनलाइन जाने तक आपको कोई काम ऑफ़र नहीं किया जाएगा।",
  "presence.status.connecting.label": "ऑनलाइन जा रहे हैं",
  "presence.status.connecting.detail":
    "आपकी लोकेशन कन्फर्म कर रहे हैं। अभी आपको काम नहीं मिल रहे।",
  "presence.status.online.label": "ऑनलाइन",
  "presence.status.online.detail": "अभी आपके क्षेत्र में आपको काम ऑफ़र किए जा सकते हैं।",
  "presence.status.stale.label": "कनेक्शन टूट गया",
  "presence.status.stale.detail":
    "हमें आपके फ़ोन से हाल ही में कोई जवाब नहीं मिला है, इसलिए आपको काम ऑफ़र नहीं हो सकते। अपना सिग्नल जांचें।",
  "presence.status.locationDenied.label": "लोकेशन चाहिए",
  "presence.status.locationDenied.detail":
    "आपके पास के काम दिखाने के लिए हमें आपकी लोकेशन चाहिए। इस साइट के लिए लोकेशन की अनुमति दें, फिर से ऑनलाइन जाएं।",
  "presence.status.unknown.label": "पता नहीं",
  "presence.status.unknown.detail":
    "आप ऑनलाइन हैं या नहीं, यह कन्फर्म नहीं हो सका। इस पर भरोसा न करें — थोड़ी देर में फिर देखें।",

  "presence.panel.heading": "आपकी उपलब्धता",
  "presence.panel.consentNotice":
    "ऑनलाइन जाने से पहले पार्टनर एग्रीमेंट मंज़ूर करें — आपने कौन सा वर्शन मंज़ूर किया, यह हम आपकी लोकेशन के साथ रिकॉर्ड करते हैं।",
  "presence.panel.areasError.title": "हम आपके क्षेत्र लोड नहीं कर सके",
  "presence.panel.areasError.message": "आप ऑनलाइन नहीं हैं। अपना कनेक्शन देखें और फिर से कोशिश करें।",
  "presence.panel.restoring": "आपका पिछला सेशन जांचा जा रहा है…",
  "presence.panel.goOnline": "ऑनलाइन जाएं",
  "presence.panel.goingOnline": "ऑनलाइन जा रहे हैं",
  "presence.panel.goOffline": "ऑफ़लाइन जाएं",
  "presence.panel.goingOffline": "ऑफ़लाइन जा रहे हैं",
  "presence.panel.locationNote":
    "जब तक आप ऑनलाइन हैं, हम आपको पास का काम दिखाने के लिए एक अनुमानित लोकेशन रखते हैं। ऑफ़लाइन जाते ही यह बंद हो जाता है।",

  "presence.driver.availabilityLabel": "उपलब्धता",
  "presence.driver.consentNotice": "ऑनलाइन जाने से पहले पार्टनर एग्रीमेंट मंज़ूर करें।",
  "presence.driver.goOfflineAria": "ऑफ़लाइन जाएं",
  "presence.driver.goOnlineAria": "ऑनलाइन जाएं",
  "presence.driver.tapToGoOffline": "ऑफ़लाइन जाने के लिए टैप करें",
  "presence.driver.tapToGoOnline": "ऑनलाइन जाने के लिए टैप करें",

  "presence.areas.more": "+{count} और",
  "presence.areas.dialogTitle": "आप कहाँ काम करते हैं",
  "presence.areas.dialogDescription": "ऑनलाइन रहने पर आपको इन सभी एरिया से काम मिलेंगे।",
  "presence.areas.needAnother": "और एरिया चाहिए? हमसे बात करें, हम जोड़ देंगे।",
  "presence.areas.none.title": "अभी कोई काम का एरिया नहीं",
  "presence.areas.none.message": "आपका एरिया शुरू होते ही हम उसे जोड़ देंगे। तब आप ऑनलाइन हो सकेंगे।",

  "presence.account.loading": "आपका अकाउंट लोड हो रहा है…",
  "presence.paused.title": "{date} तक इंस्टेंट काम नहीं मिलेंगे",
  "presence.paused.body": "आप बुक हुए कामों पर नहीं गए, इसलिए इंस्टेंट ऑफर अभी रोके गए हैं। पहले से बुक काम आपको मिलते रहेंगे।",
  "presence.state.checking.title": "जांच रहे हैं…",
  "presence.state.checking.detail": "देख रहे हैं कि आप अभी भी ऑनलाइन हैं या नहीं।",
  "presence.state.connecting.title": "ऑनलाइन जा रहे हैं…",
  "presence.state.connecting.detail": "आपकी लोकेशन ढूंढ रहे हैं। अभी आपको काम नहीं मिल रहे हैं।",
  "presence.state.offline.title": "आप ऑफ़लाइन हैं",
  "presence.state.offline.detail": "तुरंत मिलने वाले काम पाने के लिए ऑनलाइन जाएँ।",
  "presence.state.missedOffers.title": "दो ऑफ़र छूटने के बाद आप ऑफ़लाइन हैं",
  "presence.state.missedOffers.detail": "काम लेने के लिए तैयार हों तो फिर से ऑनलाइन जाएँ।",
  "presence.state.sessionExpired.title": "फिर से काम पाने के लिए ऑनलाइन जाएँ",
  "presence.state.sessionExpired.detail": "आपका पिछला ऑनलाइन सेशन खत्म हो गया।",
  "presence.state.online.title": "🟢 आप ऑनलाइन हैं",
  "presence.state.online.detail": "तुरंत मिलने वाले काम पाने के लिए तैयार।",
  "presence.state.reconnecting.title": "फिर से कनेक्ट हो रहे हैं…",
  "presence.state.reconnecting.detail": "अपना इंटरनेट कनेक्शन देखें।",
  "presence.state.permissionMissing.title": "काम पाने के लिए लोकेशन की अनुमति दें",
  "presence.state.permissionMissing.detail": "सेटिंग्स खोलें और VSolveHub Partner को लोकेशन की अनुमति दें।",
  "presence.state.gpsDisabled.title": "अपने फ़ोन की लोकेशन चालू करें",
  "presence.state.gpsDisabled.detail": "तुरंत मिलने वाले कामों के लिए आपकी लोकेशन ज़रूरी है। क्विक सेटिंग्स में इसे चालू करें।",
  "presence.state.locationStale.title": "काम पाने के लिए अपनी लोकेशन रीफ़्रेश करें",
  "presence.state.locationStale.detail": "कुछ समय से आपकी लोकेशन नहीं मिली है। लोकेशन चालू रखें और यह ऐप चलने दें।",
  "presence.state.dayOff.title": "छुट्टी के दिन तुरंत मिलने वाले काम रुके रहते हैं",
  "presence.state.dayOff.detail": "आप ऑनलाइन रहेंगे। अगले काम के दिन से तुरंत मिलने वाले काम फिर शुरू होंगे।",
  "presence.state.paused.title": "तुरंत मिलने वाले काम रुके हैं",
  "presence.state.paused.detail": "पहले से बुक हुए काम आपको मिलते रहेंगे।",
  "presence.action.turnOnLocation": "लोकेशन चालू करें",
  "presence.panel.locating": "आपकी लोकेशन ढूंढ रहे हैं",
  "presence.panel.startFailed.title": "लोकेशन शुरू नहीं हो सकी",
  "presence.panel.startFailed.message": "स्क्रीन बंद होने पर हम आपकी लोकेशन चालू नहीं रख सके, इसलिए आप अभी भी ऑफ़लाइन हैं। फिर से कोशिश करें।",
  "presence.panel.startFailedOnline.message": "बैकग्राउंड में लोकेशन शुरू नहीं हो सकी। यह स्क्रीन खुली रखें, या ऑफ़लाइन जाकर फिर से कोशिश करें।",
  "presence.problem.denied.message": "सेटिंग्स खोलें, VSolveHub Partner को लोकेशन की अनुमति दें, फिर दोबारा ऑनलाइन जाएँ दबाएँ।",
  "presence.problem.off.title": "लोकेशन बंद है",
  "presence.problem.off.message": "फ़ोन की क्विक सेटिंग्स में लोकेशन (GPS) चालू करें, फिर दोबारा ऑनलाइन जाएँ दबाएँ।",
  "presence.problem.notFound.title": "आपकी लोकेशन नहीं मिल सकी",
  "presence.problem.slow.message": "आपके फ़ोन को लोकेशन ढूंढने में बहुत समय लगा। खिड़की के पास या बाहर जाकर फिर से कोशिश करें।",
  "presence.problem.unavailable.message": "देखें कि V Solve Hub Partner के लिए लोकेशन चालू है, फिर से कोशिश करें।",
  "presence.background.notificationTitle": "VSolve Hub पार्टनर",
  "presence.background.notificationBody": "आप ऑनलाइन हैं और तुरंत मिलने वाले कामों के लिए उपलब्ध हैं।",
};

export const catalogsByLocale: Record<Locale, Catalog> = {
  "en-IN": en,
  "te-IN": te,
  "hi-IN": hi,
};
