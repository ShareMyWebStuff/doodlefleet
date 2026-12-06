import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Revocable portfolio images must always pass through their live consent
  // check. Optimizer caches cannot be invalidated per publication, so only
  // static public assets may use /_next/image; protected images are unoptimized.
  images: {
    localPatterns: [
      { pathname: "/doodlefleet-icon.png", search: "" },
      { pathname: "/doodlefleet-logo.png", search: "" },
      { pathname: "/images/**", search: "" },
      { pathname: "/_next/static/media/**", search: "" },
      { pathname: "/*.svg", search: "" },
    ],
  },
  outputFileTracingIncludes: { "/*": ["./public/fonts/personalisation/**/*"] },
  // Private route/query values and auth callbacks can contain buyer details,
  // bearer tokens or credentials. Next 16.4 also forwards browser logs and
  // logs Server Function arguments unless explicitly disabled.
  logging: {
    serverFunctions: false,
    browserToTerminal: false,
    incomingRequests: {
      ignore: [/^\/api\/assigned-client-work(?:[/?]|$)/, /^\/(?:api\/|work\/)service-invoices(?:[/?]|$)/, /^\/(?:api\/)?handovers?(?:[/?]|$)/, /\?/, /^\/(?:api\/)?workspaces(?:[/?]|$)/, /^\/(?:api\/)?(?:activity|retention)(?:[/?]|$)/, /^\/(?:api\/)?service(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/transactions(?:[/?]|$)/, /^\/transactions(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/shops\/[^/?]+\/finance-access(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/customer-cases(?:[/?]|$)/, /^\/customer-cases(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/shops\/[^/?]+\/case-access(?:[/?]|$)/, /^\/api\/supplier-order-artwork(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/supplier-orders(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/shops\/[^/?]+\/(?:fulfilment-access|dispatch-access)(?:[/?]|$)/, /^\/work\/supplier-orders(?:[/?]|$)/, /^\/(?:api\/)?buyer-proofs(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/proofs(?:[/?]|$)/, /^\/work\/proofs(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/orders(?:[/?]|$)/, /^\/orders(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/launch-checklists(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/sync-(?:conflicts|jobs)(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/publishing(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/etsy-imports(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/listing-profiles(?:[/?]|$)/, /^\/listing-profiles(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/listing-library(?:[/?]|$)/, /^\/workspaces\/[^/?]+\/listings(?:[/?]|$)/, /^\/listings(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/shops\/[^/?]+\/(?:supplier-connection(?:[/?]|$)|connections\/printshrimp(?:[/?]|$))/, /^\/(?:api\/)?workspaces\/[^/?]+\/connections(?:[/?]|$)/, /^\/connections(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/pricing(?:[/?]|$)/, /^\/pricing(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/collections(?:[/?]|$)/, /^\/collections(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/suppliers(?:[/?]|$)/, /^\/suppliers(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/products(?:[/?]|$)/, /^\/products(?:[/?]|$)/, /^\/invitations(?:\/|$)/, /^\/service-invitations(?:\/|$)/, /[?&]returnTo=/, /^\/api\/auth(?:\/|$)/, /^\/api\/etsy\/callback(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/artworks?(?:[/?]|$)/, /^\/studio\/artwork(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/jobs(?:[/?]|$)/, /^\/work\/jobs(?:[/?]|$)/, /^\/api\/workspaces\/[^/?]+\/prints(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/mockup-templates(?:[/?]|$)/, /^\/studio\/mockup-templates(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/scene-images(?:[/?]|$)/, /^\/studio\/scene-images(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/media-packs(?:[/?]|$)/, /^\/studio\/media-packs(?:[/?]|$)/, /^\/api\/workspaces\/[^/?]+\/listings\/[^/?]+\/media-packs(?:[/?]|$)/, /^\/(?:api\/)?workspaces\/[^/?]+\/personalisation-templates(?:[/?]|$)/, /^\/studio\/personalisation-templates(?:[/?]|$)/, /^\/api\/workspaces\/[^/?]+\/listings\/[^/?]+\/personalisation(?:[/?]|$)/],
    },
  },
  async headers() {
    return [{ source: "/handover/:path*", headers: [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
      { key: "Cache-Control", value: "private, no-store" },
    ] }, { source: "/buyer-proofs/:path*", headers: [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
      { key: "Cache-Control", value: "private, no-store" },
    ] }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
