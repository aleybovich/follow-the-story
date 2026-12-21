// Shared, language-agnostic text utilities.
// Nothing here assumes English: every function takes the story language
// (a BCP 47 code such as "en" or "vi") where the rules depend on it.

/** Base language of a locale: "vi-VN" -> "vi". */
function baseLang(locale) {
    return (locale || '').split(/[-_]/)[0].toLowerCase();
}

/**
 * Split text into sentences. Uses the browser's sentence segmenter for the
 * story language, which handles quotes and non-Latin punctuation; falls back
 * to a punctuation regex that keeps closing quotes with their sentence.
 * @param {string} text
 * @param {string} lang - story language code
 * @returns {string[]}
 */
function parseChunks(text, lang) {
    const clean = (text || '').normalize('NFC');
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
 * Fill a <select> with voices, those for the story language first, and select
 * the user's saved voice for that language, or the first matching one.
 */
function fillVoiceSelect(select, voices, storyLang, savedName) {
    select.innerHTML = '';
    const matching = voices.filter(v => voiceMatchesLang(v, storyLang));
    const others = voices.filter(v => !voiceMatchesLang(v, storyLang));

    const addGroup = (key, list) => {
        if (list.length === 0) return;
        const group = document.createElement('optgroup');
        group.label = t(key);
        list.forEach(v => {
            const option = document.createElement('option');
            option.value = v.name;
            option.textContent = `${v.name} (${v.lang})`;
            group.appendChild(option);
        });
        select.appendChild(group);
    };
    addGroup('voices_story_lang', matching);
    addGroup('voices_other', others);

    if (savedName && voices.some(v => v.name === savedName)) {
        select.value = savedName;
    } else if (matching.length > 0) {
        select.value = matching[0].name;
    }
}

/** Build an utterance in the story language with the chosen voice and rate. */
function makeUtterance(text, lang, voices, voiceName, rate) {
    const utter = new SpeechSynthesisUtterance(text);
    if (lang) utter.lang = lang;
    const voice = voices.find(v => v.name === voiceName);
    if (voice) utter.voice = voice;
    utter.rate = rate;
    return utter;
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
