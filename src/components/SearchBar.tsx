import { useEffect, useRef, useState } from 'preact/hooks';
import { COPY } from '../copy/en';
import { formatRate } from '../engine/format';
import type { SearchHit } from '../engine/search';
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
  popularHits: SearchHit[];
  onSelectHit: (hit: SearchHit) => void;
  onClose: () => void;
}

export function SearchSheet({
  open,
  query,
  suggestions,
  popularHits,
  onSelectHit,
  onClose,
}: SearchSheetProps) {
  if (!open) return null;

  const hasQuery = query.trim().length > 0;
  const rows = hasQuery ? suggestions : popularHits;

  return (
    <div
      class="search-sheet"
      role="dialog"
      aria-label={COPY.search.sheetTitle}
    >
      <div class="search-sheet__head">
        <span class="search-sheet__title">
          {hasQuery ? 'Best matches' : COPY.search.sheetTitle}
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

      <div class="search-sheet__body" role="listbox" aria-label="Suggestions">
        {hasQuery && rows.length === 0 ? (
          <p class="search-empty">{COPY.search.noResults}</p>
        ) : (
          <ul class="suggestion-list">
            {rows.map((hit) => (
              <li key={hit.id}>
                <button
                  type="button"
                  role="option"
                  class="suggestion-row"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onSelectHit(hit)}
                >
                  <span class="suggestion-row__icon">
                    <CategoryIcon icon={hit.category.icon} size={18} />
                  </span>
                  <span class="suggestion-row__main">
                    <span class="suggestion-row__label">{hit.label}</span>
                    <span class="suggestion-row__sub">{hit.subtitle}</span>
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
                        <span class="suggestion-row__rate">Bank</span>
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
  onQueryChange: (value: string) => void;
  onOpenSearch: () => void;
  onCloseSearch: () => void;
  onSubmitTop: () => void;
}

export function SearchInput({
  query,
  focused,
  suggestions,
  onQueryChange,
  onOpenSearch,
  onCloseSearch,
  onSubmitTop,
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
