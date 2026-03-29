import { expect, test } from "@playwright/test";

async function snapshot(page) {
  return page.evaluate(() => window.__RIFT_RIDER__.snapshot());
}

test("starts from the title screen into live play", async ({ page }) => {
  await page.goto("/?test=1");
  await expect(page.locator("#start-screen")).toBeVisible();

  await page.keyboard.press("Enter");

  await expect.poll(() => snapshot(page).then((state) => state.phase)).toBe("playing");
  const state = await snapshot(page);

  expect(state.score).toBe(0);
  expect(state.hull).toBe(100);
  expect(state.boost).toBe(50);
});

test("collecting shards and threading a gate changes score and boost", async ({ page }) => {
  await page.goto("/?test=1");
  await page.keyboard.press("Enter");

  const before = await snapshot(page);

  await page.evaluate(() => {
    const api = window.__RIFT_RIDER__;
    const state = api.snapshot();
    api.spawn("shard", { x: state.player.x + 64, y: state.player.y });
    api.spawn("gate", { x: state.player.x + 180, y: state.player.y, openingHalf: 120 });
    api.step(1800);
  });

  const after = await snapshot(page);
  expect(after.score).toBeGreaterThan(before.score);
  expect(after.boost).toBeGreaterThan(before.boost);
  expect(after.gatesCleared).toBeGreaterThan(before.gatesCleared);
});

test("damage pressure can end a run and restart resets the run state", async ({ page }) => {
  await page.goto("/?test=1");
  await page.keyboard.press("Enter");

  await page.evaluate(() => {
    const api = window.__RIFT_RIDER__;
    for (let index = 0; index < 4; index += 1) {
      const state = api.snapshot();
      api.spawn("mine", { x: state.player.x + 48 + index * 12, y: state.player.y });
      api.step(700);
    }
  });

  await expect.poll(() => snapshot(page).then((state) => state.phase)).toBe("ended");
  await expect(page.locator("#end-screen")).toBeVisible();

  const ended = await snapshot(page);
  expect(ended.hull).toBe(0);
  expect(ended.result).toBe("lose");

  await page.keyboard.press("r");

  await expect.poll(() => snapshot(page).then((state) => state.phase)).toBe("playing");
  const restarted = await snapshot(page);

  expect(restarted.score).toBe(0);
  expect(restarted.gatesCleared).toBe(0);
  expect(restarted.distance).toBe(0);
  expect(restarted.hull).toBe(100);
  expect(restarted.boost).toBe(50);
});
