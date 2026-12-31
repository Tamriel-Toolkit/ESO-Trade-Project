import { Component } from 'react';

export default class RecoveryBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(previous) {
    if (this.state.failed && this.props.resetKey !== previous.resetKey) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="exchange-page">{this.props.navigation}
      <main className="exchange-container text-page">
        <h1>This page didn’t load</h1>
        <p role="alert">Something went wrong. Try again, or go back to the marketplace.</p>
        <button type="button" className="exchange-secondary" onClick={() => this.setState({ failed: false })}>Try again</button>
        <a className="exchange-quiet" href="/marketplace">Marketplace</a>
      </main>
    </div>;
  }
}
