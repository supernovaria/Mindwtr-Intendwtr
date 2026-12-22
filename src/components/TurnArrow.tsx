import { isMac } from '../backend/platform';

/** The curved arrow for Undo (back) and Skip. macOS's own ↶ ↷ are thin hooks, so there it is drawn. */
export function TurnArrow({ back = false }: { back?: boolean }) {
  if (!isMac) return <>{back ? '↶' : '↷'}</>;
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ verticalAlign: '-3px', transform: back ? 'scaleX(-1)' : undefined }}>
      <path d="M4 16a8 8 0 0 1 15.5-2.5M20 7v6.5h-6.5" />
    </svg>
  );
}
