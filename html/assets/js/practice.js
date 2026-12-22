// Practice screen (dictation): hear a sentence, type it, check it.

const SLOW_FACTOR = 0.6; // the turtle plays the sentence at 60% of the reading speed

class Practice {
    constructor() {
        this.body = document.getElementById('practiceBody');
        this.doneText = document.getElementById('doneText');
        this.card = document.getElementById('practiceCard');
        this.sentenceLabel = document.getElementById('sentenceLabel');
        this.playBtn = document.getElementById('playBtn');
        this.slowBtn = document.getElementById('slowBtn');
        this.input = document.getElementById('userInput');
        this.checkBtn = document.getElementById('checkBtn');
        this.feedbackArea = document.getElementById('feedbackArea');
        this.feedbackText = document.getElementById('feedbackText');
        this.feedbackKey = document.getElementById('feedbackKey');
        this.doneMessage = document.getElementById('doneMessage');
        this.chapterBarEl = document.getElementById('chapterBar');
        this.actions = document.getElementById('practiceActions');
        this.voiceSelect = document.getElementById('voiceSelect');
        this.voiceNotice = document.getElementById('voiceNotice');

        this.voices = [];
        this.story = null;
        this.chapterIndex = 0;
        this.chunks = [];
        this.current = 0;
        this.currentUtterance = null;

        this.stories = new StoriesPanel((id, chapter) => this.loadStory(id, chapter));
        this.chapterBar = new ChapterBar((i) => this.showChapter(i));

        this.playBtn.addEventListener('click', () => this.play(1));
        this.slowBtn.addEventListener('click', () => this.play(SLOW_FACTOR));
        this.checkBtn.addEventListener('click', () => this.check());
        document.getElementById('againBtn').addEventListener('click', () => this.again());
        document.getElementById('nextBtn').addEventListener('click', () => this.next());
        this.input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                this.check();
            }
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !this.feedbackArea.hidden && document.activeElement !== this.input) {
                e.preventDefault();
                this.next();
            }
        });
        this.voiceSelect.addEventListener('change', () => {
            if (this.lang) AppConfig.setVoiceFor(this.lang, this.voiceSelect.value);
        });
        document.addEventListener('appLanguageChanged', () => {
            this.updateVoices();
            this.updateLabels();
        });

        watchVoices((voices) => {
            this.voices = voices;
            this.updateVoices();
        });
        this.start();
    }

    get lang() {
        return this.story ? this.story.lang : '';
    }

    async start() {
        const first = await this.stories.load();
        if (first) this.loadStory(first.id, first.chapter);
    }

    async loadStory(id, chapter) {
        try {
            const response = await fetch(`/stories/${encodeURIComponent(id)}`);
            if (!response.ok) throw new Error('Failed to fetch story');
            this.story = await response.json();
            AppConfig.setCurrentStory(this.story.id);
            this.updateVoices();
            const dir = this.stories.dirOf(this.lang);
            setTextLang(this.input, this.lang, dir);
            setTextLang(this.feedbackText, this.lang, dir);
            setTextLang(this.doneText, this.lang, dir);
            this.showChapter(Math.min(chapter || 0, storyChapters(this.story).length - 1));
        } catch (error) {
            console.error('Failed to load story:', error);
        }
    }

    showChapter(index) {
        cancelSpeech();
        this.chapterIndex = index;
        this.chunks = parseChunks(chapterView(this.story, index).text, this.lang);
        this.current = 0;
        AppConfig.setChapter(this.story.id, index);
        this.stories.setCurrent(this.story.id, index);
        this.chapterBar.show(this.story, index);
        this.reset();
    }

    updateVoices() {
        if (!this.lang) return;
        const ok = fillVoiceSelect(this.voiceSelect, this.voices, this.lang, AppConfig.getVoiceFor(this.lang));
        showVoiceNotice(this.voiceNotice, !ok);
    }

    // ----- screen state -----

    /** Show the sentences already done, and an empty card for the current one. */
    reset() {
        this.doneText.innerHTML = '';
        renderTitles(this.doneText, this.story, this.chapterIndex);
        if (this.current > 0) {
            const p = document.createElement('p');
            p.className = 'done-para';
            p.textContent = this.chunks.slice(0, this.current).join(' ');
            this.doneText.appendChild(p);
        }
        const finished = this.current >= this.chunks.length;
        this.input.value = '';
        this.input.hidden = finished;
        this.checkBtn.hidden = finished;
        this.feedbackArea.hidden = true;
        this.playBtn.disabled = finished;
        this.slowBtn.disabled = finished;
        this.doneMessage.hidden = !finished;
        this.doneMessage.textContent = finished ? t('practice_complete') : '';
        this.actions.hidden = true;
        this.chapterBarEl.hidden = false;
        this.updateLabels();
        renderSegments(this.chunks.length, this.current);
        this.body.scrollTop = this.body.scrollHeight;
    }

    updateLabels() {
        const total = this.chunks.length;
        const n = Math.min(this.current + 1, total);
        this.sentenceLabel.textContent = total ? fmt('sentence_of', { n, total }) : '';
        this.chapterBar.setSentence(n, total);
    }

    // ----- actions -----

    play(factor) {
        if (this.current >= this.chunks.length) return;
        if (!canSpeak(this.voices, this.lang)) {
            showVoiceNotice(this.voiceNotice, true);
            this.voiceNotice.open = true;
            return;
        }
        cancelSpeech();
        const { voiceName, rate } = speechSettings();
        const utter = makeUtterance(this.chunks[this.current], this.lang, this.voices, voiceName, Math.max(0.1, rate * factor));
        this.currentUtterance = utter;
        speakSoon(utter, () => this.currentUtterance === utter);
    }

    check() {
        if (this.current >= this.chunks.length || !this.feedbackArea.hidden) return;
        const userWords = splitWords(this.input.value);
        const correctWords = splitWords(this.chunks[this.current]);
        const used = { marks: false, wrong: false, extra: false };

        // The original sentence, spelled correctly: only missed words are coloured
        let html = correctWords.map((word, i) => {
            const result = compareWords(userWords[i] || '', word, this.lang);
            if (result === 'correct') return escapeHtml(word);
            if (result === 'marks') {
                used.marks = true;
                return `<span class="wm">${escapeHtml(word)}</span>`;
            }
            used.wrong = true;
            return `<span class="ww">${escapeHtml(word)}</span>`;
        }).join(' ');
        // Words typed beyond the end of the sentence
        if (userWords.length > correctWords.length) {
            used.extra = true;
            html += ' ' + userWords.slice(correctWords.length)
                .map(w => `<span class="wx">${escapeHtml(w)}</span>`).join(' ');
        }
        this.feedbackText.innerHTML = html;

        this.feedbackKey.innerHTML = '';
        const key = (cls, text) => {
            const s = document.createElement('span');
            const i = document.createElement('i');
            i.className = cls;
            s.append(i, text);
            this.feedbackKey.appendChild(s);
        };
        if (used.marks) key('wm', t('marks_key'));
        if (used.wrong) key('ww', t('wrong_key'));
        if (used.extra) key('wx', t('extra_key'));
        if (!used.marks && !used.wrong && !used.extra) {
            const s = document.createElement('span');
            s.className = 'all-right';
            s.textContent = t('all_correct');
            this.feedbackKey.appendChild(s);
        }

        this.input.hidden = true;
        this.checkBtn.hidden = true;
        this.feedbackArea.hidden = false;
        this.chapterBarEl.hidden = true;
        this.actions.hidden = false;
        this.input.blur();
    }

    again() {
        this.reset();
        this.input.focus();
        this.play(1);
    }

    next() {
        if (this.current >= this.chunks.length) return;
        this.current++;
        this.reset();
        if (this.current < this.chunks.length) {
            this.input.focus();
            this.play(1);
        }
    }
}

document.addEventListener('DOMContentLoaded', () => {
    Sheets.init();
    setupSettings();
    new Practice();
});
