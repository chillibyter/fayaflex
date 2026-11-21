import { test, expect } from "playwright/test";

test("TeamEventCard variants preserve semantics and premium artwork in both themes", async ({ page }) => {
  await page.goto("/pulse-team-event-preview.html");
  await expect(page.locator("article")).toHaveCount(12);
  for (const theme of ["light", "dark"]) {
    for (const variant of ["default", "flame", "rank", "join"]) {
      const card = page.getByTestId(`event-${theme}-${variant}`);
      await expect(card).toHaveAttribute("data-pulse-event-variant", variant);
      await expect(card.getByRole("heading", { level: 3 })).toBeVisible();
      await expect(card.getByRole("link")).toHaveAttribute("href", /\/users\/specimen-/);
      await expect(card.locator("time")).toHaveAttribute("datetime", /Z$/);
      await expect(card.locator("svg")).toHaveAttribute("data-pulse-event-icon",
        variant === "rank" ? "trophy" : variant === "join" ? "join" : "flame");
    }
    const invalid = page.getByTestId(`event-${theme}-invalid-time`);
    await expect(invalid.getByText("Time unavailable")).toBeVisible();
    await expect(invalid.locator("time")).toHaveCount(0);
    await expect(invalid.getByText("just now")).toHaveCount(0);
    const long = page.getByTestId(`event-${theme}-long`);
    await expect(long.getByRole("heading", { level: 4 })).toBeVisible();
    await expect(long.getByRole("link")).toHaveAttribute("href", "/users/specimen%2Flong%20name/profile");
  }
  const gradients = await page.locator("linearGradient").evaluateAll(elements => elements.map(el => el.id));
  expect(new Set(gradients).size).toBe(gradients.length);
  expect(gradients.length).toBe(10);
  expect(await page.locator("[fill^='url('], [stroke^='url(']").evaluateAll(elements =>
    elements.every(el => {
      const value = el.getAttribute("fill")?.startsWith("url(") ? el.getAttribute("fill")! : el.getAttribute("stroke")!;
      return !!el.closest("svg")?.querySelector(`[id="${value.slice(5, -1)}"]`);
    }))).toBe(true);
  const flame = page.getByTestId("event-light-flame").locator("svg");
  await expect(flame.locator("stop")).toHaveCount(5);
  await expect(flame.locator("path").nth(1)).toHaveCSS("opacity", "0.4");
  await expect(flame.locator("path").first()).not.toHaveCSS("fill", "none");
  const trophy = page.getByTestId("event-light-rank").locator("svg");
  await expect(trophy.locator("rect")).toHaveCount(4);
  await expect(trophy.locator("stop")).toHaveCount(4);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByTestId("event-dark-join").getByRole("link").focus();
  await expect(page.getByTestId("event-dark-join").getByRole("link")).toBeFocused();
});
