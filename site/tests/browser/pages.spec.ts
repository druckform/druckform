import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { isPublishing } from "../../scripts/check-placeholders.ts";
import { type Manifest, samples } from "../../src/samples.ts";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const manifest: Manifest = JSON.parse(read("src/generated/samples.json"));

const docsPage = "/docs/start/install/";
const missingPage = "/no-such-page/";
const pages = [
  "/samples/",
  ...samples.map(({ slug }) => `/samples/${slug}/`),
  "/legal/",
  missingPage,
  docsPage,
  "/docs/write/charts/",
  "/docs/write/components/",
  "/docs/extend/override/",
  "/docs/reference/commands/",
  "/docs/reference/components/",
];

const scrollWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

const violations = async (page: Page) => {
  const axe = new AxeBuilder({ page }).withTags([
    "wcag2a",
    "wcag2aa",
    "wcag21a",
    "wcag21aa",
    "wcag22aa",
  ]);
  return (await axe.analyze()).violations;
};

for (const path of pages) {
  for (const width of [320, 1280]) {
    test(`${path} at ${width} px is accessible and has no sideways scroll`, async ({ page }) => {
      await page.setViewportSize({ width, height: 640 });
      await page.goto(path);
      await expect(page.locator("h1")).toHaveCount(1);
      expect(await scrollWidth(page)).toBeLessThanOrEqual(width);
      // Code blocks that scroll become focusable shortly after the page has loaded.
      await expect(async () => expect(await violations(page)).toEqual([])).toPass({
        timeout: 5000,
      });

      // WCAG 1.4.12: readers can set these values without losing content.
      await page.addStyleTag({
        content: `* { letter-spacing: 0.12em !important; word-spacing: 0.16em !important; line-height: 1.5 !important; }
          p { margin-bottom: 2em !important; }`,
      });
      expect(await scrollWidth(page)).toBeLessThanOrEqual(width);
    });
  }

  test(`${path} describes itself for shared links`, async ({ page, request }) => {
    await page.goto(path);
    const url = `https://druckform.dev${path}`;
    const address = [
      ["link[rel=canonical]", "href", url],
      ['meta[property="og:url"]', "content", url],
    ] as const;
    for (const [selector, attribute, value] of address) {
      // The 404 page stands at every unknown address and has none of its own.
      if (path === missingPage) await expect(page.locator(selector)).toHaveCount(0);
      else await expect(page.locator(selector)).toHaveAttribute(attribute, value);
    }
    for (const [selector, attribute, value] of [
      ['meta[property="og:title"]', "content", /\S/],
      ['meta[property="og:description"]', "content", /\S/],
      ['meta[property="og:type"]', "content", /^(website|article)$/],
      ['meta[property="og:image"]', "content", "https://druckform.dev/preview.png"],
      ['meta[name="twitter:card"]', "content", "summary_large_image"],
    ] as const) {
      await expect(page.locator(selector)).toHaveAttribute(attribute, value);
    }
    expect((await request.get("/preview.png")).status()).toBe(200);
  });
}

test("the overview links every sample with its name and summary", async ({ page }) => {
  await page.goto("/samples/");
  const items = page.locator("main li");
  await expect(items).toHaveCount(samples.length);
  for (const [i, { slug, name, summary, previewAlt }] of samples.entries()) {
    await expect(items.nth(i).getByRole("link")).toHaveAttribute("href", `/samples/${slug}/`);
    await expect(items.nth(i).getByRole("link")).toHaveAccessibleName(`${previewAlt} ${name}`);
    await expect(items.nth(i)).toContainText(summary);
  }
});

for (const { slug, name, summary, kitInstall } of samples) {
  test(`${slug} shows the document and its source`, async ({ page, request }) => {
    await page.goto(`/samples/${slug}/`);
    await expect(page.locator("h1")).toHaveText(name);
    await expect(page.locator("main")).toContainText(summary);

    const images = page.locator("main img");
    const count = manifest[slug]?.pages.length ?? 0;
    expect(count).toBeGreaterThan(0);
    await expect(images).toHaveCount(count);
    for (let i = 0; i < count; i++) {
      await expect(images.nth(i)).toHaveAttribute("alt", `Page ${i + 1} of ${name}`);
    }

    const source = page.getByRole("region", { name: "Markdown source" });
    const lines = await source.locator(".ec-line").allInnerTexts();
    expect(lines.map((l) => l.trimEnd())).toEqual(
      read(`samples/${slug}.md`)
        .trimEnd()
        .split("\n")
        .map((l) => l.trimEnd()),
    );

    for (const file of [`${slug}.pdf`, `${slug}.md`]) {
      const href = `/samples/${slug}/${file}`;
      await expect(page.locator(`main a[href="${href}"]`)).toBeVisible();
      expect((await request.get(href)).status()).toBe(200);
    }
    await expect(page.getByRole("link", { name: "Whole project on GitHub" })).toHaveAttribute(
      "href",
      "https://github.com/druckform/druckform/tree/main/site/samples",
    );

    for (const command of [
      "git clone https://github.com/druckform/druckform",
      "cd druckform/site/samples",
      "druck kit install",
      `druck render ${slug}.md`,
    ]) {
      await expect(page.getByText(command, { exact: true })).toBeVisible();
      await expect(
        page.getByRole("button", { name: `Copy ${command}`, exact: true }),
      ).toBeVisible();
    }

    if (kitInstall) await expect(page.getByText(kitInstall, { exact: true })).toBeVisible();
    else await expect(page.locator("main")).not.toContainText("druck kit add");
  });
}

test("the Markdown source scrolls with the keyboard and keeps the page short", async ({ page }) => {
  await page.goto("/samples/security-audit/");
  const source = page.getByRole("region", { name: "Markdown source" });
  expect((await source.boundingBox())?.height).toBeLessThan(720);
  await source.focus();
  await page.keyboard.press("End");
  await expect.poll(() => source.evaluate((e) => e.scrollTop)).toBeGreaterThan(500);
});

for (const [width, height] of [
  [320, 640],
  [1280, 800],
] as const) {
  test(`the Markdown source ends within a line at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/samples/security-audit/");
    await page.evaluate(() => document.fonts.ready);
    const source = page.getByRole("region", { name: "Markdown source" });
    const cut = await source.evaluate((box) => {
      const first = box.querySelector(".ec-line .code");
      if (!first) throw new Error("no line");
      const top = first.getBoundingClientRect().top - box.getBoundingClientRect().top;
      const line = Number.parseFloat(getComputedStyle(first).lineHeight);
      return ((box.clientHeight - top) / line) % 1;
    });
    expect(cut).toBeGreaterThan(0.3);
    expect(cut).toBeLessThan(0.7);
  });
}

for (const [path, name] of [
  ["/samples/security-audit/", /^Copy druck kit add/],
  ["/samples/security-audit/", "Copy to clipboard"],
  [docsPage, "Copy to clipboard"],
] as const) {
  test(`${path} shows the focus on the button "${name}"`, async ({ page }) => {
    await page.goto(path);
    const button = page.getByRole("button", { name }).first();
    await page.keyboard.press("Tab"); // Focus from the keyboard, so that the ring shows.
    await button.focus();
    await expect(button).toHaveCSS("outline-style", "solid");
    await expect(button).toHaveCSS("outline-color", "rgb(255, 255, 255)");
    await expect(button).toHaveCSS("border-radius", "0px");
  });
}

test("the styles of the docs stay in the docs", async ({ page }) => {
  const docsStyle = () =>
    page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--sl-font"));
  for (const path of pages) {
    await page.goto(path);
    if (path.startsWith("/docs/")) expect(await docsStyle()).not.toBe("");
    else expect(await docsStyle(), path).toBe("");
  }
});

test("the overview gives priority to its first image only", async ({ page }) => {
  await page.goto("/samples/");
  await expect(page.locator("img[fetchpriority=high]")).toHaveCount(1);
  await expect(page.locator("main img").first()).toHaveAttribute("fetchpriority", "high");
});

test("copies the whole Markdown source", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/samples/security-audit/");
  await page.getByRole("button", { name: "Copy to clipboard" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(read("samples/security-audit.md").trimEnd());
});

test("the legal page names who is responsible", async ({ page }) => {
  await page.goto("/legal/");
  const main = page.locator("main");
  await expect(main.locator("address")).toContainText(/Email: \S/);
  // Only a site that is published needs the details. See scripts/check-placeholders.ts.
  if (isPublishing(process.env.SITE_PUBLISH)) await expect(main).not.toContainText(/\[[^\]]+\]/);
});

test("an unknown address leads back to the site", async ({ page }) => {
  const response = await page.goto(missingPage);
  expect(response?.status()).toBe(404);
  await expect(page.locator("h1")).toHaveText("Page not found");
  await expect(page.locator("main").getByRole("link", { name: "Home" })).toHaveAttribute(
    "href",
    "/",
  );
  await expect(page.locator("main").getByRole("link", { name: "Docs" })).toHaveAttribute(
    "href",
    docsPage,
  );
});

test("the docs have the site's header and footer and one theme", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(docsPage);
  const header = page.getByRole("banner");
  await expect(header.getByRole("link", { name: "druckform" })).toHaveAttribute("href", "/");
  for (const name of ["Samples", "Docs", "GitHub"]) {
    await expect(header.getByRole("link", { name })).toBeVisible();
  }
  await expect(page.getByRole("link", { name: "Legal" })).toBeVisible();
  await expect(page.locator("starlight-theme-select")).toHaveCount(0);
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(page.locator("main p").first()).toHaveCSS("color", "rgb(35, 31, 32)");
});

test("every code block that scrolls has a name of its own", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/docs/extend/override/");
  const scrolling = page.locator("main pre[role=region]");
  await expect.poll(() => scrolling.count()).toBeGreaterThan(5);
  const axe = new AxeBuilder({ page }).withRules(["landmark-unique"]);
  await expect(async () => expect((await axe.analyze()).violations).toEqual([])).toPass({
    timeout: 5000,
  });
  await expect(scrolling.first()).toHaveAccessibleName(/^Code example \d+$/);

  // A block that fits is no region, so it has no name either.
  await page.setViewportSize({ width: 4000, height: 640 });
  await expect(page.locator("main pre[aria-label]:not([role=region])")).toHaveCount(0);
});

for (const width of [320, 1280]) {
  test(`the search finds a docs page at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 });
    await page.goto(docsPage);
    await page.getByRole("button", { name: "Search" }).press("Enter");
    await page.getByRole("dialog").getByRole("textbox").fill("chart");
    const result = page.getByRole("dialog").getByRole("link", { name: "Charts" }).first();
    await expect(result).toBeVisible();
    expect(await scrollWidth(page)).toBeLessThanOrEqual(width);
    expect(await violations(page)).toEqual([]);
    await result.press("Enter");
    await expect(page).toHaveURL(/\/docs\/write\/charts\//);
  });
}

for (const path of ["/legal/", docsPage, "/docs/start/first-document/"]) {
  test(`${path} has at most 64 characters per line`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    const longest = await page.evaluate(() => {
      const range = document.createRange();
      const counts = [...document.querySelectorAll("main p")].flatMap((p) => {
        const lines = new Map<number, number>();
        const texts = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
        for (let text = texts.nextNode(); text; text = texts.nextNode()) {
          for (let i = 0; i < (text.textContent ?? "").length; i++) {
            range.setStart(text, i);
            range.setEnd(text, i + 1);
            const { width, top, height } = range.getBoundingClientRect();
            if (width === 0) continue;
            const line = Math.round((top + height / 2) / 10);
            lines.set(line, (lines.get(line) ?? 0) + 1);
          }
        }
        return [...lines.values()];
      });
      return Math.max(...counts);
    });
    expect(longest).toBeLessThanOrEqual(64);
  });
}

test("the docs menu on phones works with the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(docsPage);
  const menu = page.locator("#starlight__sidebar");
  const button = page.getByRole("button", { name: "Menu" });
  await expect(menu).toBeHidden();

  await button.press("Enter");
  await expect(menu).toBeVisible();
  for (const name of ["Samples", "GitHub"]) {
    await expect(menu.getByRole("link", { name })).toBeVisible();
  }
  expect(await violations(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();

  await button.press("Enter");
  await page.keyboard.press("Tab");
  await expect(menu.locator(":focus")).toHaveCount(1);
  await menu.getByRole("link", { name: "Your first document" }).press("Enter");
  await expect(page).toHaveURL(/\/docs\/start\/first-document\//);
});

test("loads only from its own host and sets no cookies", async ({ page, context, baseURL }) => {
  const origins = new Set<string>();
  page.on("request", (request) => {
    if (!/^(data|blob):/.test(request.url())) origins.add(new URL(request.url()).origin);
  });
  for (const path of pages) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  }
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("Markdown");
  await expect(page.getByRole("dialog").getByRole("link").first()).toBeVisible();
  expect([...origins]).toEqual([baseURL]);
  expect(await context.cookies()).toEqual([]);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("the source and the kit command are readable", async ({ page }) => {
    await page.goto("/samples/security-audit/");
    await expect(page.getByRole("region", { name: "Markdown source" })).toContainText(":::finding");
    await expect(page.getByText("druck kit add @druckform/consulting-kit")).toBeVisible();
    await expect(page.getByRole("button")).toHaveCount(0);
  });

  test("the docs are light and the menu opens", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(docsPage);
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await page.getByRole("button", { name: "Menu" }).press("Enter");
    await expect(page.locator("#starlight__sidebar")).toBeVisible();
  });
});
