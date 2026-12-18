/**
 * Public pages fade in when you move between them (opacity only: a transform here would break the fixed
 * header and the pinned scenes). The workspace keeps its own short rise-in; its pages share this template
 * instance, so moving inside /app never replays this.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-in">{children}</div>;
}
