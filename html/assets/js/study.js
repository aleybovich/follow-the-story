// Read screen: the whole chapter as a scrolling page, one Play/Pause button.

class Reader {
    constructor() {
        this.storyEl = document.getElementById('story');
        this.playBtn = document.getElementById('playBtn');
        this.voiceSelect = document.getElementById('voiceSelect');
        this.voiceNotice = document.getElementById('voiceNotice');

        this.voices = [];
        this.story = null;
        this.view = null; // the chapter being shown: { lang, text, vocabulary }
        this.chapterIndex = 0;
        this.chunks = [];
        this.current = 0;       // sentence being read or next to read
        this.state = 'stopped'; // stopped | playing | paused
        this.chunkEnded = false;
        this.playOnce = false;
        this.pauseTimeout = null;
        this.currentUtterance = null;

        this.stories = new StoriesPanel((id, chapter) => this.loadStory(id, chapter));
        this.chapterBar = new ChapterBar((i) => this.showChapter(i));

        this.playBtn.addEventListener('click', () => this.toggle());
        this.voiceSelect.addEventListener('change', () => {
            if (this.lang) AppConfig.setVoiceFor(this.lang, this.voiceSelect.value);
        });
        this.storyEl.addEventListener('scroll', () => hideTooltips(), { passive: true });
        document.addEventListener('click', (e) => {
            if (!e.target.closest('.translatable')) hideTooltips();
        });
        document.addEventListener('appLanguageChanged', () => {
            this.updateVoices();
            this.setButton();
            if (this.view && this.state !== 'playing') this.render();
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
            this.showChapter(Math.min(chapter || 0, storyChapters(this.story).length - 1));
        } catch (error) {
            console.error('Error loading story:', error);
        }
    }

    showChapter(index) {
        this.stop();
        this.chapterIndex = index;
        this.view = chapterView(this.story, index);
        this.chunks = parseChunks(this.view.text, this.lang);
        this.current = 0;
        AppConfig.setChapter(this.story.id, index);
        this.stories.setCurrent(this.story.id, index);
        this.chapterBar.show(this.story, index);
        this.render();
        this.storyEl.scrollTop = 0;
        this.progress();
    }

    // ----- text -----

    render() {
        const layout = parseStoryLayout(this.view.text, this.lang);
        const vocab = vocabularyFor(this.view, window.APP_LANG);
        this.storyEl.innerHTML = '';
        setTextLang(this.storyEl, this.lang, this.stories.dirOf(this.lang));
        renderTitles(this.storyEl, this.story, this.chapterIndex);
        layout.forEach(paragraph => {
            const p = document.createElement('p');
            p.className = 'story-para';
            paragraph.forEach(line => {
                const lineEl = document.createElement('div');
                lineEl.className = line.indent ? 'story-line story-indent' : 'story-line';
                line.sentences.forEach(({ text, index }) => {
                    lineEl.appendChild(this.makeSentence(text, index, vocab));
                    lineEl.appendChild(document.createTextNode(' '));
                });
                p.appendChild(lineEl);
            });
            this.storyEl.appendChild(p);
        });
        if (this.state !== 'stopped') this.highlight(this.current, false);
    }

    makeSentence(chunk, index, vocab) {
        const span = document.createElement('span');
        span.className = 'story-chunk';
        segmentVocabulary(chunk, vocab).forEach(seg => {
            if (!seg.translation) {
                span.appendChild(document.createTextNode(seg.text));
                return;
            }
            const word = document.createElement('span');
            word.className = 'translatable';
            word.appendChild(document.createTextNode(seg.text));
            const tip = document.createElement('span');
            tip.className = 'translation-tooltip';
            tip.textContent = seg.translation;
            tip.lang = window.APP_LANG;
            word.appendChild(tip);
            word.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation(); // a word tap shows its meaning, not playback
                toggleTooltip(word);
            });
            span.appendChild(word);
        });
        // Tapping a sentence reads just that sentence
        span.addEventListener('click', () => this.playFrom(index));
        return span;
    }

    highlight(index, scroll = true) {
        this.storyEl.querySelectorAll('.story-chunk.highlight').forEach(s => s.classList.remove('highlight'));
        const span = this.storyEl.querySelectorAll('.story-chunk')[index];
        if (!span) return;
        span.classList.add('highlight');
        if (!scroll) return;
        // Keep the sentence in view, about a third of the way down
        const box = this.storyEl.getBoundingClientRect();
        const r = span.getBoundingClientRect();
        if (r.top < box.top + 8 || r.bottom > box.bottom - 8) {
            this.storyEl.scrollTo({ top: this.storyEl.scrollTop + (r.top - box.top) - box.height * 0.3, behavior: 'smooth' });
        }
    }

    progress() {
        renderSegments(this.chunks.length, this.state === 'stopped' ? -1 : this.current);
        this.chapterBar.setSentence(Math.min(this.current + 1, this.chunks.length), this.chunks.length);
    }

    // ----- voices -----

    updateVoices() {
        if (!this.lang) return;
        const ok = fillVoiceSelect(this.voiceSelect, this.voices, this.lang, AppConfig.getVoiceFor(this.lang));
        showVoiceNotice(this.voiceNotice, !ok);
    }

    // ----- playback -----

    setButton() {
        const playing = this.state === 'playing';
        this.playBtn.innerHTML = '';
        this.playBtn.appendChild(svgIcon(playing ? 'i-pause' : 'i-play'));
        this.playBtn.setAttribute('aria-label', t(playing ? 'pause_btn' : 'play_btn'));
        this.playBtn.classList.toggle('on', playing);
    }

    setState(state) {
        this.state = state;
        this.setButton();
        this.progress();
    }

    toggle() {
        if (this.state === 'playing') {
            this.pause();
        } else if (this.state === 'paused') {
            this.resume();
        } else {
            this.playFromStart();
        }
    }

    canSpeakNow() {
        if (canSpeak(this.voices, this.lang)) return true;
        showVoiceNotice(this.voiceNotice, true);
        this.voiceNotice.open = true;
        return false;
    }

    playFromStart() {
        if (!this.canSpeakNow()) return;
        this.current = 0;
        this.playOnce = false;
        this.setState('playing');
        this.speak();
    }

    // Tapping a sentence: read it, then wait (Play carries on from the next one)
    playFrom(index) {
        if (!this.canSpeakNow()) return;
        this.cancel();
        this.clearTimer();
        this.current = index;
        this.playOnce = true;
        this.setState('playing');
        this.speak();
    }

    // Pausing cancels the sentence and resume reads it again. The browser's
    // own pause/resume is unreliable (Chrome on macOS loses the voice).
    pause() {
        if (!this.chunkEnded) this.cancel();
        this.clearTimer();
        this.setState('paused');
    }

    resume() {
        if (!this.canSpeakNow()) return;
        if (this.chunkEnded) this.current++;
        if (this.current >= this.chunks.length) {
            this.stop();
            return;
        }
        this.playOnce = false;
        this.setState('playing');
        this.speak();
    }

    stop() {
        this.cancel();
        this.clearTimer();
        this.current = 0;
        this.chunkEnded = false;
        this.playOnce = false;
        this.storyEl.querySelectorAll('.story-chunk.highlight').forEach(s => s.classList.remove('highlight'));
        this.setState('stopped');
    }

    cancel() {
        this.currentUtterance = null; // its end event is now stale
        cancelSpeech();
    }

    clearTimer() {
        if (this.pauseTimeout) {
            clearTimeout(this.pauseTimeout);
            this.pauseTimeout = null;
        }
    }

    speak() {
        if (this.state !== 'playing') return;
        if (this.current >= this.chunks.length) {
            this.stop();
            return;
        }
        this.chunkEnded = false;
        this.highlight(this.current);
        this.progress();

        const { voiceName, rate, pauseMs } = speechSettings();
        const utter = makeUtterance(this.chunks[this.current], this.lang, this.voices, voiceName, rate);
        this.currentUtterance = utter;
        utter.onend = () => {
            if (this.currentUtterance !== utter) return; // cancelled or replaced
            this.chunkEnded = true;
            if (this.state !== 'playing') return;
            if (this.playOnce) {
                this.playOnce = false;
                this.setState('paused');
                return;
            }
            this.pauseTimeout = setTimeout(() => {
                if (this.state === 'playing') {
                    this.current++;
                    this.speak();
                }
            }, pauseMs);
        };
        speakSoon(utter, () => this.currentUtterance === utter && this.state === 'playing');
    }
}

// ----- word meanings -----

function hideTooltips(except) {
    document.querySelectorAll('.translatable.show-translation').forEach(w => {
        if (w !== except) w.classList.remove('show-translation');
    });
}

function toggleTooltip(word) {
    hideTooltips(word);
    if (!word.classList.toggle('show-translation')) return;
    const tip = word.querySelector('.translation-tooltip');
    const r = word.getBoundingClientRect();
    const tr = tip.getBoundingClientRect();
    let top = r.top - tr.height - 10;
    const left = Math.max(10, Math.min(r.left + r.width / 2 - tr.width / 2, window.innerWidth - tr.width - 10));
    tip.classList.toggle('below', top < 10);
    if (top < 10) top = r.bottom + 10;
    tip.style.top = `${top}px`;
    tip.style.left = `${left}px`;
    setTimeout(() => word.classList.remove('show-translation'), 3000);
}

document.addEventListener('DOMContentLoaded', () => {
    Sheets.init();
    setupSettings();
    new Reader();
});
