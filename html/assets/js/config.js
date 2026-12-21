// Global Configuration - Loaded before all other scripts
(function () {
    'use strict';

    // Build number is injected by template
    // window.APP_BUILD is set inline in base.html

    // Supported locales
    const supportedLocales = ['en-US', 'vi-VN', 'es-ES'];

    // Get stored language, default to en-US if not exists
    let appLang = localStorage.getItem('app-language') || 'en-US';

    // If not supported, default to en-US
    if (!supportedLocales.includes(appLang)) {
        appLang = 'en-US';
    }

    // Save and set
    localStorage.setItem('app-language', appLang);
    window.APP_LANG = appLang;

    // Settings object - loaded immediately
    const defaultSettings = {
        voiceByLang: {}, // story language -> chosen voice name
        rate: 0.8,
        pauseMs: 300,
        followToggle: true
    };

    try {
        const stored = localStorage.getItem('app-settings');
        window.APP_SETTINGS = stored ? { ...defaultSettings, ...JSON.parse(stored) } : defaultSettings;
    } catch (e) {
        window.APP_SETTINGS = defaultSettings;
    }

    // Current story id
    window.APP_STORY = localStorage.getItem('app-story') || '';

    // AppConfig object for stories caching and settings management
    window.AppConfig = {
        // Get stories - from cache if valid, otherwise fetch
        async getStories() {
            const cachedBuild = localStorage.getItem('app-build');
            const cachedStories = localStorage.getItem('app-stories');

            // If build matches and we have cached stories, use them
            if (cachedBuild === window.APP_BUILD && cachedStories) {
                try {
                    return JSON.parse(cachedStories);
                } catch (e) {
                    // Invalid JSON, fetch fresh
                }
            }

            // Fetch fresh stories
            try {
                const response = await fetch('/stories');
                if (!response.ok) throw new Error('Failed to fetch stories');
                const stories = await response.json();

                // Cache with current build number
                localStorage.setItem('app-build', window.APP_BUILD);
                localStorage.setItem('app-stories', JSON.stringify(stories));

                return stories;
            } catch (error) {
                console.error('Failed to load stories:', error);
                return [];
            }
        },

        // Save current story (by id)
        setCurrentStory(id) {
            window.APP_STORY = id;
            localStorage.setItem('app-story', id);
        },

        // Get current story
        getCurrentStory() {
            return window.APP_STORY;
        },

        // Save settings
        saveSettings(settings) {
            window.APP_SETTINGS = { ...window.APP_SETTINGS, ...settings };
            localStorage.setItem('app-settings', JSON.stringify(window.APP_SETTINGS));
        },

        // Get settings
        getSettings() {
            return window.APP_SETTINGS;
        },

        // Voice chosen for a story language (voices are per language)
        getVoiceFor(lang) {
            return (window.APP_SETTINGS.voiceByLang || {})[lang] || '';
        },

        setVoiceFor(lang, voiceName) {
            const voiceByLang = { ...(window.APP_SETTINGS.voiceByLang || {}), [lang]: voiceName };
            this.saveSettings({ voiceByLang });
        },

        // Save language
        setLanguage(lang) {
            window.APP_LANG = lang;
            localStorage.setItem('app-language', lang);
        },

        // Get language
        getLanguage() {
            return window.APP_LANG;
        }
    };
})();
