/**
 * Top-level RTL Arabic error boundary so an unexpected render failure never leaves the user on a blank white screen.
 */

import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  readonly children: ReactNode;
}

interface ErrorBoundaryState {
  readonly hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Qayyed UI error:', error, info.componentStack);
  }

  private readonly handleRetry = (): void => {
    this.setState({ hasError: false });
  };

  private readonly handleGoHome = (): void => {
    if (typeof window !== 'undefined') {
      window.location.hash = '#/';
    }
    this.setState({ hasError: false });
  };

  override render(): ReactNode {
    if (!this.state.hasError) return this.props.children;

    return (
      <main className="qy-main" dir="rtl" role="alert" data-testid="error-boundary">
        <section className="qy-card qy-stack" style={{ maxWidth: 460, margin: '48px auto' }}>
          <h2>حدث خطأ غير متوقع</h2>
          <p className="qy-caption">
            تعذّر عرض هذه الشاشة مؤقتاً. بياناتك محفوظة بأمان على جهازك، ويمكنك إعادة المحاولة أو العودة للشاشة
            الرئيسية.
          </p>
          <div className="qy-actions">
            <button type="button" className="qy-btn qy-btn--primary" onClick={this.handleRetry}>
              إعادة المحاولة
            </button>
            <button type="button" className="qy-btn qy-btn--tonal" onClick={this.handleGoHome}>
              العودة للرئيسية
            </button>
          </div>
        </section>
      </main>
    );
  }
}
