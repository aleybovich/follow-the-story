// Story picker shared by the Study and Practice pages: a story-language
// select built from data/languages.json (only languages that have stories)
// and a story select showing the stories in the chosen language.
class StoryPicker {
    /**
     * @param {HTMLSelectElement} langSelect
     * @param {HTMLSelectElement} storySelect
     * @param {(id: string) => void} onStory - called when a story should load
     */
    constructor(langSelect, storySelect, onStory) {
        this.langSelect = langSelect;
        this.storySelect = storySelect;
        this.levelSelect = document.getElementById('storyLevelSelect');
        this.onStory = onStory;
        this.level = AppConfig.getStoryLevel();
        this.languages = [];
        this.stories = [];
        this.lang = '';
    }

    async init() {
        const [languages, stories] = await Promise.all([AppConfig.getLanguages(), AppConfig.getStories()]);
        const used = new Set(stories.map(s => s.lang));
        this.languages = languages.filter(l => used.has(l.code));
        this.stories = stories;

        this.renderLanguages();

        // Start with the saved story's language, then the saved story language
        const saved = stories.find(s => s.id === AppConfig.getCurrentStory());
        let lang = saved ? saved.lang : AppConfig.getStoryLang();
        if (!this.languages.some(l => l.code === lang)) {
            lang = this.languages.length ? this.languages[0].code : '';
        }

        this.langSelect.addEventListener('change', (e) => this.showLanguage(e.target.value));
        if (this.levelSelect) {
            this.levelSelect.addEventListener('change', (e) => {
                this.level = e.target.value;
                AppConfig.setStoryLevel(this.level);
                const current = this.storySelect.value;
                const id = this.renderStories(current);
                if (id && id !== current) this.onStory(id);
            });
        }
        this.storySelect.addEventListener('change', (e) => {
            if (e.target.value) this.onStory(e.target.value);
        });
        document.addEventListener('appLanguageChanged', () => {
            if (this.lang) {
                this.renderLevels();
                this.renderStories(this.storySelect.value);
            }
        });

        if (lang) this.showLanguage(lang, saved && saved.lang === lang ? saved.id : '');
    }

    renderLanguages() {
        this.langSelect.innerHTML = '';
        this.languages.forEach(l => {
            const count = this.stories.filter(s => s.lang === l.code).length;
            const option = document.createElement('option');
            option.value = l.code;
            option.textContent = `${l.flag ? l.flag + ' ' : ''}${l.nativeName} (${count})`;
            option.title = l.name;
            option.lang = l.code;
            this.langSelect.appendChild(option);
        });
    }

    /** Switch the story language and load a story in it (the given one or the first). */
    showLanguage(lang, storyId) {
        this.lang = lang;
        this.langSelect.value = lang;
        AppConfig.setStoryLang(lang);
        this.renderLevels(storyId);
        const id = this.renderStories(storyId);
        if (id) this.onStory(id);
    }

    /** Fill the story select for the current language; returns the selected id. */
    renderStories(storyId) {
        const list = this.stories.filter(s => s.lang === this.lang && (!this.level || s.level === this.level));
        const learner = baseLang(window.APP_LANG);
        this.storySelect.innerHTML = '';
        list.forEach(story => {
            const option = document.createElement('option');
            option.value = story.id;
            // Show the title's meaning in the learner's language when there is one
            const meaning = story.lang !== learner && story.titleTranslations && story.titleTranslations[learner];
            const title = meaning ? `${story.title} (${meaning})` : story.title;
            option.textContent = story.level ? `${story.level} · ${title}` : title;
            option.lang = story.lang;
            this.storySelect.appendChild(option);
        });
        const id = list.some(s => s.id === storyId) ? storyId : (list[0] ? list[0].id : '');
        this.storySelect.value = id;
        return id;
    }

    /**
     * Fill the level filter with the levels that the current language has
     * stories in. Keeps the chosen level if it still has stories, otherwise
     * shows all levels (or the level of a story being restored).
     */
    renderLevels(storyId) {
        if (!this.levelSelect) return;
        const order = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
        const inLang = this.stories.filter(s => s.lang === this.lang);
        const levels = order.filter(l => inLang.some(s => s.level === l));
        const restoring = inLang.find(s => s.id === storyId);
        if (this.level && !levels.includes(this.level)) this.level = '';
        if (restoring && this.level && restoring.level !== this.level) this.level = '';

        this.levelSelect.innerHTML = '';
        const all = document.createElement('option');
        all.value = '';
        all.textContent = `${t('all_levels')} (${inLang.length})`;
        this.levelSelect.appendChild(all);
        levels.forEach(l => {
            const option = document.createElement('option');
            option.value = l;
            option.textContent = `${l} (${inLang.filter(s => s.level === l).length})`;
            this.levelSelect.appendChild(option);
        });
        this.levelSelect.value = this.level;
    }

    /** Text direction of a language ("ltr" or "rtl"). */
    dirOf(code) {
        const l = this.languages.find(x => x.code === code);
        return l ? l.dir : 'auto';
    }
}

// Chapter bar: previous / next buttons around "Chapter 2/6: title".
// Hidden for stories with a single text.
class ChapterNav {
    constructor(el, onChange) {
        this.el = el;
        this.onChange = onChange;
        this.story = null;
        this.index = 0;
        if (!el) return;
        el.innerHTML = '';
        this.prev = this.button('fa-chevron-left', 'chapter_prev', -1);
        this.label = document.createElement('div');
        this.label.className = 'chapter-label';
        this.next = this.button('fa-chevron-right', 'chapter_next', 1);
        el.append(this.prev, this.label, this.next);
        document.addEventListener('appLanguageChanged', () => this.render());
    }

    button(icon, key, step) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'button is-light chapter-btn';
        b.dataset.key = key;
        const i = document.createElement('i');
        i.className = `fa-solid ${icon}`;
        b.appendChild(i);
        b.addEventListener('click', () => {
            const n = storyChapters(this.story).length;
            const target = this.index + step;
            if (target >= 0 && target < n) this.onChange(target);
        });
        return b;
    }

    show(story, index) {
        this.story = story;
        this.index = index;
        this.render();
    }

    render() {
        if (!this.el || !this.story) return;
        const chapters = storyChapters(this.story);
        this.el.hidden = chapters.length < 2;
        if (this.el.hidden) return;
        const chapter = chapters[this.index];
        const learner = baseLang(window.APP_LANG);
        const meaning = this.story.lang !== learner && chapter.titleTranslations && chapter.titleTranslations[learner];

        this.label.innerHTML = '';
        const count = document.createElement('div');
        count.className = 'chapter-count';
        count.textContent = `${t('chapter')} ${this.index + 1} / ${chapters.length}`;
        const title = document.createElement('div');
        title.className = 'chapter-title';
        title.lang = this.story.lang;
        title.textContent = chapter.title;
        this.label.append(count, title);
        if (meaning) {
            const sub = document.createElement('div');
            sub.className = 'chapter-meaning';
            sub.textContent = meaning;
            this.label.appendChild(sub);
        }
        this.prev.disabled = this.index === 0;
        this.next.disabled = this.index === chapters.length - 1;
        this.prev.setAttribute('aria-label', t('chapter_prev'));
        this.next.setAttribute('aria-label', t('chapter_next'));
        this.prev.title = t('chapter_prev');
        this.next.title = t('chapter_next');
    }
}
