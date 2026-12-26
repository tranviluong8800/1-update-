import React from 'react';
import { reportMediaPlaybackError } from '../services/mediaCrashDiagnostics';

interface Props { children: React.ReactNode }
interface State { failed: boolean }

export class MediaPlaybackErrorBoundary extends React.Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    reportMediaPlaybackError(
      new Error(error.name + ': ' + error.message + '\n' + (info.componentStack || '')),
      'MediaPlaybackErrorBoundary.componentDidCatch'
    );
  }

  private retry = (): void => {
    this.setState({ failed: false });
  };

  render(): React.ReactNode {
    if (this.state.failed) {
      return (
        <div role="alert" className="fixed inset-x-4 bottom-24 z-[2147483000] rounded-2xl border border-amber-300/50 bg-slate-950/95 p-4 text-sm text-white shadow-2xl">
          <p className="font-bold">Trình phát gặp lỗi hiển thị</p>
          <p className="mt-1 text-xs text-white/75">Đã cô lập lỗi khỏi phần còn lại của ứng dụng. Có thể thử tải lại trình phát.</p>
          <button type="button" onClick={this.retry} className="mt-3 rounded-xl bg-white/15 px-4 py-2 text-xs font-bold">Thử lại</button>
        </div>
      );
    }
    return this.props.children;
  }
}
