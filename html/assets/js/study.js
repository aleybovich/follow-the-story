// Helper function to parse text into sentence chunks
function parseChunks(text) {
    const regex = /[^.?!]+[.?!]?/g;
    const matches = text.match(regex);
    return matches ? matches.map(c => c.trim()).filter(c => c.length > 0) : [];
}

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
        this.originalStoryText = this.ui.storyEl.innerText.trim();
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

    populateVoices() {
        this.voices = speechSynthesis.getVoices();
        this.ui.updateVoiceList(this.voices);
    }

    async fetchStories() {
        try {
            const stories = await AppConfig.getStories();
            this.ui.updateStoryList(stories);

            // Load saved story or first story
            if (stories.length > 0) {
                const savedStory = AppConfig.getCurrentStory();
                if (savedStory && stories.some(s => s.title === savedStory)) {
                    this.loadStory(savedStory);
                } else {
                    this.loadStory(stories[0].title);
                }
            }
        } catch (error) {
            console.error('Error fetching stories:', error);
        }
    }

    async loadStory(title) {
        try {
            // Stop current playback
            this.stop();

            const response = await fetch(`/stories/${encodeURIComponent(title)}`);
            if (!response.ok) throw new Error('Failed to fetch story');
            const story = await response.json();

            this.story = story; // Store full story object
            this.originalStoryText = story.text;

            this.ui.resetStoryText(this.originalStoryText, this.story);

            // Update dropdown selection if needed (e.g. initial load)
            this.ui.storySelect.value = story.title;

            // Save current story
            AppConfig.setCurrentStory(story.title);
        } catch (error) {
            console.error('Error loading story:', error);
        }
    }

    play(voiceName, rate, pauseMs) {
        // Parse story into chunks
        this.chunks = parseChunks(this.originalStoryText);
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

        const utter = new SpeechSynthesisUtterance(chunk);
        this.currentUtterance = utter;

        const voice = this.voices.find(v => v.name === voiceName);
        if (voice) utter.voice = voice;
        utter.rate = rate;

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
            this.chunks = parseChunks(this.originalStoryText);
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
            const event = new CustomEvent('storySelected', { detail: { title: e.target.value } });
            document.dispatchEvent(event);
            this.saveSettings();
        });

        this.voiceSelect.addEventListener('change', () => {
            this.saveSettings();
        });
    }

    updateVoiceList(voices) {
        this.voiceSelect.innerHTML = '';
        const englishVoices = voices.filter(v => v.lang.startsWith('en'));
        const otherVoices = voices.filter(v => !v.lang.startsWith('en'));

        if (englishVoices.length > 0) {
            const engGroup = document.createElement('optgroup');
            engGroup.label = 'English Voices';
            englishVoices.forEach(v => {
                const option = document.createElement('option');
                option.value = v.name;
                option.textContent = `${v.name} (${v.lang})`;
                engGroup.appendChild(option);
            });
            this.voiceSelect.appendChild(engGroup);
        }

        if (otherVoices.length > 0) {
            const otherGroup = document.createElement('optgroup');
            otherGroup.label = 'Other Voices';
            otherVoices.forEach(v => {
                const option = document.createElement('option');
                option.value = v.name;
                option.textContent = `${v.name} (${v.lang})`;
                otherGroup.appendChild(option);
            });
            this.voiceSelect.appendChild(otherGroup);
        }

        // Restore selected voice if available
        const settings = AppConfig.getSettings();
        if (settings.voiceName) {
            this.voiceSelect.value = settings.voiceName;
        }
    }

    updateStoryList(stories) {
        this.storySelect.innerHTML = '';
        stories.forEach(story => {
            const option = document.createElement('option');
            option.value = story.title;
            option.textContent = story.title;
            this.storySelect.appendChild(option);
        });
    }

    setControlsState(state) {
        if (state === 'playing') {
            this.playBtnIcon.innerHTML = '<i class="fa-solid fa-pause"></i>';
            this.playBtnText.textContent = 'Pause';
            this.playBtn.className = 'button is-warning is-large';
            this.stopBtn.disabled = false;
        } else if (state === 'paused') {
            this.playBtnIcon.innerHTML = '<i class="fa-solid fa-play-pause"></i>';
            this.playBtnText.textContent = 'Resume';
            this.playBtn.className = 'button is-info is-large';
            this.stopBtn.disabled = false;
        } else if (state === 'stopped') {
            this.playBtnIcon.innerHTML = '<i class="fa-solid fa-play"></i>';
            this.playBtnText.textContent = 'Play';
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
        // Re-chunk for display to match playback chunks
        const chunks = parseChunks(originalText);

        // Get translations for current language
        // Story translations may use short codes (en, vi) or full locale (en-US, vi-VN)
        const appLang = window.APP_LANG;
        const shortLang = appLang.split('-')[0];
        const storyTranslations = storyData && storyData.translations;
        const translations = (storyTranslations && (storyTranslations[appLang] || storyTranslations[shortLang])) || {};

        this.storyEl.innerHTML = '';
        chunks.forEach((chunk, index) => {
            const span = document.createElement('span');
            span.classList.add('story-chunk');

            // Process chunk for translations
            if (Object.keys(translations).length > 0) {
                let processedChunk = chunk;
                // Sort keys by length descending to avoid partial matches
                const sortedKeys = Object.keys(translations).sort((a, b) => b.length - a.length);

                sortedKeys.forEach(word => {
                    const translation = translations[word];
                    // Case insensitive replacement, word boundary check
                    const wordRegex = new RegExp(`\\b(${word})\\b`, 'gi');
                    processedChunk = processedChunk.replace(wordRegex, (match) => {
                        return `<span class="translatable" data-translation="${translation}">${match}<span class="translation-tooltip">${translation}</span></span>`;
                    });
                });
                span.innerHTML = processedChunk;
            } else {
                span.textContent = chunk;
            }

            // Re-attach sentence click listener
            span.addEventListener('click', (e) => {
                // If the click originated from a translatable element interaction (like a tooltip toggle), maybe we stop?
                // But right click is contextmenu. Long press is touchstart/end.
                // Normal click is play.
                // Only dispatch chunkClicked if the click wasn't on a translatable element
                if (!e.target.closest('.translatable')) {
                    const event = new CustomEvent('chunkClicked', { detail: { index } });
                    document.dispatchEvent(event);
                }
            });

            this.storyEl.appendChild(span);
            this.storyEl.appendChild(document.createTextNode(' '));
        });

        // Attach listeners for translations
        const translatables = this.storyEl.querySelectorAll('.translatable');
        translatables.forEach(el => {
            el.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation(); // Prevent sentence playback
                this.toggleTranslation(el);
            });
        });

        // Hide tooltips when clicking anywhere else
        document.addEventListener('click', (e) => {
            if (!e.target.closest('.translatable')) {
                document.querySelectorAll('.translatable.show-translation').forEach(el => {
                    el.classList.remove('show-translation');
                });
            }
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
            voiceName: this.voiceSelect.value,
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
        player.loadStory(e.detail.title);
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

    // Initial setup of story text
    // ui.resetStoryText(player.originalStoryText); // Removed as it's now handled by fetchStories -> loadStory
});
