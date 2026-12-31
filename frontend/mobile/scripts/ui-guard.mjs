#!/usr/bin/env node
// Keeps the apps to the design system (owner decision 2026-11-30: responsive, nothing cut short).
//
// It counts, per file, the patterns below and compares them with ui-guard-baseline.json. A file
// may only go down, never up: new code follows the rules, and old screens are fixed journey by
// journey. After fixing a screen, run `node scripts/ui-guard.mjs --update` and commit the lower
// baseline with the fix.
//
//   node scripts/ui-guard.mjs              check all of customer, partner and ui
//   node scripts/ui-guard.mjs customer     check one (customer | partner | ui)
//   node scripts/ui-guard.mjs --update     write today's counts as the new baseline
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const MOBILE = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE = join(MOBILE, "scripts", "ui-guard-baseline.json");
const SCOPES = {
  customer: ["apps/customer/app", "apps/customer/src"],
  partner: ["apps/partner/app", "apps/partner/src"],
  ui: ["packages/ui/src"],
};
// The colour values themselves live here.
const SKIP_FILES = new Set(["packages/ui/src/tokens.ts"]);
// Owner directives, 3 and 4 December 2026: these screens look exactly like the website at phone
// width, so they use the website's text sizes and its line limits (line-clamp → numberOfLines).
// A path ending in "/" covers its whole folder.
const WEB_PARITY_PATHS = [
  // Owner-directed Partner Stays shell and dock parity, 17 December 2026.
  "apps/partner/app/(app)/(tabs)/_layout.tsx",
  // Owner-directed Money, notifications and Me parity, 7 December 2026.
  "apps/partner/src/features/earnings/view/",
  "apps/partner/src/features/session/view/me-home.tsx",
  "apps/partner/src/features/notifications/view/partner-push-preferences-screen.tsx",
  // Owner-directed account page parity: /me/profile, /me/documents and /me/language look exactly
  // like the website's.
  "apps/partner/src/features/profile/view/profile-panel.tsx",
  "apps/partner/src/features/profile/view/edit-location-dialog.tsx",
  "apps/partner/src/features/profile/view/partner-documents-view.tsx",
  "apps/partner/src/features/session/view/language-picker.tsx",
  "apps/partner/src/features/notifications/view/notification-panel.tsx",
  // Owner-directed Partner Stays parity: preserve the website's exact scale and truncation.
  "apps/partner/src/features/stays/",
  "apps/partner/app/(app)/(tabs)/stays/",
  "apps/customer/src/features/catalog/view/category-screen.tsx",
  "apps/customer/src/features/browse/",
  "apps/customer/src/features/rentals/",
  "apps/customer/src/features/stays/",
  "apps/customer/app/(tabs)/rentals/",
  "apps/customer/app/(tabs)/stays/",
  // Customer listings use the website's phone-width job-card typography.
  "apps/customer/src/features/listings/view/job-card.tsx",
  "apps/customer/src/features/listings/view/listings-browse-screen.tsx",
  // Owner approval, 8 December 2026: the service page, the header and tab bar, and the cart's
  // "Add to the same visit" cards.
  "apps/customer/app/(tabs)/_layout.tsx",
  "apps/customer/src/features/cart/view/cart-suggestions.tsx",
  "apps/customer/src/features/catalog/view/process-steps.tsx",
  "apps/customer/src/features/catalog/view/promo-banners.tsx",
  "apps/customer/src/features/catalog/view/service-detail-sections.tsx",
  "apps/customer/src/features/catalog/view/service-screen.tsx",
  // The service sheet and page sections added 20 December 2026 (tools, keep ready, cancellation,
  // common questions): the website's 11-13px tile labels, table rows and question rows.
  "apps/customer/src/features/catalog/view/icon-tile-grid.tsx",
  "apps/customer/src/features/catalog/view/cancellation-terms.tsx",
  "apps/customer/src/features/catalog/view/service-faq-preview.tsx",
  // Customer account pages, ported from the website's (Rajesh, 9 December 2026): its 10-11px
  // badges and captions, and the wallet's one-line transaction note.
  "apps/customer/src/features/account/view/account-page-shell.tsx",
  "apps/customer/src/features/account/view/coins-screen.tsx",
  "apps/customer/src/features/account/view/referral-screen.tsx",
  "apps/customer/src/features/account/view/wallet-screen.tsx",
];
// The website's account pages use their own status palette (emerald, amber, rose, blue, purple, teal), so
// these files keep it too. Only these files: every other parity screen stays on the theme.
const WEB_PARITY_COLOUR_PATHS = new Set([
  "apps/partner/src/features/notifications/view/partner-push-preferences-screen.tsx",
  "apps/partner/src/features/session/view/me-home.tsx",
  "apps/partner/src/features/profile/view/profile-panel.tsx",
  "apps/partner/src/features/profile/view/edit-location-dialog.tsx",
  "apps/partner/src/features/profile/view/partner-documents-view.tsx",
  "apps/partner/src/features/session/view/language-picker.tsx",
  // Customer account pages: the website's wallet, coins, referral, address and message pages
  // use the same status palette. Their other colours are named in src/lib/site-colors.js.
  "apps/customer/src/features/account/view/account-kit.tsx",
  "apps/customer/src/features/account/view/address-book.tsx",
  "apps/customer/src/features/account/view/coins-screen.tsx",
  "apps/customer/src/features/account/view/documents-screen.tsx",
  "apps/customer/src/features/account/view/messages-screen.tsx",
  "apps/customer/src/features/account/view/referral-screen.tsx",
  "apps/customer/src/features/account/view/wallet-screen.tsx",
]);
const WEB_PARITY_RULES = new Set(["small-text", "off-scale-text", "line-limit"]);
// Owner directive, 23 December 2026: the Rides screens show a place on one line, cut with "…" as the
// approved V3 preview does (docs/rides-v3/DECISIONS.md V25). Only through this one component, so
// every cut stays in one place.
const LINE_CLAMP_PATHS = new Set([
  "apps/customer/src/features/rides/line-clamp.tsx",
  // The captain screens follow the same one-line places rule (Partner-Captain-Premium-V3.html).
  "apps/partner/src/features/rides/view/line-clamp.tsx",
]);
const isWebParity = (file) =>
  WEB_PARITY_PATHS.some((path) => (path.endsWith("/") ? file.startsWith(path) : file === path));

const RULES = {
  "hex-colour": {
    why: "Use a theme colour class (text-text, bg-action, border-line…) or COLOR_TOKENS, not a #hex value.",
    count: (line) => (isComment(line) ? 0 : (line.match(/(?<=["'`[\s(:])#[0-9a-fA-F]{3,8}\b/g) ?? []).length),
  },
  "off-theme-colour": {
    why: "Use the theme's colours (text-text-muted, border-line, bg-success-surface…), not Tailwind's own palettes (slate, gray, emerald, red, amber, orange, sky…).",
    count: (line) =>
      isComment(line)
        ? 0
        : (
            line.match(
              /\b(?:text|bg|border(?:-[trblxy])?|fill|stroke|ring|divide|from|via|to|shadow)-(?:slate|gray|zinc|neutral|stone|red|rose|orange|amber|yellow|green|emerald|sky|blue)-\d{2,3}\b/g,
            ) ?? []
          ).length,
  },
  "untranslated-text": {
    why: "Partner app text follows the partner's language: put it in src/i18n/catalogs (en, te, hi) and show it with t(\"key\").",
    onlyIn: "apps/partner/",
    onlyExt: ".tsx",
    count: (line) => {
      // Type syntax (Promise<void>, Record<…>) is not text on screen.
      if (isComment(line) || /\b(?:Promise|Record|Array|ReadonlyArray|Partial|Pick|Omit)</.test(line)) return 0;
      const between = line.match(/>\s*[A-Z][a-z][^<>{}"`]{2,}\s*</g) ?? [];
      // Codes and tokens (GSTIN, SBIN0001234, DELETE) have no lowercase letter and are not language.
      const props =
        line.match(
          /\b(?:accessibilityLabel|accessibilityHint|placeholder|title|label|message|description|actionLabel|confirmLabel|cancelLabel|loadingLabel|backLabel|subtitle|caption)="[A-Z][^"]*[a-z][^"]*"/g,
        ) ?? [];
      const calls = line.match(/\b(?:toast\.notify|Alert\.alert)\(\s*"[^"]{3,}"/g) ?? [];
      return between.length + props.length + calls.length;
    },
  },
  "small-text": {
    why: "Text is 12px at the smallest (text-xs).",
    count: (line) => {
      let n = 0;
      for (const m of line.matchAll(/text-\[(\d*\.?\d+)px\]/g)) if (Number(m[1]) < 12) n += 1;
      for (const m of line.matchAll(/text-\[(\d*\.?\d+)rem\]/g)) if (Number(m[1]) < 0.75) n += 1;
      for (const m of line.matchAll(/fontSize:\s*(\d*\.?\d+)\b/g)) if (Number(m[1]) < 12) n += 1;
      return n;
    },
  },
  "off-scale-text": {
    why: "Use the text scale (text-xs, text-sm, text-base, text-lg, text-xl, text-2xl, text-3xl), not text-[..px].",
    count: (line) => (line.match(/text-\[\d*\.?\d+(?:px|rem)\]/g) ?? []).length,
  },
  "line-limit": {
    why: "Do not cut text short with numberOfLines; let it wrap (badge above the title, price below).",
    // On a multi-line TextInput, numberOfLines is its row count, not a limit.
    before: 8,
    count: (line, _next, prev) =>
      isComment(line) || !/numberOfLines=/.test(line) || lastTag(`${prev}\n${line}`) === "input"
        ? 0
        : (line.match(/numberOfLines=/g) ?? []).length,
  },
  "system-popup": {
    why: "Ask with useConfirm() (or a Dialog), and confirm with useToast(); not Alert.alert.",
    count: (line) => (isComment(line) ? 0 : (line.match(/Alert\.alert\(/g) ?? []).length),
  },
  "scroll-under-status-bar": {
    why: "Put the status-bar inset on the frame (use Screen), not on a ScrollView/FlatList, or the list scrolls under the clock.",
    // Padding on the list itself or on its content: both scroll up under the clock.
    window: 10,
    count: (line, next) => {
      if (!/<(ScrollView|FlatList|SectionList)\b/.test(line)) return 0;
      const head = next.slice(0, next.search(/>\s*$|>\n/m) + 1 || undefined);
      return /(?:style|contentContainerStyle)=\{\{[^]*?paddingTop:\s*(?:Math\.max\(\s*)?insets\.top/.test(head) ? 1 : 0;
    },
  },
};

/** "input" when the element open at the end of `source` is a TextInput (the kit's FluidTextInput too), Textarea or Input. */
function lastTag(source) {
  const tags = [...source.matchAll(/<([A-Z][\w.]*)/g)];
  const last = tags.at(-1)?.[1] ?? "";
  return /^(TextInput|FluidTextInput|Textarea|Input)$/.test(last) ? "input" : last;
}

function isComment(line) {
  const t = line.trim();
  return t.startsWith("//") || t.startsWith("*") || t.startsWith("/*");
}

function* sourceFiles(dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "test" || entry.name === "__tests__") continue;
      yield* sourceFiles(path);
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      yield path;
    }
  }
}

function scan(scopes) {
  const counts = {};
  const hits = {};
  for (const scope of scopes) {
    for (const root of SCOPES[scope]) {
      for (const path of sourceFiles(join(MOBILE, root))) {
        const file = relative(MOBILE, path).split(sep).join("/");
        if (SKIP_FILES.has(file)) continue;
        const lines = readFileSync(path, "utf8").split(/\r?\n/);
        lines.forEach((line, index) => {
          for (const [rule, { count, window = 1, before = 0, onlyIn, onlyExt }] of Object.entries(RULES)) {
            if (onlyIn && !file.startsWith(onlyIn)) continue;
            if (onlyExt && !file.endsWith(onlyExt)) continue;
            if (WEB_PARITY_RULES.has(rule) && isWebParity(file)) continue;
            if (rule === "line-limit" && LINE_CLAMP_PATHS.has(file)) continue;
            if (rule === "off-theme-colour" && WEB_PARITY_COLOUR_PATHS.has(file)) continue;
            const prev = lines.slice(Math.max(0, index - before), index).join("\n");
            const n = count(line, lines.slice(index, index + window).join("\n"), prev);
            if (n === 0) continue;
            counts[file] ??= {};
            counts[file][rule] = (counts[file][rule] ?? 0) + n;
            hits[`${file}|${rule}`] ??= [];
            hits[`${file}|${rule}`].push(index + 1);
          }
        });
      }
    }
  }
  return { counts, hits };
}

function inScope(file, scopes) {
  return scopes.some((scope) => SCOPES[scope].some((root) => file.startsWith(`${root}/`)));
}

const args = process.argv.slice(2);
const update = args.includes("--update");
const scopes = args.filter((a) => !a.startsWith("--"));
for (const scope of scopes) {
  if (!(scope in SCOPES)) {
    console.error(`ui-guard: unknown scope "${scope}" (customer, partner or ui)`);
    process.exit(2);
  }
}
const chosen = scopes.length > 0 ? scopes : Object.keys(SCOPES);
const { counts, hits } = scan(chosen);
const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : {};

if (update) {
  const next = Object.fromEntries(Object.entries(baseline).filter(([file]) => !inScope(file, chosen)));
  Object.assign(next, counts);
  const sorted = Object.fromEntries(Object.keys(next).sort().map((file) => [file, next[file]]));
  writeFileSync(BASELINE, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(`ui-guard: baseline written for ${chosen.join(", ")}.`);
  process.exit(0);
}

const worse = [];
let better = 0;
const totals = {};
for (const [file, rules] of Object.entries(counts)) {
  for (const [rule, n] of Object.entries(rules)) {
    totals[rule] = (totals[rule] ?? 0) + n;
    const allowed = baseline[file]?.[rule] ?? 0;
    if (n > allowed) worse.push({ file, rule, allowed, n, lines: hits[`${file}|${rule}`] });
  }
}
for (const [file, rules] of Object.entries(baseline)) {
  if (!inScope(file, chosen)) continue;
  for (const [rule, allowed] of Object.entries(rules)) if ((counts[file]?.[rule] ?? 0) < allowed) better += 1;
}

if (worse.length > 0) {
  console.error("ui-guard: these files break the design-system rules more than before.\n");
  for (const { file, rule, allowed, n, lines } of worse) {
    console.error(`  ${file}  ${rule}: ${allowed} -> ${n}  (lines ${lines.join(", ")})`);
    console.error(`    ${RULES[rule].why}`);
  }
  console.error("\nFix the new code. Only lower the baseline (--update) after fixing old code.");
  process.exit(1);
}
const summary = Object.entries(totals)
  .map(([rule, n]) => `${rule} ${n}`)
  .join(", ");
console.log(`ui-guard: ok (${chosen.join(", ")}). Still to fix: ${summary || "nothing"}.`);
if (better > 0) console.log(`ui-guard: ${better} count(s) went down. Run with --update to lock them in.`);
