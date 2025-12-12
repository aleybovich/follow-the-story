document.addEventListener('DOMContentLoaded', () => {
    const hamburgerBtn = document.getElementById('hamburgerBtn');
    const settingsMenu = document.getElementById('settingsMenu');
    const settingsOverlay = document.getElementById('settingsOverlay');

    function toggleMenu() {
        settingsMenu.classList.toggle('open');
        settingsOverlay.classList.toggle('open');
    }

    function closeMenu() {
        settingsMenu.classList.remove('open');
        settingsOverlay.classList.remove('open');
    }

    if (hamburgerBtn) hamburgerBtn.addEventListener('click', toggleMenu);
    if (settingsOverlay) settingsOverlay.addEventListener('click', closeMenu);
});
