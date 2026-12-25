import { expect, test } from '@playwright/test';

declare global {
  interface Window {
    meters: AnalyserNode[];
  }
}

test('applies live edits and stops cleanly across repeated playback', async ({
  page,
}) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));

  // Tap the speaker output without replacing Tone.js or changing the audio path.
  await page.addInitScript(() => {
    window.meters = [];
    AudioNode.prototype.connect = new Proxy(AudioNode.prototype.connect, {
      apply(connect, source: AudioNode, args: unknown[]) {
        if (args[0] === source.context.destination) {
          const meter = source.context.createAnalyser();
          Reflect.apply(connect, source, [meter]);
          window.meters.push(meter);
        }
        return Reflect.apply(connect, source, args);
      },
    });
  });
  await page.goto('/');

  const tempo = page.getByLabel('Beats per Minute');
  const octave = page.getByLabel('Octave 1');
  await tempo.fill('240');
  await octave.fill('3');
  await expect(tempo).toHaveValue('240');
  await expect(octave).toHaveValue('3');

  const pads = page.getByRole('group').getByRole('button', { pressed: false });
  await expect(pads).toHaveCount(64);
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
  const hasAudio = () =>
    page.evaluate(async () => {
      const until = performance.now() + 700;
      do {
        for (const meter of window.meters) {
          const samples = new Float32Array(meter.fftSize);
          meter.getFloatTimeDomainData(samples);
          if (samples.some((sample) => Math.abs(sample) > 0.001)) return true;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      } while (performance.now() < until);
      return false;
    });

  const play = page.getByRole('button', { name: 'Play' });
  const stop = page.getByRole('button', { name: 'Stop' });
  await play.click();
  await expect.poll(hasAudio).toBe(true);

  // Empty the running grid. Wait for tails to decay so the next signal
  // can only come from the newly enabled track.
  await togglePattern(1);
  await expect.poll(hasAudio).toBe(false);
  await tempo.fill('300');
  await page.getByLabel('Octave 4').fill('2');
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
