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
    };

    try {
        const stored = localStorage.getItem('app-settings');
        window.APP_SETTINGS = stored ? { ...defaultSettings, ...JSON.parse(stored) } : defaultSettings;
    } catch (e) {
        window.APP_SETTINGS = defaultSettings;
    }

    // Old cache keys from before per-build caching of several lists
    localStorage.removeItem('app-stories');
    localStorage.removeItem('app-build');

    // Current story id
    window.APP_STORY = localStorage.getItem('app-story') || '';

    // AppConfig object for stories caching and settings management
    window.AppConfig = {
        // Fetch JSON once per build, caching it in localStorage
        async getCached(key, url) {
            const cacheKey = `app-cache-${key}`;
            try {
                const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
                if (cached && cached.build === window.APP_BUILD) return cached.data;
            } catch (e) {
                // Invalid cache, fetch fresh
            }
            try {
                const response = await fetch(url);
                if (!response.ok) throw new Error(`Failed to fetch ${url}`);
                const data = await response.json();
                localStorage.setItem(cacheKey, JSON.stringify({ build: window.APP_BUILD, data }));
                return data;
            } catch (error) {
                console.error(error);
                return [];
            }
        },

        getStories() {
            return this.getCached('stories', '/stories');
        },

        getLanguages() {
            return this.getCached('languages', '/languages');
        },

        // Language of the stories being studied (not the interface language)
        getStoryLang() {
            return localStorage.getItem('app-story-lang') || '';
        },

        setStoryLang(lang) {
            localStorage.setItem('app-story-lang', lang);
        },

        // Last story opened in each story language
        getLastStory(lang) {
            try {
                return JSON.parse(localStorage.getItem('app-last-story') || '{}')[lang] || '';
            } catch (e) {
                return '';
            }
        },

        setLastStory(lang, id) {
            let map = {};
            try {
                map = JSON.parse(localStorage.getItem('app-last-story') || '{}');
            } catch (e) {
                // start over
            }
            map[lang] = id;
            localStorage.setItem('app-last-story', JSON.stringify(map));
        },

        // Chapter the reader is on, per story id
        getChapter(id) {
            try {
                return JSON.parse(localStorage.getItem('app-chapters') || '{}')[id] || 0;
            } catch (e) {
                return 0;
            }
        },

        setChapter(id, index) {
            let map = {};
            try {
                map = JSON.parse(localStorage.getItem('app-chapters') || '{}');
            } catch (e) {
                // start over
            }
            map[id] = index;
            localStorage.setItem('app-chapters', JSON.stringify(map));
        },

        // CEFR level filter for the story list ('' = all levels)
        getStoryLevel() {
            return localStorage.getItem('app-story-level') || '';
        },

        setStoryLevel(level) {
            localStorage.setItem('app-story-level', level);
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
