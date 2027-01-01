import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkLinks } from "../scripts/check-links.ts";

function site(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "links-"));
  for (const [name, html] of Object.entries(files)) {
    const file = join(dir, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, html);
  }
  return dir;
}

describe("checkLinks", () => {
  it("reports a missing page", () => {
    const dist = site({ "index.html": '<a href="/nope/">x</a><img src="/missing.png">' });
    const out = checkLinks(dist);
    expect(out).toHaveLength(2);
    expect(out[0]).toContain("/nope/");
    expect(out[1]).toContain("/missing.png");
  });

  it("reports a missing anchor", () => {
    const dist = site({
      "index.html":
        '<a href="/a/#gone">x</a><a href="#here">y</a><a href="#nowhere">z</a><h2 id="here">h</h2>',
      "a/index.html": '<h2 id="there">h</h2>',
    });
    const out = checkLinks(dist);
    expect(out).toHaveLength(2);
    expect(out[0]).toContain("/a/#gone");
    expect(out[1]).toContain("#nowhere");
  });

  it("accepts /a/, /a/index.html and encoded anchors", () => {
    const dist = site({
      "index.html":
        '<a href="/a/">1</a><a href="/a/index.html">2</a><a href="/a/#gr%C3%B6%C3%9Fe">3</a><a href="/a">4</a>' +
        '<a href="https://example.com/x">5</a><a href="mailto:a@b.c">6</a><img src="/logo.svg">',
      "a/index.html": '<h2 id="größe">h</h2>',
      "logo.svg": "<svg/>",
    });
    expect(checkLinks(dist)).toEqual([]);
  });

  it("ignores links in text and in other attributes", () => {
    const dist = site({
      "index.html":
        '<code>::chart{type=line src="data/a.csv" id=x}</code>' +
        "<button data-code='x src=\"data/b.csv\" y' disabled>Copy</button><a class=b href=/gone/>1</a>",
    });
    expect(checkLinks(dist)).toEqual(["/index.html: no file for /gone/"]);
  });

  it("finds links however the tag is written", () => {
    // In `alt= src=/x.png` the browser reads `src=/x.png` as the value of alt.
    const dist = site({
      "index.html":
        '<a href = "/spaces/">1</a><img alt= src=/no-src.png><a href="/glued/"class="x">2</a>' +
        '<img alt= "" src=/image.png><a title="a > b" href="/after-gt/">3</a><a HREF="/upper/">4</a>' +
        '<a href="/entity/?a=1&#x26;b=2">5</a><template><a href="/template/">6</a></template>',
    });
    expect(checkLinks(dist)).toEqual([
      "/index.html: no file for /spaces/",
      "/index.html: no file for /glued/",
      "/index.html: no file for /image.png",
      "/index.html: no file for /after-gt/",
      "/index.html: no file for /upper/",
      "/index.html: no file for /entity/?a=1&b=2",
      "/index.html: no file for /template/",
    ]);
  });

  it("ignores links in comments and scripts", () => {
    const dist = site({
      "index.html": "<!-- <a href='/old/'>x</a> --><script>const a = '<a href=\"/js/\">';</script>",
    });
    expect(checkLinks(dist)).toEqual([]);
  });
});
