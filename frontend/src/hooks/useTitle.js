import { useEffect } from 'react';

const SITE = 'ESO Marketplace';

/** Names the browser tab after the page. Without a name yet, it shows only the site's. */
export function useTitle(name) {
  useEffect(() => {
    document.title = name ? `${name} | ${SITE}` : SITE;
    return () => { document.title = SITE; };
  }, [name]);
}
