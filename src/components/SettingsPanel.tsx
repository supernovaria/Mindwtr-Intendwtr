// Settings shared by both windows (stored on this machine only).
import { useEffect, useState } from 'react';
import type { AppSettings } from '../../electron/bridge';
import { bridge } from '../backend/transport';
import { useSettings } from '../state/settings';
import { PlacePicker } from './Weather';
import { CalendarSettings } from './CalendarSettings';
import { useCalendar } from '../calendar/events';

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const showNext = useSettings((s) => s.showNext);
  const writeBlockTasks = useSettings((s) => s.writeBlockTasks);
  const calendarConnected = useCalendar((s) => s.provider !== null);
  const place = useSettings((s) => s.weatherPlace);
  const update = useSettings((s) => s.update);
  const [changingPlace, setChangingPlace] = useState(false);
  return (
    <div className="settings-panel" role="dialog" aria-label="Settings">
      <div className="settings-head">
        <span className="section-label">Settings</span>
        <button className="icon-button small" aria-label="Close settings" onClick={onClose}>×</button>
      </div>
      <label className="settings-row">
        <input type="checkbox" checked={showNext} onChange={(e) => update({ showNext: e.target.checked })} />
        <span>Show next tasks in the focus strip</span>
      </label>
      <div className="settings-row stacked">
        <span>Weather place</span>
        {changingPlace ? (
          <PlacePicker
            autoFocus
            onPick={(p) => {
              update({ weatherPlace: p });
              setChangingPlace(false);
            }}
            onCancel={() => setChangingPlace(false)}
          />
        ) : (
          <span>
            <strong>{place.label}</strong>{' '}
            <button className="link-button" onClick={() => setChangingPlace(true)}>Change</button>
          </span>
        )}
      </div>
      {bridge && <DesktopSettings />}
      <div className="settings-row stacked">
        <span>Google Calendar</span>
        <CalendarSettings />
        {calendarConnected && (
          <label className="settings-row small">
            <input type="checkbox" checked={writeBlockTasks} onChange={(e) => update({ writeBlockTasks: e.target.checked })} />
            <span>Write each work block's tasks into its event description</span>
          </label>
        )}
      </div>
    </div>
  );
}

/** Desktop app only: start with Windows, and the global quick-add shortcut. */
function DesktopSettings() {
  const [app, setApp] = useState<AppSettings | null>(null);
  const [hotkey, setHotkey] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void bridge?.app.settings().then((s) => {
      setApp(s);
      setHotkey(s.quickAddHotkey);
    });
  }, []);
  if (!app || !bridge) return null;
  const saveHotkey = async () => {
    if (hotkey.trim() === app.quickAddHotkey) return;
    try {
      setError(null);
      setApp(await bridge!.app.setQuickAddHotkey(hotkey.trim()));
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
      setHotkey(app.quickAddHotkey);
    }
  };
  return (
    <>
      <label className="settings-row" title={app.canOpenAtLogin ? undefined : 'Not in a dev run (npm run dev); use npm start'}>
        <input
          type="checkbox"
          checked={app.openAtLogin}
          disabled={!app.canOpenAtLogin}
          onChange={async (e) => setApp(await bridge!.app.setOpenAtLogin(e.target.checked))}
        />
        <span>Start with Windows{app.canOpenAtLogin ? '' : ' (not in a dev run)'}</span>
      </label>
      <div className="settings-row stacked">
        <span>Quick add from anywhere</span>
        <input
          className="text-input"
          value={hotkey}
          placeholder="e.g. Control+Alt+Space (empty: off)"
          aria-label="Quick add shortcut"
          onChange={(e) => setHotkey(e.target.value)}
          onBlur={() => void saveHotkey()}
          onKeyDown={(e) => e.key === 'Enter' && void saveHotkey()}
        />
        <span className="muted small">In the strip: D done, S skip, A add.</span>
        {error && <span className="error-text small">{error}</span>}
      </div>
    </>
  );
}
