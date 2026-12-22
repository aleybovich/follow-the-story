// Shared, language-agnostic text utilities.
// Nothing here assumes English: every function takes the story language
// (a BCP 47 code such as "en" or "vi") where the rules depend on it.

/** Base language of a locale: "vi-VN" -> "vi". */
function baseLang(locale) {
    return (locale || '').split(/[-_]/)[0].toLowerCase();
}

/**
 * Story text layout (plain text, no HTML):
 *   - a blank line ("\n\n") starts a new paragraph
 *   - a single "\n" starts a new line in the same paragraph
 *   - a line starting with "\t" is indented (used for dialogue)
 * Returns paragraphs of lines, each line holding its sentences. Sentences
 * never cross a line break, and `index` numbers them across the whole story
 * in reading order, matching parseChunks().
 * @returns {{indent: boolean, sentences: {text: string, index: number}[]}[][]}
 */
function parseStoryLayout(text, lang) {
    let index = 0;
    return (text || '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/)
        .map(para => para.split('\n')
            .filter(line => line.trim().length > 0)
            .map(line => ({
                indent: /^\t/.test(line),
                sentences: splitSentences(line, lang).map(s => ({ text: s, index: index++ }))
            })))
        .filter(para => para.length > 0);
}

/**
 * Split story text into sentences for reading aloud and practice, line by
 * line, with layout whitespace removed.
 * @param {string} text
 * @param {string} lang - story language code
 * @returns {string[]}
 */
function parseChunks(text, lang) {
    return parseStoryLayout(text, lang).flat().flatMap(line => line.sentences.map(s => s.text));
}

/**
 * Split one line of text into sentences. Uses the browser's sentence segmenter
 * for the story language, which handles quotes and non-Latin punctuation;
 * falls back to a punctuation regex that keeps closing quotes with their
 * sentence.
 */
function splitSentences(text, lang) {
    const clean = (text || '').normalize('NFC').replace(/\s+/g, ' ').trim();
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
        try {
            const segmenter = new Intl.Segmenter(lang || undefined, { granularity: 'sentence' });
            return Array.from(segmenter.segment(clean), s => s.segment.trim()).filter(s => s.length > 0);
        } catch (e) {
            // Unknown locale or unsupported: use the fallback below
        }
    }
    const regex = /[^.?!。！？…]+(?:[.?!。！？…]+["'”’»」)\]]*)?/gu;
    const matches = clean.match(regex);
    return matches ? matches.map(c => c.trim()).filter(c => c.length > 0) : [];
}

/** Split a sentence into words on whitespace. */
function splitWords(text) {
    return (text || '').trim().split(/\s+/u).filter(w => w.length > 0);
}

/**
 * Normalize a word for comparison: lowercase in the story language and drop
 * punctuation, but keep letters and marks of any script (e.g. Vietnamese tones).
 */
function normalizeWord(word, lang) {
    const nfc = (word || '').normalize('NFC');
    let lower;
    try {
        lower = nfc.toLocaleLowerCase(lang || undefined);
    } catch (e) {
        lower = nfc.toLowerCase();
    }
    return lower.replace(/[^\p{L}\p{M}\p{N}]/gu, '');
}

// Letters that are a base letter plus a mark but have no Unicode decomposition
const MARKED_LETTERS = { 'đ': 'd', 'ł': 'l', 'ø': 'o', 'ħ': 'h', 'ı': 'i' };

/** A normalized word with all accents, tones and other marks removed. */
function stripMarks(normalized) {
    return normalized.normalize('NFD').replace(/\p{M}/gu, '')
        .replace(/[đłøħı]/g, c => MARKED_LETTERS[c]).normalize('NFC');
}

/**
 * Compare a typed word with the expected one, in any language.
 * @returns {'correct'|'marks'|'wrong'} 'marks' means only accents or tones
 *   differ: accepted, but worth a warning.
 */
function compareWords(typed, expected, lang) {
    const a = normalizeWord(typed, lang);
    const b = normalizeWord(expected, lang);
    if (a === b) return 'correct';
    if (a.length > 0 && stripMarks(a) === stripMarks(b)) return 'marks';
    return 'wrong';
}

/** Letter-level edit distance between two strings. */
function letterDistance(a, b) {
    const x = Array.from(a), y = Array.from(b);
    let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
    for (let i = 1; i <= x.length; i++) {
        const row = [i];
        for (let j = 1; j <= y.length; j++) {
            row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
        }
        prev = row;
    }
    return prev[y.length];
}

/**
 * Line up the typed words with the right words, so a skipped or added word
 * marks only that word. Word-level edit distance: an exact match costs 0, an
 * accent-only slip 1, a missing or extra word 2, and a wrong word 2 to 3
 * (cheaper the closer it looks), so a misspelling pairs with its own word
 * rather than counting as one missing and one extra.
 * @returns {{op: 'correct'|'marks'|'wrong'|'missing'|'extra', typed: string, expected: string}[]}
 */
function alignWords(typedWords, correctWords, lang) {
    const T = typedWords, C = correctWords;
    const n = T.length, m = C.length;
    const GAP = 2;
    const pair = (t, c) => {
        const result = compareWords(t, c, lang);
        if (result === 'correct') return { op: result, cost: 0 };
        if (result === 'marks') return { op: result, cost: 1 };
        const a = stripMarks(normalizeWord(t, lang)), b = stripMarks(normalizeWord(c, lang));
        const len = Math.max(Array.from(a).length, Array.from(b).length, 1);
        return { op: 'wrong', cost: 2 + letterDistance(a, b) / len };
    };

    // cost[i][j]: best cost of lining up typed words from i and right words from j
    const cost = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    const pairs = Array.from({ length: n + 1 }, () => new Array(m + 1));
    for (let i = n; i >= 0; i--) cost[i][m] = (n - i) * GAP;
    for (let j = m; j >= 0; j--) cost[n][j] = (m - j) * GAP;
    for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
            const p = pair(T[i], C[j]);
            pairs[i][j] = p;
            cost[i][j] = Math.min(cost[i + 1][j + 1] + p.cost, cost[i][j + 1] + GAP, cost[i + 1][j] + GAP);
        }
    }

    // Walk forward. On a tie pair words first, so a repeated or missing word
    // is marked at its later place; then prefer a missing word over an extra.
    const ops = [];
    const eq = (a, b) => Math.abs(a - b) < 1e-9;
    let i = 0, j = 0;
    while (i < n || j < m) {
        if (i < n && j < m && eq(cost[i][j], cost[i + 1][j + 1] + pairs[i][j].cost)) {
            ops.push({ op: pairs[i][j].op, typed: T[i], expected: C[j] });
            i++; j++;
        } else if (j < m && eq(cost[i][j], cost[i][j + 1] + GAP)) {
            ops.push({ op: 'missing', typed: '', expected: C[j] });
            j++;
        } else {
            ops.push({ op: 'extra', typed: T[i], expected: '' });
            i++;
        }
    }
    return ops;
}

function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Vocabulary entries of a story that have a meaning in the learner's language.
 * @returns {{forms: string[], translation: string}[]}
 */
function vocabularyFor(story, learnerLang) {
    if (!story || !Array.isArray(story.vocabulary)) return [];
    const full = learnerLang || '';
    const short = baseLang(full);
    return story.vocabulary
        .map(v => {
            const tr = v.translations || {};
            const translation = tr[full] || tr[short];
            const forms = (v.forms && v.forms.length ? v.forms : [v.word]).filter(Boolean);
            return translation ? { forms, translation } : null;
        })
        .filter(Boolean);
}

/**
 * Split a sentence into plain and vocabulary segments, matching whole words in
 * any script (JavaScript's \b only understands ASCII). Longer forms win, and
 * matches never overlap.
 * @returns {{text: string, translation?: string}[]}
 */
function segmentVocabulary(sentence, entries) {
    const text = sentence.normalize('NFC');
    const forms = [];
    entries.forEach(e => e.forms.forEach(f => forms.push({ form: f.normalize('NFC'), translation: e.translation })));
    forms.sort((a, b) => b.form.length - a.form.length);

    const taken = [];
    forms.forEach(({ form, translation }) => {
        const re = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${escapeRegExp(form)}(?![\\p{L}\\p{M}\\p{N}])`, 'giu');
        let m;
        while ((m = re.exec(text)) !== null) {
            const start = m.index, end = start + m[0].length;
            if (!taken.some(x => start < x.end && end > x.start)) {
                taken.push({ start, end, translation });
            }
        }
    });
    taken.sort((a, b) => a.start - b.start);

    const segments = [];
    let pos = 0;
    taken.forEach(x => {
        if (x.start > pos) segments.push({ text: text.slice(pos, x.start) });
        segments.push({ text: text.slice(x.start, x.end), translation: x.translation });
        pos = x.end;
    });
    if (pos < text.length) segments.push({ text: text.slice(pos) });
    return segments;
}

/** True if a speech voice speaks the given language. */
function voiceMatchesLang(voice, lang) {
    return baseLang(voice.lang) === baseLang(lang);
}

/**
 * Load speech voices. Some browsers return an empty list at first and fill it
 * later, sometimes without a voiceschanged event, so listen for the event and
 * poll for a few seconds. Calls onUpdate each time the list changes.
 */
function watchVoices(onUpdate) {
    let count = -1;
    const check = () => {
        const voices = speechSynthesis.getVoices();
        if (voices.length !== count) {
            count = voices.length;
            onUpdate(voices);
        }
    };
    speechSynthesis.addEventListener('voiceschanged', check);
    check();
    let tries = 0;
    const timer = setInterval(() => {
        check();
        if (++tries >= 20 || count > 0) clearInterval(timer);
    }, 250);
}

/** Voices that speak the story language (matched by voice.lang, e.g. "vi-VN"). */
function voicesFor(voices, lang) {
    return voices.filter(v => voiceMatchesLang(v, lang));
}

/**
 * Fill a <select> with the voices for the story language only, selecting the
 * user's saved voice for it or the first one. A voice for another language
 * spells the text out letter by letter, so those are never offered.
 * @returns {boolean} false when the device has no voice for the language
 */
function fillVoiceSelect(select, voices, storyLang, savedName) {
    select.innerHTML = '';
    const matching = voicesFor(voices, storyLang);
    if (matching.length === 0) {
        const option = document.createElement('option');
        option.value = '';
        option.textContent = voices.length ? t('no_voice_option') : '…';
        select.appendChild(option);
        select.disabled = true;
        return voices.length === 0; // list not loaded yet: don't warn
    }
    select.disabled = false;
    matching.forEach(v => {
        const option = document.createElement('option');
        option.value = v.name;
        option.textContent = `${v.name} (${v.lang})`;
        select.appendChild(option);
    });
    select.value = matching.some(v => v.name === savedName) ? savedName : matching[0].name;
    return true;
}

/** Show or hide the "no voice for this language" notice. */
function showVoiceNotice(el, show) {
    if (!el) return;
    el.hidden = !show;
}

/**
 * Build an utterance in the story language. Only a voice that speaks that
 * language is used; without one the browser picks a voice for utter.lang.
 */
function makeUtterance(text, lang, voices, voiceName, rate) {
    const utter = new SpeechSynthesisUtterance(text);
    // Look the voice up in the browser's current list: Chrome can replace the
    // voice objects after loading, and an old object may be ignored.
    const current = speechSynthesis.getVoices();
    const matching = voicesFor(current.length ? current : voices, lang);
    const voice = matching.find(v => v.name === voiceName) || matching[0];
    if (voice) {
        utter.voice = voice;
        utter.lang = voice.lang;
    } else if (lang) {
        utter.lang = lang;
    }
    utter.rate = rate;
    return utter;
}

/** False only when the voice list has loaded and has nothing for the language. */
function canSpeak(voices, lang) {
    return voices.length === 0 || voicesFor(voices, lang).length > 0;
}

/** Mark an element as holding text in the given language (fonts, screen readers, keyboards). */
function setTextLang(el, lang, dir) {
    if (!el) return;
    el.lang = lang || '';
    el.dir = dir || 'auto';
}

function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Chrome on macOS can drop an utterance's voice when speak() follows
// cancel() immediately, so speech goes through these two helpers, which leave
// a short gap after a cancel.
let lastSpeechCancel = 0;

function cancelSpeech() {
    lastSpeechCancel = Date.now();
    speechSynthesis.cancel();
}

/** Speak, waiting briefly if speech was just cancelled. isCurrent() can veto a late start. */
function speakSoon(utter, isCurrent = () => true) {
    const wait = 150 - (Date.now() - lastSpeechCancel);
    if (wait <= 0) {
        speechSynthesis.speak(utter);
        return;
    }
    setTimeout(() => {
        if (isCurrent()) speechSynthesis.speak(utter);
    }, wait);
}

/**
 * A story's chapters; a story with plain text is one chapter.
 * @returns {{title: string, titleTranslations?: object, text: string, vocabulary?: object[]}[]}
 */
function storyChapters(story) {
    if (story && Array.isArray(story.chapters) && story.chapters.length) return story.chapters;
    return [{ title: story ? story.title : '', titleTranslations: story && story.titleTranslations, text: (story && story.text) || '' }];
}

/** What the player shows for one chapter: its text and vocabulary (the story's plus the chapter's). */
function chapterView(story, index) {
    const chapter = storyChapters(story)[index] || storyChapters(story)[0];
    return {
        lang: story.lang,
        text: chapter.text,
        vocabulary: [...(story.vocabulary || []), ...(chapter.vocabulary || [])]
    };
}
