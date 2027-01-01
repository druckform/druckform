export interface Sample {
  /** Name of the Markdown file in `site/samples`, and of the sample's page. */
  slug: string;
  name: string;
  /** One line on what the document contains. */
  summary: string;
  /** Command that installs the kit the sample needs. */
  kitInstall?: string;
  /** What the document takes from the kit. Shown above the command. */
  kitUse?: string;
  /** The page shown in overviews, 1 if absent. */
  previewPage?: number;
  /** What that page looks like. Leave out the sample's name, which stands below the image. */
  previewAlt: string;
}

export interface PageImage {
  /** Path on the site, for `<img src>`. */
  src: string;
  width: number;
  height: number;
  /** The same page in a smaller size. */
  srcSmall: string;
  widthSmall: number;
}

/** Page images by slug. `scripts/render-samples.ts` writes it to `src/generated/samples.json`. */
export type Manifest = Record<string, { pages: PageImage[] }>;

export const samples: Sample[] = [
  {
    slug: "security-audit",
    name: "Security audit",
    summary: "Nine findings with severity and recommendation, and a schedule for the fixes.",
    kitInstall: "druck kit add @druckform/consulting-kit",
    kitUse: "The findings and their summary come from the consulting kit. Add it to your project:",
    previewAlt: "First page with a summary, a framed finding and a list of nine findings.",
  },
  {
    slug: "quarterly-report",
    name: "Quarterly report",
    summary: "A cover page, charts and tables with a company's quarterly figures.",
    previewPage: 2, // The cover is almost empty.
    previewAlt: "Second page with a table of key figures and a bar chart of monthly revenue.",
  },
  {
    slug: "technical-manual",
    name: "Technical manual",
    summary: "Code, diagrams and a glossary for a small web service.",
    previewAlt: "First page with a diagram of the service and the commands that install it.",
  },
];
