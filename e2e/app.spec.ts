import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DEMO_HASH } from "../src/lib/demoSolve";

const STORAGE_KEY = "rubiks_ai_coach_solves_v1";

// The built-in demo solve (same data as src/lib/demoSolve.ts), analyzed once and stored as a fixture.
const DEMO_SOLVE = JSON.parse(readFileSync(path.join(__dirname, "fixtures", "demo-solve.json"), "utf8"));

/** Seeds one analyzed solve before the app loads. */
async function seedSolve(page: Page) {
  const solve = DEMO_SOLVE;
  await page.addInitScript(([key, value]) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, value);
  }, [STORAGE_KEY, JSON.stringify([solve])]);
}

const stepText = (page: Page) => page.getByText(/Step: \d+ \/ \d+/);

test("timer: seeded solve shows in the history with a CFOP breakdown", async ({ page }) => {
  await seedSolve(page);
  await page.goto("/");
  await expect(page.getByText("Recent Solves")).toBeVisible();
  await expect(page.getByText("CFOP Distribution", { exact: true })).toBeVisible();
  await expect(page.getByText(/1 solves?/).first()).toBeVisible();
  // Percentages read "52%", never the old "%52" form.
  await expect(page.getByText(/^\d+%$/).first()).toBeVisible();
});

test("replay: step, jump to a phase, play/pause and close", async ({ page }) => {
  await seedSolve(page);
  await page.goto("/");
  await page.getByText("Watch", { exact: true }).first().click();
  await expect(page.getByText("Solve Replay")).toBeVisible();
  await expect(stepText(page)).toHaveText(/Step: 0 \/ 101/);

  await page.getByTitle("Next move").click();
  await page.getByTitle("Next move").click();
  await expect(stepText(page)).toHaveText(/Step: 2 \//);
  await page.getByTitle("Previous move").click();
  await expect(stepText(page)).toHaveText(/Step: 1 \//);

  await page.getByRole("button", { name: /Pair #2/ }).first().click();
  await expect(stepText(page)).not.toHaveText(/Step: 1 \//);

  await page.getByTitle("To end").click();
  await expect(stepText(page)).toHaveText(/Step: 101 \/ 101/);
  await page.getByTitle("To start").click();

  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Pause", exact: true }).click();

  await page.getByLabel("Close").click();
  await expect(page.getByText("Solve Replay")).toHaveCount(0);
});

test("share link: opens a shared solve with analysis and keeps local records untouched", async ({ page }) => {
  await page.goto(`/share#${DEMO_HASH}`);
  await expect(page.getByText("Shared solve").first()).toBeVisible();
  await expect(page.getByText("F2L analysis")).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).toBeNull();
});

test("share link: a corrupted link shows an error instead of crashing", async ({ page }) => {
  await page.goto("/share#zNOTAVALIDLINK123456");
  await expect(page.getByText("This link could not be opened")).toBeVisible();
});

test("trainer: loads a case and switches between OLL and PLL", async ({ page }) => {
  await page.goto("/trainer");
  await expect(page.getByRole("heading", { name: "OLL / PLL Trainer" })).toBeVisible();
  await page.getByRole("button", { name: "PLL", exact: true }).click();
  await expect(page.getByText(/21 PLL cases/)).toBeVisible();
  await page.getByRole("button", { name: "OLL", exact: true }).click();
  await expect(page.getByText(/57 OLL cases/)).toBeVisible();
});

test("battle: lobby requires a player name", async ({ page }) => {
  await page.goto("/battle");
  await page.getByPlaceholder("Player name").fill("");
  await page.getByRole("button", { name: "Create a new room" }).click();
  await expect(page.getByText("Enter a player name first.")).toBeVisible();
});

test("coach pages render with a seeded solve", async ({ page }) => {
  await seedSolve(page);
  for (const path of ["/coach", "/coach/personal", "/coach/f2l", "/coach/auto-f2l"]) {
    await page.goto(path);
    await expect(page.locator("h1").first()).toBeVisible();
  }
});

test("hotkeys: view and change a key, it applies at once and survives a reload", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Hotkeys" }).click();
  await expect(page.getByRole("dialog", { name: "Hotkeys" })).toBeVisible();
  await expect(page.getByLabel("Key J: U")).toBeVisible(); // default: J = U

  await page.getByLabel("Key J: U").click();
  await page.getByLabel("Move for key J").selectOption("x"); // a rotation starts the inspection
  await expect(page.getByLabel("Key J: x")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("cubelab_hotkeys_v1"))).toBe('{"KeyJ":"x"}');

  // Escape closes the dialog without touching the timer.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("Space");
  await page.keyboard.press("KeyJ");
  await expect(page.getByText("Inspection Time")).toBeVisible();

  // Persisted across a reload; reset restores the defaults.
  await page.reload();
  await page.getByRole("button", { name: "Hotkeys" }).click();
  await expect(page.getByLabel("Key J: x")).toBeVisible();
  await page.getByRole("button", { name: "Reset all to defaults" }).click();
  await expect(page.getByLabel("Key J: U")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("cubelab_hotkeys_v1"))).toBeNull();
});

test("hotkeys: a key can be cleared and a new key assigned", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Hotkeys" }).click();
  await page.getByLabel("Key K: R'").click();
  await page.getByLabel("Move for key K").selectOption("");
  await expect(page.getByLabel("Key K: not assigned")).toBeVisible();
  await page.getByLabel("Key 1: not assigned").click();
  await page.getByLabel("Move for key 1").selectOption("R2");
  await expect(page.getByLabel("Key 1: R2")).toBeVisible();
});

test("the UI contains no Turkish text", async ({ page }) => {
  await seedSolve(page);
  const turkish = /[çğıöşüÇĞİÖŞÜ]|\b(Sen|Rakip|Oyuncu|Toplam|Vaka|Hamle|Çöz|Sil|İzle|Kapat|Analiz|Genel|Hazır|Bitti|tekrar)\b/;
  for (const path of ["/", "/trainer", "/battle", "/coach", "/coach/personal", "/coach/f2l", "/coach/auto-f2l", `/share#${DEMO_HASH}`]) {
    await page.goto(path);
    await page.waitForTimeout(1500);
    const text = await page.locator("body").innerText();
    expect(text.match(turkish), `Turkish text on ${path}`).toBeNull();
  }
});

test.describe("mobile", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("pages do not scroll sideways on a phone", async ({ page }) => {
    for (const route of ["/", "/trainer", "/battle", "/coach", "/share"]) {
      await page.goto(route);
      await page.waitForTimeout(800);
      const [scrollWidth, clientWidth] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      expect(scrollWidth, `horizontal overflow on ${route}`).toBeLessThanOrEqual(clientWidth);
    }
  });

  test("the touch keypad moves the cube and starts the timer", async ({ page }) => {
    await page.goto("/");
    await page.getByTitle("New Scramble (Space)").tap();
    await page.getByRole("button", { name: "Move R", exact: true }).tap();
    await page.getByRole("button", { name: "Move F", exact: true }).tap();
    await expect(page.getByText("2 HTM")).toBeVisible();
  });
});
