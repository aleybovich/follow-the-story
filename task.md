# Task: Backend API & Frontend Integration

- [x] Project Restructuring
    - [x] Create `html` directory
    - [x] Move `assets` to `html/assets`
    - [x] Move and rename `test.html` to `html/play.html`
- [x] Backend Development (Go)
    - [x] Initialize Go module
    - [x] Create `main.go`
    - [x] Implement `Story` struct and `stories.json` loading
    - [x] Implement `GET /stories` endpoint
    - [x] Implement `GET /stories/{name}` endpoint
    - [x] Serve static files
- [x] Frontend Integration
    - [x] Add story selection dropdown to `html/play.html`
    - [x] Update `player.js` to fetch and populate story list
    - [x] Update `player.js` to load selected story content
- [x] Verification
    - [x] Verify API endpoints
    - [x] Verify UI integration

## New Features Implemented

- [x] Template Refactoring
    - [x] Create `base.html` master template
    - [x] Rename `play.html` to `study.html`
    - [x] Rename `player.js` to `study.js`, `player.css` to `study.css`
    - [x] Move story dropdown to page header
    - [x] Add Practice button to Study page

- [x] Practice Page (Dictation Mode)
    - [x] Create `practice.html` template
    - [x] Create `practice.js` with TTS, word comparison, highlighting
    - [x] Create `practice.css` styles
    - [x] Repeat button (replay chunk)
    - [x] Check button (compare input, highlight errors)
    - [x] Next button (move to next chunk)
    - [x] Add Study button to Practice page
    - [x] Add i18n translations for Practice page

## Pending / Future Ideas

- [ ] More stories with translations
- [x] Language-agnostic engine (sentence splitting, word checks, vocabulary, voices)
- [x] Story language selector
- [x] Vietnamese beginner stories
- [ ] More languages and stories
- [ ] Progress tracking / bookmarks
- [ ] Offline mode