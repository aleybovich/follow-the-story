const translations = {
    en: {
        // Help Page
        title: "How to Use",
        back_btn: "← Back to Player",
        listening_title: "Listening",
        listening_desc: "Click the <strong>Play</strong> button to start reading the story. The text will highlight as it is spoken. You can <strong>Pause</strong> or <strong>Stop</strong> at any time.",
        touch_title: "Touch-to-Play",
        touch_desc: "Tap or click on <strong>any sentence</strong> in the text to hear just that sentence. The player will read it and then pause, allowing you to study it at your own pace.",
        follow_title: "Follow Mode",
        follow_desc: "Use the <strong>Follow</strong> toggle to turn highlighting on or off. When on, the page will automatically scroll to keep the current sentence in view.",
        settings_title: "Settings",
        settings_desc: "Open the menu (top right) to change the <strong>Voice</strong>, adjust the <strong>Reading Speed</strong>, or change the <strong>Pause Duration</strong> between sentences.",
        enjoy: "Enjoy your story!",
        start_btn: "Start Listening",

        // Player / Settings
        settings_header: "Settings",
        select_story: "Select Story",
        voice_label: "Voice",
        speed_label: "Reading Speed",
        pause_label: "Pause Between Sentences",
        follow_label: "Follow Text",
        help_btn: "Help & Guide",
        language_label: "Language"
    },
    vi: {
        // Help Page
        title: "Hướng dẫn sử dụng",
        back_btn: "← Quay lại",
        listening_title: "Nghe đọc",
        listening_desc: "Nhấn nút <strong>Phát</strong> để bắt đầu đọc truyện. Văn bản sẽ được tô sáng khi đọc. Bạn có thể <strong>Tạm dừng</strong> hoặc <strong>Dừng</strong> bất cứ lúc nào.",
        touch_title: "Chạm để nghe",
        touch_desc: "Chạm hoặc nhấp vào <strong>bất kỳ câu nào</strong> trong văn bản để nghe riêng câu đó. Trình phát sẽ đọc câu đó rồi tạm dừng, cho phép bạn học theo tốc độ của riêng mình.",
        follow_title: "Chế độ Theo dõi",
        follow_desc: "Sử dụng nút chuyển <strong>Theo dõi</strong> để bật hoặc tắt tô sáng. Khi bật, trang sẽ tự động cuộn để giữ câu hiện tại trong tầm nhìn.",
        settings_title: "Cài đặt",
        settings_desc: "Mở menu (trên cùng bên phải) để thay đổi <strong>Giọng đọc</strong>, điều chỉnh <strong>Tốc độ đọc</strong> hoặc thay đổi <strong>Thời gian tạm dừng</strong> giữa các câu.",
        enjoy: "Chúc bạn nghe truyện vui vẻ!",
        start_btn: "Bắt đầu nghe",

        // Player / Settings
        settings_header: "Cài đặt",
        select_story: "Chọn truyện",
        voice_label: "Giọng đọc",
        speed_label: "Tốc độ đọc",
        pause_label: "Thời gian nghỉ giữa câu",
        follow_label: "Theo dõi văn bản",
        help_btn: "Hướng dẫn sử dụng",
        language_label: "Ngôn ngữ"
    }
};

function updateLanguage(lang) {
    const elements = document.querySelectorAll('[data-i18n]');
    elements.forEach(el => {
        const key = el.getAttribute('data-i18n');
        if (translations[lang] && translations[lang][key]) {
            el.innerHTML = translations[lang][key];
        }
    });
    localStorage.setItem('app-language', lang);

    // Update dropdown if it exists on this page
    const langSelect = document.getElementById('langSelect');
    if (langSelect) {
        langSelect.value = lang;
    }
}

function initLocalization() {
    // Load saved language or detect browser language or default to English
    let defaultLang = 'en';
    const browserLang = navigator.language.split('-')[0];
    if (translations[browserLang]) {
        defaultLang = browserLang;
    }

    const savedLang = localStorage.getItem('app-language') || defaultLang;
    updateLanguage(savedLang);

    const langSelect = document.getElementById('langSelect');
    if (langSelect) {
        langSelect.addEventListener('change', (e) => {
            updateLanguage(e.target.value);
        });
    }
}

document.addEventListener('DOMContentLoaded', initLocalization);
