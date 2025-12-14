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
                option.value = story.title;
                option.textContent = story.title;
                this.storySelect.appendChild(option);
            });

            // Load saved story or first story
            if (stories.length > 0) {
                const savedStory = AppConfig.getCurrentStory();
                if (savedStory && stories.some(s => s.title === savedStory)) {
                    this.storySelect.value = savedStory;
                    this.loadStory(savedStory);
                } else {
                    this.loadStory(stories[0].title);
                }
            }
        } catch (error) {
            console.error('Failed to load stories:', error);
        }
    }

    async loadStory(title) {
        try {
            const response = await fetch(`/stories/${encodeURIComponent(title)}`);
            const story = await response.json();

            this.currentStory = story;

            // Chunk the story text into sentences
            const regex = /[^.?!]+[.?!]?/g;
            const matches = story.text.match(regex);
            this.chunks = matches ? matches.map(c => c.trim()).filter(c => c.length > 0) : [];

            this.currentChunkIndex = 0;
            this.updateProgress();
            this.resetUI();
            // Don't auto-play - wait for user to click Listen

            // Save current story
            AppConfig.setCurrentStory(story.title);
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
                const englishVoices = this.voices.filter(v => v.lang.startsWith('en'));

                this.voiceSelect.innerHTML = '';
                englishVoices.forEach(voice => {
                    const option = document.createElement('option');
                    option.value = voice.name;
                    option.textContent = `${voice.name} (${voice.lang})`;
                    this.voiceSelect.appendChild(option);
                });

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

    loadSettings() {
        const settings = AppConfig.getSettings();
        if (settings.rate) {
            this.rateSlider.value = settings.rate;
            this.rateValue.textContent = parseFloat(settings.rate).toFixed(2) + 'x';
        }
        if (settings.voiceName) {
            this.voiceSelect.value = settings.voiceName;
        }
    }

    saveSettings() {
        AppConfig.saveSettings({
            voiceName: this.voiceSelect.value,
            rate: parseFloat(this.rateSlider.value)
        });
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

        this.voiceSelect.addEventListener('change', () => this.saveSettings());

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

        const utterance = new SpeechSynthesisUtterance(this.chunks[this.currentChunkIndex]);
        utterance.rate = parseFloat(this.rateSlider.value);

        const selectedVoice = this.voices.find(v => v.name === this.voiceSelect.value);
        if (selectedVoice) {
            utterance.voice = selectedVoice;
        }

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
        const userWords = userText.split(/\s+/).filter(w => w.length > 0);
        const correctWords = correctText.split(/\s+/).filter(w => w.length > 0);

        // Build highlighted feedback
        let feedbackHtml = '';
        let allCorrect = true;

        correctWords.forEach((correctWord, i) => {
            const userWord = userWords[i] || '';
            const isCorrect = this.normalizeWord(userWord) === this.normalizeWord(correctWord);

            if (isCorrect) {
                feedbackHtml += `<span class="word-correct">${correctWord}</span> `;
            } else {
                feedbackHtml += `<span class="word-incorrect">${correctWord}</span> `;
                allCorrect = false;
            }
        });

        // Show extra words user typed
        if (userWords.length > correctWords.length) {
            for (let i = correctWords.length; i < userWords.length; i++) {
                feedbackHtml += `<span class="word-extra">${userWords[i]}</span> `;
            }
            allCorrect = false;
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

    normalizeWord(word) {
        // Remove punctuation and lowercase for comparison
        return word.toLowerCase().replace(/[^a-z0-9]/g, '');
    }

    nextChunk() {
        this.currentChunkIndex++;

        if (this.currentChunkIndex >= this.chunks.length) {
            // Completed all chunks
            this.feedbackText.innerHTML = '<strong>🎉 Congratulations! You completed the story!</strong>';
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
