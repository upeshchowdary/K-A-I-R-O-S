import { ViewTransition } from "react";

/**
 * Re-mounts on every workspace navigation, so each page gets one calm entrance (see .page-enter in shell.css).
 * The ViewTransition lets the old page fade out under the new one (styles/daylight.css, "view transitions");
 * named pairs inside pages (a field's map card and its page) morph instead.
 */
export default function WorkspaceTemplate({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition enter="ws-enter" exit="ws-exit" default="none">
      <div className="page-enter">{children}</div>
    </ViewTransition>
  );
}
