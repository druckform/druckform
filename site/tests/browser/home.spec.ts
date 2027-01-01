import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { samples } from "../../src/samples.ts";

const commands = [
  "npm install -g @druckform/core",
  "/plugin marketplace add druckform/druckform",
  "/plugin install druckform@druckform",
];

test("shows the headline and the install commands", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1")).toHaveText("Markdown in. Typeset PDF out.");
  await expect(page.locator("#install code")).toHaveText(commands);
});

const scrollWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

for (const width of [320, 416, 640, 960, 992, 1280]) {
  test(`no sideways scroll at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 });
    await page.goto("/");
    await expect(page.locator("#install code")).toHaveCount(commands.length);
    expect(await scrollWidth(page)).toBeLessThanOrEqual(width);
  });
}

// WCAG 1.4.12: readers can set these values without losing content.
for (const width of [320, 1280]) {
  test(`has room for wider text spacing at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await page.addStyleTag({
      content: `* { letter-spacing: 0.12em !important; word-spacing: 0.16em !important; line-height: 1.5 !important; }
        p { margin-bottom: 2em !important; }`,
    });
    await page.evaluate(() => document.fonts.ready);

    expect.soft(await scrollWidth(page)).toBeLessThanOrEqual(width);
    const overlaps = await page.evaluate(() => {
      const preview = document.querySelector(".preview")?.getBoundingClientRect();
      const headline = document.querySelector("h1");
      if (!preview || !headline) throw new Error("headline or preview is missing");
      // The boxes of the text itself, which can be wider than the heading.
      const range = document.createRange();
      range.selectNodeContents(headline);
      return [...range.getClientRects()].filter(
        (r) =>
          r.right > preview.left &&
          r.left < preview.right &&
          r.bottom > preview.top &&
          r.top < preview.bottom,
      ).length;
    });
    expect(overlaps).toBe(0);
  });
}

test("links each sample to its page and describes the image without repeating the name", async ({
  page,
}) => {
  await page.goto("/");
  const links = page.locator("section li a");
  await expect(links).toHaveCount(samples.length);
  for (const [i, { slug, name, previewAlt }] of samples.entries()) {
    await expect(links.nth(i)).toHaveAttribute("href", `/samples/${slug}/`);
    await expect(links.nth(i)).toHaveAccessibleName(`${previewAlt} ${name}`);
    expect(previewAlt.toLowerCase()).not.toContain(name.toLowerCase());
  }
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("works without JavaScript", async ({ page }) => {
    await page.goto("/");
    for (const command of commands) {
      await expect(page.getByText(command, { exact: true })).toBeVisible();
    }
    const pdf = page.getByRole("link", { name: "Open the PDF" });
    await expect(pdf).toBeVisible();
    await expect(pdf).toHaveAttribute("href", "/samples/security-audit/security-audit.pdf");
    await expect(page.getByRole("button")).toHaveCount(0);
  });
});

test("loads only from its own host", async ({ page, baseURL }) => {
  const origins = new Set<string>();
  page.on("request", (request) => {
    if (!request.url().startsWith("data:")) origins.add(new URL(request.url()).origin);
  });
  await page.goto("/");
  await page.locator("footer").scrollIntoViewIfNeeded();
  await page.waitForLoadState("networkidle");
  expect([...origins]).toEqual([baseURL]);
});

for (const width of [320, 1280]) {
  test(`has no accessibility violations at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await expect(page.locator("#install")).toBeVisible();
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(violations).toEqual([]);
  });
}

test("copies a command", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  const buttons = page.locator("#install").getByRole("button");
  await expect(buttons).toHaveCount(commands.length);
  await buttons.nth(1).click();
  await expect(page.locator("#install").getByText("Copied", { exact: true })).toBeAttached();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(commands[1]);
});

test("says when copying fails and selects the command", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error("blocked"));
  });
  await page.goto("/");
  await page.locator("#install").getByRole("button").first().click();
  await expect(page.locator("#install").getByRole("status").first()).toHaveText(
    "Copy failed. The command is selected.",
  );
  expect(await page.evaluate(() => getSelection()?.toString())).toBe(commands[0]);
});

test("confirms the second copy for its full time", async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.resolve();
  });
  await page.goto("/");
  const buttons = page.locator("#install").getByRole("button");
  const status = page.locator("#install").getByRole("status").nth(1);
  await buttons.nth(1).click();
  await page.clock.runFor(1500);
  await expect(status).toHaveText("Copied");
  await buttons.nth(2).click();
  await page.clock.runFor(1500);
  await expect(status).toHaveText("Copied");
  await page.clock.runFor(1500);
  await expect(status).toBeEmpty();
});

test("shows no copy button without a clipboard", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "clipboard", { value: undefined });
  });
  await page.goto("/");
  await expect(page.locator("#install code")).toHaveCount(commands.length);
  await expect(page.getByRole("button")).toHaveCount(0);
});
