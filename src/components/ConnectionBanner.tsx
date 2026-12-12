import { useStore } from '../state/store';

export function ConnectionBanner() {
  const connection = useStore((s) => s.connection);
  const error = useStore((s) => s.connectionError);
  const errors = useStore((s) => s.errors);
  const dismiss = useStore((s) => s.dismissError);
  const unsynced = useStore((s) => s.day.started && s.day.unsynced && s.connection !== 'online');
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
      {unsynced && (
        <div className="banner banner-warning" role="status">
          <span>Your changes to today's list will be saved to Mindwtr when it's back.</span>
        </div>
      )}
      {errors.map((e) => (
        <div key={e.id} className="banner banner-error" role="alert">
          <span>{e.text}</span>
          <button className="link-button" onClick={() => dismiss(e.id)}>Dismiss</button>
        </div>
      ))}
    </>
  );
}
