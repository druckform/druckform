/**
 * Expressive Code makes each code block that scrolls a region, but gives it no name, and
 * screen readers can't tell such regions apart. This script numbers them. It runs in the
 * browser, because only there is it known which blocks scroll.
 */
export const codeLabels = `new MutationObserver((changes) => {
  const blocks = [...document.querySelectorAll(".expressive-code pre")];
  for (const { target } of changes) {
    const index = blocks.indexOf(target);
    if (index < 0) continue;
    if (target.getAttribute("role") === "region") {
      target.setAttribute("aria-label", "Code example " + (index + 1));
    } else target.removeAttribute("aria-label");
  }
}).observe(document, { subtree: true, attributeFilter: ["role"] });`;
