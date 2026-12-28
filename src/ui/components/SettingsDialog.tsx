import { useState } from "react";
import { CRAWL_MODES } from "../../core/discovery/modes.ts";
import { loadPreferences, savePreferences, type MapperPreferences } from "../preferences.ts";
import { listClientProfiles } from "../../core/net/clientProfiles.ts";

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
        <label htmlFor="pref-client">Default client profile</label>
        <select id="pref-client" value={preferences.requestProfile} onChange={(event) => { setPreferences((current) => ({ ...current, requestProfile: event.target.value as MapperPreferences["requestProfile"] })); setSaved(false); }}>
          {listClientProfiles().map((profile) => <option key={profile.id} value={profile.id}>{profile.label}</option>)}
        </select>
        <p className="field-hint">Deep scans apply Chromium viewport/touch settings when Playwright is available. The iPhone option is still Chromium, not WebKit or physical iOS.</p>
        {saved ? <p role="status" className="panel-note">Preferences saved.</p> : null}
        <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={onClose}>Close</button><button type="button" className="button button-primary" onClick={() => { savePreferences(preferences); setSaved(true); }}>Save preferences</button></div>
      </section>
    </div>
  );
}
