import { useEffect, useRef, useState } from 'preact/hooks';
import { formatPaise, formatRupees } from '../engine/format';

interface AnimatedMoneyProps {
  value: number;
  unit?: 'paise' | 'rupees';
  concise?: boolean;
  privacyMode?: boolean;
  class?: string;
}

export function AnimatedMoney({
  value,
  unit = 'paise',
  concise = false,
  privacyMode = false,
  class: extraClass,
}: AnimatedMoneyProps) {
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(value);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const startVal = prevRef.current;
    prevRef.current = value;
    if (startVal === value) {
      setDisplay(value);
      return;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion || typeof window === 'undefined' || typeof requestAnimationFrame !== 'function') {
      setDisplay(value);
      return;
    }

    const duration = 260;
    const startTs = performance.now();
    const diff = value - startVal;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTs) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(startVal + diff * eased));
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [value]);

  const text =
    unit === 'rupees' ? formatRupees(display, concise) : formatPaise(display, concise);

  return (
    <span class={`tabular ${privacyMode ? 'is-masked' : ''} ${extraClass ?? ''}`}>
      {text}
    </span>
  );
}
