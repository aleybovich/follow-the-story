// Tests for the browser helpers in html/assets/js/utils.js.
// Run with: node --test js_test/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ctx = { Intl, console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../html/assets/js/utils.js'), 'utf8'), ctx);

/** Align a typed answer with a sentence; returns "op:word" strings. */
function align(typed, sentence, lang) {
    // Array.from: arrays made inside the vm context have another prototype
    return Array.from(ctx.alignWords(ctx.splitWords(typed), ctx.splitWords(sentence), lang),
        ({ op, typed: t, expected }) => `${op}:${op === 'extra' ? t : expected}`);
}

const ops = (list) => list.map(x => x.split(':')[0]);

test('fully right answer', () => {
    assert.deepStrictEqual(ops(align('Tom goes to the park.', 'Tom goes to the park.', 'en')),
        ['correct', 'correct', 'correct', 'correct', 'correct']);
    assert.deepStrictEqual(ops(align('nam sống ở đà nẵng', 'Nam sống ở Đà Nẵng.', 'vi')),
        ['correct', 'correct', 'correct', 'correct', 'correct']);
});

test('empty answer marks every word missing', () => {
    assert.deepStrictEqual(align('', 'Lan cười.', 'vi'), ['missing:Lan', 'missing:cười.']);
});

test('missing word at the start, middle and end', () => {
    assert.deepStrictEqual(align('goes to the park', 'Tom goes to the park', 'en'),
        ['missing:Tom', 'correct:goes', 'correct:to', 'correct:the', 'correct:park']);
    assert.deepStrictEqual(align('Tom goes to park on Saturday', 'Tom goes to the park on Saturday', 'en'),
        ['correct:Tom', 'correct:goes', 'correct:to', 'missing:the', 'correct:park', 'correct:on', 'correct:Saturday']);
    assert.deepStrictEqual(align('Nam sống ở Đà', 'Nam sống ở Đà Nẵng.', 'vi'),
        ['correct:Nam', 'correct:sống', 'correct:ở', 'correct:Đà', 'missing:Nẵng.']);
    assert.deepStrictEqual(ops(align('Họ nói và cười', 'Họ nói chuyện và cười.', 'vi')),
        ['correct', 'correct', 'missing', 'correct', 'correct']);
});

test('extra word in the middle', () => {
    assert.deepStrictEqual(align('The sun is very warm', 'The sun is warm', 'en'),
        ['correct:The', 'correct:sun', 'correct:is', 'extra:very', 'correct:warm']);
    assert.deepStrictEqual(align('Lan nói rất vui', 'Lan nói vui', 'vi'),
        ['correct:Lan', 'correct:nói', 'extra:rất', 'correct:vui']);
});

test('two wrong words in a row pair with their own words', () => {
    assert.deepStrictEqual(ops(align('Tom gose too the park', 'Tom goes to the park', 'en')),
        ['correct', 'wrong', 'wrong', 'correct', 'correct']);
    assert.deepStrictEqual(ops(align('Nam uống một cốc trà', 'Nam uống một ly cà phê', 'vi')),
        ['correct', 'correct', 'correct', 'wrong', 'wrong', 'missing']);
});

test('a misspelling is one wrong word, not a missing plus an extra', () => {
    assert.deepStrictEqual(align('Tom goes to the bark', 'Tom goes to the park', 'en'),
        ['correct:Tom', 'correct:goes', 'correct:to', 'correct:the', 'wrong:park']);
});

test('repeated word', () => {
    assert.deepStrictEqual(ops(align('Em rất rất vui', 'Em rất vui', 'vi')),
        ['correct', 'correct', 'extra', 'correct']);
    assert.deepStrictEqual(ops(align('the cat and dog', 'the cat and the dog', 'en')),
        ['correct', 'correct', 'correct', 'missing', 'correct']);
});

test('accent slip next to a missing word', () => {
    assert.deepStrictEqual(align('Ho noi va cười', 'Họ nói chuyện và cười.', 'vi'),
        ['marks:Họ', 'marks:nói', 'missing:chuyện', 'marks:và', 'correct:cười.']);
    assert.deepStrictEqual(align('Nam song Đà Nẵng', 'Nam sống ở Đà Nẵng', 'vi'),
        ['correct:Nam', 'marks:sống', 'missing:ở', 'correct:Đà', 'correct:Nẵng']);
});

test('accent-only slips still pass as marks, not wrong', () => {
    assert.deepStrictEqual(ops(align('Nam song o Da Nang', 'Nam sống ở Đà Nẵng', 'vi')),
        ['correct', 'marks', 'marks', 'marks', 'marks']);
});
