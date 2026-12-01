export const enquiryStages = ["starting", "existing"] as const;
export const enquirySupportAreas = ["launch", "manage", "grow", "expand"] as const;

export type EnquiryInput = {
  name: string;
  email: string;
  stage: (typeof enquiryStages)[number];
  shopUrl?: string;
  message: string;
  supportArea?: (typeof enquirySupportAreas)[number];
};

export type EnquiryField = keyof EnquiryInput | "website";
export type EnquiryFieldErrors = Partial<Record<EnquiryField, string>>;
export type EnquiryValidation =
  | { success: true; data: EnquiryInput }
  | { success: false; fieldErrors: EnquiryFieldErrors };

/** Plain-text fields only. This function is shared with the form, not the DB. */
export function validateEnquiry(input: unknown): EnquiryValidation {
  const values = input && typeof input === "object" && !Array.isArray(input)
    ? input as Record<string, unknown>
    : {};
  const fieldErrors: EnquiryFieldErrors = {};
  const text = (field: string) => typeof values[field] === "string" ? values[field].trim() : "";
  const name = text("name");
  const email = text("email").toLowerCase();
  const stage = text("stage");
  const message = text("message");
  // PostgreSQL char_length counts Unicode code points, not UTF-16 units.
  const messageLength = Array.from(message).length;
  let shopUrl = text("shopUrl");
  const supportArea = text("supportArea");

  if (!name || name.length > 100 || /[\u0000-\u001f\u007f]/u.test(name)) {
    fieldErrors.name = "Enter your name using 1–100 characters.";
  }
  if (!email || email.length > 254 || /[\u0000-\u001f\u007f]/u.test(email) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) {
    fieldErrors.email = "Enter a valid email address using no more than 254 characters.";
  }
  if (!(enquiryStages as readonly string[]).includes(stage)) {
    fieldErrors.stage = "Choose whether you are starting or already have a shop.";
  }
  if (messageLength < 20 || messageLength > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(message)) {
    fieldErrors.message = "Tell us what you need help with using 20–2,000 characters.";
  }
  if (values.shopUrl !== undefined && typeof values.shopUrl !== "string") {
    fieldErrors.shopUrl = "Enter a complete shop URL starting with https:// or http://.";
  } else if (shopUrl) {
    try {
      const url = new URL(shopUrl);
      if (shopUrl.length > 2048 || /[\u0000-\u001f\u007f]/u.test(shopUrl) || !["https:", "http:"].includes(url.protocol) || url.username || url.password) {
        throw new Error("Unsupported shop URL.");
      }
      shopUrl = url.href;
      if (shopUrl.length > 2048) throw new Error("Shop URL is too long.");
    } catch {
      fieldErrors.shopUrl = "Enter a complete shop URL starting with https:// or http:// (up to 2,048 characters).";
    }
  }
  if ((values.supportArea !== undefined && typeof values.supportArea !== "string") ||
      (supportArea && !(enquirySupportAreas as readonly string[]).includes(supportArea))) {
    fieldErrors.supportArea = "Choose launch, manage, grow or expand support.";
  }
  if (values.website !== undefined && (typeof values.website !== "string" || values.website.trim())) {
    fieldErrors.website = "Leave this field empty.";
  }
  if (Object.keys(fieldErrors).length) return { success: false, fieldErrors };

  return {
    success: true,
    data: {
      name,
      email,
      stage: stage as EnquiryInput["stage"],
      message,
      ...(shopUrl ? { shopUrl } : {}),
      ...(supportArea ? { supportArea: supportArea as EnquiryInput["supportArea"] } : {}),
    },
  };
}
