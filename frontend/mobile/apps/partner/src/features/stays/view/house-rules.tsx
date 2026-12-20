import { ChoiceChips, ErrorAnchor, Field, Text, useT } from "@vsolve/mobile-ui";
import { View } from "react-native";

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
