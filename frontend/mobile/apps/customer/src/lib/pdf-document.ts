import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

/** Shared copies live in the cache. Downloads go to a folder the user chooses. */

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

/** Return false when the user backs out of the native folder picker. */
export async function savePdf(bytes: ArrayBuffer, fileName: string): Promise<boolean> {
  let folder: Directory;
  try {
    folder = await Directory.pickDirectoryAsync();
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code === "ERR_PICKER_CANCELLED" || code === "ERR_FILE_PICKING_CANCELLED") return false;
    throw error;
  }
  // Avoid overwriting a previously saved copy, including on iOS.
  const name = safePdfName(fileName).replace(/\.pdf$/, `-${Date.now()}.pdf`);
  const file = folder.createFile(name, "application/pdf");
  try {
    await file.write(bytes);
  } catch (error) {
    try { file.delete(); } catch { /* The provider may already have removed the partial file. */ }
    throw error;
  }
  return true;
}

export async function sharePdf(bytes: ArrayBuffer, fileName: string, dialogTitle: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new SharingUnavailableError();

  const file = new File(Paths.cache, safePdfName(fileName));
  file.create({ overwrite: true });
  await file.write(bytes);

  await Sharing.shareAsync(file.uri, {
    mimeType: "application/pdf",
    UTI: "com.adobe.pdf",
    dialogTitle,
  });
}
