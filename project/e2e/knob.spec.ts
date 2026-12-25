import { expect, test, type Locator } from '@playwright/test';

test('mixer knobs rotate on vertical drag and support fine adjustment and reset', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 980 });
  await page.goto('/');
  const volume = page.getByRole('slider', { name: 'Track 1 volume' });
  const pan = page.getByRole('slider', { name: 'Track 1 pan' });
  const pointer = (knob: Locator) =>
    knob.evaluate((input) =>
      input
        .closest('.knob')
        ?.querySelector('svg [data-pointer]')
        ?.getAttribute('transform'),
    );

  async function drag(knob: Locator, dy: number, pending?: string) {
    const box = await knob.boundingBox();
    if (!box) throw new Error('Knob is not visible');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    const before = await knob.inputValue();
    await page.mouse.down();
    expect(await knob.inputValue()).toBe(pending ?? before);
    await page.mouse.move(x, y + dy, { steps: 8 });
    await page.mouse.up();
  }

  await expect(volume).toHaveValue('0');
  await volume.click({ position: { x: 8, y: 8 } });
  await expect(volume).toHaveValue('0');
  const readout = page.getByRole('textbox', { name: 'Track 1 volume value' });
  await readout.fill('-12');
  await drag(volume, 40, '-12');
  await expect(volume).toHaveValue('-27');
  await volume.dblclick();
  const unity = await pointer(volume);
  // Drag beyond the knob bounds. The control must retain the pointer.
  await drag(volume, 160);
  await expect(volume).toHaveValue('-60');
  expect(unity).toBeTruthy();
  expect(await pointer(volume)).not.toBe(unity);
  await drag(volume, -80);
  await expect(volume).toHaveValue('-30');
  await page.keyboard.down('Shift');
  await drag(volume, -80);
  await page.keyboard.up('Shift');
  await expect(volume).toHaveValue('-27');
  await volume.press('ArrowDown');
  await expect(volume).toHaveValue('-28');
  await volume.dblclick();
  await expect(volume).toHaveValue('0');
  expect(await pointer(volume)).toBe(unity);

  await expect(pan).toHaveValue('0');
  const center = await pointer(pan);
  await drag(pan, -80);
  await expect(pan).toHaveValue('1');
  expect(center).toBeTruthy();
  expect(await pointer(pan)).not.toBe(center);
  await drag(pan, 160);
  await expect(pan).toHaveValue('-1');
  await pan.dblclick();
  await expect(pan).toHaveValue('0');
  expect(await pointer(pan)).toBe(center);
  await expect(volume).toHaveValue('0');
  await expect(page.getByRole('slider', { name: 'Track 2 pan' })).toHaveValue(
    '0',
  );
});

test('typing into a knob readout applies on Enter and cancels on Escape', async ({
  page,
}) => {
  await page.goto('/');
  const level = page.getByRole('textbox', { name: 'Track 1 volume value' });
  await level.click();
  await page.keyboard.type('-19');
  await level.press('Enter');
  await expect(level).toHaveValue('-19 dB');
  await level.click();
  await page.keyboard.type('-25');
  await level.press('Escape');
  await expect(level).toHaveValue('-19 dB');
});
