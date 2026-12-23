// Settings shared by both windows (stored on this machine only).
import { useEffect, useRef, useState } from 'react';
import type { AppSettings } from '../../electron/bridge';
import { hasTaskbarView } from '../backend/platform';
import { bridge } from '../backend/transport';
import { useSettings } from '../state/settings';
import { SECTION_TITLES, type SectionKey } from '../state/sections';
import { PlacePicker } from './Weather';
import { CalendarSettings } from './CalendarSettings';
import { useCalendar } from '../calendar/events';

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const showNext = useSettings((s) => s.showNext);
  const stripMode = useSettings((s) => s.stripMode);
  const clock = useSettings((s) => s.clock);
  const triageOpen = useSettings((s) => s.triageOpen);
  const writeBlockTasks = useSettings((s) => s.writeBlockTasks);
  const calendarWrites = useCalendar((s) => s.provider?.writes === true);
  const review = useSettings((s) => s.review);
  const reviewTime = useSettings((s) => s.reviewTime);
  const goop = useSettings((s) => s.goop);
  const place = useSettings((s) => s.weatherPlace);
  const update = useSettings((s) => s.update);
  const [changingPlace, setChangingPlace] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  // A click outside the panel or Esc closes it. The ⚙ button toggles it itself.
  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target || panel.current?.contains(target) || target.closest('.settings-toggle')) return;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose();
    };
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <div className="settings-panel" role="dialog" aria-label="Settings" ref={panel}>
      <div className="settings-head">
        <span className="section-label">Settings</span>
        <button className="icon-button small" aria-label="Close settings" onClick={onClose}>×</button>
      </div>
      <label className="settings-row">
        <input type="checkbox" checked={showNext} onChange={(e) => update({ showNext: e.target.checked })} />
        <span>Show next tasks in the focus strip</span>
      </label>
      {hasTaskbarView && (
        <div className="settings-row stacked">
          <span>Focus strip</span>
          <span className="settings-choice">
            <label>
              <input type="radio" name="strip-mode" checked={stripMode === 'floating'} onChange={() => update({ stripMode: 'floating' })} /> Floating window
            </label>
            <label>
              <input type="radio" name="strip-mode" checked={stripMode === 'taskbar'} onChange={() => update({ stripMode: 'taskbar' })} /> Bar on the taskbar
            </label>
          </span>
        </div>
      )}
      <div className="settings-row stacked">
        <span>Times</span>
        <span className="settings-choice">
          <label>
            <input type="radio" name="clock" checked={clock === '24h'} onChange={() => update({ clock: '24h' })} /> 24-hour (14:30)
          </label>
          <label>
            <input type="radio" name="clock" checked={clock === '12h'} onChange={() => update({ clock: '12h' })} /> AM/PM (2:30 PM)
          </label>
        </span>
      </div>
      <div className="settings-row">
        <label className="settings-row">
          <input type="checkbox" checked={review} onChange={(e) => update({ review: e.target.checked })} />
          <span>Offer a review of the day from</span>
        </label>
        <input type="time" className="text-input settings-time" aria-label="Review from" disabled={!review} value={reviewTime} onChange={(e) => { if (e.target.value) update({ reviewTime: e.target.value }); }} />
      </div>
      <div className="settings-row stacked">
        <span>Ick tasks</span>
        <span className="settings-choice">
          <label>
            <input type="radio" name="goop" checked={goop === 'wipe'} onChange={() => update({ goop: 'wipe' })} /> Wipe the window clean
          </label>
          <label>
            <input type="radio" name="goop" checked={goop === 'drips'} onChange={() => update({ goop: 'drips' })} /> Drips from the top
          </label>
        </span>
      </div>
      <div className="settings-row stacked">
        <span>Open when triage starts</span>
        <span className="settings-choice">
          {(Object.keys(SECTION_TITLES) as SectionKey[]).map((key) => (
            <label key={key}>
              <input type="checkbox" checked={triageOpen[key]} onChange={(e) => update({ triageOpen: { ...triageOpen, [key]: e.target.checked } })} /> {SECTION_TITLES[key]}
            </label>
          ))}
        </span>
      </div>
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
        <span>Calendar</span>
        <CalendarSettings onLeave={onClose} />
        {calendarWrites && (
          <label className="settings-row small">
            <input type="checkbox" checked={writeBlockTasks} onChange={(e) => update({ writeBlockTasks: e.target.checked })} />
            <span>Write each work block's tasks into its event description</span>
          </label>
        )}
      </div>
    </div>
  );
}

/** Desktop app only: start with the computer. */
function DesktopSettings() {
  const [app, setApp] = useState<AppSettings | null>(null);
  useEffect(() => {
    void bridge?.app.settings().then(setApp);
  }, []);
  if (!app || !bridge) return null;
  return (
    <label className="settings-row" title={app.openAtLoginBlocked?.hint}>
      <input
        type="checkbox"
        checked={app.openAtLogin}
        disabled={app.openAtLoginBlocked !== null}
        onChange={async (e) => setApp(await bridge!.app.setOpenAtLogin(e.target.checked))}
      />
      <span>{app.openAtLoginLabel}{app.openAtLoginBlocked && ` (${app.openAtLoginBlocked.note})`}</span>
    </label>
  );
}
