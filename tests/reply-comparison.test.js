import assert from 'node:assert/strict';
import test from 'node:test';
import { compareReplies } from '../reply-comparison.js';

const partsOf = (parts, kind) => parts.filter(([operation]) => operation === kind).map(([, text]) => text);
const textOf = parts => parts.map(([, text]) => text).join('');

test('marks a relocated paragraph on both sides without losing line breaks', () => {
    const before = '灯灭了。\n\n她穿过走廊。门外等着一个人。\n\n晨光照进房间。';
    const after = '她穿过走廊。门外等着一个人。\n\n晨光照进房间。\n\n灯灭了。';
    const stable = '她穿过走廊。门外等着一个人。\n\n晨光照进房间。';
    const differ = {
        diff_main: a => a === before
            ? [[-1, '灯灭了。\n\n'], [0, stable], [1, '\n\n灯灭了。']]
            : [[-1, '\n'], [0, stable], [1, '\n\n']],
        diff_cleanupSemantic() {},
    };
    const result = compareReplies(before, after, differ);
    assert.equal(result.hasMoves, true);
    assert.equal(textOf(result.original), before);
    assert.equal(textOf(result.revised), after);
    assert.deepEqual(partsOf(result.original, 'move').map(text => text.trim()), ['灯灭了。']);
    assert.deepEqual(partsOf(result.revised, 'move').map(text => text.trim()), ['灯灭了。']);
    assert.deepEqual(partsOf(result.original, 'delete'), []);
    assert.deepEqual(partsOf(result.revised, 'insert'), []);
});

test('recognizes a sentence moved past an edited passage and preserves word-level changes', () => {
    const moved = '他放下茶杯。';
    const before = moved + '她望向窗外。远处响起火车汽笛。';
    const after = '她望向窗外。远处响起轮船汽笛。' + moved;
    const edits = [[0, '她望向窗外。远处响起'], [-1, '火车'], [1, '轮船'], [0, '汽笛。']];
    const differ = {
        diff_main: a => a === before ? [[-1, moved], ...edits, [1, moved]] : edits,
        diff_cleanupSemantic() {},
    };
    const result = compareReplies(before, after, differ);
    assert.deepEqual(partsOf(result.original, 'move'), [moved]);
    assert.deepEqual(partsOf(result.revised, 'move'), [moved]);
    assert.deepEqual(partsOf(result.original, 'delete'), ['火车']);
    assert.deepEqual(partsOf(result.revised, 'insert'), ['轮船']);
    assert.equal(textOf(result.original), before);
    assert.equal(textOf(result.revised), after);
});

test('does not mark stable sentences as moves when text is inserted or copied', () => {
    const before = '他放下茶杯。她望向窗外。';
    const after = '天刚亮。' + before + '他放下茶杯。';
    const differ = {
        diff_main: () => [[1, '天刚亮。'], [0, before], [1, '他放下茶杯。']],
        diff_cleanupSemantic() {},
    };
    const result = compareReplies(before, after, differ);
    assert.equal(result.hasMoves, false);
    assert.deepEqual(partsOf(result.revised, 'insert'), ['天刚亮。', '他放下茶杯。']);
});
