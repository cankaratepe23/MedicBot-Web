/** Runs at most `max` jobs at a time. Urgent jobs, like the sound that somebody opens now, go first. */
export function limiter(max: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  const next = () => {
    if (running < max) waiting.shift()?.();
  };
  return <T>(job: () => Promise<T>, isUrgent = false) => new Promise<T>((resolve, reject) => {
    const start = () => {
      running++;
      job().then(resolve, reject).finally(() => { running--; next(); });
    };
    if (isUrgent) waiting.unshift(start);
    else waiting.push(start);
    next();
  });
}

/** Does `work` for every item, `max` at a time, in order. After `isStopped` says so, the rest is left alone. */
export async function forEachOf<T>(items: T[], max: number, isStopped: () => boolean, work: (item: T) => Promise<void>) {
  const rest = [...items];
  const line = async () => {
    while (rest.length > 0 && !isStopped()) await work(rest.shift()!);
  };
  await Promise.all(Array.from({ length: max }, line));
}
