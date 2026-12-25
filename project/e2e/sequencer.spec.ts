import { expect, test, type Page } from '@playwright/test';

declare global {
  interface Window {
    meters: AnalyserNode[][];
    meterSize: number;
  }
}

test.beforeEach(async ({ page }) => {
  // Tap the speaker output without replacing Tone.js or changing the audio path.
  await page.addInitScript(() => {
    window.meters = [];
    window.meterSize = 2048;
    AudioNode.prototype.connect = new Proxy(AudioNode.prototype.connect, {
      apply(connect, source: AudioNode, args: unknown[]) {
        // Ignore offline waveform renders. They never reach the speakers.
        if (
          source.context instanceof AudioContext &&
          args[0] === source.context.destination
        ) {
          const split = source.context.createChannelSplitter(2);
          Reflect.apply(connect, source, [split]);
          window.meters.push(
            [0, 1].map((channel) => {
              const meter = source.context.createAnalyser();
              meter.fftSize = window.meterSize;
              split.connect(meter, channel);
              return meter;
            }),
          );
        }
        return Reflect.apply(connect, source, args);
      },
    });
  });
  await page.goto('/');
});

// Sample peak levels over a window longer than the interval between hits.
function peaks(page: Page, durationMs: number) {
  return page.evaluate(async (duration) => {
    const until = performance.now() + duration;
    const levels = [0, 0];
    const samples = new Float32Array(window.meterSize);
    do {
      for (const pair of window.meters) {
        pair.forEach((meter, channel) => {
          meter.getFloatTimeDomainData(samples);
          for (const sample of samples) {
            levels[channel] = Math.max(levels[channel], Math.abs(sample));
          }
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    } while (performance.now() < until);
    return levels;
  }, durationMs);
}

test('previews all eight drums and shapes clap tone and kick decay without starting playback', async ({
  page,
}) => {
  // Retain short transients across the Playwright click and read the complete
  // tail before the next preview, so one drum cannot mask a silent one.
  await page.evaluate(() => {
    window.meterSize = 8192;
    for (const meter of window.meters.flat()) meter.fftSize = window.meterSize;
  });
  const dialog = page.getByRole('dialog');
  async function preview(name: string) {
    await dialog
      .getByRole('button', { name: 'Preview ' + name, exact: true })
      .click();
    const sound = await page.evaluate(async () => {
      const samples = new Float32Array(window.meterSize);
      let energy = 0;
      let differences = 0;
      let start: number | undefined;
      const deadline = performance.now() + 4000;
      while (performance.now() < deadline) {
        let peak = 0;
        for (const [left] of window.meters) {
          left.getFloatTimeDomainData(samples);
          for (let i = 1; i < samples.length; i++) {
            peak = Math.max(peak, Math.abs(samples[i]));
            energy += samples[i] ** 2;
            differences += (samples[i] - samples[i - 1]) ** 2;
          }
        }
        // High frequencies change faster from sample to sample. Normalize
        // by total energy so that gain alone cannot pass the brightness test.
        if (peak > 0.001) start ??= performance.now();
        else if (start !== undefined)
          return {
            duration: performance.now() - start,
            brightness: differences / energy,
          };
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error('Expected an audible preview followed by silence');
    });
    await expect(page.locator('[aria-current="step"]')).toHaveCount(0);
    return sound;
  }
  const names = [
    'Kick',
    'Snare',
    'Clap',
    'Closed hat',
    'Open hat',
    'Tom',
    'Rimshot',
    'Percussion',
  ];
  for (const [index, name] of names.entries()) {
    const row = page.getByRole('group', {
      name: 'Track ' + (index + 1),
      exact: true,
    });
    const edit = row.getByRole('button', { name: 'Edit ' + name, exact: true });
    await edit.click();
    const trace = dialog.locator('svg.waveform polyline');
    await expect(trace).toHaveAttribute('points', /[1-9]/);
    const tone = dialog.getByRole('slider', { name: /tone/i });
    const decay = dialog.getByRole('slider', { name: /decay/i });
    await expect(tone).toHaveValue('50');
    await expect(decay).toHaveValue('50');
    if (name === 'Kick' || name === 'Clap') {
      const knob = name === 'Kick' ? decay : tone;
      await knob.press('Home');
      const low = await preview(name);
      const before = await trace.getAttribute('points');
      await knob.press('End');
      await expect
        .poll(async () => {
          const after = await trace.getAttribute('points');
          return !!after && after !== before;
        })
        .toBe(true);
      const high = await preview(name);
      if (name === 'Kick')
        expect(high.duration).toBeGreaterThan(low.duration + 300);
      else expect(high.brightness).toBeGreaterThan(low.brightness * 1.5);
    } else await preview(name);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(edit).toBeFocused();
    await expect(row.getByRole('button', { pressed: true })).toHaveCount(0);
  }
});

test('applies live edits and stops cleanly across repeated playback', async ({
  page,
}) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));

  const tempo = page.getByLabel('Beats per Minute');
  const pitch = page.getByRole('slider', { name: 'Track 1 pitch' });
  await tempo.fill('240');
  await pitch.fill('3');
  await expect(tempo).toHaveValue('240');
  await expect(pitch).toHaveValue('3');

  const pads = page
    .getByRole('group', { name: /^Track [1-8]$/ })
    .getByRole('button', { name: /^\d+$/, pressed: false });
  await expect(pads).toHaveCount(128);
  const togglePattern = async (row: number) => {
    const track = page.getByRole('group', { name: `Track ${row}` });
    for (const step of [1, 5, 9, 13]) {
      await track
        .getByRole('button', { name: String(step), exact: true })
        .click();
    }
  };
  await togglePattern(1);
  await expect(page.getByRole('button', { pressed: true })).toHaveCount(4);

  // At 240 BPM the pattern has a hit every 500 ms. Require silence for
  // longer than a full beat so the gaps between hits cannot pass as Stop.
  const hasAudio = async () =>
    (await peaks(page, 700)).some((level) => level > 0.001);

  const play = page.getByRole('button', { name: 'Play' });
  const stop = page.getByRole('button', { name: 'Stop' });
  await play.click();
  await expect.poll(hasAudio).toBe(true);

  // Empty the running grid. Wait for tails to decay so the next signal
  // can only come from the newly enabled track.
  await togglePattern(1);
  await expect.poll(hasAudio).toBe(false);
  await tempo.fill('300');
  await page.getByRole('slider', { name: 'Track 4 pitch' }).fill('2');
  await togglePattern(4);
  await expect.poll(hasAudio).toBe(true);
  await stop.click();
  await expect.poll(hasAudio).toBe(false);

  await play.click();
  await play.click();
  await expect.poll(hasAudio).toBe(true);
  await stop.click();
  await expect.poll(hasAudio).toBe(false);
  expect(errors).toEqual([]);
});

test('mixes live stereo output and keeps muted tracks silent during solo', async ({
  page,
}) => {
  const pan = (track: number) =>
    page.getByRole('slider', { name: new RegExp(`^Track ${track} pan$`, 'i') });
  const volume = page.getByRole('slider', { name: /^Track 1 volume$/i });
  const solo = (track: number) =>
    page.getByRole('button', {
      name: new RegExp(`^Track ${track} solo$`, 'i'),
    });
  const mute = page.getByRole('button', { name: /^Track 1 mute$/i });
  await expect(volume).toHaveValue('0');
  await expect(pan(1)).toHaveValue('0');
  await page.getByLabel('Beats per Minute').fill('240');
  // One hit every 250 ms. Use each stereo side to isolate one instrument.
  for (const row of [1, 2]) {
    const track = page.getByRole('group', {
      name: `Track ${row}`,
      exact: true,
    });
    for (let step = 1; step <= 16; step += 2) {
      await track
        .getByRole('button', { name: String(step), exact: true })
        .click();
    }
  }
  await pan(1).press('Home');
  await pan(2).press('End');
  await page.getByRole('button', { name: 'Play' }).click();
  const levels = () => peaks(page, 400);
  const expectOutput = (left: boolean, right: boolean) =>
    expect
      .poll(async () => (await levels()).map((peak) => peak > 0.001))
      .toEqual([left, right]);

  await expectOutput(true, true);
  const [fullLeft, fullRight] = await levels();
  await volume.fill('-12');
  await expect(volume).toHaveValue('-12');
  await expect
    .poll(async () => {
      const [left, right] = await levels();
      // -12 dB is about one quarter of the amplitude. Allow variation between hits.
      return (
        left > fullLeft * 0.1 &&
        left < fullLeft * 0.5 &&
        right > fullRight * 0.7
      );
    })
    .toBe(true);
  await solo(1).click();
  await expectOutput(true, false);
  await pan(1).press('End');
  await expectOutput(false, true);
  await pan(1).press('Home');
  await expectOutput(true, false);
  await solo(2).click();
  await expectOutput(true, true);
  await mute.click();
  await expectOutput(false, true);
  await solo(2).click();
  await expectOutput(false, false);
  await solo(1).click();
  await expectOutput(false, true);
  await mute.click();
  await expectOutput(true, true);
  await page.getByRole('button', { name: 'Stop' }).click();
});

test('playhead follows rests and live tempo edits without moving focus', async ({
  page,
}) => {
  const tempo = page.getByLabel('Beats per Minute');
  await tempo.fill('120');
  const pad = page
    .getByRole('group', { name: 'Track 1' })
    .getByRole('button', { name: '4', exact: true });
  await pad.click();
  const current = page.locator('[aria-current="step"]');
  await expect(current).toHaveCount(0);

  // Capture each rendered step in the foreground page, including steps
  // between Playwright polls. A rest still advances all eight rows.
  const history = await page.evaluateHandle(() => {
    const frames: { time: number; steps: string[][] }[] = [];
    const rows = document.querySelectorAll(
      '[role="group"][aria-label^="Track "]',
    );
    new MutationObserver(() => {
      const steps = Array.from(rows, (row) =>
        Array.from(row.querySelectorAll('[aria-current="step"]'), (pad) =>
          pad.textContent!.trim(),
        ),
      );
      frames.push({ time: performance.now(), steps });
    }).observe(document.body, {
      attributes: true,
      subtree: true,
      attributeFilter: ['aria-current'],
    });
    return frames;
  });
  const count = () => history.evaluate((frames) => frames.length);
  await page.getByRole('button', { name: 'Play' }).click();
  await pad.focus();
  await expect(current).toHaveCount(8);
  await expect
    .poll(count, { timeout: 11000, intervals: [100] })
    .toBeGreaterThanOrEqual(35);
  await expect(pad).toBeFocused();
  await tempo.fill('180');
  const changedAt = await count();
  await expect
    .poll(count, { intervals: [100] })
    .toBeGreaterThanOrEqual(changedAt + 12);
  await expect(tempo).toBeFocused();
  const frames = await history.jsonValue();
  frames.forEach(({ steps }, i) => {
    expect(steps).toEqual(Array(8).fill([String((i % 16) + 1)]));
  });
  // Average over several beats to tolerate display-frame jitter.
  const elapsed = (from: number, to: number) =>
    frames[to].time - frames[from].time;
  expect(Math.abs(elapsed(0, 32) - 8000)).toBeLessThan(400);
  expect(Math.abs(elapsed(changedAt + 2, changedAt + 11) - 1500)).toBeLessThan(
    250,
  );

  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(current).toHaveCount(0);
  // Observe beyond the audio scheduling lookahead to catch stale draws.
  const resumed = await history.evaluate(async (frames) => {
    const stoppedAt = frames.length;
    await new Promise((resolve) => setTimeout(resolve, 500));
    return frames.length !== stoppedAt;
  });
  expect(resumed).toBe(false);
  await expect(pad).toHaveAttribute('aria-pressed', 'true');
});

test('records volume, pitch and pan and replays the pan in the stereo output', async ({
  page,
}) => {
  const record = page.getByRole('button', { name: 'Record', exact: true });
  const play = page.getByRole('button', { name: 'Play', exact: true });
  const stop = page.getByRole('button', { name: 'Stop', exact: true });
  const volume = page.getByRole('slider', { name: 'Track 1 volume' });
  const pan = page.getByRole('slider', { name: 'Track 1 pan' });
  const pitch = page.getByRole('slider', { name: 'Track 1 pitch' });
  const clear = (parameter: string) =>
    page.getByRole('button', {
      name: 'Clear Track 1 ' + parameter + ' automation',
    });
  await expect(record).toBeVisible();
  await page.getByLabel('Beats per Minute').fill('180');
  const row = page.getByRole('group', { name: 'Track 1', exact: true });
  for (let step = 1; step <= 16; step += 2) {
    await row.getByRole('button', { name: String(step), exact: true }).click();
  }
  await pan.press('Home');
  await record.click();
  await expect(record).toHaveAttribute('aria-pressed', 'true');
  await play.click();
  // Leave roughly half the loop at the starting values, then automate a change.
  await row
    .locator('[aria-current="step"]')
    .filter({ hasText: /^([6-8])$/ })
    .waitFor({ timeout: 5000 });
  await pan.press('End');
  await volume.press('ArrowDown');
  await pitch.press('Shift+ArrowUp');
  await record.click();
  await expect(record).toHaveAttribute('aria-pressed', 'false');
  for (const param of ['volume', 'pan', 'pitch'])
    await expect(clear(param)).toBeVisible();

  const expectKnobs = async (changed: boolean) => {
    await expect(pan).toHaveValue(changed ? '1' : '-1');
    await expect(volume).toHaveValue(changed ? '-0.1' : '0');
    await expect(pitch).toHaveValue(changed ? '0.01' : '0');
  };
  // Follow the loop boundary while still playing.
  await expectKnobs(false);
  await expectKnobs(true);
  await record.click();
  await stop.click();
  await expect(record).toHaveAttribute('aria-pressed', 'false');
  await expectKnobs(false);

  await play.click();
  // 400 ms spans a hit at 180 BPM; a hard pan isolates one speaker.
  const expectSide = (left: boolean) =>
    expect
      .poll(async () => (await peaks(page, 400)).map((peak) => peak > 0.001), {
        intervals: [30],
      })
      .toEqual([left, !left]);
  await expectSide(true);
  await expectKnobs(true);
  await expectSide(false);
  await stop.click();
  await clear('pan').click();
  await expect(clear('pan')).toHaveCount(0);
  await expect(clear('volume')).toBeVisible();
  await expect(clear('pitch')).toBeVisible();
  await play.click();
  await expect(pitch).toHaveValue('0.01');
  await expect(pan).toHaveValue('-1');
  await expectSide(true);
  await stop.click();
});
