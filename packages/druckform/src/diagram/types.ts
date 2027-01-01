export interface DiagramResult {
  fenceContent: string;
  outputPdf: string; // absolute path to rendered PDF
}

/** The folders that the theme files of each diagram language are looked up in. */
export interface DiagramThemeDirs {
  mermaid: string;
  plantuml: string;
}
