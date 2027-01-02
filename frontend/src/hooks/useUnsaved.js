import { useEffect, useRef } from 'react';

const KEY = 'eso-unsaved';

/**
 * Keeps what somebody was writing when their sign-in ran out, until they are back from the sign-in page.
 * It stays in this tab and is only given back to the same person. `data` is null while there is nothing to keep.
 */
export function useUnsaved(form, userId, data, restore, ready = true) {
  const writer = useRef(null);
  useEffect(() => {
    try {
      if (!userId) {
        if (writer.current && data) sessionStorage.setItem(KEY, JSON.stringify({ form, userId: writer.current, data }));
        writer.current = null;
        return;
      }
      if (!ready) return;
      writer.current = userId;
      const kept = JSON.parse(sessionStorage.getItem(KEY));
      if (kept?.form !== form) return;
      sessionStorage.removeItem(KEY);
      if (kept.userId === userId && kept.data) restore(kept.data);
    } catch { /* Storage can be blocked. */ }
  }, [userId, ready, form]);
}
