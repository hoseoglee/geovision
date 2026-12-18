import { Component, type ReactNode } from 'react';
import { t } from '@/i18n/publicI18n';

/** 한 부분이 오류로 죽어도 앱 전체가 검은 화면이 되지 않게 그 자리만 안내로 바꾼다(2026-12-13) */
export default class ErrorBoundary extends Component<{ children: ReactNode; label?: string }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  componentDidCatch(err: Error) { console.error('[GeoVision]', this.props.label ?? '', err); }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div role="alert" className="m-2 p-3 rounded-lg border border-white/10 bg-zinc-900/90 text-[12px] text-zinc-300">
        {t('{x}을 표시하지 못했습니다.', { x: this.props.label ?? t('이 부분') })}
        <button type="button" onClick={() => this.setState({ err: null })} className="ml-2 underline text-zinc-100">{t('다시 시도')}</button>
      </div>
    );
  }
}
