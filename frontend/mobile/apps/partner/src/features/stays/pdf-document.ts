import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

/**
 * Hands a downloaded PDF to the phone: the website's "Download" button, on a phone.
 *
 * The Stays documents are authenticated downloads, so opening the URL in a browser is refused
 * (the browser holds no session). The caller fetches the bytes through the app's own API client;
 * this writes them to the app's cache and opens the share sheet, where the host saves the file to
 * Files or Drive, opens it in a PDF reader, or sends it to their accountant.
 */

/** The phone has no share sheet to hand the file to (it can happen on some Android profiles). */
export class SharingUnavailableError extends Error {
  constructor() {
    super("This phone cannot open or save files from this app.");
    this.name = "SharingUnavailableError";
  }
}

/** A file name the file system accepts, from a document number the server chose. */
export function safePdfName(name: string): string {
  const base = name.replace(/\.pdf$/i, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return `${base === "" ? "document" : base}.pdf`;
}

export async function sharePdf(bytes: ArrayBuffer, fileName: string, dialogTitle: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new SharingUnavailableError();

  const file = new File(Paths.cache, safePdfName(fileName));
  file.create({ overwrite: true });
  await file.write(bytes);

  await Sharing.shareAsync(file.uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle });
}
