import { Eye, EyeOff } from 'lucide-react';

export function PasswordField({ id, label, name, visible, onToggle, ...input }) {
  return <div className="auth-field">
    <label htmlFor={id}>{label}</label>
    <div className="auth-password">
      <input id={id} type={visible ? 'text' : 'password'} required {...input} />
      <button type="button" onClick={onToggle} aria-label={`${visible ? 'Hide' : 'Show'} ${name}`}>
        {visible ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  </div>;
}
