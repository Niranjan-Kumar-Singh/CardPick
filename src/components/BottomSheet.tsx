import { useEffect } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { COPY } from '../copy/en';

interface BottomSheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ComponentChildren;
}

export function BottomSheet({ open, title, onClose, children }: BottomSheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div class="sheet-backdrop" onClick={onClose} role="presentation">
      <section
        class="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="sheet__handle" aria-hidden="true" />
        <header class="sheet__header">
          <h2 class="sheet__title">{title}</h2>
          <button
            type="button"
            class="sheet__close"
            onClick={onClose}
            aria-label={COPY.result.close}
          >
            {COPY.result.close}
          </button>
        </header>
        <div class="sheet__body">{children}</div>
      </section>
    </div>
  );
}
