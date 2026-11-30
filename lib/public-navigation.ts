export type PublicLink = {
  label: string;
  href: string | null;
  description?: string;
  external?: boolean;
};

export type AvailableLink = PublicLink & { href: string };

// Use null until a real public destination exists. Both navigation layouts
// consume this configuration, so unavailable pages never become dead links.
export const publicNavigation: {
  home: PublicLink;
  groups: { label: string; description: string; items: PublicLink[] }[];
  links: PublicLink[];
  account: { login: PublicLink; signup: PublicLink };
} = {
  home: { label: "Home", href: "/" },
  groups: [
    {
      label: "Product",
      description: "Explore the PeppyPress workflow.",
      items: [
        { label: "Listings", href: null },
        { label: "Artwork Personalisation", href: null },
        { label: "Orders & Fulfilment", href: null },
      ],
    },
    {
      label: "Integrations",
      description: "Visit the platforms. These links open their public websites.",
      items: [
        {
          label: "Etsy",
          href: "https://www.etsy.com/",
          description: "Explore the Etsy marketplace.",
          external: true,
        },
        {
          label: "PrintShrimp",
          href: "https://printshrimp.com/",
          description: "Explore print and fulfilment services.",
          external: true,
        },
      ],
    },
  ],
  links: [
    { label: "Resources", href: null },
    { label: "Pricing", href: null },
  ],
  account: {
    login: { label: "Log in", href: "/sign-in" },
    signup: { label: "Get started", href: "/sign-up" },
  },
};

export function hasDestination(link: PublicLink): link is AvailableLink {
  return typeof link.href === "string" && link.href.trim().length > 0;
}

export const navigationGroups = publicNavigation.groups
  .map((group) => ({ ...group, items: group.items.filter(hasDestination) }))
  .filter((group) => group.items.length > 0);

export const navigationLinks = [
  publicNavigation.home,
  ...publicNavigation.links,
].filter(hasDestination);
