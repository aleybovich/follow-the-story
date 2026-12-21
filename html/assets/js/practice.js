// Practice Page - Dictation Mode
class PracticePlayer {
    constructor() {
        this.storySelect = document.getElementById("storySelect");
        this.progressBar = document.getElementById("progressBar");
        this.progressText = document.getElementById("progressText");
        this.userInput = document.getElementById("userInput");
        this.feedbackArea = document.getElementById("feedbackArea");
        this.feedbackText = document.getElementById("feedbackText");
        this.playBtn = document.getElementById("playBtn");
        this.checkBtn = document.getElementById("checkBtn");
        this.nextBtn = document.getElementById("nextBtn");
        this.voiceSelect = document.getElementById("voiceSelect");
        this.rateSlider = document.getElementById("rateSlider");
        this.rateValue = document.getElementById("rateValue");

        this.chunks = [];
        this.currentChunkIndex = 0;
        this.currentStory = null;
        this.voices = [];

        this.init();
    }

    async init() {
        await this.loadVoices(); // Must load voices first
        await this.loadStories();
        this.loadSettings();
        this.bindEvents();
    }

    async loadStories() {
        try {
            const stories = await AppConfig.getStories();

            this.storySelect.innerHTML = '';
            stories.forEach(story => {
                const option = document.createElement('option');
                option.value = story.id;
                option.textContent = story.title;
                this.storySelect.appendChild(option);
            });

            // Load saved story or first story
            if (stories.length > 0) {
                const savedStory = AppConfig.getCurrentStory();
                if (savedStory && stories.some(s => s.id === savedStory)) {
                    this.storySelect.value = savedStory;
                    this.loadStory(savedStory);
                } else {
                    this.loadStory(stories[0].id);
                }
            }
        } catch (error) {
            console.error('Failed to load stories:', error);
        }
    }

    get lang() {
        return this.currentStory ? this.currentStory.lang : '';
    }

    async loadStory(id) {
        try {
            const response = await fetch(`/stories/${encodeURIComponent(id)}`);
            if (!response.ok) throw new Error('Failed to fetch story');
            const story = await response.json();

            this.currentStory = story;

            // Chunk the story text into sentences, using the story's language rules
            this.chunks = parseChunks(story.text, story.lang);

            // Typing happens in the story language (keyboard and spell-check hints)
            setTextLang(this.userInput, story.lang);
            setTextLang(this.feedbackText, story.lang);
            this.updateVoiceList();

            this.currentChunkIndex = 0;
            this.updateProgress();
            this.resetUI();
            // Don't auto-play - wait for user to click Listen

            // Save current story
            AppConfig.setCurrentStory(story.id);
        } catch (error) {
            console.error('Failed to load story:', error);
        }
    }

    loadVoices() {
        return new Promise((resolve) => {
            const populateVoices = () => {
                this.voices = speechSynthesis.getVoices();
                if (this.voices.length === 0) {
                    // Voices not ready yet, wait for event
                    return;
                }
                this.updateVoiceList();
                resolve();
            };

            if (speechSynthesis.onvoiceschanged !== undefined) {
                speechSynthesis.onvoiceschanged = populateVoices;
            }
            populateVoices();

            // Fallback in case voices are already loaded or event never fires
            setTimeout(() => resolve(), 500);
        });
    }

    // Voices for the current story's language first, with the saved choice for it
    updateVoiceList() {
        if (!this.lang) return;
        fillVoiceSelect(this.voiceSelect, this.voices, this.lang, AppConfig.getVoiceFor(this.lang));
    }

    loadSettings() {
        const settings = AppConfig.getSettings();
        if (settings.rate) {
            this.rateSlider.value = settings.rate;
            this.rateValue.textContent = parseFloat(settings.rate).toFixed(2) + 'x';
        }
    }

    saveSettings() {
        AppConfig.saveSettings({ rate: parseFloat(this.rateSlider.value) });
    }

    bindEvents() {
        this.storySelect.addEventListener('change', (e) => {
            if (e.target.value) {
                this.loadStory(e.target.value);
            }
        });

        this.playBtn.addEventListener('click', () => this.playCurrentChunk());
        this.checkBtn.addEventListener('click', () => this.checkAnswer());
        this.nextBtn.addEventListener('click', () => this.nextChunk());

        this.rateSlider.addEventListener('input', (e) => {
            this.rateValue.textContent = parseFloat(e.target.value).toFixed(2) + 'x';
            this.saveSettings();
        });

        this.voiceSelect.addEventListener('change', () => {
            if (this.lang) AppConfig.setVoiceFor(this.lang, this.voiceSelect.value);
        });

        document.addEventListener('appLanguageChanged', () => this.updateVoiceList());

        // Enter key to check
        this.userInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (this.nextBtn.style.display !== 'none') {
                    this.nextChunk();
                } else {
                    this.checkAnswer();
                }
            }
        });
    }

    playCurrentChunk() {
        if (this.currentChunkIndex >= this.chunks.length) return;

        speechSynthesis.cancel();
        this.playBtn.disabled = true;

        const utterance = makeUtterance(this.chunks[this.currentChunkIndex], this.lang,
            this.voices, this.voiceSelect.value, parseFloat(this.rateSlider.value));

        utterance.onend = () => {
            this.playBtn.disabled = false;
            this.checkBtn.style.display = '';  // Show check after chunk plays
        };

        speechSynthesis.speak(utterance);
    }

    checkAnswer() {
        const userText = this.userInput.value.trim();
        const correctText = this.chunks[this.currentChunkIndex];

        // Compare words
        const userWords = splitWords(userText);
        const correctWords = splitWords(correctText);

        // Build highlighted feedback
        let feedbackHtml = '';
        let allCorrect = true;
        let marksOff = false;

        correctWords.forEach((correctWord, i) => {
            const result = compareWords(userWords[i] || '', correctWord, this.lang);

            if (result === 'correct') {
                feedbackHtml += `<span class="word-correct">${escapeHtml(correctWord)}</span> `;
            } else if (result === 'marks') {
                // Right word, wrong accents or tones: accepted with a warning
                feedbackHtml += `<span class="word-marks">${escapeHtml(correctWord)}</span> `;
                marksOff = true;
            } else {
                feedbackHtml += `<span class="word-incorrect">${escapeHtml(correctWord)}</span> `;
                allCorrect = false;
            }
        });

        // Show extra words user typed
        if (userWords.length > correctWords.length) {
            for (let i = correctWords.length; i < userWords.length; i++) {
                feedbackHtml += `<span class="word-extra">${escapeHtml(userWords[i])}</span> `;
            }
            allCorrect = false;
        }

        if (marksOff) {
            feedbackHtml += `<div class="marks-warning">${escapeHtml(t('practice_marks_warning'))}</div>`;
        }

        this.feedbackText.innerHTML = feedbackHtml;
        this.userInput.style.display = 'none';  // Hide textarea
        this.feedbackArea.style.display = '';   // Show feedback
        this.feedbackArea.className = allCorrect ? 'feedback-overlay feedback-correct' : 'feedback-overlay feedback-incorrect';

        // Disable listen button, hide check, show next
        this.playBtn.disabled = true;
        this.checkBtn.style.display = 'none';
        this.nextBtn.style.display = '';
    }

    nextChunk() {
        this.currentChunkIndex++;

        if (this.currentChunkIndex >= this.chunks.length) {
            // Completed all chunks
            this.feedbackText.innerHTML = '';
            const done = document.createElement('strong');
            done.textContent = t('practice_complete');
            this.feedbackText.appendChild(done);
            this.feedbackArea.className = 'feedback-overlay feedback-complete';
            this.feedbackArea.style.display = '';
            this.playBtn.disabled = true;
            this.nextBtn.style.display = 'none';
            this.checkBtn.style.display = 'none';
            return;
        }

        this.updateProgress();
        this.resetUI();
        this.playCurrentChunk();
    }

    updateProgress() {
        const progress = this.chunks.length > 0
            ? Math.round((this.currentChunkIndex / this.chunks.length) * 100)
            : 0;
        this.progressBar.value = progress;
        this.progressText.textContent = `${this.currentChunkIndex + 1} / ${this.chunks.length}`;
    }

    resetUI() {
        this.userInput.value = '';
        this.userInput.style.display = '';  // Show textarea
        this.userInput.focus();
        this.feedbackArea.style.display = 'none';  // Hide feedback
        this.checkBtn.style.display = 'none';  // Hidden until chunk plays
        this.nextBtn.style.display = 'none';
        this.playBtn.disabled = false;
    }
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    new PracticePlayer();
});
