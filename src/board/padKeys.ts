const entry = '.pad__play';

/** The focused sound and its menu can be reached with Tab. The next Tab leaves the group, instead of visiting 1,500 sounds. */
export function onPadFocus({ target }: React.FocusEvent) {
  const pad = target.closest('.pad');
  if (!pad) return;
  const group = pad.closest('section')!;
  group.querySelectorAll('.pad button[tabindex="0"]').forEach(button => button.setAttribute('tabindex', '-1'));
  pad.querySelectorAll('button').forEach(button => button.setAttribute('tabindex', '0'));
}

/** The arrow keys move between the sounds, as they are on the screen. */
export function movePadFocus(event: React.KeyboardEvent) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  const current = (event.target as Element).closest('.pad')?.querySelector<HTMLElement>(entry);
  if (!step || !current || event.ctrlKey || event.altKey || event.metaKey) return;
  event.preventDefault();

  const all = [...event.currentTarget.querySelectorAll<HTMLElement>(entry)];
  const from = all.indexOf(current);
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    all[from + step]?.focus();
    return;
  }

  // The closest one in the next row.
  const middle = (element: HTMLElement) => { const box = element.getBoundingClientRect(); return box.left + box.width / 2; };
  const top = (element: HTMLElement) => element.getBoundingClientRect().top;
  const [x, y] = [middle(current), top(current)];
  let row: number | null = null;
  let best: HTMLElement | null = null;
  for (let i = from + step; all[i]; i += step) {
    const at = top(all[i]);
    if (Math.abs(at - y) < 5) continue;
    row ??= at;
    if (Math.abs(at - row) >= 5) break;
    if (!best || Math.abs(middle(all[i]) - x) < Math.abs(middle(best) - x)) best = all[i];
  }
  best?.focus();
}
