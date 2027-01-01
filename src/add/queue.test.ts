import { expect, test } from 'vitest';
import { forEachOf, limiter } from './queue';

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

test('never more jobs at a time than allowed, and urgent ones first', async () => {
  const limited = limiter(2);
  const order: number[] = [];
  let running = 0, most = 0;
  const job = (id: number) => async () => {
    most = Math.max(most, ++running);
    order.push(id);
    await wait(2);
    running--;
    if (id === 1) throw new Error('broken');
    return id;
  };
  const results = await Promise.allSettled([limited(job(0)), limited(job(1)), limited(job(2)), limited(job(3)), limited(job(4), true)]);
  expect(most).toBe(2);
  expect(order).toEqual([0, 1, 4, 2, 3]);
  expect(results.map(result => result.status)).toEqual(['fulfilled', 'rejected', 'fulfilled', 'fulfilled', 'fulfilled']);
});

test('every item is done once, and stopping leaves the rest alone', async () => {
  const done: number[] = [];
  await forEachOf([1, 2, 3, 4, 5], 2, () => done.length >= 3, async item => { await wait(1); done.push(item); });
  expect(done).toEqual([1, 2, 3, 4]);
});
