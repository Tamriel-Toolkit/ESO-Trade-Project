import { Component, useEffect, useRef } from 'react';
import { useDialogFocus } from '@/hooks/useDialogFocus';

function Panel({ onClose }) {
  const ref = useDialogFocus(true, onClose);
  return <div className="market-overlay">
    <section className="market-dialog" role="alertdialog" aria-modal="true" aria-labelledby="panel-error" aria-describedby="panel-error-text" ref={ref} tabIndex={-1}>
      <div className="market-message"><h2 id="panel-error">This didn’t load</h2>
        <p id="panel-error-text">Something went wrong. The rest of the page still works.</p>
        <button type="button" className="market-secondary" onClick={onClose}>Close</button></div>
    </section>
  </div>;
}

function Page({ navigation, onRetry }) {
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return <div className="exchange-page">{navigation}
    <main className="exchange-container text-page">
      <h1 ref={heading} tabIndex={-1}>This page didn’t load</h1>
      <p role="alert">Something went wrong. Try again, or reload the page if that doesn’t help.</p>
      <div className="exchange-toolbar">
        <button type="button" className="exchange-secondary" onClick={onRetry}>Try again</button>
        {/* A page whose code failed to download stays failed until the browser reloads. */}
        <button type="button" className="exchange-secondary" onClick={() => window.location.reload()}>Reload page</button>
        <a className="exchange-quiet" href="/marketplace">Marketplace</a>
      </div>
    </main>
  </div>;
}

/**
 * Keeps a rendering failure to the part of the site it happened in.
 * With onClose, the children are a dialog and only the dialog is replaced.
 */
export default class RecoveryBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(previous) {
    if (this.state.failed && this.props.resetKey !== previous.resetKey) this.setState({ failed: false });
  }

  render() {
    const { children, navigation, onClose } = this.props;
    if (!this.state.failed) return children;
    if (onClose) return <Panel onClose={onClose} />;
    return <Page navigation={navigation} onRetry={() => this.setState({ failed: false })} />;
  }
}
