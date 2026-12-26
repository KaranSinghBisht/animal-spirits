import { expect, it, vi } from 'vitest';
import { Quality } from './quality';

/** A bar that runs at whatever frame rate the test gives each level of detail. */
function bar(rates: number[]) {
  const world = { stage: { setQuality: vi.fn() }, room: { crowd: { setFur: vi.fn(), frozen: false } } };
  const quality = new Quality(world as never, false);
  let now = 5000;
  const run = (seconds: number): number => {
    for (const end = now + seconds * 1000; now < end; ) {
      now += 1000 / (rates[quality.level] ?? 60);
      quality.watch(now);
    }
    return quality.level;
  };
  return { quality, run };
}

it('leaves a smooth picture alone', () => {
  expect(bar([60]).run(20)).toBe(0);
});

it('steps down until the bar is smooth, then stops', () => {
  expect(bar([24, 33, 52, 60, 60]).run(20)).toBe(2);
});

it('takes two steps at once when it is crawling', () => {
  const { run } = bar([9, 12, 20, 45, 60]);
  expect(run(3.4)).toBe(2);
  expect(run(20)).toBe(3);
});

it('is content with a small gain that makes it smooth', () => {
  expect(bar([38, 41, 50, 60, 60]).run(20)).toBe(1);
});

it('does not stop at a step that changes nothing on this screen', () => {
  expect(bar([24, 26, 31, 45, 55]).run(20)).toBe(3);
});

it('starts light when told to, before the models are there', () => {
  const stage = { setQuality: vi.fn() };
  const quality = new Quality({ stage } as never, false, true);
  expect(quality.level).toBe(3);
  expect(stage.setQuality).toHaveBeenCalledWith(0.8, false, true);
});

it('gives the detail back when something else holds the frame rate, like a phone saving its battery', () => {
  expect(bar([30, 30, 30, 30, 30]).run(20)).toBe(0);
});

it('does not judge the bar by its first moments', () => {
  const rates = [20, 60];
  const { run } = bar(rates);
  run(1.6);
  rates[0] = 60;
  expect(run(10)).toBe(0);
});

it('does what the person asks, and starts watching again when they change their mind', () => {
  const { quality, run } = bar([24, 60]);
  quality.setLite(true);
  expect(run(10)).toBe(3);
  quality.setLite(false);
  expect(quality.level).toBe(0);
  expect(run(10)).toBe(1);
});
