import * as Sharing from "expo-sharing";

import { SharingUnavailableError, safePdfName, sharePdf } from "./pdf-document";

/**
 * The website's "Download PDF" on a phone: the bytes are written to the app's cache and handed to
 * the share sheet as a PDF file, never as a link the recipient cannot open.
 */

const mockWritten: { name: string; bytes: unknown; created: unknown }[] = [];

jest.mock("expo-file-system", () => ({
  Paths: { cache: "file:///cache" },
  File: class {
    readonly uri: string;
    private readonly name: string;
    constructor(directory: string, name: string) {
      this.name = name;
      this.uri = `${directory}/${name}`;
    }
    create(options: unknown) {
      mockWritten.push({ name: this.name, bytes: null, created: options });
    }
    async write(bytes: unknown) {
      const entry = mockWritten[mockWritten.length - 1];
      if (entry !== undefined) entry.bytes = bytes;
    }
  },
}));

jest.mock("expo-sharing", () => ({
  isAvailableAsync: jest.fn(),
  shareAsync: jest.fn(),
}));

const isAvailable = Sharing.isAvailableAsync as jest.Mock;
const share = Sharing.shareAsync as jest.Mock;

beforeEach(() => {
  mockWritten.length = 0;
  isAvailable.mockReset();
  share.mockReset();
});

test("writes the PDF to the cache, replacing an earlier copy, and shares the file", async () => {
  isAvailable.mockResolvedValue(true);
  const bytes = new ArrayBuffer(8);

  await sharePdf(bytes, "receipt-RCPT-0042.pdf", "Download PDF");

  expect(mockWritten).toEqual([{ name: "receipt-RCPT-0042.pdf", bytes, created: { overwrite: true } }]);
  expect(share).toHaveBeenCalledWith("file:///cache/receipt-RCPT-0042.pdf", {
    mimeType: "application/pdf",
    UTI: "com.adobe.pdf",
    dialogTitle: "Download PDF",
  });
});

test("a phone with no share sheet is told so rather than failing silently", async () => {
  isAvailable.mockResolvedValue(false);

  await expect(sharePdf(new ArrayBuffer(1), "x.pdf", "Download PDF")).rejects.toBeInstanceOf(SharingUnavailableError);
  expect(share).not.toHaveBeenCalled();
});

test("file names keep letters, digits, dots and dashes only", () => {
  expect(safePdfName("receipt-RCPT/2026 11.pdf")).toBe("receipt-RCPT-2026-11.pdf");
  expect(safePdfName("tax invoice-INV-7")).toBe("tax-invoice-INV-7.pdf");
  expect(safePdfName("///")).toBe("document.pdf");
});
