import { useApp } from '../store/useAppStore'
import { Component } from 'react'

// Last-resort guard: without this, any render-time throw (e.g. a flaky
// WebGL/driver hiccup) unmounts the whole tree into a blank page.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error) {
    console.warn('[error-boundary] caught:', error?.message || error)
  }

  render() {
    if (this.state.error) {
      return (
        <div className="size-notice">
          <div className="box">
            <span className="eyebrow">ASTERRA AI</span>
            <h2>{/webgl/i.test(this.state.error?.message) ? 'WebGL 2 is unavailable' : 'Unable to display this screen'}</h2>
            <p>
              {this.state.error?.message || 'Unexpected rendering error.'}
              {/webgl/i.test(this.state.error?.message) && ' Enable hardware acceleration in your browser to open the 3D viewer.'}
            </p>
            <p>
              <button type="button" className="btn" onClick={() => useApp.getState().setScreen('workflow')}>Workflows</button>{' '}
              <button type="button" className="btn primary" onClick={() => window.location.reload()}>
                Reload
              </button>
            </p>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
