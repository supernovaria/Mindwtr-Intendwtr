import { useStore } from '../state/store';

export function ConnectionBanner() {
  const connection = useStore((s) => s.connection);
  const error = useStore((s) => s.connectionError);
  const writeError = useStore((s) => s.writeError);
  const clear = useStore((s) => s.clearWriteError);
  return (
    <>
      {connection === 'offline' && (
        <div className="banner banner-warning" role="status">
          <span>
            Can't reach Mindwtr. Open Mindwtr and make sure the Local API is on (Settings → Advanced). Retrying…
            {error && <span className="muted small"> ({error})</span>}
          </span>
        </div>
      )}
      {connection === 'readonly' && (
        <div className="banner banner-warning" role="status">
          <span>Mindwtr isn't running, so this is a read-only view of your tasks. Open Mindwtr to tick off, add or pick tasks.</span>
        </div>
      )}
      {writeError && (
        <div className="banner banner-error" role="alert">
          <span>{writeError}</span>
          <button className="link-button" onClick={clear}>Dismiss</button>
        </div>
      )}
    </>
  );
}
