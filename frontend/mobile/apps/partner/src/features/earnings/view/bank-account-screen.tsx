import { ApiRequestError } from "@vsolve/api-client";
import { describeError } from "@vsolve/query/native";
import {
  Button,
  COLOR_TOKENS,
  Field,
  Input,
  Text,
  useKeyboardHeight,
  useT,
  ErrorAnchor,
  ErrorScrollScope,
  useScrollToError,
  type ErrorScroll,
} from "@vsolve/mobile-ui";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { AlertCircle, Building2 } from "lucide-react-native";
import { Fragment, useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { usePartnerProfile } from "@/features/profile/queries";

import { usePartnerPayoutAccount, useSubmitPayoutAccount, type PayoutAccountInput } from "../queries";

const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
/** Five letters (the fourth is the holder type), four digits, one letter. The server checks it too. */
const PAN_REGEX = /^[A-Z]{3}[ABCFGHJLPT][A-Z][0-9]{4}[A-Z]$/;
const IFSC_LOOKUP_TIMEOUT_MS = 5000;

type Branch = { bank: string; branch: string };

/**
 * The bank and branch an IFSC belongs to, from Razorpay's public IFSC directory.
 *
 * A typing aid only: it sends nothing but the (public) branch code, and the account itself is
 * still checked with the bank on the server. `null` means the directory does not know this code;
 * `undefined` (a timeout, no network) means we could not tell, and the screen says nothing.
 */
function useIfscBranch(ifsc: string) {
  return useQuery({
    queryKey: ["ifsc-branch", ifsc],
    enabled: IFSC_REGEX.test(ifsc),
    staleTime: Infinity,
    retry: false,
    queryFn: async (): Promise<Branch | null> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), IFSC_LOOKUP_TIMEOUT_MS);
      try {
        const response = await fetch(`https://ifsc.razorpay.com/${ifsc}`, { signal: controller.signal });
        if (response.status === 404) return null;
        if (!response.ok) throw new Error(`IFSC lookup answered ${response.status}`);
        const body = (await response.json()) as { BANK?: string; BRANCH?: string };
        return body.BANK ? { bank: body.BANK, branch: body.BRANCH ?? "" } : null;
      } finally {
        clearTimeout(timer);
      }
    },
  });
}

function fieldError(error: unknown, field: keyof PayoutAccountInput): string | undefined {
  return error instanceof ApiRequestError ? error.fieldErrors[field]?.[0] : undefined;
}

/**
 * Add or change the bank account Vsolve pays into, on a page of its own.
 *
 * It used to be a bottom sheet, and the keyboard opened over it: the field being typed in and the
 * Save button were hidden. A money form gets the whole screen. IFSC comes first, because it names
 * the bank and branch back to the partner, which is the moment they notice a wrong code; the name
 * comes last, pre-filled from their profile. The Next key walks the fields in order and Save stays
 * above the keyboard.
 */
export interface BankAccountFrame {
  fields: ReactNode;
  save: () => void;
  saving: boolean;
  /** No account saved yet. */
  first: boolean;
  errorScroll: ErrorScroll;
}

/** `frame` puts the same form in another page's header and button (a car owner's), name first. */
export function BankAccountScreen({ frame }: { frame?: (form: BankAccountFrame) => ReactNode }) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const current = usePartnerPayoutAccount().data ?? null;
  const profile = usePartnerProfile();
  const submit = useSubmitPayoutAccount();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const errorScroll = useScrollToError(scrollRef);
  const { showFirstError } = errorScroll;
  useEffect(() => {
    if (submit.error) showFirstError();
  }, [submit.error, showFirstError]);

  const [form, setForm] = useState<PayoutAccountInput>({
    holder_name: "",
    account_number: "",
    confirm_account_number: "",
    ifsc: "",
    pan: "",
  });
  const [nameTouched, setNameTouched] = useState(false);
  const [localErrors, setLocalErrors] = useState<Partial<Record<keyof PayoutAccountInput, string>>>({});
  const ifscRef = useRef<ComponentRef<typeof TextInput>>(null);
  const accountRef = useRef<ComponentRef<typeof TextInput>>(null);
  const confirmRef = useRef<ComponentRef<typeof TextInput>>(null);
  const nameRef = useRef<ComponentRef<typeof TextInput>>(null);
  const panRef = useRef<ComponentRef<typeof TextInput>>(null);

  const holderName = nameTouched ? form.holder_name : form.holder_name || profile.data?.display_name || "";
  const branch = useIfscBranch(form.ifsc);

  const update = (field: keyof PayoutAccountInput, value: string) => {
    setForm((previous) => ({ ...previous, [field]: value }));
    setLocalErrors((previous) => ({ ...previous, [field]: undefined }));
  };

  const save = async () => {
    const errors: Partial<Record<keyof PayoutAccountInput, string>> = {};
    const name = holderName.trim();
    const account = form.account_number.trim();
    const confirm = form.confirm_account_number.trim();
    const ifsc = form.ifsc.trim().toUpperCase();
    if (!ifsc) errors.ifsc = t("money.payout.error.ifscRequired");
    else if (!IFSC_REGEX.test(ifsc)) errors.ifsc = t("money.payout.error.ifscInvalid");
    if (!account) errors.account_number = t("money.payout.error.accountNumberRequired");
    else if (account.length < 9 || account.length > 18) {
      errors.account_number = t("money.payout.error.accountNumberDigits");
    }
    if (account !== confirm) errors.confirm_account_number = t("money.payout.error.accountNumberMismatch");
    if (!name) errors.holder_name = t("money.payout.error.holderNameRequired");
    // Optional (owner decision, 15 December 2026); checked only when the Partner types one.
    const pan = form.pan.trim().toUpperCase();
    if (pan && !PAN_REGEX.test(pan)) errors.pan = t("money.payout.error.panInvalid");
    if (Object.keys(errors).length > 0) {
      setLocalErrors(errors);
      showFirstError();
      return;
    }
    try {
      await submit.mutateAsync({
        holder_name: name,
        account_number: account,
        confirm_account_number: confirm,
        ifsc,
        pan,
      });
      router.back();
    } catch {
      // Shown below from `submit.error`.
    }
  };

  const serverMessage =
    submit.isError &&
    !(submit.error instanceof ApiRequestError && Object.keys(submit.error.fieldErrors).length > 0)
      ? describeError(submit.error, "financial").message
      : null;

  const ifscField = (
    <Fragment key="ifscField">
      <Field
        label={t("money.payout.field.ifsc")}
        description={t("money.bank.ifscHint")}
        required
        error={localErrors.ifsc || fieldError(submit.error, "ifsc")}
      >
        <Input
          ref={ifscRef}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={11}
          value={form.ifsc}
          placeholder="SBIN0001234"
          returnKeyType="next"
          onSubmitEditing={() => (frame ? panRef : accountRef).current?.focus()}
          onChangeText={(text) => update("ifsc", text.toUpperCase().replace(/\s/g, ""))}
        />
      </Field>
      {branch.isFetching ? (
        <Text className="-mt-2 text-xs text-text-muted">{t("money.bank.ifscChecking")}</Text>
      ) : branch.data ? (
        <Text className="-mt-2 text-xs font-semibold text-success-text">
          {t("money.bank.ifscFound", { bank: branch.data.bank, branch: branch.data.branch })}
        </Text>
      ) : branch.data === null ? (
        <Text className="-mt-2 text-xs text-danger-text">{t("money.bank.ifscNotFound")}</Text>
      ) : null}
    </Fragment>
  );
  const accountFields = (
    <Fragment key="accountFields">
      <Field
        label={t("money.payout.field.accountNumber")}
        required
        error={localErrors.account_number || fieldError(submit.error, "account_number")}
      >
        <Input
          ref={accountRef}
          keyboardType="number-pad"
          secureTextEntry
          value={form.account_number}
          placeholder={t("money.payout.field.accountNumberPlaceholder")}
          returnKeyType="next"
          onSubmitEditing={() => confirmRef.current?.focus()}
          onChangeText={(text) => update("account_number", text.replace(/\D/g, ""))}
        />
      </Field>

      <Field
        label={t("money.payout.field.confirmAccountNumber")}
        required
        error={localErrors.confirm_account_number || fieldError(submit.error, "confirm_account_number")}
      >
        <Input
          ref={confirmRef}
          keyboardType="number-pad"
          contextMenuHidden
          value={form.confirm_account_number}
          placeholder={t("money.payout.field.confirmAccountNumberPlaceholder")}
          returnKeyType="next"
          onSubmitEditing={() => (frame ? ifscRef : nameRef).current?.focus()}
          onChangeText={(text) => update("confirm_account_number", text.replace(/\D/g, ""))}
        />
      </Field>
    </Fragment>
  );
  const holderField = (
    <Fragment key="holderField">
      <Field
        label={t("money.payout.field.holderName")}
        description={t("money.bank.nameHint")}
        required
        error={localErrors.holder_name || fieldError(submit.error, "holder_name")}
      >
        <Input
          ref={nameRef}
          autoCapitalize="words"
          value={holderName}
          placeholder={t("money.payout.field.holderNamePlaceholder")}
          returnKeyType="next"
          onSubmitEditing={() => (frame ? accountRef : panRef).current?.focus()}
          onChangeText={(text) => {
            setNameTouched(true);
            update("holder_name", text);
          }}
        />
      </Field>
    </Fragment>
  );

  const fields = (
    <>
      {current && current.status !== "REJECTED" ? (
        <View className="rounded-2xl border border-warning-line bg-warning-surface p-3">
          <Text className="text-xs leading-relaxed text-warning-text">{t("money.payout.changeWarning")}</Text>
        </View>
      ) : null}

      {frame ? [holderField, accountFields, ifscField] : [ifscField, accountFields, holderField]}

      <Field
        label={t("money.payout.field.pan")}
        description={t("money.payout.field.panHint")}
        error={localErrors.pan || fieldError(submit.error, "pan")}
      >
        <Input
          ref={panRef}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={10}
          value={form.pan}
          placeholder="ABCPE1234F"
          returnKeyType="done"
          onSubmitEditing={() => void save()}
          onChangeText={(text) => update("pan", text.toUpperCase().replace(/\s/g, ""))}
        />
      </Field>

      <Text className="text-xs leading-relaxed text-text-muted">{t("money.bank.checkNote")}</Text>

      {serverMessage ? (
        <ErrorAnchor>
          <View className="flex-row items-center gap-2 rounded-xl bg-danger-surface p-3">
            <AlertCircle size={16} color={COLOR_TOKENS.danger} />
            <Text className="flex-1 text-xs font-medium text-danger-text">{serverMessage}</Text>
          </View>
        </ErrorAnchor>
      ) : null}
    </>
  );

  if (frame) {
    return (
      <View className="flex-1" style={{ paddingBottom: keyboardHeight }}>
        <ErrorScrollScope scroll={errorScroll}>
          {frame({ fields, save: () => void save(), saving: submit.isPending, first: !current, errorScroll })}
        </ErrorScrollScope>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-canvas" style={{ paddingBottom: keyboardHeight }}>
      <ScrollView
        ref={scrollRef}
        className="flex-1"
        contentContainerClassName="gap-4 p-4 pb-6"
        keyboardShouldPersistTaps="handled"
      >
        <ErrorScrollScope scroll={errorScroll}>
          <View className="flex-row items-start gap-3">
            <View className="size-10 shrink-0 items-center justify-center rounded-xl bg-info-surface">
              <Building2 size={20} color={COLOR_TOKENS.info} />
            </View>
            <View className="min-w-0 flex-1">
              <Text className="text-lg font-bold text-text">
                {current ? t("money.payout.changeAccount") : t("money.payout.addAccount")}
              </Text>
              <Text className="mt-0.5 text-xs leading-relaxed text-text-secondary">
                {t("money.payout.privacyNote")}
              </Text>
            </View>
          </View>

          {fields}
        </ErrorScrollScope>
      </ScrollView>

      <View
        className="border-t border-line bg-surface px-4 pt-3"
        style={{ paddingBottom: keyboardHeight > 0 ? 12 : Math.max(12, insets.bottom) }}
      >
        <Button
          variant="primary"
          size="lg"
          block
          loading={submit.isPending}
          loadingLabel={t("common.saving")}
          onPress={() => void save()}
        >
          {t("money.payout.saveAccount")}
        </Button>
      </View>
    </View>
  );
}
