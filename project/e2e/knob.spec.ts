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
  await drag(volume, 50, '-12');
  await expect(volume).toHaveValue('-27');
  await volume.dblclick();
  const unity = await pointer(volume);
  // Drag beyond the knob bounds. The control must retain the pointer.
  await drag(volume, 200);
  await expect(volume).toHaveValue('-60');
  expect(unity).toBeTruthy();
  expect(await pointer(volume)).not.toBe(unity);
  await drag(volume, -100);
  await expect(volume).toHaveValue('-30');
  await page.keyboard.down('Shift');
  await drag(volume, -10);
  await page.keyboard.up('Shift');
  await expect(volume).toHaveValue('-29.7');
  await volume.press('ArrowDown');
  await expect(volume).toHaveValue('-29.8');
  await volume.dblclick();
  await expect(volume).toHaveValue('0');
  expect(await pointer(volume)).toBe(unity);

  await expect(pan).toHaveValue('0');
  const center = await pointer(pan);
  await pan.press('ArrowDown');
  await expect(pan).toHaveValue('-0.001');
  await pan.press('ArrowUp');
  await expect(pan).toHaveValue('0');
  await drag(pan, -100);
  await expect(pan).toHaveValue('1');
  expect(center).toBeTruthy();
  expect(await pointer(pan)).not.toBe(center);
  await drag(pan, 200);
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
  await page.keyboard.type('-19.7');
  await level.press('Enter');
  await expect(level).toHaveValue('-19.7 dB');
  await level.click();
  await page.keyboard.type('-25');
  await level.press('Escape');
  await expect(level).toHaveValue('-19.7 dB');
});

test('pitch preserves cent offsets when switching between fine and semitone edits', async ({
  page,
}) => {
  await page.goto('/');
  const pitch = page.getByRole('slider', { name: 'Track 1 pitch' });
  await pitch.scrollIntoViewIfNeeded();
  const box = await pitch.boundingBox();
  if (!box) throw new Error('Pitch knob is not visible');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 6);
  await expect(pitch).toHaveValue('3');
  await page.keyboard.down('Shift');
  await page.mouse.move(x, y - 7);
  await expect(pitch).toHaveValue('3.01');
  await page.keyboard.up('Shift');
  await page.mouse.move(x, y - 13);
  await page.mouse.up();
  await expect(pitch).toHaveValue('6.01');
  await pitch.press('ArrowDown');
  await expect(pitch).toHaveValue('5.01');
  await pitch.press('Shift+ArrowDown');
  await expect(pitch).toHaveValue('5');
  await pitch.dblclick();
  await expect(pitch).toHaveValue('0');
});

test('sound design persists per drum with logarithmic cutoff and a noise-only clap', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto('/');
  const dialog = page.getByRole('dialog');
  const edit = (name: string) =>
    page.getByRole('button', { name: 'Edit ' + name, exact: true }).click();
  await edit('Kick');
  const shape = dialog.getByRole('combobox', { name: /oscillator/i });
  const filter = dialog.getByRole('combobox', { name: /filter/i });
  const cutoff = dialog.getByRole('slider', { name: /cutoff/i });
  const attack = dialog.getByRole('textbox', { name: /attack/i });
  await shape.selectOption({ label: 'Sawtooth' });
  await filter.selectOption({ label: 'High-pass' });
  await expect(dialog.getByRole('status')).toContainText('Cutoff');
  await cutoff.scrollIntoViewIfNeeded();
  const box = await cutoff.boundingBox();
  if (!box) throw new Error('Cutoff knob missing');
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 100, { steps: 10 });
  await page.mouse.up();
  await expect(cutoff).toHaveValue('632');
  await expect(dialog.getByRole('status')).toHaveCount(0);
  await attack.fill('39');
  await attack.press('Enter');
  await expect(attack).toHaveValue('39 ms');
  await dialog.getByRole('slider', { name: /drive/i }).fill('52.1');
  await dialog.getByRole('slider', { name: /resonance/i }).fill('24');
  await dialog.getByRole('slider', { name: /sweep$/i }).fill('-12');
  await dialog.getByRole('slider', { name: /sweep time/i }).fill('125');
  await dialog.getByRole('button', { name: 'Preview Kick' }).click();
  await page.keyboard.press('Escape');
  await edit('Clap');
  await expect(shape).toHaveCount(0);
  await expect(dialog.getByText('Noise bursts')).toBeVisible();
  await expect(filter).toHaveValue('0');
  await expect(cutoff).toHaveValue('20000');
  await page.keyboard.press('Escape');
  await edit('Kick');
  await expect(shape).toHaveValue('2');
  await expect(filter).toHaveValue('1');
  await expect(attack).toHaveValue('39 ms');
  await expect(cutoff).toHaveValue('632');
  await cutoff.dblclick();
  await expect(cutoff).toHaveValue('20000');
});
