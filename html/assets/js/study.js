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
        this.originalStoryText = '';
        this.playOnce = false;
        this.currentUtterance = null;

        // Bind methods
        this.populateVoices = this.populateVoices.bind(this);
        this.speakChunk = this.speakChunk.bind(this);
        this.fetchStories = this.fetchStories.bind(this);
        this.loadStory = this.loadStory.bind(this);

        // Initialize
        speechSynthesis.onvoiceschanged = this.populateVoices;
        this.populateVoices();
        this.fetchStories();
    }

    get lang() {
        return this.story ? this.story.lang : '';
    }

    populateVoices() {
        this.voices = speechSynthesis.getVoices();
        this.ui.updateVoiceList(this.voices, this.lang);
    }

    async fetchStories() {
        try {
            const stories = await AppConfig.getStories();
            this.ui.updateStoryList(stories);

            // Load saved story or first story
            if (stories.length > 0) {
                const savedStory = AppConfig.getCurrentStory();
                if (savedStory && stories.some(s => s.id === savedStory)) {
                    this.loadStory(savedStory);
                } else {
                    this.loadStory(stories[0].id);
                }
            }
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
            this.originalStoryText = story.text;

            this.ui.resetStoryText(this.originalStoryText, this.story);
            this.ui.updateVoiceList(this.voices, story.lang);

            // Update dropdown selection if needed (e.g. initial load)
            this.ui.storySelect.value = story.id;

            // Save current story
            AppConfig.setCurrentStory(story.id);
        } catch (error) {
            console.error('Error loading story:', error);
        }
    }

    play(voiceName, rate, pauseMs) {
        // Parse story into chunks
        this.chunks = parseChunks(this.originalStoryText, this.lang);
        this.currentChunkIndex = 0;
        this.isPlaying = true;
        this.isPaused = false;
        this.playOnce = false;

        this.ui.setControlsState('playing');

        this.speakChunk(voiceName, rate, pauseMs);
    }

    pause() {
        this.isPaused = true;
        if (this.pauseTimeout) {
            clearTimeout(this.pauseTimeout);
            this.pauseTimeout = null;
        }
        speechSynthesis.pause();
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

                this.speakChunk(voiceName, rate, pauseMs);
            } else {
                // Chunk still playing, just resume
                speechSynthesis.resume();
            }
        }
    }

    stop() {
        speechSynthesis.cancel();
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

        this.ui.resetStoryText(this.originalStoryText, this.story); // Pass story object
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
            this.chunkEnded = true;
            // Ignore stale events from previous utterances
            if (this.currentUtterance !== utter) return;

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

        speechSynthesis.speak(utter);
        // Ensure we are not in a paused state from a previous pause
        speechSynthesis.resume();
    }

    playFromIndex(index) {
        // Stop current playback but don't fully reset UI state yet
        speechSynthesis.cancel();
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
        this.stopBtnText = document.getElementById("stopBtnText");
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

        this.storySelect.addEventListener('change', (e) => {
            const event = new CustomEvent('storySelected', { detail: { id: e.target.value } });
            document.dispatchEvent(event);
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
        fillVoiceSelect(this.voiceSelect, voices, storyLang, AppConfig.getVoiceFor(storyLang));
    }

    updateStoryList(stories) {
        this.storySelect.innerHTML = '';
        stories.forEach(story => {
            const option = document.createElement('option');
            option.value = story.id;
            option.textContent = story.title;
            this.storySelect.appendChild(option);
        });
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
        // Same chunking as playback, so highlights line up
        const chunks = parseChunks(originalText, lang);
        // Vocabulary meanings in the learner's (interface) language
        const vocab = vocabularyFor(storyData, window.APP_LANG);

        setTextLang(this.storyEl, lang);
        this.storyEl.innerHTML = '';
        chunks.forEach((chunk, index) => {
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

            this.storyEl.appendChild(span);
            this.storyEl.appendChild(document.createTextNode(' '));
        });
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

    document.addEventListener('storySelected', (e) => {
        player.loadStory(e.detail.id);
    });

    // Interface language changed: relabel controls and voices, and show
    // vocabulary meanings in the new language
    document.addEventListener('appLanguageChanged', () => {
        ui.setControlsState(ui.controlsState);
        ui.updateVoiceList(player.voices, player.lang);
        if (player.story && !player.isPlaying) {
            ui.resetStoryText(player.originalStoryText, player.story);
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
            speechSynthesis.cancel();
            const { voiceName, rate, pauseMs } = ui.getSettings();
            player.play(voiceName, rate, pauseMs);
        }
    });

    ui.stopBtn.addEventListener('click', () => {
        player.stop();
    });

});
