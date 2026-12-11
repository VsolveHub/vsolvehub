import { fireEvent, render, screen } from "@testing-library/react-native";

import { PartnerDocumentsView } from "./partner-documents-view";

const mockPush = jest.fn();
const mockApp = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: ({ children }: { children: unknown }) => children }));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: jest.fn() }));
jest.mock("@/features/application/queries", () => ({ usePartnerApplication: () => mockApp() }));
jest.mock("@/features/application/upload-queries", () => ({ usePartnerDocumentAccess: () => ({ mutateAsync: jest.fn() }) }));
jest.mock("../queries", () => ({ usePartnerProfile: () => ({ isPending: false, data: { display_name: "Lakeview PG" } }) }));
jest.mock("@/features/support/contact", () => ({
  PARTNER_SUPPORT_PHONE_DISPLAY: "+91 879 056 4634",
  PARTNER_SUPPORT_HOURS_KEY: "workspaces.support.hours",
  openSupportCall: jest.fn(),
}));

const doc = (id: string, kind: string, status: string, extra = {}) => ({
  id, kind, status, uploaded_at: "2026-11-21T10:00:00Z", content_type: "text/plain", size_bytes: 1, scan_status: "CLEAN", review_reason: "", ...extra,
});
const app = {
  id: "aa987d6b-1111", status: "APPROVED", track: "STAY_HOST", display_name: "Lakeview PG", experience_years: 5,
  created_at: "2026-10-08T10:00:00Z",
  documents: [doc("d1", "ADDRESS_PROOF", "APPROVED", { review_reason: "Seeded verified demo document" }), doc("d2", "GOVERNMENT_ID", "REJECTED")],
  consents: [{ id: "c1", purpose: "partner_terms", document_version: "2026-07", accepted_at: "2026-11-21T10:00:00Z" }],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockApp.mockReturnValue({ isPending: false, isError: false, data: app, refetch: jest.fn() });
});

it("shows the website's sections, wording and dd/mm/yyyy dates", async () => {
  await render(<PartnerDocumentsView />);
  expect(screen.getByText("Back to Profile")).toBeTruthy();
  expect(screen.getByText("Verified & Compliant")).toBeTruthy();
  expect(screen.getByText("Application & KYC Documents")).toBeTruthy();
  expect(screen.getByText("Locked after approval")).toBeTruthy();
  expect(screen.getByText("Stays • Reference #AA987D6B")).toBeTruthy();
  expect(screen.getByText("08/10/2026")).toBeTruthy();
  expect(screen.getByText("5 Years")).toBeTruthy();
  expect(screen.getByText("Documents (2)")).toBeTruthy();
  expect(screen.getByText("Verified on Record")).toBeTruthy();
  expect(screen.getByText("Review Note:")).toBeTruthy();
  expect(screen.getByText("Signed Agreements & Legal Consents (1)")).toBeTruthy();
  expect(screen.getByText("V Solve Hub Partner Terms of Service")).toBeTruthy();
  expect(screen.getByText("Call Support Desk")).toBeTruthy();
});

it("offers re-upload for a rejected document and goes back to Account", async () => {
  await render(<PartnerDocumentsView />);
  await fireEvent.press(screen.getByText("Re-upload Document"));
  expect(mockPush).toHaveBeenCalledWith("/apply/documents");
  await fireEvent.press(screen.getByText("Back to Profile"));
  expect(mockPush).toHaveBeenCalledWith("/me");
});

it("hides the verified pill without an approved document and retries on error", async () => {
  mockApp.mockReturnValue({ isPending: false, isError: false, data: { ...app, documents: [doc("d2", "GOVERNMENT_ID", "PENDING")] } });
  const { unmount } = await render(<PartnerDocumentsView />);
  expect(screen.queryByText("Verified & Compliant")).toBeNull();
  await unmount();
  const refetch = jest.fn();
  mockApp.mockReturnValue({ isPending: false, isError: true, error: new Error("x"), refetch });
  await render(<PartnerDocumentsView />);
  await fireEvent.press(screen.getByText("Try again"));
  expect(refetch).toHaveBeenCalled();
});
