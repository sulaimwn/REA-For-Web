'use client';

import { Component, type ReactNode } from 'react';
import { Page, REPO_URL } from './site/Chrome';

/** If a project's data breaks the explorer, offer a way on instead of a blank page. */
export class ProjectBoundary extends Component<{ children: ReactNode; again: string; /** The map was made here, from an app. */ isOurs?: boolean; onReset: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Page>
        <h1>This map couldn’t be drawn</h1>
        <p className="page__lead" role="alert">{this.props.isOurs ? <>That’s a fault of this page, not of your app. If you can, <a href={`${REPO_URL}/issues`}>tell us which app it was</a>.</> : 'Something in the map file isn’t what this page expects. Making the file again usually fixes it.'}</p>
        <div className="go"><button type="button" className="btn btn--main" onClick={this.props.onReset}>{this.props.again}</button></div>
      </Page>
    );
  }
}
