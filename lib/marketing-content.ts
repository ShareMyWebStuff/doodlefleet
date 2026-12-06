export type ServiceArea = {
  id: "plan" | "design" | "shops" | "listings" | "promotion" | "operations";
  title: string;
  description: string;
  points: string[];
  note?: string;
};

export type ProcessStep = { title: string; description: string };

export type SupportOption = {
  id: "launch" | "manage" | "grow" | "expand";
  title: string;
  description: string;
};

export type MarketingFaq = { question: string; answer: string };
export type SalesChannel = { name: string; status: "Planned support"; description: string };
export type Promotion = { id: string; title: string; description: string };

// The brief describes the intended managed service. Agree its scope before
// committing to work; do not present these activities as live app automation.
export const serviceAreas: ServiceArea[] = [
  {
    id: "plan",
    title: "Plan your range and build your brand",
    description: "Turn your ideas into a clear direction for your products, your buyers and your shop.",
    points: [
      "Research your products and audience; shape a range, collections and clear positioning.",
      "Explore naming, domain choices and a visual identity that suit your business.",
      "Develop your brand voice, visual style and shop story.",
    ],
  },
  {
    id: "design",
    title: "Create products people can picture owning",
    description: "Develop new designs or build on artwork and products you already have.",
    points: [
      "Artwork, sizes, colours, formats and personalised product options.",
      "Production-ready files and sample preparation to check the details.",
      "Product mockups, detail images and matching promotional assets.",
    ],
  },
  {
    id: "shops",
    title: "Set up and shape your shops",
    description: "Make a new or existing shop feel like your brand and easy to browse.",
    points: [
      "Assisted setup, shop branding, banners and a consistent visual style.",
      "Collections, categories, navigation and useful About-page content.",
      "Delivery details, customer guidance and improvements to existing shops.",
    ],
    note: "Marketplace shop customisation and independent website design involve different work. You keep control of account, identity and payment checks; suitable channel support is agreed first.",
  },
  {
    id: "listings",
    title: "Prepare listings for each channel",
    description: "Give buyers clear product information, adapted to the place you plan to sell.",
    points: [
      "Titles, descriptions, search terms, categories, attributes and product options.",
      "Reusable templates with product-specific details, pricing and delivery information.",
      "Organise existing products; agree assisted publishing, checks and ongoing listing maintenance.",
    ],
    note: "Channel access and publishing support are confirmed in your plan. Any live availability is limited to the specific service and channel supported by the reviewed examples; other work must be confirmed in your plan.",
  },
  {
    id: "promotion",
    title: "Help the right customers find you",
    description: "Give promotion a clear purpose, with content and channels that suit your products.",
    points: [
      "Social content, promotional assets, content planning and agreed scheduling.",
      "Suitable shopping feeds where your business, website and account qualify.",
      "Seasonal promotions, ongoing improvements and paid campaign support where agreed.",
    ],
    note: "Organic posts, shopping feeds and paid advertising are separate activities. Advertising spend and external platform fees are scoped separately from service fees.",
  },
  {
    id: "operations",
    title: "Keep orders moving and understand performance",
    description: "Plan the work after a sale and make sense of what your shop is costing and earning.",
    points: [
      "Order details, personalisation checks, production and fulfilment coordination, tracking and delivery updates.",
      "Customer questions, order problems, returns, refunds and reprints within the agreed service.",
      "Sales, costs and margins reporting, with useful business records exports where supported.",
    ],
    note: "Supported products, production arrangements and responsibilities are agreed first. Any records exports support your own bookkeeping and tax arrangements.",
  },
];

export const processSteps: ProcessStep[] = [
  {
    title: "Tell us where you are",
    description: "Share your idea, your existing shop or the products you want to develop. We start with your goals and the help you need.",
  },
  {
    title: "Agree the plan",
    description: "Define your range, brand direction, channels, budget and level of support, with clear responsibilities and approval points.",
  },
  {
    title: "Create and prepare",
    description: "Develop the designs, product assets, shop and listings in your agreed scope. Review the details together before anything goes live.",
  },
  {
    title: "Launch, manage and improve",
    description: "Follow the agreed launch and order plan, then review sales, costs and customer feedback to decide what to improve next.",
  },
];

export const supportOptions: SupportOption[] = [
  {
    id: "launch",
    title: "Launch",
    description: "Develop your brand, prepare your first products and plan the work needed to bring a shop to life.",
  },
  {
    id: "manage",
    title: "Manage",
    description: "Agree practical support for keeping listings, orders and everyday shop operations organised.",
  },
  {
    id: "grow",
    title: "Grow",
    description: "Plan useful content, review performance and explore suitable promotional campaigns.",
  },
  {
    id: "expand",
    title: "Expand",
    description: "Assess the next product range, sales channel or market, then agree the preparation and support it needs.",
  },
];

export const ownershipPrinciples: string[] = [
  "Your shop accounts stay under your ownership and control. You complete the required owner, identity and payment checks.",
  "Brand assets, design rights, permitted uses and final deliverables are agreed clearly before work begins.",
  "Important creative choices, product details and commercial decisions have defined approval points, with your creative input where required.",
  "Budgets, external costs and the scope of ongoing work are agreed in advance.",
  "The plan makes the next steps, responsibilities and anything awaiting your input clear.",
];

export const salesChannels: SalesChannel[] = [
  {
    name: "Etsy",
    status: "Planned support",
    description: "We’ll confirm suitable assisted work for your Etsy shop when we agree your plan. Any live availability is limited to the specific service and channel supported by the reviewed examples; other work must be confirmed in your plan.",
  },
  {
    name: "eBay",
    status: "Planned support",
    description: "We’ll confirm suitable assisted work for your eBay shop when we agree your plan. Any live availability is limited to the specific service and channel supported by the reviewed examples; other work must be confirmed in your plan.",
  },
  {
    name: "Shopify",
    status: "Planned support",
    description: "We’ll confirm suitable assisted work for your Shopify shop when we agree your plan. Any live availability is limited to the specific service and channel supported by the reviewed examples; other work must be confirmed in your plan.",
  },
];

export const promotions: Promotion[] = [
  {
    id: "organic-content",
    title: "Organic social content",
    description: "Prepare useful posts, seasonal content and matching visuals. Scheduling and ongoing posting are confirmed as part of the agreed work.",
  },
  {
    id: "shopping-feeds",
    title: "Suitable shopping feeds",
    description: "Prepare product information for shopping feeds where your business, website and account meet the channel’s requirements.",
  },
  {
    id: "paid-campaigns",
    title: "Scoped paid campaigns",
    description: "Agree goals, creative assets and the campaign support available before spending. Advertising budgets and external platform fees are separate from service fees.",
  },
];

export const promotionScopeNote = "A product listing, an organic post, a shopping feed and a paid advert do different jobs. We agree which activities fit your business, with availability depending on the channel, account and service scope.";

export const workspaceSummary = {
  title: "Creative support. A practical workspace.",
  description: "Your private DoodleFleet workspace can hold draft listings. Design, shop setup, promotional support and ongoing operations are agreed individually in your service plan.",
  note: "Creating an account does not book the full service or connect your sales channels. Tell us about your shop to agree the support you need.",
};

export const faqs: MarketingFaq[] = [
  {
    question: "Can you help if I already have a shop?",
    answer: "Yes. We can start with your existing products, artwork, branding and listings. Tell us what is working and where you need help, so we can agree improvements that fit your shop.",
  },
  {
    question: "Do I need to have products or designs ready?",
    answer: "You can bring an idea, existing artwork or an established product range. We’ll agree the research, design and preparation needed, including what you will contribute.",
  },
  {
    question: "Will I own my shop and brand?",
    answer: "Your shop accounts remain under your ownership and control. Ownership and permitted use of artwork, brand assets and final deliverables are agreed as part of the plan, with clear approval points for important decisions.",
  },
  {
    question: "How involved do I need to be?",
    answer: "You set the direction, provide accurate product and business details, and approve key creative and commercial choices. As the account owner, you complete required identity and payment checks and provide any creative involvement a marketplace requires. We agree the remaining responsibilities together.",
  },
  {
    question: "Which platforms can you help with?",
    answer: "Etsy, eBay and Shopify are planned support areas. Tell us where you sell and we’ll confirm which assisted work is suitable before agreeing a plan. Any live availability is limited to the specific service and channel supported by the reviewed examples; other work must be confirmed in your plan.",
  },
  {
    question: "Who makes and ships the products?",
    answer: "Production and fulfilment arrangements depend on the products and work we agree. Suitable makers, supported formats, checks, delivery responsibilities and the handling of order problems are confirmed before work goes ahead. You approve the chosen arrangements.",
  },
  {
    question: "Are advertising spend and marketplace fees included?",
    answer: "Advertising spend and marketplace, payment or other external platform fees are identified separately from DoodleFleet service fees. The budget and responsibilities are agreed before work begins.",
  },
  {
    question: "How much does the service cost?",
    answer: "Support is scoped around your products, channels and the work you need. Tell us about your shop so we can discuss suitable support and agree the costs before work begins.",
  },
];
