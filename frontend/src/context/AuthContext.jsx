import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { forgetShopping } from '../lib/shoppingMemory';
import { fetchCurrentUser, loginUser, registerUser, devBypassLogin, logoutUser } from '../api/api';

const AuthContext = createContext();
// Changing this value tells other open tabs to check who is signed in. It holds no secret.
const CHANGED = 'eso-session-changed';
// Seconds to wait before asking again after a failed check. The last one repeats.
const RETRY_AFTER = [5, 15, 30, 60];

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    // True when the server couldn't say who is signed in. That is not the same as nobody.
    const [unsure, setUnsure] = useState(false);
    const latest = useRef(0);

    const refreshUser = useCallback(async () => {
        const request = ++latest.current;
        const result = await fetchCurrentUser();
        if (request !== latest.current) return;
        if (result?.success && result.user) setUser(current => current?.id === result.user.id ? { ...current, ...result.user } : result.user);
        // A dropped connection or a busy server is not a sign-out. 404 means the account is gone.
        const answered = result?.success || result?.status === 401 || result?.status === 404;
        if (answered && !result.success) setUser(null);
        setUnsure(!answered);
        setLoading(false);
    }, []);

    const changeUser = useCallback(next => {
        latest.current++;
        setUser(next);
        setUnsure(false);
        setLoading(false);
        try { localStorage.setItem(CHANGED, String(Date.now())); } catch { /* Storage can be blocked. */ }
    }, []);

    useEffect(() => {
        // Older versions kept the session here, where any script on the page could read it.
        try { localStorage.removeItem('eso_trade_token'); } catch { /* Storage can be blocked. */ }
        refreshUser();
        const onStorage = event => { if (event.key === CHANGED) refreshUser(); };
        window.addEventListener('storage', onStorage);
        window.addEventListener('auth:unauthorized', refreshUser);
        return () => {
            window.removeEventListener('storage', onStorage);
            window.removeEventListener('auth:unauthorized', refreshUser);
        };
    }, [refreshUser]);

    useEffect(() => {
        if (!unsure) return;
        let timer, tries = 0;
        const wait = () => { timer = setTimeout(() => { refreshUser(); wait(); }, 1000 * RETRY_AFTER[Math.min(tries++, RETRY_AFTER.length - 1)]); };
        wait();
        window.addEventListener('online', refreshUser);
        return () => { clearTimeout(timer); window.removeEventListener('online', refreshUser); };
    }, [unsure, refreshUser]);

    const signIn = async (result, failure) => {
        if (!result?.success || !result.user) return { success: false, error: result?.error || failure };
        changeUser(result.user);
        return { success: true, message: result.message };
    };
    const logout = async () => {
        const result = await logoutUser();
        if (result?.success) {
            forgetShopping(user?.id);
            changeUser(null);
        }
        return { success: Boolean(result?.success) };
    };

    return (
        <AuthContext.Provider value={{
            user, loading, unsure: unsure && !user, refreshUser, logout,
            login: async (...args) => signIn(await loginUser(...args), 'Couldn’t sign in.'),
            register: async (...args) => signIn(await registerUser(...args), 'Couldn’t create the account.'),
            devBypass: async userId => signIn(await devBypassLogin(userId), 'Couldn’t sign in.'),
        }}>
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    return useContext(AuthContext);
}
