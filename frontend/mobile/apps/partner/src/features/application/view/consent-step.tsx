// Ported from frontend/apps/partner/features/application/view/consent-step.tsx
import { ErrorState, Spinner, Text, useT } from "@vsolve/mobile-ui";
import { Check, FileText, X } from "lucide-react-native";
import { useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";

import { useApplicationReference, type RequiredConsent } from "../reference-queries";
import { useApplicationEditor, useProceedDisabled } from "./application-editor";

export function ConsentStep() {
  const t = useT();
  const { draft, update, isReadOnly } = useApplicationEditor();
  const reference = useApplicationReference();

  const isAccepted = (purpose: string, version: string) =>
    draft.consents.some(
      (consent) => consent.purpose === purpose && consent.documentVersion === version,
    );

  const requiredConsents = (reference.requiredConsents ?? []).filter(
    (consent) => consent.is_required_for_submission,
  );
  const allRequiredAccepted =
    requiredConsents.length > 0 &&
    requiredConsents.every((consent) => isAccepted(consent.purpose, consent.document_version));

  // Disable proceed until all required agreements are accepted (unconditional hook call)
  useProceedDisabled(!allRequiredAccepted || reference.isPending);

  if (reference.isPending) {
    return (
      <View style={styles.loadingContainer}>
        <Spinner size="sm" />
        <Text style={styles.loadingText}>{t("apply.consent.loading")}</Text>
      </View>
    );
  }

  if (reference.isError) {
    return (
      <ErrorState
        title={t("apply.consent.loadError.title")}
        message={t("apply.common.checkConnectionAndRetry")}
        actionLabel={t("common.tryAgain")}
        onAction={reference.refetch}
      />
    );
  }

  const handleToggle = (purpose: string, version: string) => {
    if (isReadOnly) return;
    const accepted = isAccepted(purpose, version);
    update({
      consents: accepted
        ? draft.consents.filter(
            (c) => !(c.purpose === purpose && c.documentVersion === version),
          )
        : [...draft.consents, { purpose, documentVersion: version }],
    });
  };

  return (
    <View style={styles.container}>
      {/* Title & Subtitle */}
      <View style={styles.header}>
        <Text style={styles.title}>{t("apply.steps.consent")}</Text>
        <Text style={styles.subtitle}>{t("screens.pleaseReviewAndAcceptTheFollowing")}</Text>
      </View>

      <ConsentList
        documents={reference.requiredConsents}
        isAccepted={isAccepted}
        onToggle={handleToggle}
        disabled={isReadOnly}
      />
    </View>
  );
}

/**
 * The agreements, each with a box to tick and a reader. Shared by the Agreements screen and the
 * final "Agree & send" screen, which is where the website asks for them.
 */
export function ConsentList({
  documents,
  isAccepted,
  onToggle,
  disabled = false,
}: {
  documents: readonly RequiredConsent[];
  isAccepted: (purpose: string, version: string) => boolean;
  onToggle: (purpose: string, version: string) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const [selectedDoc, setSelectedDoc] = useState<RequiredConsent | null>(null);

  return (
    <View>
  {/* Cards List */}
  <View style={styles.cardsContainer}>
    {documents.map((doc) => {
      const accepted = isAccepted(doc.purpose, doc.document_version);
      return (
        <View key={`${doc.purpose}@${doc.document_version}`} style={styles.card}>
          <View style={styles.cardLeft}>
            {/* Square Checkbox */}
            <Pressable cssInterop={false}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: accepted, disabled: disabled }}
              disabled={disabled}
              onPress={() => onToggle(doc.purpose, doc.document_version)}
              style={({ pressed }) => [
                styles.checkbox,
                accepted ? styles.checkboxChecked : styles.checkboxUnchecked,
                pressed && !accepted ? { borderColor: "#ea580c" } : null,
              ]}
            >
              {accepted ? <Check size={14} color="#ffffff" strokeWidth={3} /> : null}
            </Pressable>

            {/* Details */}
            <View style={styles.cardContent}>
              <Text style={styles.docTitle}>{doc.title}</Text>
              <View style={styles.docMetaRow}>
                <Text style={styles.docVersion}>v{doc.document_version} • </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setSelectedDoc(doc)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={styles.readLink}>{t("screens.read")}</Text>
                </Pressable>
              </View>
            </View>
          </View>

          {/* Right Document Icon */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={doc.title}
            onPress={() => setSelectedDoc(doc)}
            style={styles.iconButton}
          >
            <FileText size={22} color="#00112e" />
          </Pressable>
        </View>
      );
    })}
  </View>

  {/* Document Reader Modal */}
  <Modal
    visible={selectedDoc !== null}
    transparent
    animationType="slide"
    onRequestClose={() => setSelectedDoc(null)}
  >
    <View style={styles.modalOverlay}>
      <View style={styles.modalContent}>
        <View style={styles.modalHeader}>
          <View style={{ flex: 1 }}>
            <Text style={styles.modalTitle}>{selectedDoc?.title}</Text>
            <Text style={styles.modalVersion}>{t("screens.version", { documentversion: selectedDoc?.document_version ?? "" })}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => setSelectedDoc(null)}
            style={styles.closeButton}
          >
            <X size={20} color="#00112e" />
          </Pressable>
        </View>

        <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={true}>
          <Text style={styles.docBodyText}>
            {t("screens.byAcceptingThisAgreementYouAcknowledge")}
            {"\n\n"}
            {t("screens.documentUrl")}{" "}{selectedDoc?.document_url || "https://vsolvehub.com/terms"}
          </Text>
        </ScrollView>

        <View style={styles.modalFooter}>
          {selectedDoc && !isAccepted(selectedDoc.purpose, selectedDoc.document_version) ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                onToggle(selectedDoc.purpose, selectedDoc.document_version);
                setSelectedDoc(null);
              }}
              style={styles.modalAcceptButton}
            >
              <Text style={styles.modalAcceptText}>{t("screens.acceptAgreement")}</Text>
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={() => setSelectedDoc(null)}
              style={styles.modalCloseButton}
            >
              <Text style={styles.modalCloseText}>{t("common.close")}</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "column",
    width: "100%",
  },
  loadingContainer: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: 8,
    paddingVertical: 32,
  },
  loadingText: {
    fontSize: 14,
    color: "#64748b",
  },
  header: {
    marginBottom: 16,
  },
  title: {
    fontSize: 24,
    fontWeight: "800",
    color: "#00112e",
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 14,
    color: "#6b7280",
    marginTop: 4,
    lineHeight: 20,
  },
  cardsContainer: {
    flexDirection: "column",
    rowGap: 12,
  },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#f1f5f9",
    padding: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    ...(Platform.OS === "web"
      ? ({
          boxShadow: "0 1px 4px rgba(0, 0, 0, 0.05)",
        } as any)
      : {
          elevation: 2,
          shadowColor: "#00112e",
          shadowOffset: { width: 0, height: 1 },
          shadowOpacity: 0.05,
          shadowRadius: 4,
        }),
  },
  cardLeft: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: 14,
    flex: 1,
  },
  checkbox: {
    width: 28,
    height: 28,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxUnchecked: {
    borderColor: "#94a3b8",
    backgroundColor: "#ffffff",
  },
  checkboxChecked: {
    borderColor: "#f26a0f",
    backgroundColor: "#f26a0f",
  },
  cardContent: {
    flexDirection: "column",
    flex: 1,
  },
  docTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#00112e",
  },
  docMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 4,
  },
  docVersion: {
    fontSize: 13,
    color: "#64748b",
  },
  readLink: {
    fontSize: 13,
    color: "#2563eb",
    fontWeight: "600",
  },
  iconButton: {
    padding: 4,
    marginLeft: 12,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.45)",
    justifyContent: "flex-end",
  },
  modalContent: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "85%",
    padding: 24,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderColor: "#e2e8f0",
    paddingBottom: 16,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#00112e",
  },
  modalVersion: {
    fontSize: 12,
    color: "#64748b",
    marginTop: 2,
  },
  closeButton: {
    padding: 8,
    borderRadius: 9999,
    backgroundColor: "#f1f5f9",
  },
  modalBody: {
    paddingVertical: 16,
    maxHeight: 380,
  },
  docBodyText: {
    fontSize: 14,
    lineHeight: 22,
    color: "#334155",
  },
  modalFooter: {
    borderTopWidth: 1,
    borderColor: "#e2e8f0",
    paddingTop: 16,
  },
  modalAcceptButton: {
    backgroundColor: "#ea580c",
    borderRadius: 9999,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  modalAcceptText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "700",
  },
  modalCloseButton: {
    backgroundColor: "#f1f5f9",
    borderRadius: 9999,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  modalCloseText: {
    color: "#00112e",
    fontSize: 15,
    fontWeight: "700",
  },
});
