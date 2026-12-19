import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { ContactPackages, packageStatus } from "./contact-packages";

const mockGet = jest.fn();
const mockSharePdf = jest.fn();
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: () => ({ GET: mockGet }) }));
jest.mock("@vsolve/api-client", () => ({ request: (fn: () => unknown) => fn(), isApiRequestError: () => false }));
jest.mock("@/lib/pdf-document", () => ({
  SharingUnavailableError: class SharingUnavailableError extends Error {},
  sharePdf: (...args: unknown[]) => mockSharePdf(...args),
}));

const usable = {
  id: "p1", package: "Value", contacts_left: 5, is_usable: true, expires_at: "2027-01-17T10:00:00Z",
  amount_paise: 23482, paid_at: "2026-12-17T10:00:00Z",
  documents: [{ id: "d1", number: "STY-2026-27-1", kind: "INVOICE", total_paise: 23482, issued_at: "2026-12-17T10:00:00Z" }],
};
const expired = { ...usable, id: "p2", contacts_left: 0, is_usable: false, documents: [] };

async function renderList() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <QueryClientProvider client={client}>
      <ContactPackages enabled />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockGet.mockReset();
  mockSharePdf.mockReset();
});

it("never calls an expired package's unused credits contacts left", () => {
  expect(packageStatus(expired)).toBe("Expired · no contacts left to use");
  expect(packageStatus({ ...usable, contacts_left: 1 })).toBe("1 contact left");
});

it("lists each package with its amount and invoice, and shares the PDF on request", async () => {
  mockGet.mockImplementation((path: string) =>
    Promise.resolve(path.endsWith("/pdf") ? new ArrayBuffer(4) : [usable, expired]),
  );
  await renderList();

  expect(await screen.findByText(/5 contacts left/)).toBeTruthy();
  expect(screen.getByText("Your contact packages")).toBeTruthy();
  expect(screen.getByText(/Expired · no contacts left to use/)).toBeTruthy();
  expect(screen.getByText("Valid till 17/01/2027")).toBeTruthy();
  expect(screen.getByText("Ended 17/01/2027")).toBeTruthy();

  await fireEvent.press(screen.getByLabelText("Download invoice STY-2026-27-1"));
  await waitFor(() => expect(mockSharePdf).toHaveBeenCalled());
  expect(mockGet).toHaveBeenCalledWith("/api/v1/me/stays/documents/{document_id}/pdf", {
    params: { path: { document_id: "d1" } },
    parseAs: "arrayBuffer",
  });
  expect(mockSharePdf.mock.calls[0]?.[1]).toBe("STY-2026-27-1");
});

it("says so when nothing was purchased", async () => {
  mockGet.mockResolvedValue([]);
  await renderList();
  expect(await screen.findByText("No packages purchased yet.")).toBeTruthy();
});
