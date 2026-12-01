export const BRIEF_STATUS_LABELS: Record<string, string> = { draft: "Draft", pending: "Awaiting review", changes_requested: "Changes requested", accepted: "Accepted", superseded: "Superseded" };
export const BRIEF_CONTENT_LABELS = {
  intendedBuyers: "Intended buyers", purchaseOccasions: "Purchase occasions", positioningReason: "Why a customer would choose this range",
  initialChannels: "Initial sales channels", deliveryCountries: "Delivery countries", marketReasons: "Reasons for these market choices",
  proposedName: "Proposed brand name", voice: "Brand voice", palette: "Proposed palette", visualReferences: "Visual references",
} as const;
export const BRIEF_SECTIONS = [
  { title: "Audience and positioning", fields: ["intendedBuyers", "purchaseOccasions", "positioningReason"] },
  { title: "Opening range and markets", fields: ["initialChannels", "deliveryCountries", "marketReasons"] },
  { title: "Brand direction", fields: ["proposedName", "voice", "palette", "visualReferences"] },
] as const;
export const FINDING_LABELS: Record<string, string> = { buyer_observation: "Buyer observation", comparable_product: "Comparable product", competitor_observation: "Competitor observation" };
export const ISSUE_KIND_LABELS: Record<string, string> = { missing_asset: "Missing asset", unresolved_right: "Unresolved right", open_decision: "Open decision" };
