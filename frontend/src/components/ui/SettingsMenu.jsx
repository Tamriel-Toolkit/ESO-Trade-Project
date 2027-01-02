import { useEffect, useState } from 'react';
import { Settings } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import SettingsModal from '@/components/settings/SettingsModal';

export default function SettingsMenu({ syncStatus, onOpen, onOpenDevModal }) {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => { setOpen(false); }, [location.key]);

  return <>
    <button type="button" className="nav-icon-button" aria-label="Settings" title="Settings" aria-haspopup="dialog" aria-expanded={open}
      onClick={() => { setOpen(true); onOpen?.(); }}><Settings size={18} aria-hidden="true" /></button>
    {open && <SettingsModal onClose={() => setOpen(false)} syncStatus={syncStatus}
      onOpenDevModal={import.meta.env.PROD ? null : () => { setOpen(false); setTimeout(onOpenDevModal); }} />}
  </>;
}
