import React, { useState, useEffect, useRef, useId } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import Navbar from '../components/ui/navbar';
import { useTitle } from '../hooks/useTitle';
import { useAuth } from '../context/AuthContext';
import { PasswordField } from '../components/PasswordField';

export default function Login() {
  const { user, login, register, devBypass } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // Tab state: 'login' or 'register' (honors location.state?.defaultTab or location.state?.tab)
  const initialTab = location.state?.defaultTab || location.state?.tab || 'login';
  const [tab, setTab] = useState(initialTab);
  useTitle(tab === 'login' ? 'Sign in' : 'Create an account');

  useEffect(() => {
    if (location.state?.defaultTab) {
      setTab(location.state.defaultTab);
    } else if (location.state?.tab) {
      setTab(location.state.tab);
    }
  }, [location.state]);

  // Form input states
  const [usernameOrEmail, setUsernameOrEmail] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [esoHandle, setEsoHandle] = useState('');

  // Password visibility states
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // UI state
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const primaryInputRef = useRef(null);
  const formId = useId();

  // Auto-focus primary input on load and tab change
  useEffect(() => {
    if (primaryInputRef.current) {
      primaryInputRef.current.focus();
    }
  }, [tab]);

  const from = location.state?.from;
  const returnPath = typeof from?.pathname === 'string' && /^\/(?![/\\])[^\\?#]*$/.test(from.pathname)
    ? { pathname: from.pathname, search: typeof from.search === 'string' ? from.search : '', hash: typeof from.hash === 'string' ? from.hash : '' }
    : { pathname: '/marketplace' };

  // AuthContext sets the signed-in user after both login and registration.
  useEffect(() => {
    if (user) navigate(returnPath, { replace: true });
  }, [user, navigate, returnPath.pathname, returnPath.search, returnPath.hash]);

  const validateForm = () => {
    setError('');
    if (tab === 'login') {
      if (!usernameOrEmail.trim()) {
        setError('Enter your username or email.');
        return false;
      }
      if (!password) {
        setError('Enter your password.');
        return false;
      }
    } else {
      if (!username.trim() || username.trim().length < 3 || username.trim().length > 32) {
        setError('Username must be 3 to 32 characters.');
        return false;
      }
      if (!/^[a-zA-Z0-9_-]+$/.test(username.trim())) {
        setError('Username can only use letters, numbers, hyphens and underscores.');
        return false;
      }
      if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        setError('Enter a valid email address.');
        return false;
      }
      if (!/^@?[^@<>"]{1,63}$/.test(esoHandle.trim())) {
        setError('Enter your ESO account name, like @name.');
        return false;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters.');
        return false;
      }
      if (password.length > 128) {
        setError('Password can be at most 128 characters.');
        return false;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return false;
      }
    }
    return true;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validateForm()) return;

    setIsSubmitting(true);
    setError('');
    setSuccessMsg('');

    try {
      if (tab === 'login') {
        const res = await login(usernameOrEmail.trim(), password);
        if (res.success) {
          setSuccessMsg('Signed in.');
        } else {
          setError(res.error || 'That username or password is wrong.');
        }
      } else {
        const res = await register(
          username.trim(),
          email.trim(),
          password,
          `@${esoHandle.trim().replace(/^@/, '')}`
        );
        if (res.success) {
          setSuccessMsg('Account created.');
        } else {
          setError(res.error || 'Couldn’t create the account. Try again.');
        }
      }
    } catch (err) {
      setError(err.message || 'Couldn’t reach the server. Try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDevQuickLogin = async (userId) => {
    setIsSubmitting(true);
    setError('');
    try {
      const res = await devBypass(userId);
      if (res.success) {
        setSuccessMsg(res.message || 'Signed in.');
      } else {
        setError(res.error || 'Sign-in failed.');
      }
    } catch (err) {
      setError(err.message || 'Sign-in failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const showTab = value => { setTab(value); setError(''); setSuccessMsg(''); };
  const text = (label, id, value, setValue, props) => <div className="auth-field">
    <label htmlFor={`${formId}-${id}`}>{label}</label>
    <input id={`${formId}-${id}`} type="text" value={value} onChange={event => setValue(event.target.value)} disabled={isSubmitting} {...props} />
  </div>;

  return <div className="exchange-page exchange-auth">
    <Navbar />
    <main className="exchange-container auth-page">
      <h1>{tab === 'login' ? 'Sign in' : 'Create an account'}</h1>
      <div className="auth-tabs">
        <button type="button" aria-pressed={tab === 'login'} onClick={() => showTab('login')}>I have an account</button>
        <button type="button" aria-pressed={tab === 'register'} onClick={() => showTab('register')}>I’m new here</button>
      </div>
      {error && <p role="alert" className="auth-error">{error}</p>}
      {successMsg && <p role="status">{successMsg}</p>}
      <form onSubmit={handleSubmit}>
        {tab === 'login'
          ? text('Username or email', 'identity', usernameOrEmail, setUsernameOrEmail, { ref: primaryInputRef, autoComplete: 'username', required: true })
          : <>
            {text('Username', 'username', username, setUsername, { ref: primaryInputRef, autoComplete: 'username', required: true })}
            {text('Email', 'email', email, setEmail, { type: 'email', autoComplete: 'email', required: true })}
            {text('ESO account name', 'handle', esoHandle, setEsoHandle, { placeholder: '@name', required: true, 'aria-describedby': `${formId}-handle-help` })}
            <p id={`${formId}-handle-help`} className="auth-help">The @name you use in the game, not a character. Other players see it on your requests.</p>
          </>}
        <PasswordField id={`${formId}-password`} label="Password" name="password" visible={showPassword} onToggle={() => setShowPassword(!showPassword)}
          value={password} onChange={event => setPassword(event.target.value)} disabled={isSubmitting}
          autoComplete={tab === 'login' ? 'current-password' : 'new-password'} />
        {tab === 'register' && <PasswordField id={`${formId}-confirm-password`} label="Repeat password" name="repeated password" visible={showConfirmPassword}
          onToggle={() => setShowConfirmPassword(!showConfirmPassword)} value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)}
          disabled={isSubmitting} autoComplete="new-password" />}
        <button type="submit" className="exchange-primary" disabled={isSubmitting}>
          {isSubmitting ? 'Please wait…' : tab === 'login' ? 'Sign in' : 'Create account'}
        </button>
        {tab === 'login' && <Link to="/forgot-password" className="auth-link">Forgot your password?</Link>}
      </form>
      {import.meta.env.DEV && <div className="auth-dev">
        <span>Development only:</span>
        <button type="button" onClick={() => handleDevQuickLogin(1)} disabled={isSubmitting}>Sign in as admin</button>
        <button type="button" onClick={() => handleDevQuickLogin(2)} disabled={isSubmitting}>Sign in as user</button>
      </div>}
    </main>
  </div>;
}
