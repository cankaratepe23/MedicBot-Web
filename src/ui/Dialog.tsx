import { useLayoutEffect, useRef, type ReactNode } from 'react';

export interface Point {
  x: number;
  y: number;
}

interface Props {
  label: string;
  onClose: () => void;
  className?: string;
  /** Opens next to this point instead of in the middle, when the screen is wide enough. */
  at?: Point;
  children: ReactNode;
}

/** Uses the browser's own dialog: it keeps the focus inside, closes with Escape and puts the focus back. */
export function Dialog({ label, onClose, className = '', at, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  // A layout effect: its clean-up runs while the dialog is still on the page, which the browser needs to put the focus back.
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    if (at && window.matchMedia('(min-width: 761px)').matches) {
      const { width, height } = dialog.getBoundingClientRect();
      const keepInside = (wanted: number, size: number, room: number) => Math.max(12, Math.min(wanted, room - size - 12));
      dialog.style.margin = '0';
      dialog.style.left = `${keepInside(at.x - 20, width, window.innerWidth)}px`;
      dialog.style.top = `${keepInside(at.y + 12, height, window.innerHeight)}px`;
    }
    return () => dialog.close();
    // Only the place where it was opened counts.
  }, []);

  return (
    <dialog
      ref={ref}
      className={`dialog ${className}`}
      aria-label={label}
      onCancel={event => { event.preventDefault(); onClose(); }}
      // Only a press that starts outside closes it, not a text selection that ends there.
      onPointerDown={event => { if (event.target === event.currentTarget && isOutside(event)) onClose(); }}>
      {children}
    </dialog>
  );
}

function isOutside({ currentTarget, clientX, clientY }: React.PointerEvent<HTMLElement>) {
  const box = currentTarget.getBoundingClientRect();
  return clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom;
}
