import { useEffect, useRef, type ReactNode } from 'react';

/** Uses the browser's own dialog: it keeps the focus inside, closes with Escape and puts the focus back. */
export function Dialog({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className='dialog'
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
