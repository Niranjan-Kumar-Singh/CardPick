import { useEffect, useRef, useState } from 'preact/hooks';
import { COPY } from '../copy/en';
import { formatRate } from '../engine/format';
import type { HomeBestGuess } from '../engine/personalize';
import type { SearchHit } from '../engine/search';
import type { CategoryDef, Channel } from '../engine/types';
import { CategoryIcon, ClearIcon, MicIcon, SearchIcon } from './Icons';

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechConstructor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

interface SearchSheetProps {
  open: boolean;
  query: string;
  suggestions: SearchHit[];
  didYouMean: SearchHit[];
  popularHits: SearchHit[];
  paymentApp?: string;
  paymentAppMessage?: string;
  fallbackCategories: CategoryDef[];
  fallbackMessage: string;
  bestGuess?: HomeBestGuess | null;
  onSelectHit: (hit: SearchHit) => void;
  onPickFallbackCategory: (rawQuery: string, category: CategoryDef, shareWord?: boolean) => void;
  onPickPaymentAppCategory: (category: CategoryDef) => void;
  onPickBestGuess: (rawQuery: string, channel: Channel) => void;
  onBrowseAll: () => void;
  onClose: () => void;
}

export function SearchSheet({
  open,
  query,
  suggestions,
  didYouMean,
  popularHits,
  paymentApp,
  paymentAppMessage,
  fallbackCategories,
  fallbackMessage,
  bestGuess = null,
  onSelectHit,
  onPickFallbackCategory,
  onPickPaymentAppCategory,
  onPickBestGuess,
  onBrowseAll,
  onClose,
}: SearchSheetProps) {
  const [shareWord, setShareWord] = useState(false);

  useEffect(() => {
    setShareWord(false);
  }, [query, open]);

  if (!open) return null;

  const trimmed = query.trim();
  const hasQuery = trimmed.length > 0;
  const isPaymentApp = hasQuery && Boolean(paymentApp);
  const rows = hasQuery ? suggestions : popularHits;
  const isUnmatched = hasQuery && !isPaymentApp && rows.length === 0;

  return (
    <div
      class="search-sheet"
      role="dialog"
      aria-label={COPY.search.sheetTitle}
    >
      <div class="search-sheet__head">
        <span class="search-sheet__title">
          {isPaymentApp ? paymentApp : isUnmatched ? 'Not found' : hasQuery ? 'Best matches' : COPY.search.sheetTitle}
        </span>
        <button
          type="button"
          class="text-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClose}
        >
          {COPY.search.closeLabel}
        </button>
      </div>

      <div class="search-sheet__body">
        {hasQuery && !isPaymentApp && didYouMean.length >= 2 && (
          <div class="did-you-mean" aria-label={COPY.search.didYouMean}>
            <span class="did-you-mean__label">{COPY.search.didYouMean}</span>
            <div class="did-you-mean__chips">
              {didYouMean.map((item) => (
                <button
                  key={`dym:${item.id}`}
                  type="button"
                  class="did-you-mean__chip"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onSelectHit(item)}
                >
                  <span>{item.subtitle}</span>
                  {item.winner?.avoid ? (
                    <span class="suggestion-row__rate--avoid">· Do not use</span>
                  ) : item.winner?.none ? (
                    <span>· No card earns</span>
                  ) : item.winner ? (
                    <span class="tabular">
                      · {item.winner.short} {formatRate(item.winner.rate)}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          </div>
        )}

        {isPaymentApp ? (
          <div class="search-fallback" role="region" aria-label="Payment app">
            <div class="fallback-card payment-app-card">
              <p class="fallback-card__msg">
                {paymentAppMessage ??
                  'That is a payment app, not a shop. Tell me what you are paying for, for example groceries, a bill or a friend.'}
              </p>
              <div class="fallback-chips">
                {fallbackCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    class="fallback-chip"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onPickPaymentAppCategory(cat)}
                  >
                    <CategoryIcon icon={cat.icon} size={15} />
                    <span>{cat.label}</span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                class="btn btn--surface btn--small fallback-browse-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={onBrowseAll}
              >
                {COPY.search.browseAll}
              </button>
            </div>
          </div>
        ) : isUnmatched ? (
          <div class="search-fallback" role="region" aria-label="Fallback options">
            <div class="fallback-card">
              <div class="fallback-card__illus" aria-hidden="true">
                <svg width="48" height="48" viewBox="0 0 64 64" fill="none">
                  <circle cx="29" cy="29" r="16" stroke="currentColor" stroke-opacity="0.4" stroke-width="2.5" />
                  <path d="M41 41l12 12" stroke="var(--signal)" stroke-width="3" stroke-linecap="round" />
                  <path d="M29 22v6M29 33h.01" stroke="currentColor" stroke-opacity="0.65" stroke-width="2.5" stroke-linecap="round" />
                </svg>
              </div>
              <p class="fallback-card__msg">{fallbackMessage}</p>
              {bestGuess && (
                <button
                  type="button"
                  class="fallback-guess-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onPickBestGuess(trimmed, 'online')}
                >
                  <span class="fallback-guess-btn__top">
                    <span class="fallback-guess-btn__badge">{COPY.search.bestGuessLabel}</span>
                    <span class="fallback-guess-btn__rate tabular">
                      <i class="winner-dot" style={{ background: bestGuess.accent }} aria-hidden="true" />
                      {bestGuess.title}
                    </span>
                  </span>
                  <span class="fallback-guess-btn__sub">{bestGuess.subtitle}</span>
                </button>
              )}

              <p class="fallback-card__hint">{COPY.search.pickCategoryHint}</p>
              <label class="sync-check-row fallback-share-row" for="search-share-word-toggle">
                <input
                  id="search-share-word-toggle"
                  type="checkbox"
                  checked={shareWord}
                  onMouseDown={(e) => e.stopPropagation()}
                  onChange={(e) => setShareWord(e.currentTarget.checked)}
                />
                <span>Share this word to help improve CardPick</span>
              </label>
              <div class="fallback-chips">
                {fallbackCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    class="fallback-chip"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onPickFallbackCategory(trimmed, cat, shareWord)}
                  >
                    <CategoryIcon icon={cat.icon} size={15} />
                    <span>{cat.label}</span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                class="btn btn--surface btn--small fallback-browse-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={onBrowseAll}
              >
                {COPY.search.browseAll}
              </button>
            </div>
          </div>
        ) : (
          <ul class="suggestion-list" role="listbox" aria-label="Suggestions">
            {rows.map((hit) => (
              <li key={hit.id} role="none">
                <button
                  type="button"
                  role="option"
                  class="suggestion-row"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onSelectHit(hit)}
                >
                  <span
                    class="suggestion-row__icon"
                    style={
                      hit.winner && !hit.winner.avoid && !hit.winner.none
                        ? {
                            background: `color-mix(in srgb, ${hit.winner.accent} 16%, var(--surface))`,
                            borderColor: `color-mix(in srgb, ${hit.winner.accent} 34%, var(--hairline))`,
                            color: `color-mix(in srgb, ${hit.winner.accent} 44%, var(--text))`,
                          }
                        : undefined
                    }
                  >
                    <CategoryIcon icon={hit.category.icon} size={18} />
                  </span>
                  <span class="suggestion-row__main">
                    <span class="suggestion-row__label">{hit.label}</span>
                    <span class="suggestion-row__sub">{hit.subtitle}</span>
                    {hit.winner?.none && (
                      <span class="suggestion-row__guidance">{hit.winner.short}</span>
                    )}
                  </span>
                  {hit.winner && (
                    <span class="suggestion-row__winner">
                      <i
                        class="winner-dot"
                        style={{ background: hit.winner.accent }}
                        aria-hidden="true"
                      />
                      {hit.winner.avoid ? (
                        <span class="suggestion-row__rate suggestion-row__rate--avoid">
                          Do not use
                        </span>
                      ) : hit.winner.none ? (
                        <span class="suggestion-row__rate">No card earns</span>
                      ) : (
                        <span class="suggestion-row__rate tabular">
                          {hit.winner.short} {formatRate(hit.winner.rate)}
                        </span>
                      )}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

interface SearchInputProps {
  query: string;
  focused: boolean;
  suggestions: SearchHit[];
  isPaymentApp?: boolean;
  onQueryChange: (value: string) => void;
  onOpenSearch: () => void;
  onCloseSearch: () => void;
  onSubmitTop: () => void;
  onSubmitUnmatched?: (query: string) => void;
}

export function SearchInput({
  query,
  focused,
  suggestions,
  isPaymentApp,
  onQueryChange,
  onOpenSearch,
  onCloseSearch,
  onSubmitTop,
  onSubmitUnmatched,
}: SearchInputProps) {
  const [listening, setListening] = useState(false);
  const [speechSupported] = useState(() => getSpeechConstructor() !== null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!focused && document.activeElement === inputRef.current) {
      inputRef.current?.blur();
    }
  }, [focused]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        inputRef.current?.focus();
        onOpenSearch();
      } else if (e.key === 'Escape' && focused) {
        inputRef.current?.blur();
        onCloseSearch();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [focused, onOpenSearch, onCloseSearch]);

  const handleVoice = () => {
    const Ctor = getSpeechConstructor();
    if (!Ctor || listening) return;
    try {
      const rec = new Ctor();
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      setListening(true);
      rec.onresult = (e) => {
        const text = e.results[0]?.[0]?.transcript ?? '';
        if (text) {
          onQueryChange(text);
          onOpenSearch();
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  return (
    <form
      class={`search-box ${focused ? 'is-focused' : ''}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (suggestions.length > 0) {
          onSubmitTop();
          inputRef.current?.blur();
        } else if (query.trim() && !isPaymentApp) {
          onSubmitUnmatched?.(query.trim());
          inputRef.current?.blur();
        }
      }}
    >
      <span class="search-box__icon" aria-hidden="true">
        <SearchIcon size={18} />
      </span>
      <label class="sr-only" for="destination-search">
        {COPY.search.ariaLabel}
      </label>
      <input
        ref={inputRef}
        id="destination-search"
        name="destination"
        type="text"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        class="search-box__input"
        placeholder={COPY.search.placeholder}
        value={query}
        onFocus={() => onOpenSearch()}
        onInput={(e) => {
          onQueryChange(e.currentTarget.value);
          onOpenSearch();
        }}
      />
      {query.length > 0 && (
        <button
          type="button"
          class="search-box__btn"
          aria-label={COPY.search.clearLabel}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onQueryChange('')}
        >
          <ClearIcon size={17} />
        </button>
      )}
      {speechSupported && (
        <button
          type="button"
          class={`search-box__btn ${listening ? 'is-listening' : ''}`}
          aria-label={COPY.search.voiceLabel}
          onClick={handleVoice}
        >
          <MicIcon size={17} />
        </button>
      )}
    </form>
  );
}
