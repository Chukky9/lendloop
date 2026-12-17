"use client";

import { Component, type ReactNode } from "react";
import { errorCode } from "@/lib/errors";
import type { ErrorCode } from "@/shared/constants";

interface Props {
  children: ReactNode;
  /** Inline content for expected application error codes. */
  handle: Partial<Record<ErrorCode, ReactNode>>;
}

interface State {
  caught: boolean;
  error: unknown;
}

/**
 * Shows inline content for expected app error codes (for example FORBIDDEN) thrown
 * while rendering its children. Any other error is rethrown to the route's error.tsx.
 * Give it a key that changes with the resource so it resets on navigation.
 */
export class AppErrorBoundary extends Component<Props, State> {
  state: State = { caught: false, error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { caught: true, error };
  }

  render() {
    if (!this.state.caught) return this.props.children;
    const code = errorCode(this.state.error);
    const inline = code === null ? undefined : this.props.handle[code];
    if (inline === undefined) throw this.state.error;
    return inline;
  }
}
