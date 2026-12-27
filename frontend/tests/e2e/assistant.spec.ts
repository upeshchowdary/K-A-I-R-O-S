import { expect, test } from "@playwright/test";

/**
 * The live assistant on the real pages. Needs the assistant's key and, for the panel, <AskPanel /> mounted in the frame (inside/Shell.tsx).
 * What does not need the live service is in tests/unit/ask-page.test.tsx.
 */
const ask = async (page: import("@playwright/test").Page, words: string, box = "#ask-input") => { const line = page.locator(box).filter({ visible: true }); await line.fill(words); await line.press("Enter"); }; // while the page streams in, a hidden copy stands beside it
const answered = (page: import("@playwright/test").Page) => expect(page.locator("[data-state='pending']")).toHaveCount(0, { timeout: 60_000 });

test.describe("Ask KAIROS (live)", () => {
  test("an answer opens the page it speaks about, and the talk goes along in the panel", async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto("/app/ask");
    await ask(page, "Open markets and show paddy prices for MTU 1010");
    await expect(page).toHaveURL(/\/app\/markets/, { timeout: 60_000 });
    const panel = page.getByRole("complementary", { name: "Ask KAIROS" });
    await expect(panel).toBeVisible(); await answered(page);
    await expect(panel.locator("[data-who='you']")).toHaveCount(1);
    await expect(page.getByRole("combobox", { name: "Variety", exact: true })).toHaveValue(/mtu[ -]?1010/i, { timeout: 30_000 });
    // a follow-up keeps the variety and changes only the district
    await ask(page, "Now filter to Anakapally district", "#ask-small"); await answered(page);
    await expect(page.getByRole("combobox", { name: "District", exact: true })).toHaveValue("Anakapalli", { timeout: 25_000 });
    await panel.getByRole("button", { name: "Close" }).click(); await expect(panel).toHaveCount(0);
    // the whole talk is still there on its own page
    await page.goto("/app/ask"); await expect(page.locator("[data-who='you']")).toHaveCount(2);
  });

  test("an expense waits for a yes and can be taken back", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/app/ask"); await ask(page, "Add 1250 rupees expense for pump diesel"); await answered(page);
    const slip = page.getByRole("region", { name: "Write this in the money book?" });
    await expect(slip).toContainText("\u20b91,250"); await slip.getByRole("button", { name: "Yes, save it" }).click();
    await expect(slip).toContainText("Saved on this phone"); await expect(page.locator("[data-who='kairos']").last()).toContainText("1,250");
    await slip.getByRole("button", { name: "Undo" }).click(); await expect(slip).toContainText("Not saved");
  });

  test("a price it does not have is not made up", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/app/ask"); await ask(page, "What is the tomato price in Karnataka today?"); await answered(page);
    await expect(page.locator("[data-who='kairos']").last()).toContainText(/not|only|paddy|andhra/i);
  });

  test("several things are agreed to with one yes, each on the day that was named", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/app/ask"); await ask(page, "Add a 1200 rupees pump diesel expense, and add a weeding task for East field due 2027-01-16"); await answered(page);
    await expect(page.getByRole("region", { name: "Add this job?" })).toContainText("16 Jan");
    await page.getByRole("button", { name: "Yes to all 2" }).click(); await expect(page.getByText("Saved on this phone").first()).toBeVisible();
  });

  test("what it is told to remember outlives the chat and the page", async ({ page }) => {
    test.setTimeout(150_000); test.skip((page.viewportSize()?.width ?? 0) < 1280, "on a phone the memory is behind a button");
    await page.goto("/app/ask"); await ask(page, "Remember that my primary buyer is Sri Sai Traders in Guntur and I prefer BPT 5204."); await answered(page);
    const memory = page.getByRole("region", { name: "What it remembers" }); await expect(memory).toContainText(/Sri Sai Traders/i, { timeout: 30_000 });
    await page.getByRole("button", { name: "New chat" }).click(); await expect(page.locator("[data-who]")).toHaveCount(0);
    await page.reload(); await expect(memory).toContainText(/Sri Sai Traders/i);
    await ask(page, "Who is my primary buyer and which variety do I prefer?"); await answered(page); await expect(page.locator("[data-who='kairos']").last()).toContainText(/Sri Sai Traders/i);
  });

  test("opens Cash flow and moves the buyer's money to later", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/app/ask"); await ask(page, "Open my cashflow page and switch to the delayed sale scenario");
    await expect(page).toHaveURL(/\/app\/money\/cashflow/, { timeout: 40_000 }); await expect(page.getByRole("complementary", { name: "Ask KAIROS" })).toBeVisible();
    // the delayed-sale scenario is the slider on "What if the buyer pays late?", set to five weeks
    await expect(page.getByRole("button", { name: "5 weeks" }).filter({ visible: true })).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });
  });
});
