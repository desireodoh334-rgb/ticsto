import { Component } from 'react';
import Alert from './Alert.jsx';

// Catches a crash while showing part of a page, so people see a plain message
// instead of a blank page or a technical error. The details go to the console.
export default class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    console.error('[ui]', error, info?.componentStack);
  }

  componentDidUpdate(prev) {
    // Navigating elsewhere (a new resetKey) gives the page another chance.
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Alert variant="error" title={this.props.title ?? 'This part of the page couldn’t be shown.'}>
        <p>Please refresh the page. If it keeps happening, contact TICSTO support.</p>
      </Alert>
    );
  }
}
