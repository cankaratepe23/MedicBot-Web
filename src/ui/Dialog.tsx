import { useLayoutEffect, useRef, type ReactNode } from 'react';

export interface Point {
  x: number;
  y: number;
}

interface Props {
  label: string;
  /** Without this, the dialog can't be closed. */
  onClose?: () => void;
  className?: string;
  /** Opens next to this point instead of in the middle, when the screen is wide enough. */
  at?: Point;
  /** A press outside does nothing, so that it can't throw away what was typed. */
  keepOpen?: boolean;
  children: ReactNode;
}

/** Uses the browser's own dialog: it keeps the focus inside, closes with Escape and puts the focus back. */
export function Dialog({ label, onClose, className = '', at, keepOpen = false, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const isPressedOutside = useRef(false);
  const latestOnClose = useRef(onClose);
  latestOnClose.current = onClose;

  // A layout effect: its clean-up runs while the dialog is still on the page, which the browser needs to put the focus back.
  useLayoutEffect(() => {
    const dialog = ref.current!;
    let isOver = false;
    dialog.showModal();
    if (at && window.matchMedia('(min-width: 62.5em)').matches) {
      const { width, height } = dialog.getBoundingClientRect();
      const keepInside = (wanted: number, size: number, room: number) => Math.max(12, Math.min(wanted, room - size - 12));
      dialog.style.margin = '0';
      dialog.style.left = `${keepInside(at.x - 20, width, window.innerWidth)}px`;
      dialog.style.top = `${keepInside(at.y + 12, height, window.innerHeight)}px`;
    }
    // Browsers close it in spite of `cancel` after a few tries.
    const onClosed = () => {
      if (isOver || dialog.open) return;
      if (latestOnClose.current) latestOnClose.current();
      else dialog.showModal();
    };
    dialog.addEventListener('close', onClosed);
    return () => {
      isOver = true;
      dialog.removeEventListener('close', onClosed);
      dialog.close();
    };
    // Only the place where it was opened counts.
  }, []);

  return (
    <dialog
      ref={ref}
      className={`dialog ${className}`}
      aria-label={label}
      onCancel={event => { event.preventDefault(); onClose?.(); }}
      // Only a press that starts outside closes it, not a text selection that ends there. And only the click that follows
      // does, not the press itself: on touchscreens that click would reach the page behind, and play a sound there.
      onPointerDown={event => { isPressedOutside.current = isOutside(event); }}
      onClick={event => { if (isPressedOutside.current && isOutside(event) && !keepOpen) onClose?.(); }}>
      {children}
    </dialog>
  );
}

function isOutside({ target, currentTarget, clientX, clientY }: React.MouseEvent<HTMLElement>) {
  const box = currentTarget.getBoundingClientRect();
  return target === currentTarget && (clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom);
}
