export interface Sample {
  /** Name of the Markdown file in `site/samples`, and of the sample's page. */
  slug: string;
  name: string;
  /** One line on what the document contains. */
  summary: string;
  /** Command that installs the kit the sample needs. */
  kitInstall?: string;
}

export interface PageImage {
  /** Path on the site, for `<img src>`. */
  src: string;
  width: number;
  height: number;
}

/** Page images by slug. `scripts/render-samples.ts` writes it to `src/generated/samples.json`. */
export type Manifest = Record<string, { pages: PageImage[] }>;

export const samples: Sample[] = [
  {
    slug: "security-audit",
    name: "Security audit",
    summary: "Nine findings with severity, evidence and a schedule for the fixes.",
    kitInstall: "druck kit add @druckform/consulting-kit",
  },
  {
    slug: "quarterly-report",
    name: "Quarterly report",
    summary: "A cover page, charts and tables with a company's quarterly figures.",
  },
  {
    slug: "technical-manual",
    name: "Technical manual",
    summary: "Code, diagrams and a glossary for a small web service.",
  },
];
