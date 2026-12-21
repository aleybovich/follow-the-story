class StoryPlayer {
    constructor(ui) {
        this.ui = ui;
        this.voices = [];
        this.isPaused = false;
        this.isPlaying = false;
        this.currentChunkIndex = 0;
        this.chunks = [];
        this.chunkEnded = false;
        this.pauseTimeout = null;
        this.story = null;
        this.view = null; // the chapter being shown: { lang, text, vocabulary }
        this.chapterIndex = 0;
        this.chapterNav = new ChapterNav(document.getElementById('chapterNav'), (i) => this.showChapter(i));
        this.originalStoryText = '';
        this.playOnce = false;
        this.currentUtterance = null;

        // Bind methods
        this.populateVoices = this.populateVoices.bind(this);
        this.speakChunk = this.speakChunk.bind(this);
        this.fetchStories = this.fetchStories.bind(this);
        this.loadStory = this.loadStory.bind(this);

        // Initialize
        watchVoices(this.populateVoices);
        this.fetchStories();
    }

    get lang() {
        return this.story ? this.story.lang : '';
    }

    populateVoices(voices) {
        this.voices = voices || speechSynthesis.getVoices();
        this.ui.updateVoiceList(this.voices, this.lang);
    }

    async fetchStories() {
        try {
            this.picker = new StoryPicker(this.ui.storyLangSelect, this.ui.storySelect, this.loadStory);
            await this.picker.init();
        } catch (error) {
            console.error('Error fetching stories:', error);
        }
    }

    async loadStory(id) {
        try {
            // Stop current playback
            this.stop();

            const response = await fetch(`/stories/${encodeURIComponent(id)}`);
            if (!response.ok) throw new Error('Failed to fetch story');
            const story = await response.json();

            this.story = story; // Store full story object
            this.ui.textDir = this.picker ? this.picker.dirOf(story.lang) : 'auto';
            this.ui.updateVoiceList(this.voices, story.lang);

            // Save current story
            AppConfig.setCurrentStory(story.id);

            const saved = AppConfig.getChapter(story.id);
            this.showChapter(saved < storyChapters(story).length ? saved : 0);
        } catch (error) {
            console.error('Error loading story:', error);
        }
    }

    // Show one chapter (or the whole text of a story without chapters)
    showChapter(index) {
        this.stop();
        this.chapterIndex = index;
        this.view = chapterView(this.story, index);
        this.originalStoryText = this.view.text;
        AppConfig.setChapter(this.story.id, index);
        this.ui.resetStoryText(this.originalStoryText, this.view);
        this.ui.storyEl.scrollTop = 0;
        if (this.chapterNav) this.chapterNav.show(this.story, index);
    }

    play(voiceName, rate, pauseMs) {
        if (!canSpeak(this.voices, this.lang)) {
            showVoiceNotice(this.ui.voiceNotice, true);
            return;
        }
        // Parse story into chunks
        this.chunks = parseChunks(this.originalStoryText, this.lang);
        this.currentChunkIndex = 0;
        this.isPlaying = true;
        this.isPaused = false;
        this.playOnce = false;

        this.ui.setControlsState('playing');

        this.speakChunk(voiceName, rate, pauseMs);
    }

    // Pausing cancels the current sentence and resume speaks it again.
    // The browser's own speechSynthesis.pause()/resume() is unreliable: in
    // Chrome on macOS, speech queued after a pause can switch to the default
    // (English) voice and stay there.
    pause() {
        this.isPaused = true;
        if (this.pauseTimeout) {
            clearTimeout(this.pauseTimeout);
            this.pauseTimeout = null;
        }
        if (!this.chunkEnded) {
            this.currentUtterance = null; // its cancel event is now stale
            cancelSpeech();
        }
        this.ui.setControlsState('paused');
    }

    resume(voiceName, rate, pauseMs) {
        if (this.isPaused) {
            this.isPaused = false;
            this.ui.setControlsState('playing');

            if (this.chunkEnded) {
                // Chunk finished, move to next
                this.currentChunkIndex++;

                if (this.currentChunkIndex >= this.chunks.length) {
                    this.reset();
                    return;
                }
            }
            // Speak the next sentence, or the interrupted one from its start
            this.speakChunk(voiceName, rate, pauseMs);
        }
    }

    stop() {
        this.currentUtterance = null;
        cancelSpeech();
        this.reset();
    }

    reset() {
        this.isPlaying = false;
        this.isPaused = false;
        this.chunkEnded = false;
        this.currentChunkIndex = 0;
        this.chunks = [];

        if (this.pauseTimeout) {
            clearTimeout(this.pauseTimeout);
            this.pauseTimeout = null;
        }

        if (this.view) this.ui.resetStoryText(this.originalStoryText, this.view);
        this.ui.setControlsState('stopped');
        this.ui.updateProgress(0);
    }

    speakChunk(voiceName, rate, pauseMs) {
        if (!this.isPlaying || this.currentChunkIndex >= this.chunks.length) {
            if (this.currentChunkIndex >= this.chunks.length) {
                this.reset();
            }
            return;
        }

        if (this.isPaused) return;

        this.chunkEnded = false;
        const chunk = this.chunks[this.currentChunkIndex];

        this.ui.highlightChunk(this.currentChunkIndex);
        this.ui.updateProgress((this.currentChunkIndex / this.chunks.length) * 100);

        const utter = makeUtterance(chunk, this.lang, this.voices, voiceName, rate);
        this.currentUtterance = utter;

        utter.onend = () => {
            // Ignore stale events from previous or cancelled utterances
            if (this.currentUtterance !== utter) return;
            this.chunkEnded = true;

            if (!this.isPlaying) return;

            if (this.playOnce) {
                this.pause();
                this.playOnce = false;
                return;
            }

            // Determine pause duration
            let currentPauseMs = pauseMs;

            this.pauseTimeout = setTimeout(() => {
                if (!this.isPaused && this.isPlaying) {
                    this.currentChunkIndex++;
                    this.speakChunk(voiceName, rate, pauseMs);
                }
            }, currentPauseMs);
        };

        speakSoon(utter, () => this.currentUtterance === utter && this.isPlaying);
    }

    playFromIndex(index) {
        if (!canSpeak(this.voices, this.lang)) {
            showVoiceNotice(this.ui.voiceNotice, true);
            return;
        }
        // Stop current playback but don't fully reset UI state yet
        this.currentUtterance = null;
        cancelSpeech();
        if (this.pauseTimeout) {
            clearTimeout(this.pauseTimeout);
            this.pauseTimeout = null;
        }

        // If we haven't parsed chunks yet (e.g. stopped state), parse them now
        if (this.chunks.length === 0) {
            this.chunks = parseChunks(this.originalStoryText, this.lang);
        }

        if (index >= 0 && index < this.chunks.length) {
            this.currentChunkIndex = index;
            this.isPlaying = true;
            this.isPaused = false;
            this.chunkEnded = false;
            this.playOnce = true;

            this.ui.setControlsState('playing');

            // Get current settings
            const { voiceName, rate, pauseMs } = this.ui.getSettings();
            this.speakChunk(voiceName, rate, pauseMs);
        }
    }
}

class UI {
    constructor() {
        this.storyEl = document.getElementById("story");
        this.voiceSelect = document.getElementById("voiceSelect");
        this.rateSlider = document.getElementById("rateSlider");
        this.pauseSlider = document.getElementById("pauseSlider");
        this.rateValue = document.getElementById("rateValue");
        this.pauseValue = document.getElementById("pauseValue");
        this.playBtn = document.getElementById("playBtn");
        this.playBtnIcon = document.getElementById("playBtnIcon");
        this.playBtnText = document.getElementById("playBtnText");
        this.stopBtn = document.getElementById("stopBtn");
        this.progressBar = document.getElementById("progressBar");
        this.progressBarWrapper = document.querySelector(".progress-bar-wrapper");
        this.followToggle = document.getElementById("followToggle");
        this.storySelect = document.getElementById("storySelect");
        this.storyLangSelect = document.getElementById("storyLangSelect");
        this.stopBtnText = document.getElementById("stopBtnText");
        this.voiceNotice = document.getElementById("voiceNotice");
        this.storyLang = '';
        this.controlsState = 'stopped';

        this.setupEventListeners();
        this.loadSettings();
    }

    setupEventListeners() {
        this.rateSlider.addEventListener('input', (e) => {
            this.rateValue.textContent = parseFloat(e.target.value).toFixed(2) + 'x';
            this.saveSettings();
        });

        this.pauseSlider.addEventListener('input', (e) => {
            this.pauseValue.textContent = e.target.value + 'ms';
            this.saveSettings();
        });

        this.followToggle.addEventListener('change', () => {
            this.toggleProgressBar(this.followToggle.checked);
            if (!this.followToggle.checked) {
                this.clearHighlights();
            } else {
                const event = new CustomEvent('followToggleChanged', { detail: { checked: this.followToggle.checked } });
                document.dispatchEvent(event);
            }
            this.saveSettings();
        });

        this.voiceSelect.addEventListener('change', () => {
            if (this.storyLang) AppConfig.setVoiceFor(this.storyLang, this.voiceSelect.value);
        });

        // Hide vocabulary tooltips when clicking anywhere else
        document.addEventListener('click', (e) => {
            if (!e.target.closest('.translatable')) {
                document.querySelectorAll('.translatable.show-translation').forEach(el => {
                    el.classList.remove('show-translation');
                });
            }
        });
    }

    updateVoiceList(voices, storyLang) {
        this.storyLang = storyLang;
        if (!storyLang) return;
        const ok = fillVoiceSelect(this.voiceSelect, voices, storyLang, AppConfig.getVoiceFor(storyLang));
        showVoiceNotice(this.voiceNotice, !ok);
    }

    setControlsState(state) {
        this.controlsState = state;
        if (this.stopBtnText) this.stopBtnText.textContent = t('stop_btn');
        if (state === 'playing') {
            this.playBtnIcon.innerHTML = '<i class="fa-solid fa-pause"></i>';
            this.playBtnText.textContent = t('pause_btn');
            this.playBtn.className = 'button is-warning is-large';
            this.stopBtn.disabled = false;
        } else if (state === 'paused') {
            this.playBtnIcon.innerHTML = '<i class="fa-solid fa-play-pause"></i>';
            this.playBtnText.textContent = t('resume_btn');
            this.playBtn.className = 'button is-info is-large';
            this.stopBtn.disabled = false;
        } else if (state === 'stopped') {
            this.playBtnIcon.innerHTML = '<i class="fa-solid fa-play"></i>';
            this.playBtnText.textContent = t('play_btn');
            this.playBtn.className = 'button is-success is-large';
            this.stopBtn.disabled = true;
        }
    }

    updateProgress(value) {
        this.progressBar.value = value;
    }

    highlightChunk(index) {
        if (!this.followToggle.checked) {
            this.clearHighlights();
            return;
        }
        const spans = this.storyEl.querySelectorAll('span.story-chunk');
        spans.forEach((span, i) => {
            if (i === index) {
                span.classList.add('highlight');

                // Use offsetTop/scrollTop for robust scrolling within the container
                // This requires #story to have position: relative (added in CSS)
                const container = this.storyEl;
                const spanTop = span.offsetTop;
                const spanBottom = spanTop + span.offsetHeight;
                const containerScrollTop = container.scrollTop;
                const containerHeight = container.clientHeight;

                // Get padding to ensure we don't scroll text under the top padding
                const paddingTop = parseInt(window.getComputedStyle(container).paddingTop) || 0;

                // Check if span is outside the visible area
                // We add a small buffer (e.g. 10px) to ensure we catch it before it's fully cut off
                const isBelow = spanBottom > (containerScrollTop + containerHeight);
                const isAbove = spanTop < containerScrollTop;

                if (isBelow || isAbove) {
                    // Scroll the element to the top of the view (paging effect)
                    // Subtract padding to keep it nice
                    container.scrollTop = spanTop - paddingTop;
                }
            } else {
                span.classList.remove('highlight');
            }
        });
    }

    clearHighlights() {
        const spans = this.storyEl.querySelectorAll('span.story-chunk');
        spans.forEach(span => span.classList.remove('highlight'));
    }

    resetStoryText(originalText, storyData) {
        const lang = storyData ? storyData.lang : '';
        // Same sentences as playback, so highlights line up
        const layout = parseStoryLayout(originalText, lang);
        // Vocabulary meanings in the learner's (interface) language
        const vocab = vocabularyFor(storyData, window.APP_LANG);

        setTextLang(this.storyEl, lang, this.textDir);
        this.storyEl.innerHTML = '';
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
    }

    // One clickable sentence, with its vocabulary words marked
    makeSentence(chunk, index, vocab) {
        const span = document.createElement('span');
        span.classList.add('story-chunk');

        segmentVocabulary(chunk, vocab).forEach(seg => {
            if (!seg.translation) {
                span.appendChild(document.createTextNode(seg.text));
                return;
            }
            const word = document.createElement('span');
            word.className = 'translatable';
            word.dataset.translation = seg.translation;
            word.appendChild(document.createTextNode(seg.text));
            const tip = document.createElement('span');
            tip.className = 'translation-tooltip';
            tip.textContent = seg.translation;
            tip.lang = window.APP_LANG;
            word.appendChild(tip);
            word.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation(); // Prevent sentence playback
                this.toggleTranslation(word);
            });
            span.appendChild(word);
        });

        // Clicking a sentence plays just that sentence
        span.addEventListener('click', (e) => {
            if (!e.target.closest('.translatable')) {
                document.dispatchEvent(new CustomEvent('chunkClicked', { detail: { index } }));
            }
        });
        return span;
    }

    toggleTranslation(el) {
        // Hide all other tooltips
        document.querySelectorAll('.translatable.show-translation').forEach(other => {
            if (other !== el) other.classList.remove('show-translation');
        });

        if (el.classList.contains('show-translation')) {
            el.classList.remove('show-translation');
            return;
        }

        el.classList.add('show-translation');

        const tooltip = el.querySelector('.translation-tooltip');
        if (tooltip) {
            const rect = el.getBoundingClientRect();
            const tooltipRect = tooltip.getBoundingClientRect();

            // Calculate position (centered above the word)
            let top = rect.top - tooltipRect.height - 10;
            let left = rect.left + (rect.width / 2) - (tooltipRect.width / 2);

            // Ensure it doesn't go off screen
            if (left < 10) left = 10;
            if (left + tooltipRect.width > window.innerWidth - 10) {
                left = window.innerWidth - tooltipRect.width - 10;
            }

            // If too close to top, show below
            if (top < 10) {
                top = rect.bottom + 10;
                tooltip.classList.add('below');
            } else {
                tooltip.classList.remove('below');
            }

            tooltip.style.top = `${top}px`;
            tooltip.style.left = `${left}px`;
        }

        // Auto hide after 3 seconds
        setTimeout(() => {
            el.classList.remove('show-translation');
        }, 3000);
    }

    getSettings() {
        return {
            voiceName: this.voiceSelect.value,
            rate: parseFloat(this.rateSlider.value),
            pauseMs: parseInt(this.pauseSlider.value)
        };
    }

    toggleProgressBar(show) {
        if (this.progressBarWrapper) {
            this.progressBarWrapper.style.visibility = show ? 'visible' : 'hidden';
            this.progressBarWrapper.style.opacity = show ? '1' : '0';
            this.progressBarWrapper.style.transition = 'opacity 0.3s ease';
        }

    }

    saveSettings() {
        const settings = {
            rate: parseFloat(this.rateSlider.value),
            pauseMs: parseInt(this.pauseSlider.value),
            followToggle: this.followToggle.checked
        };
        AppConfig.saveSettings(settings);
    }

    loadSettings() {
        const settings = AppConfig.getSettings();

        if (settings.rate) {
            this.rateSlider.value = settings.rate;
            this.rateValue.textContent = parseFloat(settings.rate).toFixed(2) + 'x';
        }

        if (settings.pauseMs) {
            this.pauseSlider.value = settings.pauseMs;
            this.pauseValue.textContent = settings.pauseMs + 'ms';
        }

        if (settings.followToggle !== undefined) {
            this.followToggle.checked = settings.followToggle;
            this.toggleProgressBar(settings.followToggle);
        }
    }
}


document.addEventListener('DOMContentLoaded', () => {
    // Main initialization
    const ui = new UI();
    const player = new StoryPlayer(ui);

    // Listen for toggle changes to update highlight immediately if needed
    document.addEventListener('followToggleChanged', (e) => {
        if (e.detail.checked && player.isPlaying && !player.isPaused) {
            ui.highlightChunk(player.currentChunkIndex);
        }
    });

    // Interface language changed: relabel controls and voices, and show
    // vocabulary meanings in the new language
    document.addEventListener('appLanguageChanged', () => {
        ui.setControlsState(ui.controlsState);
        ui.updateVoiceList(player.voices, player.lang);
        if (player.view && !player.isPlaying) {
            ui.resetStoryText(player.originalStoryText, player.view);
        }
    });

    document.addEventListener('chunkClicked', (e) => {
        player.playFromIndex(e.detail.index);
    });

    // Wire up player controls
    ui.playBtn.addEventListener('click', () => {
        if (player.isPlaying && !player.isPaused) {
            player.pause();
        } else if (player.isPaused) {
            const { voiceName, rate, pauseMs } = ui.getSettings();
            player.resume(voiceName, rate, pauseMs);
        } else {
            cancelSpeech();
            const { voiceName, rate, pauseMs } = ui.getSettings();
            player.play(voiceName, rate, pauseMs);
        }
    });

    ui.stopBtn.addEventListener('click', () => {
        player.stop();
    });

});
