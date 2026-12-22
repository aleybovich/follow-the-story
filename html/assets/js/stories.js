// Shared UI for the Read and Practice screens: sheets, the Stories panel
// behind the books button, the chapter bar at the bottom, the chapter list,
// the settings sheet and the sentence progress segments.

const LEVEL_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

function svgIcon(id, cls = '') {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', `ic ${cls}`.trim());
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(ns, 'use');
    use.setAttribute('href', `#${id}`);
    svg.appendChild(use);
    return svg;
}

function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
}

/** A story's or chapter's title meaning in the learner's language, if any. */
function titleMeaning(item, storyLang) {
    const learner = baseLang(window.APP_LANG);
    if (!item || !item.titleTranslations || storyLang === learner) return '';
    return item.titleTranslations[learner] || '';
}

/** Fill "{n}" style placeholders in an interface string. */
function fmt(key, values) {
    return t(key).replace(/\{(\w+)\}/g, (_, k) => (values[k] !== undefined ? values[k] : ''));
}

// ---------- Sheets and panels ----------

const Sheets = {
    scrim: null,
    open(node) {
        this.closeAll();
        this.scrim = this.scrim || document.getElementById('scrim');
        if (node.classList.contains('sheet')) this.scrim.hidden = false;
        node.hidden = false;
        document.body.classList.add('sheet-open');
    },
    closeAll() {
        document.querySelectorAll('.sheet, .panel').forEach(n => { n.hidden = true; });
        if (this.scrim) this.scrim.hidden = true;
        document.body.classList.remove('sheet-open');
    },
    init() {
        this.scrim = document.getElementById('scrim');
        if (this.scrim) this.scrim.addEventListener('click', () => this.closeAll());
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') this.closeAll();
        });
    }
};

// ---------- Stories panel ----------

class StoriesPanel {
    /** @param {(id: string, chapter: number) => void} onPick */
    constructor(onPick) {
        this.onPick = onPick;
        this.node = document.getElementById('storiesPanel');
        this.langSelect = document.getElementById('storyLangSelect');
        this.chips = document.getElementById('levelChips');
        this.list = document.getElementById('storyList');
        this.languages = [];
        this.stories = [];
        this.lang = '';
        this.level = AppConfig.getStoryLevel();
        this.currentId = '';
        this.currentChapter = 0;
        this.expanded = '';

        document.getElementById('storiesBtn').addEventListener('click', () => this.open());
        document.getElementById('storiesClose').addEventListener('click', () => Sheets.closeAll());
        document.addEventListener('appLanguageChanged', () => { if (!this.node.hidden) this.render(); });
        this.langSelect.addEventListener('change', (e) => this.switchLang(e.target.value));
    }

    /** Fill the "language you're learning" list in Settings. */
    fillLangSelect() {
        this.langSelect.innerHTML = '';
        this.languages.forEach(l => {
            const o = document.createElement('option');
            o.value = l.code;
            o.textContent = `${l.flag ? l.flag + ' ' : ''}${l.nativeName}`;
            this.langSelect.appendChild(o);
        });
        this.langSelect.value = this.lang;
    }

    /** Settings changed the story language: open that language's last story. */
    switchLang(code) {
        if (!code || code === this.lang) return;
        this.lang = code;
        AppConfig.setStoryLang(code);
        const lastId = AppConfig.getLastStory(code);
        const story = this.stories.find(s => s.id === lastId && s.lang === code)
            || this.stories.find(s => s.lang === code);
        if (!story) return;
        const chapters = storyChapters(story).length;
        this.onPick(story.id, Math.min(AppConfig.getChapter(story.id), chapters - 1));
    }

    /** Load stories and languages; returns the story and chapter to start with. */
    async load() {
        const [languages, stories] = await Promise.all([AppConfig.getLanguages(), AppConfig.getStories()]);
        const used = new Set(stories.map(s => s.lang));
        this.languages = languages.filter(l => used.has(l.code));
        this.stories = stories;

        const saved = stories.find(s => s.id === AppConfig.getCurrentStory());
        let story = saved;
        if (!story) {
            const lang = this.languages.some(l => l.code === AppConfig.getStoryLang())
                ? AppConfig.getStoryLang()
                : (this.languages[0] && this.languages[0].code);
            story = stories.find(s => s.lang === lang) || stories[0];
        }
        if (!story) return null;
        this.lang = story.lang;
        this.fillLangSelect();
        const chapters = storyChapters(story).length;
        const chapter = Math.min(AppConfig.getChapter(story.id), chapters - 1);
        return { id: story.id, chapter };
    }

    /** Tell the panel which story and chapter are open. */
    setCurrent(id, chapter) {
        this.currentId = id;
        this.currentChapter = chapter;
        const story = this.stories.find(s => s.id === id);
        if (story) {
            this.lang = story.lang;
            AppConfig.setStoryLang(story.lang);
            AppConfig.setLastStory(story.lang, id);
            if (this.langSelect.value !== story.lang) this.langSelect.value = story.lang;
        }
    }

    dirOf(code) {
        const l = this.languages.find(x => x.code === code);
        return l ? l.dir : 'auto';
    }

    open() {
        const current = this.stories.find(s => s.id === this.currentId);
        this.expanded = current && storyChapters(current).length > 1 ? current.id : '';
        this.render();
        Sheets.open(this.node);
        this.list.scrollTop = 0;
    }

    render() {
        // Level chips (stories in the language chosen in Settings)
        const inLang = this.stories.filter(s => s.lang === this.lang);
        const levels = LEVEL_ORDER.filter(lv => inLang.some(s => s.level === lv));
        if (this.level && !levels.includes(this.level)) this.level = '';
        this.chips.innerHTML = '';
        [''].concat(levels).forEach(lv => {
            const b = el('button', lv === this.level ? 'a' : '', lv || t('all_levels'));
            b.type = 'button';
            b.addEventListener('click', () => {
                this.level = lv;
                AppConfig.setStoryLevel(lv);
                this.render();
            });
            this.chips.appendChild(b);
        });

        // Stories, the one being read first
        this.list.innerHTML = '';
        const shown = inLang.filter(s => !this.level || s.level === this.level);
        shown.sort((a, b) => (b.id === this.currentId) - (a.id === this.currentId));
        shown.forEach(story => this.list.appendChild(this.renderStory(story)));
    }

    renderStory(story) {
        const chapters = storyChapters(story);
        const isCurrent = story.id === this.currentId;
        const card = el('div', isCurrent ? 'story-card current' : 'story-card');

        const head = el('button', 'story-row');
        head.type = 'button';
        head.appendChild(el('span', 'lv', story.level || ''));
        const main = el('span', 'story-main');
        const title = el('span', 'st1', story.title);
        title.lang = story.lang;
        main.appendChild(title);
        const meaning = titleMeaning(story, story.lang);
        if (meaning) main.appendChild(el('span', 'st2', meaning));
        if (isCurrent && chapters.length > 1) {
            main.appendChild(el('span', 'st3', fmt('reading_chapter', { n: this.currentChapter + 1, total: chapters.length })));
        }
        head.appendChild(main);
        const open = chapters.length > 1 && this.expanded === story.id;
        head.appendChild(svgIcon(chapters.length > 1 ? 'i-cd' : 'i-cr', open ? 'xs flip' : 'xs'));
        head.setAttribute('aria-expanded', String(open));
        head.addEventListener('click', () => {
            if (chapters.length > 1) {
                this.expanded = open ? '' : story.id;
                this.render();
            } else {
                this.pick(story.id, 0);
            }
        });
        card.appendChild(head);

        if (open) {
            chapters.forEach((ch, i) => {
                const row = el('button', isCurrent && i === this.currentChapter ? 'chapter-row a' : 'chapter-row');
                row.type = 'button';
                row.appendChild(el('i', '', String(i + 1)));
                const m = el('span', 'story-main');
                const tt = el('span', 'st1', ch.title);
                tt.lang = story.lang;
                m.appendChild(tt);
                const cm = titleMeaning(ch, story.lang);
                if (cm) m.appendChild(el('span', 'st2', cm));
                row.appendChild(m);
                row.addEventListener('click', () => this.pick(story.id, i));
                card.appendChild(row);
            });
        }
        return card;
    }

    pick(id, chapter) {
        Sheets.closeAll();
        this.onPick(id, chapter);
    }
}

// ---------- Chapter bar and chapter list ----------

class ChapterBar {
    /** @param {(index: number) => void} onChapter */
    constructor(onChapter) {
        this.onChapter = onChapter;
        this.story = null;
        this.index = 0;
        this.prev = document.getElementById('chapterPrev');
        this.next = document.getElementById('chapterNext');
        this.label = document.getElementById('chapterLabel');
        this.chapterText = document.getElementById('chapterText');
        this.caret = document.getElementById('chapterCaret');
        this.sentenceText = document.getElementById('sentenceText');
        this.sheet = document.getElementById('chapterSheet');
        this.sheetStory = document.getElementById('chapterSheetStory');
        this.sheetList = document.getElementById('chapterList');
        this.sentence = [0, 0];

        this.prev.addEventListener('click', () => this.go(this.index - 1));
        this.next.addEventListener('click', () => this.go(this.index + 1));
        this.label.addEventListener('click', () => {
            if (this.count() > 1) this.openList();
        });
        document.addEventListener('appLanguageChanged', () => this.render());
    }

    count() {
        return this.story ? storyChapters(this.story).length : 0;
    }

    go(i) {
        if (i >= 0 && i < this.count() && i !== this.index) this.onChapter(i);
    }

    show(story, index) {
        this.story = story;
        this.index = index;
        this.render();
    }

    setSentence(n, total) {
        this.sentence = [n, total];
        this.render();
    }

    render() {
        if (!this.story) return;
        const n = this.count();
        const multi = n > 1;
        const [s, total] = this.sentence;
        const sentence = total ? fmt('sentence_of', { n: s, total }) : '';
        this.chapterText.textContent = multi ? fmt('chapter_of', { n: this.index + 1, total: n }) : sentence;
        this.sentenceText.textContent = multi ? sentence : '';
        this.sentenceText.hidden = !multi;
        this.caret.style.display = multi ? '' : 'none';
        this.label.disabled = !multi;
        this.prev.disabled = !multi || this.index === 0;
        this.next.disabled = !multi || this.index === n - 1;
        this.prev.style.visibility = multi ? '' : 'hidden';
        this.next.style.visibility = multi ? '' : 'hidden';
    }

    openList() {
        const chapters = storyChapters(this.story);
        this.sheetStory.textContent = this.story.title;
        this.sheetStory.lang = this.story.lang;
        this.sheetList.innerHTML = '';
        chapters.forEach((ch, i) => {
            const row = el('button', i === this.index ? 'chapter-row a' : 'chapter-row');
            row.type = 'button';
            const num = el('i', i < this.index ? 'd' : '');
            if (i < this.index) num.appendChild(svgIcon('i-check', 'xs'));
            else num.textContent = String(i + 1);
            row.appendChild(num);
            const m = el('span', 'story-main');
            const tt = el('span', 'st1', ch.title);
            tt.lang = this.story.lang;
            m.appendChild(tt);
            const cm = titleMeaning(ch, this.story.lang);
            if (cm) m.appendChild(el('span', 'st2', cm));
            row.appendChild(m);
            row.addEventListener('click', () => {
                Sheets.closeAll();
                this.go(i);
            });
            this.sheetList.appendChild(row);
        });
        Sheets.open(this.sheet);
    }
}

// ---------- Story titles at the top of the text ----------

/** Story title (for stories with chapters), chapter title and its meaning. */
function renderTitles(container, story, index) {
    const chapters = storyChapters(story);
    const multi = chapters.length > 1;
    const item = multi ? chapters[index] : story;
    const head = el('header', 'titles');
    if (multi) {
        const st = el('p', 'fs', story.title);
        st.lang = story.lang;
        head.appendChild(st);
    }
    const tt = el('h1', 'ft', item.title);
    tt.lang = story.lang;
    head.appendChild(tt);
    const meaning = titleMeaning(item, story.lang);
    if (meaning) head.appendChild(el('p', 'fe', meaning));
    container.appendChild(head);
}

// ---------- Sentence progress segments ----------

/** One segment per sentence: done before `current`, current half filled. */
function renderSegments(total, current) {
    const bar = document.getElementById('segs');
    if (!bar) return;
    bar.innerHTML = '';
    bar.classList.toggle('solid', total > 40);
    if (total > 40) {
        const fill = el('i', 'd');
        fill.style.width = `${total ? (current / total) * 100 : 0}%`;
        bar.appendChild(fill);
        return;
    }
    for (let i = 0; i < total; i++) {
        bar.appendChild(el('i', i < current ? 'd' : (i === current ? 'cu' : '')));
    }
}

// ---------- Settings sheet ----------

function setupSettings() {
    const sheet = document.getElementById('settingsSheet');
    document.getElementById('settingsBtn').addEventListener('click', () => Sheets.open(sheet));

    const langSelect = document.getElementById('langSelect');
    langSelect.value = AppConfig.getLanguage();
    langSelect.addEventListener('change', (e) => {
        AppConfig.setLanguage(e.target.value);
        applyLanguage(e.target.value);
    });

    const rate = document.getElementById('rateSlider');
    const rateValue = document.getElementById('rateValue');
    const pause = document.getElementById('pauseSlider');
    const pauseValue = document.getElementById('pauseValue');
    const settings = AppConfig.getSettings();
    if (settings.rate) rate.value = settings.rate;
    if (settings.pauseMs) pause.value = settings.pauseMs;
    const show = () => {
        rateValue.textContent = parseFloat(rate.value).toFixed(2) + 'x';
        pauseValue.textContent = pause.value + 'ms';
    };
    show();
    rate.addEventListener('input', () => {
        show();
        AppConfig.saveSettings({ rate: parseFloat(rate.value) });
    });
    pause.addEventListener('input', () => {
        show();
        AppConfig.saveSettings({ pauseMs: parseInt(pause.value, 10) });
    });
}

/** Current reading speed and pause from the settings sheet. */
function speechSettings() {
    return {
        voiceName: document.getElementById('voiceSelect').value,
        rate: parseFloat(document.getElementById('rateSlider').value),
        pauseMs: parseInt(document.getElementById('pauseSlider').value, 10)
    };
}
