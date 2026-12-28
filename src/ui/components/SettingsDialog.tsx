import { useState } from "react";
import { CRAWL_MODES } from "../../core/discovery/modes.ts";
import { loadPreferences, savePreferences, type MapperPreferences } from "../preferences.ts";

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const [preferences, setPreferences] = useState<MapperPreferences>(() => loadPreferences());
  const [saved, setSaved] = useState(false);
  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="dialog settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <h2 id="settings-title">Mapper preferences</h2>
        <p className="panel-note">These defaults are stored in this desktop profile. Authorization headers and cookies are never saved here.</p>
        <label htmlFor="pref-mode">Default discovery mode</label>
        <select id="pref-mode" value={preferences.defaultMode} onChange={(event) => { setPreferences((current) => ({ ...current, defaultMode: event.target.value as MapperPreferences["defaultMode"] })); setSaved(false); }}>
          {CRAWL_MODES.map((mode) => <option key={mode.id} value={mode.id}>{mode.label}</option>)}
        </select>
        <label htmlFor="pref-client">Default HTTP User-Agent profile</label>
        <select id="pref-client" value={preferences.requestProfile} onChange={(event) => { setPreferences((current) => ({ ...current, requestProfile: event.target.value as MapperPreferences["requestProfile"] })); setSaved(false); }}>
          <option value="mapper">Mapper</option><option value="chrome">Chrome desktop</option><option value="firefox">Firefox desktop</option><option value="safari">Safari iPhone</option>
        </select>
        <p className="field-hint">The profile changes only the HTTP User-Agent on Electron scans. It does not emulate the complete browser or device.</p>
        {saved ? <p role="status" className="panel-note">Preferences saved.</p> : null}
        <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={onClose}>Close</button><button type="button" className="button button-primary" onClick={() => { savePreferences(preferences); setSaved(true); }}>Save preferences</button></div>
      </section>
    </div>
  );
}
