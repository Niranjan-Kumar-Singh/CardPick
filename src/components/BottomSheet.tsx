import { type ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { COPY } from '../copy/en';
import { ClearIcon } from './Icons';

interface BottomSheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ComponentChildren;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function BottomSheet({ open, title, onClose, children }: BottomSheetProps) {
  const backdropRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const dragRef = useRef<{
    active: boolean;
    startY: number;
    startTime: number;
    lastY: number;
  }>({ active: false, startY: 0, startTime: 0, lastY: 0 });

  useEffect(() => {
    if (!open) return;

    prevFocusRef.current = document.activeElement as HTMLElement | null;

    // Move initial focus to the dialog container once when opening.
    // Never depend on `onClose` identity, or every parent re-render on keystroke
    // would yank focus back to the close button and dismiss the mobile keyboard.
    const raf = requestAnimationFrame(() => {
      const sheet = sheetRef.current;
      if (!sheet) return;
      if (!sheet.contains(document.activeElement)) {
        sheet.focus({ preventScroll: true });
      }
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab') {
        const sheet = sheetRef.current;
        if (!sheet) return;
        const focusables = Array.from(sheet.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
          (el) => el.offsetParent !== null || el === document.activeElement
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      const prev = prevFocusRef.current;
      if (prev && prev.isConnected) {
        prev.focus?.({ preventScroll: true });
      }
      prevFocusRef.current = null;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (sheetRef.current) {
      sheetRef.current.style.transform = '';
      sheetRef.current.style.transition = '';
    }
    if (backdropRef.current) {
      backdropRef.current.style.opacity = '';
    }
  }, [open]);

  if (!open) return null;

  const isInteractiveTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof Element)) return false;
    return Boolean(target.closest('button, input, select, textarea, a, label'));
  };

  const handlePointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (isInteractiveTarget(e.target)) return;

    const body = bodyRef.current;
    const targetEl = e.target instanceof Element ? e.target : null;
    const inHeaderOrHandle = Boolean(
      targetEl?.closest('.sheet__handle, .sheet__header')
    );
    // Allow dragging from top handle/header, or from body only when scrolled to top
    if (!inHeaderOrHandle && body && body.scrollTop > 2) return;

    dragRef.current = {
      active: true,
      startY: e.clientY,
      startTime: performance.now(),
      lastY: e.clientY,
    };
    const sheet = sheetRef.current;
    if (sheet) {
      sheet.style.transition = 'none';
      sheet.setPointerCapture?.(e.pointerId);
    }
  };

  const handlePointerMove = (e: PointerEvent) => {
    if (!dragRef.current.active) return;
    const deltaY = Math.max(0, e.clientY - dragRef.current.startY);
    dragRef.current.lastY = e.clientY;
    const sheet = sheetRef.current;
    const backdrop = backdropRef.current;
    if (sheet) {
      sheet.style.transform = `translateY(${deltaY}px)`;
    }
    if (backdrop) {
      const ratio = Math.max(0.25, 1 - deltaY / 360);
      backdrop.style.opacity = ratio.toFixed(2);
    }
  };

  const finishDrag = () => {
    if (!dragRef.current.active) return;
    const deltaY = Math.max(0, dragRef.current.lastY - dragRef.current.startY);
    const dt = Math.max(1, performance.now() - dragRef.current.startTime);
    const velocity = deltaY / dt;
    dragRef.current.active = false;

    const sheet = sheetRef.current;
    const backdrop = backdropRef.current;
    const shouldDismiss = deltaY > 110 || (deltaY > 36 && velocity > 0.45);

    if (shouldDismiss) {
      if (sheet) {
        sheet.style.transition = 'transform 160ms var(--ease-out), opacity 160ms var(--ease-out)';
        sheet.style.transform = 'translateY(100%)';
      }
      if (backdrop) {
        backdrop.style.opacity = '0';
      }
      setTimeout(() => onClose(), 110);
      return;
    }

    if (sheet) {
      sheet.style.transition = 'transform 260ms var(--ease-spring)';
      sheet.style.transform = 'translateY(0)';
    }
    if (backdrop) {
      backdrop.style.opacity = '';
    }
  };

  return (
    <div ref={backdropRef} class="sheet-backdrop" onClick={onClose} role="presentation">
      <section
        ref={sheetRef}
        class="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
      >
        <div class="sheet__handle" aria-hidden="true" />
        <header class="sheet__header">
          <h2 class="sheet__title">{title}</h2>
          <button
            type="button"
            class="icon-btn"
            onClick={onClose}
            aria-label={COPY.result.close}
          >
            <ClearIcon size={18} />
          </button>
        </header>
        <div ref={bodyRef} class="sheet__body">
          {children}
        </div>
      </section>
    </div>
  );
}
