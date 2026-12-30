// Ported from frontend/apps/partner/features/application/view/documents-step.tsx
import { ApiRequestError, type Schemas } from "@vsolve/api-client";
import { Button, ErrorState, Spinner, Text, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { AlertCircle, CreditCard, FileText, RotateCw } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { useApplyDock } from "../model/dock-context";
import { offeredDocumentKinds, requiredDocumentKinds } from "../model/readiness";
import { documentLabel, isDocumentRejected } from "../model/status";
import { previousStep } from "../model/progress";
import { usePartnerApplication } from "../queries";
import { usePartnerDocumentAccess } from "../upload-queries";
import { StepFrame } from "./application-editor";
import { DocumentUpload } from "./document-upload";

type Application = Schemas["PartnerApplication"];
type DocumentKind = Schemas["PartnerDocumentKindEnum"];

/**
 * What each slot says about itself: its name, why it is asked, and what it must match.
 *
 * An employer's documents are named for what they prove ("Your ID", "Business proof: Udyam
 * registration"), and each says what the applicant gave that it must match, so the reviewer's
 * checklist is no surprise to them. Every other track keeps its two documents as they were.
 */
/** Why each non-employer slot is asked. A ride captain's three driving documents come last. */
const STANDARD_HINTS: Partial<Record<DocumentKind, string>> = {
  GOVERNMENT_ID: "Confirms who you are. If you upload Aadhaar, cover the first 8 digits.",
  ADDRESS_PROOF: "Any recent bill or statement showing your name and address.",
  DRIVING_LICENCE: "Your valid driving licence for the vehicle you will drive.",
  VEHICLE_RC: "The registration certificate (RC) of that vehicle.",
  VEHICLE_INSURANCE: "That vehicle's current insurance policy.",
};

function slotText(
  application: Application | null,
  kind: DocumentKind,
  t: ReturnType<typeof useT>,
): { label: string; hint: string | null; notes: string[] } {
  const fallback = documentLabel(kind);
  if (application?.track !== "EMPLOYER") {
    return { label: fallback, hint: STANDARD_HINTS[kind] ?? null, notes: [] };
  }
  const employer = application.employer;
  switch (kind) {
    case "GOVERNMENT_ID": {
      const idType = employer?.id_document_type;
      const notes: string[] = [];
      if (idType) {
        notes.push(
          t("apply.employer.documents.idType", { type: t(`apply.employer.field.idType.${idType}`) }),
        );
        if (idType === "AADHAAR_MASKED") notes.push(t("apply.employer.documents.aadhaarHelp"));
      }
      return { label: t("apply.employer.documents.id.label"), hint: t("apply.employer.documents.id.why"), notes };
    }
    case "SELFIE":
      return { label: fallback, hint: t("apply.employer.documents.selfie.why"), notes: [] };
    case "BUSINESS_PROOF": {
      const proof = employer?.business?.business_proof_type;
      return {
        label: proof
          ? t("apply.employer.documents.businessProof.label", {
              type: t(`apply.employer.business.proof.${proof}`),
            })
          : fallback,
        hint: t("apply.employer.documents.businessProof.why"),
        notes: [],
      };
    }
    case "AUTHORIZATION_LETTER":
      return { label: fallback, hint: t("apply.employer.documents.letter.why"), notes: [] };
    default:
      return { label: fallback, hint: null, notes: [] };
  }
}

function currentDocument(application: Application, kind: DocumentKind): Schemas["PartnerDocument"] | null {
  const candidates = application.documents
    .filter((document) => document.kind === kind && document.status !== "SUPERSEDED")
    .sort((a, b) => b.version - a.version);
  return candidates[0] ?? null;
}

export function DocumentsStep() {
  const t = useT();
  const [optional, setOptional] = useState(false);
  const query = usePartnerApplication();
  const router = useRouter();
  const { registerDock } = useApplyDock();
  const isMissing = Boolean(
    (query.error instanceof ApiRequestError && query.error.status === 404) ||
      (query.error && typeof query.error === "object" && (query.error as { status?: number }).status === 404),
  );
  const [replacingKind, setReplacingKind] = useState<DocumentKind | null>(null);
  const access = usePartnerDocumentAccess();
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [accessError, setAccessError] = useState<string | null>(null);

  /** A short-lived link to one of the person's own documents, as the website's "View document". */
  async function viewDocument(documentId: string) {
    setAccessError(null);
    setOpeningId(documentId);
    try {
      const response = await access.mutateAsync(documentId);
      if (response.access_url) await WebBrowser.openBrowserAsync(response.access_url);
      else setAccessError("Could not generate a preview link. Please try again.");
    } catch {
      setAccessError("Could not open this document right now. Please try again.");
    } finally {
      setOpeningId(null);
    }
  }

  const application = query.data ?? null;
  const required = requiredDocumentKinds(application);
  const offered = offeredDocumentKinds(application);

  // Ride captains go on to their vehicle; everyone else to the agreements.
  const isCaptain = application?.track === "RIDE_CAPTAIN";
  const isSharedDriver = application?.track === "SHARED_DRIVER";
  const onCommit = useCallback(() => {
    router.push((isCaptain ? "/rides/vehicle" : isSharedDriver ? "/shared-rides/car" : "/apply/review") as never);
  }, [router, isCaptain, isSharedDriver]);

  // The step before Documents in this partner's own list: hours for services, Business details
  // for employers, About you for stays and rentals.
  const backHref =
    previousStep("/apply/documents", application?.track, application?.employer?.hiring_as)?.href ??
    "/apply/about";

  useEffect(() => {
    registerDock({
      label: "Continue",
      backHref,
      nextStepName: isCaptain ? "Your vehicle" : isSharedDriver ? "Your car" : "Agree & send",
      onCommit,
      isSaving: false,
      proceedDisabled: false,
      saved: false,
      conflict: false,
      refusal: null,
      failed: false,
      requestId: null,
      fieldMessages: [],
    });
  }, [registerDock, onCommit, backHref, isCaptain, isSharedDriver]);

  useEffect(() => {
    return () => {
      registerDock(null);
    };
  }, [registerDock]);

  if (query.isPending) {
    return (
      <View style={styles.loadingContainer}>
        <Spinner size="sm" />
        <Text style={styles.loadingText}>{t("apply.documents.loading")}</Text>
      </View>
    );
  }

  if (query.isError && !isMissing) {
    return (
      <ErrorState
        title={t("apply.documents.loadError.title")}
        message={t("apply.common.checkConnectionAndRetry")}
        actionLabel={t("common.tryAgain")}
        onAction={() => void query.refetch()}
      />
    );
  }

  return (
    <StepFrame
      title={t("apply.steps.documents")}
      description={t("screens.aReviewerChecksTheseBeforeYou")}
    >
      <View style={styles.cardsContainer}>
        {[...offered]
          .filter(kind => application?.track !== "SERVICES" || optional || required.includes(kind) || (application && currentDocument(application, kind)))
          .sort((a, b) => Number(required.includes(b)) - Number(required.includes(a)))
          .map((kind) => {
          const { label, hint, notes } = slotText(application, kind, t);
          const item = { kind, label };
          const document = application ? currentDocument(application, item.kind) : null;
          const isUploaded = document !== null;
          const isReplacing = replacingKind === item.kind;
          const isApproved = document?.status === "APPROVED";
          const isRejected = document !== null && isDocumentRejected(document);
          // Replaceable only when the server says so: a declined application refuses it with a 409.
          const canReplace = document?.can_replace ?? false;
          const isReplaceState = isRejected && canReplace;
          // Locked once sent: only a document the reviewer rejected can be swapped.
          const isLockedForReview =
            document !== null &&
            !canReplace &&
            (application?.status === "SUBMITTED" || application?.status === "UNDER_REVIEW");
          const isRequired = required.includes(item.kind);

          return (
            <View key={item.kind} style={styles.card}>
              {/* Header row: Title + Subtitle and Status Pill */}
              <View style={styles.cardHeader}>
                <View style={styles.cardTitleCol}>
                  <Text style={styles.cardTitle}>{item.label}</Text>
                  <Text style={styles.cardSubtitle}>
                    {isRequired ? "Required" : "Optional"}
                  </Text>
                </View>

                {isUploaded && !isReplacing ? (
                  isApproved ? (
                    <View style={styles.approvedPill}>
                      <Text style={styles.approvedPillText}>{t("apply.documents.status.approved")}</Text>
                    </View>
                  ) : isReplaceState ? (
                    <View style={styles.replacePill}>
                      <Text style={styles.replacePillText}>{t("crew.documents.replace")}</Text>
                    </View>
                  ) : (
                    <View style={styles.pendingPill}>
                      <Text style={styles.pendingPillText}>{t("screens.inReview")}</Text>
                    </View>
                  )
                ) : (
                  <View style={styles.notUploadedPill}>
                    <Text style={styles.notUploadedPillText}>{t("apply.documents.notUploaded")}</Text>
                  </View>
                )}
              </View>

              {/* Hint text: only while there is nothing, or a rejection, to act on */}
              {notes.map((note) => (
                <Text key={note} style={styles.hintText}>
                  {note}
                </Text>
              ))}
              {hint && (!isUploaded || isRejected) ? <Text style={styles.hintText}>{hint}</Text> : null}

              {/* Expired / Rejected Banner if Replace State */}
              {isUploaded && !isReplacing && isReplaceState ? (
                <View style={styles.expiredBanner}>
                  <AlertCircle size={15} color="#d32f1e" strokeWidth={2.2} />
                  <Text style={styles.expiredBannerText}>
                    {document?.scan_status === "REJECTED"
                      ? "This file failed our security check. Upload it again."
                      : `Reason: ${
                          document?.review_reason ||
                          "We could not verify this document. Upload a clearer photo or PDF."
                        }`}
                  </Text>
                </View>
              ) : null}

              {/* Render Uploaded File Body or Upload Box */}
              {isUploaded && !isReplacing ? (
                <View style={styles.fileContainer}>
                  <View style={styles.fileRow}>
                    <View style={[styles.fileTile, isApproved ? styles.fileTileBlue : styles.fileTileGray]}>
                      {item.kind === "GOVERNMENT_ID" ? (
                        <CreditCard size={20} color={isApproved ? "#2563eb" : "#64748b"} />
                      ) : (
                        <FileText size={20} color={isApproved ? "#2563eb" : "#64748b"} />
                      )}
                    </View>

                    <View style={styles.fileInfo}>
                      <Text style={styles.fileName}>{document.file_name}</Text>
                      <Text style={styles.fileMeta}>
                        {Math.round(document.size_bytes / 1024)} {t("screens.kb")}{" "}{document.content_type.split("/")[1]?.toUpperCase()} ·{" "}
                        {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(
                          new Date(document.uploaded_at),
                        )}
                      </Text>
                    </View>
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("apply.uploadedCard.view")}
                    disabled={openingId === document.id}
                    onPress={() => void viewDocument(document.id)}
                    style={styles.reuploadButton}
                  >
                    <Text style={styles.reuploadButtonText}>
                      {openingId === document.id ? "Opening…" : "View document"}
                    </Text>
                  </Pressable>

                  {canReplace ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={isRejected ? "Re-upload document" : "Replace file"}
                      onPress={() => setReplacingKind(item.kind)}
                      style={styles.reuploadButton}
                    >
                      <RotateCw size={15} color="#f87000" strokeWidth={2.4} />
                      <Text style={styles.reuploadButtonText}>{isRejected ? "Re-upload" : "Replace file"}</Text>
                    </Pressable>
                  ) : null}

                  {isLockedForReview ? (
                    <Text style={styles.hintText}>{t("apply.documents.lockedReviewing")}</Text>
                  ) : null}
                </View>
              ) : (
                /* Empty / Upload Dropzone State */
                <View style={styles.uploadSection}>
                  <Text style={styles.uploadSubheading}>
                    {t("screens.uploadYour", { value: item.label.toLowerCase() })}</Text>
                  <DocumentUpload
                    kind={item.kind}
                    label={item.label}
                    expectedVersion={application?.version ?? null}
                    replacing={isReplacing || isReplaceState}
                    onSuccess={() => setReplacingKind(null)}
                  />
                  {isReplacing ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setReplacingKind(null)}
                      style={styles.cancelReplaceButton}
                    >
                      <Text style={styles.cancelReplaceText}>{t("screens.keepCurrentDocument")}</Text>
                    </Pressable>
                  ) : null}
                </View>
              )}
            </View>
          );
        })}
        {application?.track === "SERVICES" && !optional && offered.some(kind => !required.includes(kind) && !(application && currentDocument(application, kind))) &&
          <Button variant="outline" onPress={() => setOptional(true)}>{t("prefs.optional")}</Button>}
        {accessError ? (
          <Text accessibilityRole="alert" style={{ fontSize: 12, fontWeight: "600", color: "#be123c" }}>
            {accessError}
          </Text>
        ) : null}
      </View>
    </StepFrame>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: 8,
    paddingVertical: 32,
  },
  loadingText: {
    fontSize: 14,
    color: "#6b7280",
  },
  cardsContainer: {
    flexDirection: "column",
    rowGap: 16,
    width: "100%",
  },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#e7e2da",
    padding: 16,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  cardTitleCol: {
    flex: 1,
    flexDirection: "column",
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#00112e",
  },
  cardSubtitle: {
    fontSize: 13,
    color: "#453f37",
    marginTop: 2,
  },
  notUploadedPill: {
    backgroundColor: "#f4f1ec",
    borderRadius: 9999,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  notUploadedPillText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#453f37",
  },
  approvedPill: {
    backgroundColor: "#dcfce7",
    borderRadius: 9999,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  approvedPillText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#15803d",
  },
  replacePill: {
    backgroundColor: "#fee2e2",
    borderRadius: 9999,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  replacePillText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#b91c1c",
  },
  pendingPill: {
    backgroundColor: "#fef3c7",
    borderRadius: 9999,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  pendingPillText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#b45309",
  },
  hintText: {
    fontSize: 13,
    color: "#453f37",
    lineHeight: 18,
    marginTop: 8,
  },
  uploadSection: {
    marginTop: 12,
    flexDirection: "column",
  },
  uploadSubheading: {
    fontSize: 14,
    fontWeight: "700",
    color: "#00112e",
    marginBottom: 8,
  },
  expiredBanner: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: 8,
    backgroundColor: "#fee2e2",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 10,
  },
  expiredBannerText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#b91c1c",
  },
  fileContainer: {
    marginTop: 14,
    flexDirection: "column",
    rowGap: 12,
  },
  fileRow: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: 12,
  },
  fileTile: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  fileTileBlue: {
    backgroundColor: "#eff6ff",
  },
  fileTileGray: {
    backgroundColor: "#f1f5f9",
  },
  fileInfo: {
    flex: 1,
    flexDirection: "column",
  },
  fileName: {
    fontSize: 14,
    fontWeight: "700",
    color: "#00112e",
  },
  fileMeta: {
    fontSize: 12,
    color: "#64748b",
    marginTop: 2,
  },
  reuploadButton: {
    width: "100%",
    height: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: "#f87000",
    backgroundColor: "#ffffff",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    columnGap: 8,
    marginTop: 4,
  },
  reuploadButtonText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#f87000",
  },
  cancelReplaceButton: {
    marginTop: 8,
    alignSelf: "flex-start",
  },
  cancelReplaceText: {
    fontSize: 13,
    color: "#64748b",
    textDecorationLine: "underline",
  },
});
