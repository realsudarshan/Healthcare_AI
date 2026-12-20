import { expect, test } from "@playwright/test";

test.describe("Voice assistant", () => {
  test("guests are asked to sign in", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("voice-start-button").click();
    await expect(
      page.getByText("Sign in to use the voice assistant.")
    ).toBeVisible();
    await expect(page.getByTestId("multimodal-input")).toBeVisible();
  });

  test("voice APIs refuse guests", async ({ page }) => {
    await page.goto("/");
    const statuses = await page.evaluate(() =>
      Promise.all(
        ["token", "tools", "transcript", "report"].map(async (path) => {
          const response = await fetch(`/api/voice/${path}`, {
            body: "{}",
            method: "POST",
          });
          return response.status;
        })
      )
    );
    expect(statuses).toEqual([403, 403, 403, 403]);
  });
});
