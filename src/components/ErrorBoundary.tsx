import { Component, type ComponentChildren } from 'preact';
import { resetViewStateOnly } from '../state/storage';

interface ErrorBoundaryProps {
  children: ComponentChildren;
  onResetView?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  resetDone: boolean;
  retryKey: number;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    resetDone: false,
    retryKey: 0,
  };

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { hasError: true };
  }

  componentDidCatch(): void {
    // Error handled smoothly by fallback UI; keep cards & transactions safe.
  }

  handleResetViewData = () => {
    resetViewStateOnly();
    if (this.props.onResetView) {
      this.props.onResetView();
    } else if (typeof window !== 'undefined') {
      try {
        window.history.replaceState(null, '', '/');
      } catch {
        // Ignore history restriction
      }
    }
    this.setState((prev) => ({
      hasError: false,
      resetDone: true,
      retryKey: prev.retryKey + 1,
    }));
  };

  handleTryAgain = () => {
    this.setState((prev) => ({
      hasError: false,
      retryKey: prev.retryKey + 1,
    }));
  };

  render() {
    if (this.state.hasError) {
      return (
        <main class="error-recovery">
          <div class="error-recovery__card" role="alertdialog" aria-label="Recovery options">
            <h1 class="error-recovery__title">Something went wrong with your saved view data</h1>
            <p class="error-recovery__sub">
              Your cards and transactions are safe. Reset view data clears pins, recents, custom
              words and search history, or try loading again.
            </p>
            <div class="result-actions">
              <button type="button" class="btn btn--primary" onClick={this.handleResetViewData}>
                Reset view data
              </button>
              <button type="button" class="btn btn--surface" onClick={this.handleTryAgain}>
                Try again
              </button>
            </div>
          </div>
        </main>
      );
    }

    return <div key={this.state.retryKey}>{this.props.children}</div>;
  }
}
