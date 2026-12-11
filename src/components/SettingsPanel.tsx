// Settings shared by both windows (stored on this machine only).
import { useState } from 'react';
import { useSettings } from '../state/settings';
import { PlacePicker } from './Weather';
import { CalendarSettings } from './CalendarSettings';

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const showNext = useSettings((s) => s.showNext);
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
      <div className="settings-row stacked">
        <span>Google Calendar</span>
        <CalendarSettings />
      </div>
    </div>
  );
}
