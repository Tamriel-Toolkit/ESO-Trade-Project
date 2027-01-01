import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { forgetShopping } from '../lib/shoppingMemory';
import { fetchCurrentUser, loginUser, registerUser, devBypassLogin, logoutUser } from '../api/api';

const AuthContext = createContext();
// Changing this value tells other open tabs to check who is signed in. It holds no secret.
const CHANGED = 'eso-session-changed';

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const latest = useRef(0);

    const refreshUser = useCallback(async () => {
        const request = ++latest.current;
        const result = await fetchCurrentUser();
        if (request !== latest.current) return;
        if (result?.success && result.user) setUser(current => current?.id === result.user.id ? { ...current, ...result.user } : result.user);
        // A dropped connection is not a sign-out.
        else if (result?.status === 401) setUser(null);
        setLoading(false);
    }, []);

    const changeUser = useCallback(next => {
        latest.current++;
        setUser(next);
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
            user, loading, refreshUser, logout,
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
