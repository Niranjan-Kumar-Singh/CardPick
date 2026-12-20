import { useEffect, useState } from 'preact/hooks';
import { triggerHaptic } from '../engine/theme';
import { BrandLogo, LockIcon } from './Icons';

interface LockScreenProps {
  onVerify: (pin: string) => Promise<boolean>;
}

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export function LockScreen({ onVerify }: LockScreenProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const appendDigit = (d: string) => {
    if (checking || pin.length >= 6) return;
    triggerHaptic(5);
    setError(null);
    setPin((prev) => `${prev}${d}`);
  };

  const handleBackspace = () => {
    if (checking || pin.length === 0) return;
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  };

  const handleUnlock = async () => {
    if (checking || pin.length < 4) return;
    setChecking(true);
    setError(null);
    try {
      const ok = await onVerify(pin);
      if (!ok) {
        triggerHaptic(18);
        setError('Incorrect PIN. Try again.');
        setPin('');
      } else {
        triggerHaptic(10);
      }
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        appendDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Enter' && pin.length >= 4) {
        e.preventDefault();
        void handleUnlock();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pin, checking]);

  return (
    <div class="lock-screen" role="dialog" aria-modal="true" aria-label="Unlock CardPick">
      <div class="lock-screen__inner">
        <div class="lock-screen__badge">
          <LockIcon size={24} />
        </div>
        <h1 class="lock-screen__title">CardPick is locked</h1>
        <p class="lock-screen__sub">Enter your 4 to 6 digit PIN to view your wallet and ledger.</p>

        {/* Visual PIN dots (6 max slots, 4 minimum) */}
        <div
          class="pin-dots"
          role="status"
          aria-label={`${pin.length} digits entered`}
        >
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <span
              key={idx}
              class={`pin-dot ${idx < pin.length ? 'is-filled' : ''} ${idx >= 4 ? 'pin-dot--optional' : ''}`}
            />
          ))}
        </div>

        {error && (
          <p class="lock-screen__error" role="alert">
            {error}
          </p>
        )}

        <div class="pin-keypad" role="group" aria-label="PIN keypad">
          {DIGITS.map((d) => (
            <button
              key={d}
              type="button"
              class="pin-key"
              disabled={checking}
              onClick={() => appendDigit(d)}
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            class="pin-key pin-key--action"
            disabled={checking || pin.length === 0}
            onClick={() => {
              setPin('');
              setError(null);
            }}
          >
            Clear
          </button>
          <button
            type="button"
            class="pin-key"
            disabled={checking}
            onClick={() => appendDigit('0')}
          >
            0
          </button>
          <button
            type="button"
            class="pin-key pin-key--action"
            disabled={checking || pin.length === 0}
            aria-label="Backspace"
            onClick={handleBackspace}
          >
            ⌫
          </button>
        </div>

        <button
          type="button"
          class="btn btn--primary lock-screen__submit"
          disabled={checking || pin.length < 4}
          onClick={() => void handleUnlock()}
        >
          {checking ? 'Checking...' : 'Unlock'}
        </button>
      </div>
    </div>
  );
}

export function PrivacyCurtain() {
  return (
    <div class="privacy-curtain" aria-hidden="true">
      <BrandLogo size={36} />
      <p class="privacy-curtain__label">CardPick · Protected</p>
    </div>
  );
}
