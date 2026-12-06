// Shared by the saved pack and PP-026 publication review. Etsy documents MB,
// not an exact byte convention; DoodleFleet deliberately uses decimal MB.
export const DIGITAL_CHANNEL_RULES = {
  id: "etsy-digital-files",
  version: "2026-12-04.1",
  checkedAt: "2026-12-04",
  channel: "etsy",
  maximumFiles: 5,
  maximumFileBytes: 20_000_000,
  maximumFilenameCharacters: 70,
  source: { id: "etsy-digital-files", title: "Etsy Help: How to Manage Your Digital Listings", url: "https://help.etsy.com/hc/en-us/articles/115015628347-How-to-Manage-Your-Digital-Listings" },
  byteInterpretation: "DoodleFleet uses a conservative 20,000,000-byte cap for Etsy's documented 20 MB per file; Etsy does not define the byte convention in this source.",
  supportedExtensions: ["bmp", "doc", "gif", "jpeg", "jpg", "mobi", "mov", "mp3", "mpeg", "pdf", "png", "psp", "rtf", "stl", "txt", "zip", "epub", "ibook"],
  availablePrintFormats: ["png", "jpeg"],
} as const;

export type DigitalFileRuleInput = { filename: string; format: string; contentType: string; byteSize: number };
export type DigitalFileIssue = { code: string; field: string; fileId: string | null; message: string; fix: string };
export function validateDigitalManifest(manifest: { channel: string; files: (DigitalFileRuleInput & { id?: string })[] }) {
  const issues: DigitalFileIssue[] = [];
  const add = (code: string, field: string, message: string, fix: string, fileId: string | null = null) => issues.push({ code, field, fileId, message, fix });
  if (manifest.channel !== "etsy") add("channel", "channel", "This destination has no verified digital-file rule set.", "Select an Etsy shop or keep this pack as an incomplete draft.");
  if (!manifest.files.length) add("files_required", "files", "The buyer's download pack has no files.", "Add at least one approved print file.");
  if (manifest.files.length > DIGITAL_CHANNEL_RULES.maximumFiles) add("file_count", "files", `This pack contains ${manifest.files.length} files; Etsy permits at most ${DIGITAL_CHANNEL_RULES.maximumFiles}.`, "Remove files until no more than five remain.");
  const names = new Set<string>();
  manifest.files.forEach((file, index) => {
    const field = `files.${index}`, label = file.filename || `File ${index + 1}`, id = file.id ?? null;
    if (!file.filename || file.filename.length > DIGITAL_CHANNEL_RULES.maximumFilenameCharacters || !/^[A-Za-z0-9._-]+$/u.test(file.filename) || [".", ".."].includes(file.filename)) add("filename", `${field}.filename`, `${label}: use at most 70 letters, numbers, periods, underscores or hyphens.`, "Save a buyer-facing filename using the permitted characters, including its extension.", id);
    const folded = file.filename.toLocaleLowerCase("en-US");
    if (names.has(folded)) add("filename_duplicate", `${field}.filename`, `${label}: another file has the same buyer-facing name.`, "Give every file a distinct filename.", id);
    names.add(folded);
    const extension = file.filename.split(".").at(-1)?.toLowerCase();
    if (!extension || !(DIGITAL_CHANNEL_RULES.supportedExtensions as readonly string[]).includes(extension)) add("format", `${field}.format`, `${label}: this file extension is not in Etsy's documented supported formats.`, "Use a supported approved PNG or JPEG print output.", id);
    const expected = file.contentType === "image/png" ? "png" : file.contentType === "image/jpeg" ? "jpeg" : null;
    if (!expected || file.format !== expected || !(expected === "png" ? extension === "png" : extension === "jpg" || extension === "jpeg")) add("format_mismatch", `${field}.format`, `${label}: the filename and format must match the verified PNG or JPEG bytes.`, "Use .png for PNG, or .jpg/.jpeg for JPEG. Renaming a file does not convert it.", id);
    if (!Number.isSafeInteger(file.byteSize) || file.byteSize < 1) add("byte_size", `${field}.byteSize`, `${label}: its verified byte size is missing or invalid.`, "Select a completed approved print output.", id);
    else if (file.byteSize > DIGITAL_CHANNEL_RULES.maximumFileBytes) add("file_size", `${field}.byteSize`, `${label}: ${file.byteSize.toLocaleString("en-GB")} bytes exceeds the ${DIGITAL_CHANNEL_RULES.maximumFileBytes.toLocaleString("en-GB")}-byte per-file cap.`, "Prepare and approve a smaller output, then replace this file. The master is retained.", id);
  });
  return { valid: issues.length === 0, issues, rules: DIGITAL_CHANNEL_RULES };
}
