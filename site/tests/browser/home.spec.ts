import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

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

test("no sideways scroll at 320 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  await expect(page.locator("#install code")).toHaveCount(commands.length);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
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

test("shows no copy button without a clipboard", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "clipboard", { value: undefined });
  });
  await page.goto("/");
  await expect(page.locator("#install code")).toHaveCount(commands.length);
  await expect(page.getByRole("button")).toHaveCount(0);
});
