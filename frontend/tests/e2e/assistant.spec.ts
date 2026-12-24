import { expect, test } from "@playwright/test";

test.describe("FarmMargin AI Assistant (live Groq + real UI)", () => {
  test("drawer opens across pages, navigates, sets filters, handles follow-up, and persists conversation", async ({ page }) => {
    test.setTimeout(120_000);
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

    await expect(page).toHaveURL(/\/app\/markets/, { timeout: 60_000 });
    await expect(page.getByRole("combobox", { name: "Variety", exact: true })).toHaveValue(/mtu[ -]?1010/i, { timeout: 90_000 });
    await expect(page.locator(".kairos-drawer .bubble[data-who='kairos']").last()).not.toContainText(/Understanding your request|Planning and running tools/, { timeout: 25_000 });

    // Conversation persisted after navigation
    await expect(page.locator(".kairos-drawer .bubble[data-who='you']")).toHaveCount(1);

    // 2. Follow-up retaining MTU 1010 and changing the reported district
    await drawerInput.fill("Now filter to Anakapally district");
    await page.locator(".kairos-drawer button[type='submit']").click();
    await expect(page.getByRole("combobox", { name: "District", exact: true })).toHaveValue("Anakapalli", { timeout: 25_000 });
    await expect(page.getByRole("combobox", { name: "Variety", exact: true })).toHaveValue(/mtu[ -]?1010/i);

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
    await expect(lastReply).not.toContainText("Planning and running tools", { timeout: 25_000 });
    await expect(lastReply).toContainText(/not|only|paddy|andhra/i);
  });

  test("executes long multi-step command with multiple confirmations and Confirm all", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/app/ask");
    const input = page.locator("#ask-input");
    await input.fill(
      "Check my Kharif 2026 actual profit, check live weather in Guntur, add a 1200 rupees pump diesel expense, and add a weeding task for East field due 2026-12-16",
    );
    await page.locator("form.ask-composer button[type='submit']").click();

    const confirmAllBtn = page.getByRole("button", { name: /Confirm all \(2\)/i });
    await expect(confirmAllBtn).toBeVisible({ timeout: 45_000 });
    await confirmAllBtn.click();

    await expect(page.getByText("Confirmed & applied").first()).toBeVisible();
    await expect(page.locator(".bubble[data-who='kairos']").last()).toContainText(/1200|diesel|weeding/i);
  });

  test("persists long-term memory across New chat and page reload, and recalls it", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/app/ask");
    const input = page.locator("#ask-input");
    await input.fill("Remember that my primary buyer is Sri Sai Traders in Guntur and I prefer BPT 5204.");
    await page.locator("form.ask-composer button[type='submit']").click();

    const memorySection = page.getByRole("region", { name: "Long-term memory" });
    await expect(memorySection).toContainText(/Sri Sai Traders/i, { timeout: 30_000 });

    // New chat archives thread and keeps long-term memory
    await page.getByRole("button", { name: "New chat" }).click();
    await expect(page.locator(".bubble")).toHaveCount(0);
    await expect(memorySection).toContainText(/Sri Sai Traders/i);

    // Reload browser page and verify long-term memory survives in localStorage
    await page.reload();
    await expect(page.getByRole("region", { name: "Long-term memory" })).toContainText(/Sri Sai Traders/i);

    // Recall from memory in a fresh chat
    await page.locator("#ask-input").fill("Who is my primary buyer and which variety do I prefer?");
    await page.locator("form.ask-composer button[type='submit']").click();
    const reply = page.locator(".bubble[data-who='kairos']").last();
    await expect(reply).not.toContainText("Planning and running tools", { timeout: 30_000 });
    await expect(reply).toContainText(/Sri Sai Traders/i);
  });

  test("navigates from full Ask page to Cashflow, opens drawer, and switches to delayed sale scenario", async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto("/app/ask");
    await page.locator("#ask-input").fill("Open my cashflow page and switch to the delayed sale scenario");
    await page.locator("form.ask-composer button[type='submit']").click();

    await expect(page).toHaveURL(/\/app\/money\/cashflow/, { timeout: 30_000 });
    await expect(page.locator(".kairos-drawer")).toBeVisible();
    // the delayed-sale scenario is the slider on "What if the buyer pays late?", set to five weeks
    await expect(page.getByRole("button", { name: "5 weeks" }).filter({ visible: true })).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });
  });
});
