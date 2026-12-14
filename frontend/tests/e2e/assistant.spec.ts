import { expect, test } from "@playwright/test";

test.describe("FarmMargin AI Assistant (live Groq + real UI)", () => {
  test("drawer opens across pages, navigates, sets filters, handles follow-up, and persists conversation", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/app/today");

    // Open global drawer from Today page
    const fab = page.getByRole("button", { name: "Ask KAIROS" });
    await expect(fab).toBeVisible();
    await fab.click();

    const drawerInput = page.locator("#ask-drawer-input");
    await expect(drawerInput).toBeVisible();

    // 1. Navigate to Markets and apply MTU 1010 variety filter
    await drawerInput.fill("Open markets and show paddy prices for MTU 1010");
    await page.locator(".kairos-drawer button[type='submit']").click();

    await expect(page).toHaveURL(/\/app\/markets/, { timeout: 25_000 });
    await expect(page.locator("select").nth(1)).toHaveValue("MTU 1010", { timeout: 10_000 });
    await expect(page.locator(".kairos-drawer .bubble[data-who='kairos']").last()).not.toContainText("Understanding your request", { timeout: 25_000 });

    // Conversation persisted after navigation
    await expect(page.locator(".kairos-drawer .bubble[data-who='you']")).toHaveCount(1);

    // 2. Follow-up retaining MTU 1010 and changing district to Coastal
    await drawerInput.fill("Now filter to Coastal district");
    await page.locator(".kairos-drawer button[type='submit']").click();
    await expect(page.locator("select").nth(3)).toHaveValue("Coastal district (sample)", { timeout: 25_000 });
    await expect(page.locator("select").nth(1)).toHaveValue("MTU 1010");

    // 3. Close and reopen drawer, verify conversation still present
    await page.locator(".kairos-drawer").getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("button", { name: "Ask KAIROS" })).toBeVisible();
    await page.getByRole("button", { name: "Ask KAIROS" }).click();
    await expect(page.locator(".kairos-drawer .bubble[data-who='you']")).toHaveCount(2);

    // 4. Focus East field on the map
    await drawerInput.fill("Show my East field on the map");
    await page.locator(".kairos-drawer button[type='submit']").click();
    await expect(page).toHaveURL(/\/app\/maps.*selected=fld-east/, { timeout: 25_000 });

    // 5. New chat clears messages
    await page.locator(".kairos-drawer").getByRole("button", { name: "New chat" }).click();
    await expect(page.locator(".kairos-drawer .bubble")).toHaveCount(0);
  });

  test("consequential ledger expense requires confirmation before posting", async ({ page }) => {
    await page.goto("/app/ask");
    const input = page.locator("#ask-input");
    await input.fill("Add 1250 rupees expense for pump diesel");
    await page.locator("form.ask-composer button[type='submit']").click();

    const confirmBtn = page.getByRole("button", { name: "Confirm & apply" });
    await expect(confirmBtn).toBeVisible({ timeout: 25_000 });
    await confirmBtn.click();

    await expect(page.getByText("Confirmed & applied")).toBeVisible();
    await expect(page.locator(".bubble[data-who='kairos']").last()).toContainText("1250");
  });

  test("handles unsupported commodity honestly without fabricating prices", async ({ page }) => {
    await page.goto("/app/ask");
    const input = page.locator("#ask-input");
    await input.fill("What is the tomato price in Karnataka today?");
    await page.locator("form.ask-composer button[type='submit']").click();

    const lastReply = page.locator(".bubble[data-who='kairos']").last();
    await expect(lastReply).not.toContainText("Understanding your request", { timeout: 25_000 });
    await expect(lastReply).toContainText(/not|only|paddy|andhra/i);
  });
});
