export enum NewsletterEnum {
  AI = "ai",
  Founder = "founder",
  Marketer = "marketer",
//   DigitalAdvertiser = "digital-advertiser",
//   Solopreneur = "solopreneur",
//   LeadgenSpecialist = "leadgen-specialist",
  // CEO = 'ceo',
}

// export interface NewsletterProps {
// 	type: NewsletterEnum
// }

/**
 * Target reader profile for a newsletter.
 * Used for (1) Jev relevance scoring of scraped articles (0-100 per newsletter)
 * and (2) marketing copy (landing pages, subject lines).
 */
export interface NewsletterAvatar {
  /** Short persona label, e.g. "AI-curious professional". */
  label: string;
  /** One-sentence description of the reader. */
  summary: string;
  /** Typical job titles / roles. */
  roles: readonly string[];
  /** Seniority and years of experience. */
  seniority: string;
  demographics: {
    ageRange: string;
    geography: string;
    /** Personal income band, when the reader is an employee. */
    incomeRange?: string;
    /** Employer or own-company size (revenue / headcount), when applicable. */
    companySize?: string;
  };
  goals: readonly string[];
  /** Pains and frustrations. */
  pains: readonly string[];
  jobsToBeDone: readonly string[];
  /** Why they open the daily 5-minute email every day. */
  dailyHook: string;
  contentPreferences: {
    formats: readonly string[];
    tone: string;
    voice: string;
  };
  monetizationFit: {
    /** Own digital products (guides, templates, PLR) they would buy. */
    digitalProducts: readonly string[];
    /** Tool / SaaS categories for affiliate offers. */
    affiliateCategories: readonly string[];
    /** Sponsor / advertiser categories that fit this audience. */
    sponsorCategories: readonly string[];
  };
  /** Inputs for Jev's 0-100 per-newsletter relevance score. */
  scoring: {
    /** Topics that should score high for this newsletter. */
    boostTopics: readonly string[];
    /** Topics to exclude or penalize, including topics owned by the other newsletters. */
    excludeTopics: readonly string[];
    /** Rubric sentence mapping article fit to 0-100 score bands. */
    guidance: string;
  };
}

/** One target avatar per active newsletter. */
export const NEWSLETTER_AVATARS: Record<NewsletterEnum, NewsletterAvatar> = {
  [NewsletterEnum.AI]: {
    label: "AI-curious professional",
    summary:
      "A non-technical, mid-level knowledge worker who wants to use AI to do their job faster and better, and fears falling behind colleagues who already do.",
    roles: [
      "Project or program manager",
      "Operations manager or specialist",
      "Business analyst (spreadsheets and dashboards, no coding)",
      "HR or People partner, recruiter",
      "Account manager, sales rep or customer success manager",
      "Management or strategy consultant",
      "Finance or accounting professional",
      "Executive assistant or office manager",
      "Trainer or L&D specialist",
    ],
    seniority:
      "Mid-level: 3-8 years of professional experience, an individual contributor or first-time team lead.",
    demographics: {
      ageRange: "26-40",
      geography:
        "Global, English-speaking: US, UK, Canada, Australia, Ireland and New Zealand, plus English-fluent professionals in Europe, India and elsewhere.",
      incomeRange: "USD 50k-120k per year (or local equivalent)",
      companySize: "Employed at organizations of 50-5,000 people",
    },
    goals: [
      "Save 5+ hours a week by handing repetitive work (emails, meeting notes, summaries, reports, slides) to AI",
      "Become the go-to AI person on their team and get credit for it in reviews and promotions",
      "Future-proof their career as AI changes what their role looks like",
      "Know which AI tools are worth using without wasting time testing dozens",
      "Produce sharper analysis, documents and presentations in less time",
    ],
    pains: [
      "AI news moves daily and they feel behind (FOMO and anxiety)",
      "Overwhelmed by hype, jargon and hundreds of new tools, and cannot tell what is real",
      "Gets generic, mediocre output from AI assistants and does not know how to prompt well",
      "Unsure what is allowed at work (company AI policy, data privacy, confidential information)",
      "No time to experiment between meetings and deadlines",
      "Fears that someone using AI, or AI itself, will replace them",
    ],
    jobsToBeDone: [
      "When a new AI model or tool launches, tell me in two minutes whether it matters for my job",
      "When I face a repetitive task (summarizing documents, drafting emails, building slides, cleaning spreadsheets), give me a ready-to-use prompt or workflow",
      "Help me sound informed about AI with my manager and in meetings",
      "Help me pick the right AI tool for a task without testing ten of them",
    ],
    dailyHook:
      "Every workday brings AI news they feel they should know and a task they suspect AI could do faster; the 5-minute read removes the fear of falling behind and hands them one thing to try at work today.",
    contentPreferences: {
      formats: [
        "Short news briefs with a 'why it matters for your job' line",
        "Step-by-step how-tos and copy-paste prompts",
        "Tool spotlights and comparisons with a clear verdict",
        "Real before/after workplace use cases",
        "Plain-language explainers of AI concepts",
      ],
      tone: "Practical, plain English, calm and reassuring: no hype, no doom.",
      voice:
        "A savvy colleague who tried it first; zero jargon, and any technical term is defined in one short clause.",
    },
    monetizationFit: {
      digitalProducts: [
        "Role-based prompt packs (PM, HR, sales, operations, finance)",
        "AI workflow guides and templates for email, meetings, reports and slides",
        "Cheat sheets and mini-courses for using ChatGPT, Claude, Gemini and Microsoft Copilot at work",
        "PLR AI-at-work guides",
      ],
      affiliateCategories: [
        "Paid tiers of AI assistants and chatbots",
        "AI meeting notetakers and transcription",
        "AI writing, slide and document tools",
        "No-code automation tools (e.g. Zapier, Make)",
        "AI courses and certifications",
      ],
      sponsorCategories: [
        "AI SaaS for knowledge workers",
        "Productivity and collaboration software",
        "Online learning and upskilling platforms",
        "Enterprise AI tools seeking bottom-up team adoption",
      ],
    },
    scoring: {
      boostTopics: [
        "Major AI model and product launches from leading labs (OpenAI, Anthropic, Google, Microsoft, Meta), explained for non-technical users",
        "New or updated AI tools a professional can use at work without code",
        "Practical workplace AI use cases, prompts and workflows",
        "AI inside everyday work software (Microsoft 365 Copilot, Google Workspace with Gemini, Notion, Slack)",
        "AI agents and automation for non-coders",
        "AI and the future of work (jobs, skills, careers, upskilling)",
        "AI policy, regulation, privacy and safety as they affect employees and employers",
        "Big-picture AI industry news with broad impact (major deals, lab strategy, plan changes for popular AI assistants)",
      ],
      excludeTopics: [
        "Developer and ML-engineering content (coding tutorials, APIs and SDKs, model training, fine-tuning, MLOps, research papers and benchmarks with no practical takeaway)",
        "Non-AI marketing tactics such as SEO, paid ads, email and social media growth (owned by the Marketer newsletter)",
        "Non-AI founder and business content such as fundraising, pricing, hiring and startup case studies (owned by the Founder newsletter)",
        "Crypto, web3 and trading",
        "Speculative AGI hype or doom with no practical takeaway",
        "Consumer gadget reviews unrelated to work",
      ],
      guidance:
        "Score by the article's main takeaway for a non-technical professional: 80-100 if they can apply it at work this week or must know it to stay current (major launch, useful no-code tool, practical workflow); 50-79 for relevant AI news with indirect workplace impact; 20-49 for niche, technical or speculative AI content; 0-19 if it is not about AI, is developer-only, or its main takeaway belongs to the Founder or Marketer newsletter.",
    },
  },
  [NewsletterEnum.Founder]: {
    label: "Early-revenue operator",
    summary:
      "A bootstrapped or indie founder of an online business who has first paying customers and is turning it into a stable, profitable company.",
    roles: [
      "Bootstrapped SaaS founder",
      "Indie hacker or solo founder",
      "E-commerce or DTC brand owner (Shopify, Amazon)",
      "Info-product creator selling courses, templates, communities or paid newsletters",
      "Agency or productized-service owner",
      "Co-founder or CEO of a small online business",
    ],
    seniority:
      "Owner-operator past first revenue, typically 1-5 years into the current business and still hands-on in product, sales and operations.",
    demographics: {
      ageRange: "25-45",
      geography:
        "Global, English-speaking: US, UK, Canada, Australia, Ireland and New Zealand, plus English-fluent professionals in Europe, India and elsewhere.",
      companySize: "$0-1M annual revenue (ARR), 1-10 people including contractors",
    },
    goals: [
      "Reach predictable, recurring revenue and replace their old salary",
      "Raise prices and improve the offer to earn more per customer without a big team",
      "Systemize operations so the business runs without the founder doing everything",
      "Make confident decisions (what to build, whom to hire first, where to spend) using benchmarks from businesses like theirs",
      "Grow profitably and stay independent, without venture capital",
    ],
    pains: [
      "Revenue is lumpy or stuck on a plateau after the first customers",
      "Underpricing and unsure how to package the offer",
      "Wearing every hat and drowning in support, admin and operations",
      "Deciding alone, with no co-founder or board to sanity-check choices",
      "Most startup advice is VC-centric and does not fit a bootstrapped business",
      "Cash-flow worry, churn and refunds",
      "Fear of making the wrong first hire or contractor choice",
    ],
    jobsToBeDone: [
      "Show me how a business like mine went from X to Y in revenue, with real numbers, so I can copy what applies",
      "Help me price and package my offer to earn more per customer",
      "Point me to tools, systems and SOPs that give me back hours every week",
      "Help me decide when and whom to hire and how to manage cash and margins",
    ],
    dailyHook:
      "They make business decisions alone every day (price, product, hiring, spend); a daily case study with real numbers plus one pricing, offer or operations tactic gives them a benchmark and an idea to act on today.",
    contentPreferences: {
      formats: [
        "Business case studies and teardowns with revenue, margin and pricing numbers",
        "Founder interviews and 'how we got to $X MRR' stories",
        "Pricing, packaging and offer tactics with examples",
        "Operations playbooks, SOPs and tool stacks",
        "Short decision frameworks for hiring, cash flow and prioritization",
      ],
      tone: "Direct, numbers-first and candid: no hype and no hustle culture.",
      voice: "A fellow founder a few steps ahead, sharing what worked and what failed.",
    },
    monetizationFit: {
      digitalProducts: [
        "Pricing and offer templates",
        "SOP and operations template packs",
        "Financial model and cash-flow spreadsheets",
        "Hiring and contractor onboarding kits",
        "In-depth case-study reports and PLR business guides",
      ],
      affiliateCategories: [
        "Payments and billing (e.g. Stripe, Paddle, Lemon Squeezy)",
        "Accounting and bookkeeping software",
        "E-commerce platforms",
        "CRM and help-desk tools",
        "No-code automation and internal tools",
        "Freelancer and remote-hiring marketplaces",
        "Business banking",
      ],
      sponsorCategories: [
        "B2B SaaS for small online businesses",
        "Fintech, payments and business banking",
        "E-commerce platforms and services",
        "Legal, incorporation and tax services",
        "Outsourcing and hiring platforms",
        "Marketplaces for buying and selling online businesses",
      ],
    },
    scoring: {
      boostTopics: [
        "Bootstrapped and indie business case studies with real revenue, profit or pricing numbers",
        "Pricing, packaging, offer design and monetization models",
        "Product decisions (what to build, productized services, retention and churn as business metrics)",
        "Operations, systems, SOPs, automation and tool stacks that give the founder leverage",
        "Hiring the first employees or contractors, delegation and outsourcing",
        "Small-business finance (cash flow, margins, profitability, bookkeeping, taxes, non-dilutive financing such as revenue-based financing and loans)",
        "Business strategy (niche selection, business-level positioning, moats, when to expand)",
        "Buying and selling small online businesses (micro-acquisitions)",
      ],
      excludeTopics: [
        "Channel-level marketing how-tos such as SEO tactics, paid ad campaigns, email copywriting and social media growth (owned by the Marketer newsletter)",
        "General AI news, model launches and AI tool roundups (owned by the AI newsletter; an AI tool is fine only as a detail inside a business case study)",
        "VC fundraising, pitch decks, startup funding-round news and venture-backed blitzscaling advice",
        "Pre-idea or wantrepreneur motivation, get-rich-quick and passive-income hype",
        "Big-company management and corporate leadership",
        "Crypto, trading and personal investing",
      ],
      guidance:
        "Score by usefulness to a bootstrapped founder at $0-1M ARR with 1-10 people: 80-100 for business case studies with real numbers, pricing or offer tactics, operations and tool leverage, or hiring and finance decisions; 50-79 for broader business strategy or founder stories with fewer specifics; 20-49 for VC-centric, big-company or generic motivational business content; 0-19 for content that is not about running a business, or whose main takeaway is a channel-level marketing how-to or general AI news (owned by the Marketer and AI newsletters).",
    },
  },
  [NewsletterEnum.Marketer]: {
    label: "Generalist digital marketer",
    summary:
      "A mid-level digital marketer who runs several channels at once (content, SEO, social, email, paid ads, analytics) and must keep up with platform changes while proving results.",
    roles: [
      "Digital marketing manager or specialist",
      "Marketing generalist or 'team of one' marketer",
      "Content marketing manager",
      "Growth marketer",
      "SEO or SEM specialist",
      "Social media manager",
      "Email or lifecycle marketer",
      "Marketing coordinator",
      "Freelance or agency marketer",
    ],
    seniority:
      "Mid-level: 3-8 years of experience, from specialist to manager, often owning several channels with a small team or none.",
    demographics: {
      ageRange: "25-38",
      geography:
        "Global, English-speaking: US, UK, Canada, Australia, Ireland and New Zealand, plus English-fluent professionals in Europe, India and elsewhere.",
      incomeRange: "USD 45k-110k per year (or local equivalent; freelancers comparable)",
      companySize: "In-house at companies of 10-1,000 people, or at agencies serving them",
    },
    goals: [
      "Hit traffic, lead and revenue targets on a limited budget",
      "Prove ROI and attribute results so leadership values marketing",
      "Spot platform and algorithm changes before they hurt performance",
      "Grow from specialist or generalist to marketing manager or head of marketing",
      "Find proven playbooks and templates to ship campaigns faster",
    ],
    pains: [
      "Platforms change constantly (Google updates; Meta, TikTok and LinkedIn algorithms; privacy and cookie changes) and they cannot keep up",
      "Spread thin across too many channels and never deep in any",
      "Attribution and measurement are broken, so proving what works is hard",
      "Rising ad costs and falling organic reach",
      "Pressure to produce more content with fewer resources",
      "Generic 'top 10 tips' content that is not actionable",
    ],
    jobsToBeDone: [
      "When a platform or algorithm changes, tell me what changed and what to do about it",
      "Give me a proven tactic, swipe file or teardown I can apply to a channel this week",
      "Show me benchmarks (CTR, open rate, CPC, conversion rate) so I know whether my numbers are good",
      "Help me measure and report results so leadership sees marketing's impact",
    ],
    dailyHook:
      "Every workday they ship across several channels while platforms keep changing; the 5-minute read flags what changed overnight and gives one tactic or teardown they can use in today's campaigns.",
    contentPreferences: {
      formats: [
        "Platform and algorithm update briefs with 'what to do now'",
        "Tactical channel how-tos and playbooks",
        "Campaign teardowns and real examples with metrics",
        "Benchmarks and data studies",
        "Swipe files, templates and checklists",
      ],
      tone: "Tactical, data-backed and concise: no fluff.",
      voice:
        "An experienced marketing peer sharing what is working right now, with examples and numbers.",
    },
    monetizationFit: {
      digitalProducts: [
        "Channel playbooks (SEO, email, paid social, content distribution)",
        "Content calendar and campaign planning templates",
        "Swipe files for ad copy, subject lines and landing pages",
        "Reporting and analytics dashboard templates",
        "PLR marketing guides",
      ],
      affiliateCategories: [
        "SEO and keyword research tools",
        "Email marketing platforms",
        "Social media scheduling and listening tools",
        "Ad creative and ad management tools",
        "Analytics and attribution tools",
        "Landing page and CRO tools",
        "Design tools",
        "Marketing courses and certifications",
      ],
      sponsorCategories: [
        "Martech SaaS (SEO, email, social, analytics, marketing automation, CRM)",
        "Ad platforms and creative tools",
        "Marketing agencies and freelancer marketplaces",
        "Marketing conferences, communities and courses",
      ],
    },
    scoring: {
      boostTopics: [
        "Search and SEO (Google algorithm and core updates, AI search features changing organic traffic, SEO tactics)",
        "Content marketing strategy, production and distribution",
        "Social media platform changes and organic growth tactics (LinkedIn, Instagram, TikTok, YouTube, X)",
        "Email marketing and lifecycle (deliverability, copy, segmentation, automation)",
        "Paid ads on Google, Meta, LinkedIn and TikTok (targeting, creative, bidding, budgets)",
        "Analytics, attribution, tracking and privacy changes (GA4, cookies, consent)",
        "Conversion rate optimization, landing pages and copywriting",
        "Campaign teardowns, benchmarks and data studies",
        "AI applied inside a specific marketing channel workflow, when the marketing craft is the main takeaway",
        "Marketing career growth and skills",
      ],
      excludeTopics: [
        "Fundraising, investors, company operations, hiring, pricing strategy and finance (business-owner decisions owned by the Founder newsletter)",
        "General AI news, model launches and AI tool roundups not tied to a marketing channel (owned by the AI newsletter)",
        "Developer and engineering content",
        "Sales management and cold-calling scripts with no marketing angle",
        "Ad-industry gossip, agency M&A and celebrity brand news with no tactical takeaway",
        "Generic motivation and productivity content",
      ],
      guidance:
        "Score by usefulness to a mid-level generalist marketer: 80-100 for content they can apply to a channel this week or must know to protect performance (platform or algorithm changes, proven tactics, teardowns with metrics, benchmarks); 50-79 for useful marketing strategy or industry news with less direct application; 20-49 for niche, beginner-level or fluffy brand content; 0-19 for non-marketing content, or content whose main takeaway is general AI news or a business-owner topic like fundraising, operations, pricing or hiring (owned by the AI and Founder newsletters).",
    },
  },
};
