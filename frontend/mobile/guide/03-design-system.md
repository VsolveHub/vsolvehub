# Design system

The web look comes from `frontend/packages/ui/src/tokens.css` and the `@vsolve/ui` components.
Mobile uses **the same token names**, so a web class like `bg-action text-action-text
rounded-control` is copied to mobile unchanged.

## 1. The theme: `packages/ui/tailwind-preset.js`

Both apps load one shared theme, `packages/ui/tailwind-preset.js` (colours, radii, tap sizes).
Each app's `tailwind.config.js` adds only what is its own: `brand` (orange in the Customer app,
navy in the Partner app) and the Customer reviews marquee. Change a colour in the preset, never
in one app. The palette values (`signal`, `navy`, `warm`) are copied from
`frontend/packages/ui/src/tokens.css`; `action-strong` (`#C2410C`) is phone-only, the orange to put
white text on.

Use theme classes (`bg-action`, `text-text-secondary`, `border-line`, `bg-canvas`) and, where a
prop needs a value (an icon `color`), `COLOR_TOKENS`. Never a `#hex` in a screen (§5).

`global.css` in each app:

```css
@tailwind base;
@tailwind components;
@tailwind utilities;
```

## 2. Font

- Load Plus Jakarta Sans 400, 500, 600, 700 and 800 with `@expo-google-fonts/plus-jakarta-sans`
  in the root layout, and keep the splash screen up until they are loaded.
- `Text` in `@vsolve/mobile-ui` reads the weight class in `className` (`font-medium`,
  `font-semibold`, `font-bold`, `font-extrabold`) and sets the matching family
  (`PlusJakartaSans_600SemiBold`, …) with `fontWeight: "normal"`. Android shows the wrong font if
  a custom family is combined with a numeric weight, so this is required.
- Numbers use `fontVariant: ["tabular-nums"]` wherever the web uses `Readout` or money.

## 3. `@vsolve/mobile-ui` — one component per web component

Port each from `frontend/packages/ui/src/<file>.tsx` with the **same export name, props and
variants**, so ported screens only change the import path.

| Web (`@vsolve/ui`) | Mobile implementation notes |
|---|---|
| `Button`, `buttonStyles` | `Pressable`; variants and sizes identical; `loading` + `loadingLabel` show `Spinner` |
| `Card`, `StatCard` | `View` with `rounded-card border border-line bg-surface` + shadow |
| `Badge`, `StatusChip` | identical tones, icon + label |
| `ErrorState`, `EmptyState` | identical copy props; retry button calls `onRetry` |
| `Skeleton`, `SkeletonText`, `SkeletonRegion` | pulsing `View` (Reanimated opacity) |
| `Spinner` | `ActivityIndicator` coloured `navy-700` |
| `Field`, `Input`, `Textarea`, `Select` | `TextInput`; `Select` → a `Sheet` of options |
| `ChoiceChips`, `SegmentedTrack`, `SegmentCount` | horizontal `Pressable` chips |
| `QuantityStepper` | − / value / + buttons, 44 px |
| `Dialog` | centred RN `Modal` with a backdrop |
| `Sheet`, `Drawer` | bottom sheet: RN `Modal` sliding up, rounded top, safe-area bottom padding |
| `ConfirmAction` | `Dialog` with confirm/cancel, identical copy |
| `ToastProvider`, `useToast` | top toast with the same API |
| `Stepper` | horizontal steps |
| `Timeline`, `TimelineEvent` | vertical list with the same tones |
| `Readout`, `formatMoney`, `formatDuration`, `describeDuration` | copy the functions verbatim, with their tests |
| `FactTile`, `FactList`, `AddressSummary`, `ScheduleSummary`, `PersonCount`, `SectionBand`, `Disclosure`, `PageHeader`, `AttachmentList`, `ServiceRatingDialog`, `ServiceRatingList`, `OtpForm`, `Logo`, `RailLayout`/`RailHeadline`/`RailMoney` | same layout at phone width |
| i18n (`Catalog`, `Locale`, `Translator`, `DEFAULT_LOCALE`) | copy `i18n.tsx` logic verbatim |
| `cn` | copy (`clsx` + `tailwind-merge`) |
| `useIsWideScreen`, `useMediaQuery` | always return the phone answer (`false`) |
| `useHydrated` | always `true` |
| `Toolbar`, `SplitView`, `Tooltip`, `DataTable`, `KeyboardHint`, command palette | **not ported**: desktop only, unused on phone layouts |

Phone-first building blocks (owner decision 2026-11-30). Build every new or reworked screen from
these instead of hand-made versions:

| Component | Use it for |
|---|---|
| `Screen` | The frame: status-bar inset, `header`, sticky `footer`, `scroll`, pull to refresh (`onRefresh`), `keyboard` for forms |
| `AppHeader`, `HeaderAction` | The one header: back always in the same place, a title that wraps, up to two actions; `tone="navy"` for Partner focus screens |
| `ActionBar` | The bottom bar with the screen's one main action, optionally with an amount; wraps on narrow phones |
| `ListCard`, `ListCardMedia` | A row of a list: photo, status above the full title, detail with its price. Works inside `<Link asChild>` |
| `Tabs` | Underlined tabs that always fit the width (labels wrap, no tab off the edge) |
| `ChoiceChips` (`layout="wrap"`), `MultiChoiceChips` | Choices that wrap onto more lines instead of scrolling sideways |
| `useToast().notify(...)` | Confirm an action worked ("Added to cart") |
| `useConfirm()` | Ask yes/no in the app's own dialog; replaces `Alert.alert` |
| `Button` `size="xl"` | The 56dp main action on screens used on the move (the Partner app's Accept) |
| `useCompactLayout()` | true on phones under 400dp or with large text: switch to the compact layout |

`Text` and `Input` follow the phone's text-size setting up to `MAX_FONT_SCALE` (1.3x). A page that
must look exactly like the website wraps itself in `<FontScaleCap max={1}>`, the website's size
(today: the customer app's Rentals and Stays routes; see `AGENTS.md`).

## 4. Visual check (every screen)

The phone layout no longer has to match the website pixel for pixel; the flow, the wording and
the data still do. Check every screen on:

1. a 360dp Android phone with **Settings → Display → Font size** and **Display size** at the largest;
2. a 393dp phone with normal text;
3. a 412dp or wider phone.

Nothing may be cut off, overlap, or sit under the status bar or the home indicator. The Partner
app is also checked in Telugu and Hindi.

## 5. Phone-first rules (owner decision 2026-11-30)

1. Never cut text short: no `numberOfLines` on titles, names, statuses, addresses, prices or
   descriptions. Let it wrap.
2. A badge or a price never shares a row with a title: the badge goes above it, the price on the
   detail line (`ListCard` does this).
3. Text in a row gets `min-w-0 flex-1` (or `shrink`); what must keep its width gets `shrink-0`.
   React Native text does not shrink in a row on its own.
4. Choice chips and tabs wrap or share the width; nothing important scrolls sideways off the
   edge. Carousels of cards, banners and photos may scroll.
5. Tap targets: 44dp at least (`min-h-touch`), 48dp for header and list actions, 56dp for the main
   action on the move (`min-h-cta`, `Button size="xl"`). Use a minimum height, never a fixed one,
   so a two-line label grows the button.
6. Text sizes come from the scale (`text-xs` 12 to `text-3xl` 30); nothing under 12px.
7. Colours come from the theme (§1); one orange, one dark blue, one grey family, one background.
   Brand orange fills take navy text; white text goes on `bg-action-strong`.
8. The status-bar inset sits on the frame (`Screen`), never as padding on a ScrollView.
9. Confirm with a toast, ask with `useConfirm()`; never `Alert.alert`.

`scripts/ui-guard.mjs` checks rules 1, 6, 7, 8 and 9 on every `pnpm lint`. It allows today's old
code (`scripts/ui-guard-baseline.json`) but fails if any file gets worse. After fixing a screen,
run `node scripts/ui-guard.mjs --update` and commit the lower baseline with the fix.

## 6. Telugu and Hindi wording (owner decision 2026-11-30)

When a partner picks Telugu or Hindi, every screen reads in that language. The words must be the
ones people say, not textbook words.

1. **No English in Partner screens.** Every visible string is `t("key")`, and the key has an `en`,
   `te` and `hi` message in `apps/partner/src/i18n/catalogs/`. The `untranslated-text` rule in
   `ui-guard.mjs` fails a `.tsx` file that adds English text, and `catalogs.test.ts` fails a key
   that is missing in Telugu or Hindi, or that drops a `{placeholder}`. Brand names (Vsolve,
   Razorpay, UPI, IFSC, GST) and codes stay as they are.
2. **Write it the way people say it.** Use the common English word in local script where that
   word is what people say. Address the partner respectfully (మీరు, आप), and keep sentences short.
3. **Server text stays English** until the backend sends translated text. Do not translate it on
   the phone.

| English | Telugu (use) | not | Hindi (use) | not |
|---|---|---|---|---|
| account | అకౌంట్ | ఖాతా | अकाउंट | खाता |
| payment | పేమెంట్ | చెల్లింపు | पेमेंट | भुगतान |
| earnings | సంపాదన | ఆర్జన | कमाई | आय |
| address | అడ్రస్ | చిరునామా | पता | — |
| request | రిక్వెస్ట్ | అభ్యర్థన | रिक्वेस्ट | अनुरोध |
| application | అప్లికేషన్ | దరఖాస్తు | एप्लिकेशन | आवेदन |
| document | డాక్యుమెంట్ | పత్రం | डॉक्यूमेंट | दस्तावेज़ |
| customer | కస్టమర్ | వినియోగదారు | कस्टमर | ग्राहक |
| service | సర్వీస్ | సేవ | सर्विस | सेवा |
| partner | పార్ట్‌నర్ | భాగస్వామి | पार्टनर | साझेदार |
| candidate | క్యాండిడేట్ | అభ్యర్థి | उम्मीदवार | — |
| confirm | కన్ఫర్మ్ చేయండి | నిర్ధారించండి | कन्फर्म करें | पुष्टि करें |
| accept (offer) | ఒప్పుకోండి | అంగీకరించండి | मंज़ूर करें | स्वीकार करें |
| decline (button) | వద్దు | తిరస్కరించండి | मना करें | अस्वीकार करें |
| approved / rejected | అప్రూవ్ / రిజెక్ట్ అయింది | ఆమోదించబడింది / తిరస్కరించబడింది | अप्रूव / रिजेक्ट | स्वीकृत / अस्वीकृत |
| cancel | క్యాన్సిల్ | రద్దు | कैंसल | रद्द |
| submit / send | పంపండి | సమర్పించండి | भेजें | प्रस्तुत करें |
| close | మూసేయండి / క్లోజ్ | మూసివేయండి | बंद करें | — |
| contact support | సపోర్ట్‌ని కాంటాక్ట్ చేయండి | సంప్రదించండి | सपोर्ट से संपर्क करें | — |
| withdraw (money) | విత్‌డ్రా | ఉపసంహరణ | पैसे निकालें | निकासी |
| fee | ఫీజు | రుసుము | फ़ीस | शुल्क |
| details | వివరాలు | సమాచారం | जानकारी | विवरण |
| notification | నోటిఫికేషన్ | సూచన | नोटिफ़िकेशन | सूचना |
| failed | కాలేదు | విఫలమైంది | नहीं हो पाया | विफल |
| expired | గడువు అయిపోయింది | గడువు ముగిసింది | एक्सपायर हो गया | समय सीमा समाप्त |

Also avoid: Telugu మరియు (use a comma), passive -బడింది (use అయింది / చేశారు), a leading
దయచేసి (the polite -ండి already asks nicely); Hindi कृपया, द्वारा, प्राप्त, सफलतापूर्वक.
Native speakers on the owner's team review key screens before release.
