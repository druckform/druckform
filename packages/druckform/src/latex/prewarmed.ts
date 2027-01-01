/** What a LaTeX package name may look like: plain names only, nothing that could inject TeX. */
export const LATEX_PACKAGE_NAME = /^[A-Za-z0-9][A-Za-z0-9-]*$/;

/**
 * The LaTeX packages the druckform Docker image already warms. Keep in step with
 * docker/tectonic-prewarm.tex (tests/integration/prewarm-sync.test.ts checks it).
 */
export const PREWARMED_PACKAGES: readonly string[] = [
  "fontspec",
  "babel",
  "xcolor",
  "graphicx",
  "geometry",
  "hyperref",
  "placeins",
  "ulem",
  "tabularx",
  "booktabs",
  "array",
  "capt-of",
  "xltabular",
  "adjustbox",
  "fvextra",
  "amssymb",
  "pdflscape",
  "pgfplots",
];
