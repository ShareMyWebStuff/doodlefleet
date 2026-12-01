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
  primary: PublicLink;
  account: { login: PublicLink; signup: PublicLink };
} = {
  home: { label: "Home", href: "/" },
  groups: [],
  links: [
    { label: "Services", href: "/#services" },
    { label: "How it works", href: "/#how-it-works" },
    { label: "Channels", href: "/#channels" },
    { label: "FAQs", href: "/#faqs" },
  ],
  primary: { label: "Tell us about your shop", href: "/#enquiry" },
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

export const navigationLinks = publicNavigation.links.filter(hasDestination);
