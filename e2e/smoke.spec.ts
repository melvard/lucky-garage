import { expect, test } from "./fixtures.js";

test("serves the game page from the static build without external requests", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/Lucky Garage/);
  await expect(page.getByRole("heading", { level: 1, name: "Lucky Garage" })).toBeVisible();
  await expect(page.getByText("Fictional credits only")).toBeVisible();
});
