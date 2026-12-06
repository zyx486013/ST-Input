const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', { granularity: 'sentence' }) : null;

function uniqueSentences(text) {
    const matches = new Map();
    const segments = segmenter?.segment(text) ?? Array.from(
        text.matchAll(/[^\r\n]+(?:\r\n|\r|\n)?/g), match => ({ segment: match[0], index: match.index }),
    );
    for (const { segment, index } of segments) {
        const key = segment.trim();
        if (!key) continue;
        matches.set(key, matches.has(key) ? null : { start: index, end: index + segment.length });
    }
    return matches;
}

function alignedText(differences) {
    let before = 0;
    let after = 0;
    const anchors = [];
    for (const [op, text] of differences) {
        // Ignore stray matching punctuation, spaces, and isolated characters.
        if (op === 0 && /[\p{L}\p{N}][\s\S]*[\p{L}\p{N}][\s\S]*[\p{L}\p{N}]/u.test(text)) {
            const middle = Math.floor(text.length / 2);
            anchors.push({ before: before + middle, after: after + middle });
        }
        if (op <= 0) before += text.length;
        if (op >= 0) after += text.length;
    }
    return anchors;
}

function crossesAnchor(anchors, from, to, oldSide, newSide) {
    let low = 0;
    let high = anchors.length;
    while (low < high) {
        const middle = (low + high) >>> 1;
        if (anchors[middle][oldSide] < from.end) low = middle + 1;
        else high = middle;
    }
    return low < anchors.length && anchors[low][newSide] < to.start;
}

function movedSentences(before, after, differences) {
    const original = uniqueSentences(before);
    const anchors = alignedText(differences);
    const moved = [];
    const pairs = [];
    for (const [key, revised] of uniqueSentences(after)) {
        const previous = original.get(key);
        if (!previous || !revised) continue;
        const pair = { previous, revised };
        // This also catches a move across a sentence that changed a few words.
        if (crossesAnchor(anchors, previous, revised, 'before', 'after')
            || crossesAnchor(anchors, revised, previous, 'after', 'before')) moved.push(pair);
        else pairs.push(pair);
    }

    // Keep the longest sequence of exact matches whose relative order stayed intact.
    // A sentence shifted by an insertion or deletion alone stays in that sequence.
    const tails = [];
    const previousPair = [];
    for (const [index, pair] of pairs.entries()) {
        let low = 0;
        let high = tails.length;
        while (low < high) {
            const middle = (low + high) >>> 1;
            if (pairs[tails[middle]].previous.start < pair.previous.start) low = middle + 1;
            else high = middle;
        }
        previousPair[index] = tails[low - 1];
        tails[low] = index;
    }

    const unchanged = new Set();
    for (let index = tails.at(-1); index !== undefined; index = previousPair[index]) unchanged.add(index);
    return moved.concat(pairs.filter((_, index) => !unchanged.has(index)));
}

function extractMoves(text, ranges) {
    let remaining = '';
    let cursor = 0;
    const moves = [];
    for (const { start, end } of ranges) {
        remaining += text.slice(cursor, start);
        const part = text.slice(start, end);
        const previous = moves.at(-1);
        if (previous?.offset === remaining.length) previous.text += part;
        else moves.push({ offset: remaining.length, text: part });
        cursor = end;
    }
    return { remaining: remaining + text.slice(cursor), moves };
}

function restoreMoves(differences, moves) {
    let cursor = 0;
    let next = 0;
    const result = [];
    for (const [kind, text] of differences) {
        const end = cursor + text.length;
        let last = cursor;
        while (next < moves.length && moves[next].offset <= end) {
            const { offset, text: moved } = moves[next++];
            if (offset > last) result.push([kind, text.slice(last - cursor, offset - cursor)]);
            result.push(['move', moved]);
            last = offset;
        }
        if (last < end) result.push([kind, text.slice(last - cursor)]);
        cursor = end;
    }
    for (const move of moves.slice(next)) result.push(['move', move.text]);
    return result;
}

export function compareReplies(before, after, differ) {
    if (before === after) return { original: [['same', before]], revised: [['same', after]], hasMoves: false };
    const initialDiff = differ?.diff_main(before, after) ?? [];
    differ?.diff_cleanupSemantic(initialDiff);
    const moves = movedSentences(before, after, initialDiff);
    const original = extractMoves(before, moves.map(pair => pair.previous).sort((a, b) => a.start - b.start));
    const revised = extractMoves(after, moves.map(pair => pair.revised).sort((a, b) => a.start - b.start));

    let baseline = [['same', original.remaining]];
    let updated = [['same', revised.remaining]];
    if (differ && original.remaining !== revised.remaining) {
        const differences = moves.length ? differ.diff_main(original.remaining, revised.remaining) : initialDiff;
        if (moves.length) differ.diff_cleanupSemantic(differences);
        if (differences.some(([, part]) => /[\uD800-\uDFFF]/u.test(part))) {
            baseline = [['delete', original.remaining]];
            updated = [['insert', revised.remaining]];
        } else {
            baseline = [];
            updated = [];
            for (const [op, part] of differences) {
                // Removing moved sentences can leave a different number of boundary line breaks.
                const separator = moves.length > 0 && /^[\r\n]+$/u.test(part);
                if (op <= 0) baseline.push([op < 0 && !separator ? 'delete' : 'same', part]);
                if (op >= 0) updated.push([op > 0 && !separator ? 'insert' : 'same', part]);
            }
        }
    }
    return {
        original: restoreMoves(baseline, original.moves),
        revised: restoreMoves(updated, revised.moves),
        hasMoves: moves.length > 0,
    };
}
