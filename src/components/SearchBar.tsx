import { useEffect, useState } from 'preact/hooks';
import { COPY } from '../copy/en';
import type { SearchHit } from '../engine/search';
import { ClearIcon, MicIcon, SearchIcon } from './Icons';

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

interface SearchBarProps {
  query: string;
  suggestions: SearchHit[];
  onQueryChange: (value: string) => void;
  onSelectHit: (hit: SearchHit) => void;
}

export function SearchBar({
  query,
  suggestions,
  onQueryChange,
  onSelectHit,
}: SearchBarProps) {
  const [focused, setFocused] = useState(false);
  const [listening, setListening] = useState(false);
  const [speechSupported] = useState(() => getSpeechConstructor() !== null);

  useEffect(() => {
    setListening(false);
  }, []);

  const showDropdown = focused && query.trim().length > 0;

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
          setFocused(true);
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
    <div class="search-dock">
      {showDropdown && (
        <div class="search-suggestions" role="listbox" aria-label="Suggestions">
          {suggestions.length === 0 ? (
            <div class="search-empty">{COPY.search.noResults}</div>
          ) : (
            suggestions.map((hit) => (
              <button
                key={hit.id}
                type="button"
                role="option"
                class="search-suggestion"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onSelectHit(hit);
                  setFocused(false);
                }}
              >
                <span class="search-suggestion__label">{hit.label}</span>
                <span class="search-suggestion__sub">{hit.subtitle}</span>
              </button>
            ))
          )}
        </div>
      )}

      <form
        class={`search-box ${focused ? 'is-focused' : ''}`}
        onSubmit={(e) => {
          e.preventDefault();
          if (suggestions.length > 0) {
            onSelectHit(suggestions[0]);
            setFocused(false);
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
          id="destination-search"
          name="destination"
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          class="search-box__input"
          placeholder={COPY.search.placeholder}
          value={query}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 120)}
          onInput={(e) => {
            onQueryChange(e.currentTarget.value);
            setFocused(true);
          }}
        />
        {query.length > 0 && (
          <button
            type="button"
            class="search-box__btn"
            aria-label={COPY.search.clearLabel}
            onClick={() => onQueryChange('')}
          >
            <ClearIcon size={18} />
          </button>
        )}
        {speechSupported && (
          <button
            type="button"
            class={`search-box__btn ${listening ? 'is-listening' : ''}`}
            aria-label={COPY.search.voiceLabel}
            onClick={handleVoice}
          >
            <MicIcon size={18} />
          </button>
        )}
      </form>
    </div>
  );
}
