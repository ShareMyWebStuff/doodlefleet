import { hasDestination, publicNavigation, type PublicLink } from "@/lib/public-navigation";

type FooterGroup = {
  id: string;
  label: string;
  links: PublicLink[];
};

// Activate a workflow link only when its public page exists and describes
// availability accurately. Private app routes are not footer destinations.
const groups: FooterGroup[] = [
  {
    id: "create-launch",
    label: "Create & launch",
    links: [
      { label: "Product design", href: "/#design" },
      { label: "Listing creation", href: "/#listings" },
      { label: "Shop setup", href: "/#shops" },
      { label: "Marketplace publishing", href: "/#listings" },
    ],
  },
  {
    id: "run-business",
    label: "Run your business",
    links: [
      { label: "Order management", href: "/#operations" },
      { label: "Print fulfilment", href: "/#operations" },
      { label: "Accounting", href: null },
    ],
  },
  {
    id: "help-company",
    label: "Help & company",
    links: [
      { label: "FAQs", href: "/#faqs" },
      { label: "Contact", href: "/#enquiry" },
      { label: "Our approach", href: "/#our-approach" },
    ],
  },
  {
    id: "account",
    label: "Your account",
    links: [publicNavigation.account.login],
  },
  {
    id: "account-help",
    label: "Account help",
    links: [
      { label: "Reset password", href: "/forgot-password" },
      { label: "Verify your email", href: "/verify-email" },
    ],
  },
];

export const footerGroups = groups
  .map((group) => ({ ...group, links: group.links.filter(hasDestination) }))
  .filter((group) => group.links.length > 0);

const legalLinks: PublicLink[] = [
  { label: "Terms", href: null },
  { label: "Privacy", href: null },
  { label: "Cookies", href: null },
];

export const footerLegalLinks = legalLinks.filter(hasDestination);
