PeppyPress uses Next.js App Router, npm, Tailwind CSS 4, and shadcn/ui (Radix Nova with Lucide icons).

## Public navigation and brand theme

The public header lives in `components/public-header.tsx`, with interactive desktop and mobile navigation in `components/public-navbar.tsx`. It is mounted only in `app/(public)/layout.tsx`; put future authenticated pages in a separate route group to give them their own navigation. The existing homepage URL remains `/`.

Edit labels and destinations in `lib/public-navigation.ts`. Entries with `href: null` are deliberately omitted, and empty dropdown groups are hidden. The current checkout contains only `/`, so Product (Listings, Artwork Personalisation, Orders & Fulfilment), Resources, Pricing, Log in, and Get started await real public destinations. Set the account destinations when sign-in and sign-up routes exist; their desktop actions and mobile footer will then appear. Marketplace expansion, SEO tooling, and accounting are not configured.

The Integrations menu links to Etsy and PrintShrimp's public websites and labels them as external. These links do not claim a working PeppyPress connection. Replace them with PeppyPress integration pages when those pages exist.

The header pairs `public/peppypress-icon.png` (extracted from the approved favicon) with a text wordmark. A full approved logo can be placed at `public/peppypress-logo.svg` and used in `components/brand.tsx`.

Brand tokens are in `app/globals.css`, including success surfaces, input borders, opaque keyboard focus outlines, and the existing automatic system dark mode. Light mode uses the supplied brand colors. Dark mode uses lighter violet for readable primary text and focus. Primary buttons use opaque hover colors to maintain contrast. Shared components are configured by `components.json`; add more with `npx shadcn add <component>` following the [official existing Next.js setup](https://ui.shadcn.com/docs/installation/next).

Run the project checks with:

```bash
npm run lint
npm run typecheck
npm run build
```

The starter uses `next/font/google` for Geist fonts, so its first production build requires access to Google Fonts.

Verified the production preview with Playwright and Edge in light and system dark modes: desktop dropdowns, Tab/Shift+Tab, Enter and arrow navigation, Escape focus restoration, mobile Sheet focus trapping and link closure, expandable groups, and resize cleanup. No horizontal overflow was found at 320, 375, 768, 1023, 1024, or 1440px. Primary button text contrast is 5.96:1 in light mode and 6.21:1 in dark mode.

Axe reports no violations for the closed desktop navigation or expanded mobile Sheet in either theme. The open desktop dropdown produces one `aria-hidden-focus` report for Radix's intentional hidden focus proxy. Actual Tab/Shift+Tab tests confirm focus redirects into and out of the links correctly; the upstream focus guard is preserved to maintain keyboard navigation.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
