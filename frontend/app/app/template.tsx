/** Re-mounts on every workspace navigation, so each page gets one calm entrance (see .page-enter in shell.css). */
export default function WorkspaceTemplate({ children }: { children: React.ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
