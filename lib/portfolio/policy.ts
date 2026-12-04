/** Client-safe names and serializable metadata. Storage keys and rights records
 * belong to private snapshots; public projections must use an explicit allowlist. */
export const PORTFOLIO_SERVICES = ["plan", "design", "shops", "listings", "promotion", "operations"] as const;
export const PORTFOLIO_CHANNELS = ["etsy", "ebay", "shopify"] as const;
export const PORTFOLIO_CLAIMS = ["example", "rehearsal", "live"] as const;
export type PortfolioService = typeof PORTFOLIO_SERVICES[number];
export type PortfolioChannel = typeof PORTFOLIO_CHANNELS[number];
export type PortfolioClaim = typeof PORTFOLIO_CLAIMS[number];
export type PortfolioSourceKind = "artwork" | "scene";
export const PORTFOLIO_SERVICE_LABELS: Record<PortfolioService, string> = { plan: "Planning and brand", design: "Product design", shops: "Shop setup", listings: "Listing preparation", promotion: "Promotion", operations: "Order operations" };
export const PORTFOLIO_CHANNEL_LABELS: Record<PortfolioChannel, string> = { etsy: "Etsy", ebay: "eBay", shopify: "Shopify" };
export type PortfolioSourceFile = { objectKey: string; sha256: string; contentType: "image/png" | "image/jpeg"; byteSize: number; width: number; height: number };
export type PortfolioArtworkReference = { versionId: string; artworkId: string; number: number; sha256: string; rightsRevisionId: string | null; rightsRevision: number | null; rightsFingerprint: string | null; rightsStatus: string; rightsMissing: string[] };
export type PortfolioSourceRef = {
  kind: PortfolioSourceKind; id: string; workspaceId: string; title: string; href: string; fingerprint: string;
  file: PortfolioSourceFile; artworks: PortfolioArtworkReference[];
  components: { kind: string; id: string; fingerprint: string }[];
};
export type PortfolioSourceOption = { kind: PortfolioSourceKind; id: string; title: string; href: string; width: number; height: number; blockers: string[] };
export type PortfolioDisplay = { key: string; sha256: string; contentType: "image/png"; byteSize: number; width: number; height: number };
export type PortfolioEvidenceInput = { service: PortfolioService; channel: PortfolioChannel; claim: PortfolioClaim; pilotRunId?: string | null; reference?: string | null };
export type PortfolioEvidence = { service: PortfolioService; channel: PortfolioChannel; claim: PortfolioClaim; pilotRunId: string | null; reference: string | null; fingerprint: string; availabilityCopy: string; blockers: string[]; origin: "live" | "rehearsal" | "none"; href: string | null };
export const PORTFOLIO_DISPLAY_MAX_EDGE = 1600;
export const PORTFOLIO_DISPLAY_MAX_BYTES = 8 * 1024 * 1024;
export const PORTFOLIO_DISPLAY_RENDERER = "portfolio-display-v1-srgb-stripped-png";
