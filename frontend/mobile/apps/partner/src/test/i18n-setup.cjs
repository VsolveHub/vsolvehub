// Screens rendered on their own in tests read English, as a partner who chose English would.
const { setFallbackCatalog } = require("@vsolve/mobile-ui");
const { catalogs } = require("../i18n/catalogs");

setFallbackCatalog("en-IN", catalogs["en-IN"]);
