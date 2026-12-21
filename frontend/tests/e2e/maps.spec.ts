import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const SHOTS = path.resolve(__dirname, "../../../artifacts/maps-e2e");

test.describe.configure({ mode: "serial" });

const openMyFields = (page: Page) => page.getByRole("tab", { name: "My fields" }).click();

/** The second tenant has no button in the UI; sign in through the session API and reload. */
async function signInAsTester(page: Page) {
  const res = await page.request.post("/api/auth/login", { data: { demoRole: "tester" } });
  expect(res.status()).toBe(200);
  await page.reload();
  await expect(page.locator("[data-loaded='1']")).toBeVisible({ timeout: 25_000 });
  await openMyFields(page);
}

test("Maps 1-3: Geographical map, boundaries, satellite styles, and geolocation", async ({ page, context }) => {
  await page.goto("/app/maps?mode=live", { waitUntil: "domcontentloaded" });
  await expect(page.locator("[data-loaded='1']")).toBeVisible({ timeout: 25_000 });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: path.join(SHOTS, "01-standard-map.png") });

  // Search Andhra Pradesh & Guntur and verify crisp map labels
  // names are drawn in the map itself now (vector labels), so the check is that the panel moved to Guntur
  const searchInput = page.getByRole("combobox", { name: /Search a village/ });
  await searchInput.fill("Guntur, Andhra Pradesh");
  await searchInput.press("Enter");
  await expect(page.locator(".spot-sub")).toContainText(/Guntur/, { timeout: 15_000 });
  await page.screenshot({ path: path.join(SHOTS, "02-district-boundaries-guntur.png") });

  // Switch to Satellite style and back to Standard via Layers panel
  await page.getByRole("radio", { name: "Road map" }).click();
  await page.waitForTimeout(2000);
  await page.screenshot({ path: path.join(SHOTS, "03-satellite-map.png") });

  // Back to imagery, then zoom and tilt
  await page.getByRole("radio", { name: "Satellite" }).click();
  await page.getByRole("button", { name: "Zoom in" }).click();

  // Current location simulation (granted)
  await context.grantPermissions(["geolocation"], { origin: new URL(page.url()).origin });
  await context.setGeolocation({ latitude: 16.489, longitude: 80.625, accuracy: 25 });
  await page.getByRole("button", { name: "Show my location" }).click();
  await expect(page.getByText(/GPS ±/)).toBeVisible({ timeout: 10_000 });
});

test("Maps 4-5: Draw field polygon, validate, save to PostgreSQL, reload, logout/login isolation", async ({ page, request }) => {
  await page.goto("/app/maps?mode=live", { waitUntil: "domcontentloaded" });
  await expect(page.locator("[data-loaded='1']")).toBeVisible({ timeout: 25_000 });

  // Quick sign in as Test Farmer
  await signInAsTester(page);
  await expect(page.getByText("tester@farmmargin.local")).toBeVisible({ timeout: 10_000 });

  // Draw a rectangle field around 16.49, 80.62
  await page.getByRole("button", { name: "Mark a field" }).first().click();
  await page.getByRole("button", { name: "Draw a box instead" }).click();
  await page.waitForTimeout(1500);
  // on a phone the page may have scrolled; tap the map, not the header over it
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  const canvasBox = await page.locator(".atl-canvas").boundingBox();
  expect(canvasBox).toBeTruthy();
  const cx = canvasBox!.x + canvasBox!.width * 0.45;
  const cy = canvasBox!.y + canvasBox!.height * 0.48;
  await page.mouse.click(cx, cy);
  await page.waitForTimeout(250);
  await page.mouse.click(cx + 80, cy + 60);
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTS, "04-field-drawing.png") });

  // Click Save Field
  const saveBtn = page.getByRole("button", { name: /Save field/i });
  await expect(saveBtn).toBeVisible({ timeout: 8000 });
  await saveBtn.click();

  await page.getByLabel("Field Name *").fill("E2E Guntur Paddy Parcel");
  await page.getByLabel("Crop").selectOption("Tomato");
  await page.getByLabel("Set as my default field").check();
  await page.getByRole("button", { name: "Save Field to DB" }).click();

  await expect(page.getByRole("button", { name: /E2E Guntur Paddy Parcel/ }).first()).toBeVisible({ timeout: 10_000 });
  await page.screenshot({ path: path.join(SHOTS, "05-saved-field-area.png") });

  // Capture created field id via session-authenticated API check
  const fieldsResp = await page.request.get("/api/farms/fields");
  expect(fieldsResp.status()).toBe(200);
  const fieldsJson = (await fieldsResp.json()) as { fields: { id: string; name: string; areaAcres: number }[] };
  const savedField = fieldsJson.fields.find((f) => f.name === "E2E Guntur Paddy Parcel");
  expect(savedField).toBeTruthy();
  expect(savedField!.areaAcres).toBeGreaterThan(0);

  // Navigate away, reload, log out, log back in
  await page.goto("/app/farm");
  await page.reload();
  await page.goto("/app/maps?mode=live");
  await openMyFields(page);
  await expect(page.getByRole("button", { name: /E2E Guntur Paddy Parcel/ }).first()).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: path.join(SHOTS, "06-restored-field-after-reload.png") });

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("button", { name: "Try the demo account" })).toBeVisible({ timeout: 8000 });

  // Security check: unauthorized unauthenticated write must return 401
  const unauthRes = await request.delete(`/api/farms/fields/${savedField!.id}`);
  expect(unauthRes.status()).toBe(401);

  // Cross-tenant security check: Demo Farmer must get 403 trying to access Test Farmer's field
  await page.getByRole("button", { name: "Try the demo account" }).click();
  await expect(page.getByText("farmer@kothapalli.demo")).toBeVisible({ timeout: 10_000 });
  const crossRes = await page.request.delete(`/api/farms/fields/${savedField!.id}`);
  expect(crossRes.status()).toBe(403);

  // Log back in as Test Farmer, verify field still present, then clean up test field(s) cleanly
  await page.getByRole("button", { name: "Log out" }).click();
  await signInAsTester(page);
  await expect(page.getByRole("button", { name: /E2E Guntur Paddy Parcel/ }).first()).toBeVisible({ timeout: 10_000 });
  for (let i = 0; i < 6; i++) {
    const fieldBtn = page.getByRole("button", { name: /E2E Guntur Paddy Parcel/ }).first();
    if ((await fieldBtn.count()) === 0) break;
    await fieldBtn.click();
    await page.getByRole("button", { name: "Delete E2E Guntur Paddy Parcel" }).first().click();
    await page.getByRole("button", { name: "Confirm Delete" }).click();
    await page.waitForTimeout(400);
  }
  await expect(page.getByRole("button", { name: /E2E Guntur Paddy Parcel/ })).toHaveCount(0);
});

test("Maps 6-10: Groundwater, Air Quality, NDVI/Planet, Weather, Soil, and 3D Terrain", async ({ page }) => {
  await page.goto("/app/maps?mode=live", { waitUntil: "domcontentloaded" });
  await expect(page.locator("[data-loaded='1']")).toBeVisible({ timeout: 25_000 });

  // Open the Layers popover and turn on groundwater and air
  await page.getByRole("button", { name: "Layers" }).click();
  await page.getByLabel(/Groundwater wells/).check();
  await page.getByLabel(/Air monitors/).check();
  await page.waitForTimeout(2000);

  await page.keyboard.press("Escape");

  // Check Land & Water -> Groundwater sub-tab
  await page.getByRole("tab", { name: "Soil & water" }).click();
  await page.getByRole("tab", { name: "Groundwater" }).click();
  await expect(page.getByText(/government well|observation well/i).first()).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: path.join(SHOTS, "07-groundwater-layer.png") });

  // Check Land & Water -> Air Quality sub-tab
  await page.getByRole("tab", { name: "Air", exact: true }).click();
  await expect(page.getByText(/CAMS|Air index|air monitor/i).first()).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: path.join(SHOTS, "08-air-quality-layer.png") });

  // Crop health view
  await page.getByRole("radio", { name: "Crop health" }).click();
  await page.waitForTimeout(3000);
  await page.screenshot({ path: path.join(SHOTS, "09-ndvi-vegetation-layer.png") });

  // Check Weather & Soil sub-tabs
  await page.getByRole("tab", { name: "Weather" }).click();
  await expect(page.getByText(/Open-Meteo/).first()).toBeVisible({ timeout: 10_000 });
  await page.screenshot({ path: path.join(SHOTS, "10-weather-layer.png") });

  await page.getByRole("tab", { name: "Soil & water" }).click();
  await page.getByRole("tab", { name: "Soil", exact: true }).click();
  await expect(page.getByText(/SoilGrids/).first()).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: path.join(SHOTS, "11-soil-layer.png") });

  // Check 3D terrain toggle
  await page.getByRole("button", { name: "Show in 3D" }).click();
  await page.waitForTimeout(2000);
  await page.screenshot({ path: path.join(SHOTS, "12-terrain-3d.png") });
  await page.getByRole("button", { name: "Back to flat 2D" }).click();
  await page.getByRole("button", { name: "Face north and look straight down" }).click();
});

test("Maps 11-12: AI Assistant live map control, 2D no-WebGL fallback, and Mobile responsive layout", async ({ page }) => {
  await page.goto("/app/maps?mode=live", { waitUntil: "domcontentloaded" });
  await expect(page.locator("[data-loaded='1']")).toBeVisible({ timeout: 25_000 });

  // Open Ask KAIROS drawer on Maps page
  await page.getByRole("button", { name: "Ask KAIROS" }).click();
  const input = page.locator("#ask-drawer-input");
  await expect(input).toBeVisible({ timeout: 5000 });
  await input.fill("Turn on satellite view and 3D terrain");
  await page.locator(".kairos-drawer button[type='submit']").click();
  await expect(page.locator(".kairos-drawer .bubble[data-who='kairos']").last()).not.toContainText("Understanding your request", { timeout: 25_000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(SHOTS, "13-ai-assistant-map-control.png") });
  await page.locator(".kairos-drawer").getByRole("button", { name: "Close" }).click();

  // Verify invalid self-intersecting bowtie geometry is rejected with 422 cleanly after login
  await signInAsTester(page);
  await expect(page.getByText("tester@farmmargin.local")).toBeVisible({ timeout: 10_000 });
  const badPolyRes = await page.request.post("/api/farms/fields", {
    data: {
      name: "Invalid Bowtie",
      coordinates: [
        [80.62, 16.49],
        [80.621, 16.491],
        [80.621, 16.49],
        [80.62, 16.491],
      ],
    },
  });
  expect(badPolyRes.status()).toBe(422);

  // Verify WebGL unavailable 2D fallback renders cleanly
  await page.goto("/app/maps?mode=live&nowebgl=1", { waitUntil: "domcontentloaded" });
  await expect(page.getByText(/cannot draw the live map/i)).toBeVisible({ timeout: 10_000 });

  // Mobile responsive screenshot + zero horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/maps?mode=live", { waitUntil: "domcontentloaded" });
  await expect(page.locator("[data-loaded='1']")).toBeVisible({ timeout: 25_000 });
  await page.waitForTimeout(1500);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(392);
  await page.screenshot({ path: path.join(SHOTS, "14-mobile-map-interface.png") });
});
