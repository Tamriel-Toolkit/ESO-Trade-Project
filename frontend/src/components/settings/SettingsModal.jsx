import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useTheme } from '@/components/theme-provider';
import { useAuth } from '@/context/AuthContext';
import { useSettings } from '@/context/SettingsContext';
import UploadKeys from './UploadKeys';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { dealLabel } from '@/lib/marketplaceFilters';

function Choice({ label, value, options, onChange }) {
  return <label className="settings-row"><span>{label}</span>
    <select value={value} onChange={event => onChange(event.target.value)}>
      {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
    </select>
  </label>;
}

export default function SettingsModal({ onClose, syncStatus, onOpenDevModal }) {
  const theme = useTheme();
  const settings = useSettings();
  const user = useAuth()?.user;
  const dialogRef = useDialogFocus(true, onClose);
  const status = syncStatus?.status;

  return createPortal(
    <div className="market-overlay" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="market-dialog" ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="settings-title" tabIndex={-1}>
        <div className="market-dialog-heading"><h2 id="settings-title">Settings</h2>
          <button type="button" className="market-icon-button" aria-label="Close settings" onClick={onClose}><X size={20} /></button></div>
        <Choice label="Server" value={theme.serverLocation} onChange={theme.setServerLocation}
          options={[['NA', 'North America'], ['EU', 'Europe']]} />
        <Choice label="Platform" value={theme.platform} onChange={theme.setPlatform}
          options={[['PC', 'PC/Mac'], ['Xbox', 'Xbox'], ['PlayStation', 'PlayStation']]} />
        <Choice label="Row height" value={settings.layoutMode} onChange={settings.setLayoutMode}
          options={[['grid', 'Normal'], ['compact', 'Compact']]} />
        <Choice label="Moving background" value={settings.backgroundMotion} onChange={settings.setBackgroundMotion}
          options={[['on', 'On'], ['off', 'Off']]} />
        <Choice label="Results per page" value={settings.itemsPerPage} onChange={settings.setItemsPerPage}
          options={[['20', '20'], ['50', '50'], ['100', '100']]} />
        <Choice label="Refresh results" value={settings.autoRefreshInterval} onChange={settings.setAutoRefreshInterval}
          options={[['off', 'Never'], ['15', 'Every 15 seconds'], ['30', 'Every 30 seconds'], ['60', 'Every minute']]} />
        <Choice label="Count as a deal" value={settings.defaultMinDealScore} onChange={settings.setDefaultMinDealScore}
          options={['1.0', '1.2', '1.25', '1.5'].map(value => [value, dealLabel(value, '')])} />
        <p className="settings-status">{status === 'online' ? `Newest listing: ${syncStatus.latestScan || 'none yet'}`
          : status === 'checking' ? 'Checking the server…' : 'Can’t reach the server.'}</p>
        {user && <UploadKeys key={user.id} />}
        {onOpenDevModal && <button type="button" className="market-link" onClick={onOpenDevModal}>Developer accounts</button>}
      </section>
    </div>, document.body);
}
