// Finds the names closest to a misspelled search.

/** Letters to change, add, drop or swap to get from one word to the other. Gives up past `limit`. */
function distance(a, b, limit) {
    if (Math.abs(a.length - b.length) > limit) return Infinity;
    let before = [], last = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i++) {
        const row = [i];
        for (let j = 1; j <= b.length; j++) {
            row[j] = Math.min(row[j - 1] + 1, last[j] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
        }
        if (Math.min(...row) > limit) return Infinity;
        before = last; last = row;
    }
    return last[b.length] <= limit ? last[b.length] : Infinity;
}

/** Short words have to be right: one letter off is often another word. */
const allowed = word => (word.length < 4 ? 0 : word.length < 7 ? 1 : 2);

/**
 * `words` as they are spelled in the closest of `names`, or null when none is close.
 * Every word has to be close to a word of the same name. `names` are lists of lower-case words.
 */
function closestWords(words, names) {
    const known = words.map(() => new Map());
    let best = null;
    for (const name of names) {
        let total = 0;
        const spelled = [];
        for (const [index, word] of words.entries()) {
            let least = Infinity, match;
            for (const other of name) {
                if (!known[index].has(other)) known[index].set(other, other.includes(word) ? 0 : distance(word, other, allowed(word)));
                const off = known[index].get(other);
                if (off < least) { least = off; match = off ? other : word; }
            }
            total += least;
            if (total === Infinity) break;
            spelled.push(match);
        }
        if (total < Infinity && (!best || total < best.total || (total === best.total && name.length < best.length))) best = { total, length: name.length, spelled };
    }
    return best && best.spelled;
}

module.exports = { closestWords, distance };
