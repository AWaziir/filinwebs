import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0a0a0c] text-[#f4f1ea] flex items-center justify-center p-8">
          <div className="max-w-lg w-full border border-[#f4f1ea]/15 bg-[#121216] p-8 rounded-lg">
            <p className="text-xs font-mono-tabular uppercase tracking-widest text-[#e50914] mb-3">
              Application Recovery
            </p>
            <h1 className="font-editorial text-2xl font-semibold mb-3">
              Something interrupted the screening room
            </h1>
            <p className="text-sm text-[#a19d94] leading-relaxed mb-6 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 bg-[#e50914] text-white text-sm font-medium rounded-md hover:bg-[#c81e1e] transition-colors"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
