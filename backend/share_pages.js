// Small pages for apps that show a preview of a link, such as Discord. They don't run scripts, so the
// website itself is blank to them. deploy/Caddyfile sends them here and everyone else to the website.
const { offersSql } = require('./marketplace_filters');

const SITE = 'ESO Marketplace';
const escape = text => String(text).replace(/[&<>"']/g, mark => `&#${mark.charCodeAt(0)};`);
const shorten = (text, longest) => (text.length > longest ? `${text.slice(0, longest - 1).trimEnd()}…` : text);

/** Only ever an icon from this site. An address stored with an item is never passed on. */
function iconUrl(siteUrl, icon) {
    const name = String(icon || '').split(/[?#]/, 1)[0].split('/').pop().replace(/\.dds$/i, '.png');
    return /^[A-Za-z0-9_-]+\.png$/.test(name) ? `${siteUrl}/api/icons/${name}` : null;
}

function page({ url, title, text, image }) {
    const tags = [['og:site_name', SITE], ['og:type', 'website'], ['og:title', title], ['og:description', text], ['og:url', url], ['og:image', image]];
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escape(title)} | ${SITE}</title>
<meta name="description" content="${escape(text)}">
<link rel="canonical" href="${escape(url)}">
<meta name="twitter:card" content="summary">
${tags.filter(([, value]) => value).map(([name, value]) => `<meta property="${name}" content="${escape(value)}">`).join('\n')}
</head>
<body><h1>${escape(title)}</h1><p>${escape(text)}</p><a href="${escape(url)}">${SITE}</a></body>
</html>
`;
}

function addSharePages(app, { dbGet, dbAll, notSuspended, cleanName, findSet, siteUrl }) {
    // The same rules as the pages themselves decide what can be seen.
    const finders = {
        async builds(id) {
            if (!/^\d{1,10}$/.test(id)) return null;
            const build = await dbGet(`SELECT id, title, class, role FROM builds WHERE id = ? AND ${notSuspended('user_id')}`, [Number(id)]);
            if (!build) return null;
            const pieces = await dbAll('SELECT set_name, item_icon, is_tradeable FROM build_items WHERE build_id = ? ORDER BY slot_id', [build.id]);
            const sets = new Map();
            for (const { set_name: name } of pieces) if (name) sets.set(name, (sets.get(name) || 0) + 1);
            const gear = [...sets].sort((a, b) => b[1] - a[1]).map(([name, count]) => `${count} ${name}`).join(', ');
            return { path: `/builds/${build.id}`, title: build.title, icon: pieces.find(piece => iconUrl('', piece.item_icon))?.item_icon,
                text: [`${[build.class === 'All' ? 'Any class' : build.class, build.role].filter(Boolean).join(', ')}.`, gear && `${gear}.`,
                    pieces.length > 0 && `${pieces.filter(piece => piece.is_tradeable).length} of ${pieces.length} pieces can be bought.`].filter(Boolean).join(' ') };
        },
        async items(id) {
            if (!/^\d{1,10}$/.test(id)) return null;
            const item = await dbGet('SELECT game_item_id, name, icon_url, category, subcategory FROM items WHERE game_item_id = ?', [Number(id)]);
            if (!item) return null;
            const { price, offers } = await dbGet(`SELECT MIN(o.price) AS price, COUNT(*) AS offers FROM (${offersSql('NA', 'SELECT ?')}) o`, [item.game_item_id, item.game_item_id]);
            return { path: `/items/${item.game_item_id}`, title: cleanName(item.name), icon: item.icon_url,
                text: `${[item.subcategory || item.category, offers ? `From ${Math.round(price).toLocaleString('en-US')} gold on PC North America` : 'None for sale on PC North America right now'].filter(Boolean).join('. ')}.` };
        },
        async sets(name) {
            const set = findSet(name);
            return set && { path: `/sets/${encodeURIComponent(set.name)}`, title: set.name, icon: set.icon_url,
                text: [`${set.is_tradeable ? 'Can be bought.' : 'Can’t be bought. Comes from:'} ${set.source}.`, ...(set.bonuses || []).slice(-1)].join(' ').replace(/\|c[0-9a-f]{6}|\|r/gi, '') };
        },
    };

    app.get('/api/share/:kind/:id', async (req, res) => {
        const find = Object.hasOwn(finders, req.params.kind) && finders[req.params.kind];
        // Checked again each time, so a removed build stops showing.
        res.set({ 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' }).type('html');
        try {
            const found = find && await find(req.params.id);
            if (!found) return res.status(404).send(page({ url: `${siteUrl}/`, title: 'Page not found', text: 'This is no longer here.' }));
            res.send(page({ url: siteUrl + found.path, title: shorten(found.title, 100), text: shorten(found.text, 300), image: iconUrl(siteUrl, found.icon) }));
        } catch (err) {
            console.error('Error making a link preview:', err.message);
            res.status(500).send(page({ url: `${siteUrl}/`, title: SITE, text: 'Something went wrong.' }));
        }
    });
}

module.exports = { addSharePages };
