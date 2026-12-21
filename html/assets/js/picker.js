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
        this.onStory = onStory;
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
        this.storySelect.addEventListener('change', (e) => {
            if (e.target.value) this.onStory(e.target.value);
        });
        document.addEventListener('appLanguageChanged', () => {
            if (this.lang) this.renderStories(this.storySelect.value);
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
        const id = this.renderStories(storyId);
        if (id) this.onStory(id);
    }

    /** Fill the story select for the current language; returns the selected id. */
    renderStories(storyId) {
        const list = this.stories.filter(s => s.lang === this.lang);
        const learner = baseLang(window.APP_LANG);
        this.storySelect.innerHTML = '';
        list.forEach(story => {
            const option = document.createElement('option');
            option.value = story.id;
            // Show the title's meaning in the learner's language when there is one
            const meaning = story.lang !== learner && story.titleTranslations && story.titleTranslations[learner];
            option.textContent = meaning ? `${story.title} (${meaning})` : story.title;
            option.lang = story.lang;
            this.storySelect.appendChild(option);
        });
        const id = list.some(s => s.id === storyId) ? storyId : (list[0] ? list[0].id : '');
        this.storySelect.value = id;
        return id;
    }

    /** Text direction of a language ("ltr" or "rtl"). */
    dirOf(code) {
        const l = this.languages.find(x => x.code === code);
        return l ? l.dir : 'auto';
    }
}
