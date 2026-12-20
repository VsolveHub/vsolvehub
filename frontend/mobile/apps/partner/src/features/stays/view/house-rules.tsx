import { COLOR_TOKENS, ChoiceChips, ErrorAnchor, Field, Text, useT } from "@vsolve/mobile-ui";
import { Check } from "lucide-react-native";
import { Pressable, View } from "react-native";

/** House rules and safety every host answers yes or no. Guests filter stays by them. */
export const HOUSE_RULE_KEYS = ["curfew", "visitors", "smoking", "pets", "alcohol", "security_guard"] as const;
export type HouseRuleKey = (typeof HOUSE_RULE_KEYS)[number];
export type HouseRules = Partial<Record<HouseRuleKey, boolean>>;

const QUESTION_KEYS: Record<HouseRuleKey, string> = {
  curfew: "stays.property.rules.curfew",
  visitors: "stays.property.rules.visitors",
  smoking: "stays.property.rules.smoking",
  pets: "stays.property.rules.pets",
  alcohol: "stays.property.rules.alcohol",
  security_guard: "stays.property.rules.securityGuard",
};

/** The answers a saved property already gave. */
export function houseRulesFrom(fields: unknown): HouseRules {
  const source = fields && typeof fields === "object" ? (fields as Record<string, unknown>) : {};
  const rules: HouseRules = {};
  for (const key of HOUSE_RULE_KEYS) {
    if (typeof source[key] === "boolean") rules[key] = source[key];
  }
  return rules;
}

/** The first question still unanswered, as its question text, or null when all are answered. */
export function missingHouseRule(rules: HouseRules, t: (key: string) => string): string | null {
  const key = HOUSE_RULE_KEYS.find((rule) => typeof rules[rule] !== "boolean");
  return key ? t(QUESTION_KEYS[key]) : null;
}

export function HouseRulesQuestions({ value, onChange }: { value: HouseRules; onChange: (next: HouseRules) => void }) {
  const t = useT();
  const options = [
    { value: "yes", label: t("stays.property.rules.yes") },
    { value: "no", label: t("stays.property.rules.no") },
  ];
  return (
    <View className="gap-4">
      <Text className="text-base font-semibold text-navy-900">{t("stays.property.rules.title")}</Text>
      {HOUSE_RULE_KEYS.map((key) => {
        const answer = value[key];
        return (
          <ErrorAnchor key={key} active={typeof answer !== "boolean"}>
            <Field label={t(QUESTION_KEYS[key])} required>
              <ChoiceChips
                name={`stay-rule-${key}`}
                appearance="pill"
                label={t(QUESTION_KEYS[key])}
                options={options}
                value={answer === true ? "yes" : answer === false ? "no" : ""}
                onChange={(next) => onChange({ ...value, [key]: next === "yes" })}
              />
            </Field>
          </ErrorAnchor>
        );
      })}
    </View>
  );
}

/** The stay lengths a host takes. Guests' "Stay duration" filter shows exactly these. */
export const STAY_LENGTH_KEYS = ["DAY", "WEEK", "MONTH", "LONG"] as const;
export type StayLengthKey = (typeof STAY_LENGTH_KEYS)[number];
const STAY_LENGTH_LABEL_KEYS: Record<StayLengthKey, string> = {
  DAY: "stays.property.stays.daily",
  WEEK: "stays.property.stays.weekly",
  MONTH: "stays.property.stays.monthly",
  LONG: "stays.property.stays.long",
};

/** What a saved property already said, or null when it has not answered yet. */
export function acceptedStaysFrom(fields: unknown): StayLengthKey[] | null {
  const source = fields && typeof fields === "object" ? (fields as Record<string, unknown>) : {};
  const stays = source.accepted_stays;
  if (!Array.isArray(stays)) return null;
  return STAY_LENGTH_KEYS.filter((key) => stays.includes(key));
}

/** Until the host changes it, the type's own price period picks the likely stays. */
export function defaultAcceptedStays(pricePeriod: string | undefined): StayLengthKey[] {
  return pricePeriod === "NIGHT" ? ["DAY", "WEEK"] : ["MONTH", "LONG"];
}

export function AcceptedStaysQuestion({
  value,
  onChange,
}: {
  value: readonly StayLengthKey[];
  onChange: (next: StayLengthKey[]) => void;
}) {
  const t = useT();
  return (
    <ErrorAnchor active={value.length === 0}>
      <Field label={t("stays.property.stays.label")} required description={t("stays.property.stays.hint")}>
        <View className="flex-row flex-wrap gap-2">
          {STAY_LENGTH_KEYS.map((key) => {
            const on = value.includes(key);
            return (
              <Pressable
                key={key}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={t(STAY_LENGTH_LABEL_KEYS[key])}
                onPress={() =>
                  onChange(on ? value.filter((stay) => stay !== key) : STAY_LENGTH_KEYS.filter((stay) => stay === key || value.includes(stay)))
                }
                className={`min-h-11 flex-row items-center gap-1.5 rounded-full border px-4 ${on ? "border-selected bg-selected-surface" : "border-line bg-surface"}`}
              >
                {on ? <Check size={16} color={COLOR_TOKENS.textLink} /> : null}
                <Text className={`text-sm font-semibold ${on ? "text-navy-700" : "text-text-secondary"}`}>{t(STAY_LENGTH_LABEL_KEYS[key])}</Text>
              </Pressable>
            );
          })}
        </View>
      </Field>
    </ErrorAnchor>
  );
}
