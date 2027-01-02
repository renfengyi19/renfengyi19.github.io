import { expect, test } from '@playwright/test';

test.describe('the page', () => {
  test('loads without errors, and every image and section link works', async ({ page }) => {
    const problems = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('response', (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Fengyi Ren');

    for (const image of await page.locator('img').all()) {
      await image.scrollIntoViewIfNeeded();
      await expect(image).toHaveAttribute('alt', /.+/);
      await expect
        .poll(() => image.evaluate((img) => [img.naturalWidth, img.naturalHeight].join()))
        .toBe(`${await image.getAttribute('width')},${await image.getAttribute('height')}`);
    }
    for (const link of await page.locator('a[href^="#"]').all()) {
      await expect(page.locator(await link.getAttribute('href'))).toHaveCount(1);
    }
    expect(problems).toEqual([]);
  });

  test('the numbers at the top match the projects below', async ({ page }) => {
    await page.goto('/');
    const fact = (name) => page.locator('.facts li', { hasText: name }).locator('b');
    const cards = page.locator('article.card');
    await expect(fact('projects')).toHaveText(String(await cards.count()));
    const demos = cards.locator('.links a', { hasText: /^(Live demo|Try it)$/ });
    await expect(fact('live demos')).toHaveText(String(await demos.count()));
    for (const card of await cards.all()) {
      await expect(card.getByRole('link', { name: 'Source' })).toHaveAttribute(
        'href',
        /^https:\/\/github\.com\/renfengyi19\/[a-z-]+$/,
      );
    }
  });

  test('nothing sticks out on a small phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  });
});

test.describe('the cluster', () => {
  const status = (page) => page.locator('#cluster-status');
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  /** Votes can be split, so an election may take several rounds. */
  const elected = (page) =>
    expect(async () => {
      await page.clock.runFor(1000);
      expect(await status(page).textContent()).toMatch(/^Server \d leads term \d+\.$/);
    }).toPass({ intervals: [0] });

  test('elects a new leader after a crash, and can be paused', async ({ page }) => {
    await page.clock.install();
    await page.goto('/');
    await elected(page);
    const before = await status(page).textContent();

    await button(page, 'Crash the leader').click();
    await expect(status(page)).toHaveText('No leader. Waiting for an election…');
    await expect(button(page, 'Crash the leader')).toBeDisabled();
    await elected(page);
    expect(await status(page).textContent()).not.toBe(before);

    await button(page, 'Pause').click();
    const paused = await status(page).textContent();
    await button(page, 'Crash the leader').click();
    await page.clock.runFor(15_000);
    await expect(status(page)).toHaveText('Paused. Press Play to continue.');
    await button(page, 'Play').click();
    await elected(page);
    expect(await status(page).textContent()).not.toBe(paused);
  });

  test('servers can be clicked, and come back with one button', async ({ page }) => {
    await page.clock.install();
    await page.goto('/');
    const canvas = page.locator('#cluster');
    const { width, height } = await canvas.boundingBox();
    const radius = Math.min(width, height) * 0.38;
    for (const i of [0, 1, 2]) {
      const angle = (i / 5) * 2 * Math.PI - Math.PI / 2;
      const x = width / 2 + radius * Math.cos(angle);
      const y = height / 2 + radius * Math.sin(angle) + radius * 0.08;
      await canvas.click({ position: { x, y } });
    }
    await canvas.click({ position: { x: 2, y: 2 } }); // not a server
    await expect(status(page)).toContainText('Only 2 of 5 running');
    await button(page, 'Restart all').click();
    await elected(page);
  });

  test('does not move for visitors who ask for less motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.install();
    await page.goto('/');
    await page.clock.runFor(15_000);
    await expect(status(page)).toHaveText('Paused. Press Play to continue.');
    await expect(button(page, 'Play')).toBeVisible();
  });
});

test('logkv: every complete record before the cut survives', async ({ page }) => {
  await page.goto('/');
  const cut = page.getByLabel('Lose power here');
  const status = page.locator('#log-status');
  for (const [position, text] of [
    [0, '0 of 6 records survive. Nothing is torn.'],
    [6, '0 of 6 records survive. The half-written one (6 bytes) is detected and removed.'],
    [7, '1 of 6 records survive. Nothing is torn.'],
    [18, '2 of 6 records survive. The half-written one (1 bytes) is detected and removed.'],
    [48, '6 of 6 records survive. Nothing is torn.'],
  ]) {
    await cut.fill(String(position));
    await expect(status).toHaveText(text);
  }
  await cut.fill('10');
  await expect(page.locator('#log .torn')).toHaveCount(3);
  await expect(page.locator('#log .lost')).toHaveCount(38);
});

test("leasequeue: a dead worker's job is given to another worker", async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  const kill = page.getByRole('button', { name: 'Kill a busy worker' });
  const status = page.locator('#queue-status');
  const workers = page.locator('#workers li');
  await workers.first().scrollIntoViewIfNeeded();
  await expect(workers).toHaveCount(3);

  await kill.click();
  await expect(status).toHaveText(/^Worker \d died while running job \d+\.$/);
  const job = /job (\d+)/.exec(await status.textContent())[1];
  await expect(page.locator('#workers .dead')).toContainText(`lease on job ${job} running out`);
  // The toy only runs while it is on screen, which the browser reports a moment later.
  await expect(async () => {
    await page.clock.runFor(500);
    await expect(workers.filter({ hasText: `Job ${job}, attempt 2` })).toHaveCount(1, {
      timeout: 100,
    });
  }).toPass();
  await expect(status).toContainText(`picked up job ${job} and started it again`);

  for (let i = 0; i < 3; i++) if (await kill.isEnabled()) await kill.click();
  await expect(kill).toBeDisabled();
  await page.clock.runFor(8000);
  await expect(page.locator('#workers .dead')).toHaveCount(0);
  await expect(kill).toBeEnabled();
});
