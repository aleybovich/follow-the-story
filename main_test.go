package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

var testLangs = []Language{
	{Code: "en", Name: "English", NativeName: "English", Dir: "ltr"},
	{Code: "vi", Name: "Vietnamese", NativeName: "Tiếng Việt", Dir: "ltr"},
}

func TestLoadRepoData(t *testing.T) {
	langs, err := loadLanguages(languagesFile)
	if err != nil {
		t.Fatal(err)
	}
	list, err := loadStories(storiesDir, langs)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) == 0 {
		t.Fatal("no stories loaded")
	}
}

func writeStories(t *testing.T, name, body string) string {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
	return dir
}

func TestLoadStoriesRejectsBadData(t *testing.T) {
	cases := map[string]string{
		"wrong lang":         `[{"id":"a","title":"A","lang":"vi","text":"x"}]`,
		"missing id":         `[{"title":"A","text":"x"}]`,
		"duplicate id":       `[{"id":"a","title":"A","text":"x"},{"id":"a","title":"B","text":"y"}]`,
		"unknown vocab lang": `[{"id":"a","title":"A","text":"x","vocabulary":[{"word":"x","translations":{"ru":"икс"}}]}]`,
		"empty vocab entry":  `[{"id":"a","title":"A","text":"x","vocabulary":[{"word":"x"}]}]`,
		"unknown title lang": `[{"id":"a","title":"A","text":"x","titleTranslations":{"fr":"A"}}]`,
	}
	for name, body := range cases {
		if _, err := loadStories(writeStories(t, "en.json", body), testLangs); err == nil {
			t.Errorf("%s: expected an error", name)
		}
	}
	if _, err := loadStories(writeStories(t, "fr.json", `[{"id":"a","title":"A","text":"x"}]`), testLangs); err == nil {
		t.Error("unknown story language: expected an error")
	}
}

func TestLoadStoriesVietnamese(t *testing.T) {
	body := `[{"id":"vi-a","title":"Một ngày vui","titleTranslations":{"en":"A Happy Day"},
		"text":"Nam sống ở Đà Nẵng.","vocabulary":[{"word":"sống","translations":{"en":"to live"}}]}]`
	list, err := loadStories(writeStories(t, "vi.json", body), testLangs)
	if err != nil {
		t.Fatal(err)
	}
	if list[0].Lang != "vi" || list[0].Vocabulary[0].Translations["en"] != "to live" {
		t.Errorf("unexpected story: %+v", list[0])
	}
}

// Every vocabulary word (or listed form) must appear in its story's text.
func TestVocabularyAppearsInText(t *testing.T) {
	langs, err := loadLanguages(languagesFile)
	if err != nil {
		t.Fatal(err)
	}
	list, err := loadStories(storiesDir, langs)
	if err != nil {
		t.Fatal(err)
	}
	check := func(where, text string, vocab []VocabEntry) {
		text = strings.ToLower(text)
		for _, v := range vocab {
			forms := v.Forms
			if len(forms) == 0 {
				forms = []string{v.Word}
			}
			for _, f := range forms {
				if !strings.Contains(text, strings.ToLower(f)) {
					t.Errorf("%s: vocabulary %q not found in text", where, f)
				}
			}
		}
	}
	for _, st := range list {
		var all []string
		for _, p := range st.Parts() {
			all = append(all, p.Text)
		}
		check(st.ID, strings.Join(all, "\n"), st.Vocabulary)
		for n, ch := range st.Chapters {
			check(fmt.Sprintf("%s chapter %d", st.ID, n+1), ch.Text, ch.Vocabulary)
		}
	}
}

// Story text is plain text: paragraphs split by a blank line, lines by "\n",
// and a tab only at the start of a line (indented dialogue). No HTML.
func TestStoryTextFormat(t *testing.T) {
	langs, err := loadLanguages(languagesFile)
	if err != nil {
		t.Fatal(err)
	}
	list, err := loadStories(storiesDir, langs)
	if err != nil {
		t.Fatal(err)
	}
	for _, st := range list {
		for _, p := range st.Parts() {
			checkTextFormat(t, st.ID+" / "+p.Title, p.Text)
		}
	}
}

func checkTextFormat(t *testing.T, id, text string) {
	st := struct{ ID string }{id}
	switch {
	case strings.ContainsAny(text, "<>\r"):
		t.Errorf("%s: text must be plain text without HTML or \\r", st.ID)
	case strings.Contains(text, "\n\n\n"):
		t.Errorf("%s: use one blank line between paragraphs", st.ID)
	case text != strings.TrimSpace(text):
		t.Errorf("%s: text starts or ends with whitespace", st.ID)
	}
	for i, line := range strings.Split(text, "\n") {
		body := strings.TrimPrefix(line, "\t")
		if body != line && !strings.ContainsAny(firstRune(body), dialogueOpeners) {
			t.Errorf("%s line %d: only lines that open with spoken words (a quote or dash) are indented: %q", st.ID, i+1, line)
		}
		if strings.Contains(body, "\t") || body != strings.TrimSpace(body) {
			t.Errorf("%s line %d: tabs only at the start, no stray spaces: %q", st.ID, i+1, line)
		}
	}
}

// Characters that open spoken words: quotes and dialogue dashes.
const dialogueOpeners = "\"“„«'‘—–-"

func firstRune(s string) string {
	for _, r := range s {
		return string(r)
	}
	return ""
}

// Each story's declared level must match the automatic check (data/README.md).
func TestStoryLevels(t *testing.T) {
	langs, err := loadLanguages(languagesFile)
	if err != nil {
		t.Fatal(err)
	}
	list, err := loadStories(storiesDir, langs)
	if err != nil {
		t.Fatal(err)
	}
	order := map[string]int{"A1": 1, "A2": 2, "B1": 3}
	for _, st := range list {
		level := "A1"
		for n, p := range st.Parts() {
			m, err := assessLevel(Story{ID: st.ID, Lang: st.Lang, Text: p.Text, Vocabulary: p.Vocabulary})
			if err != nil {
				t.Fatal(err)
			}
			name := st.ID
			if len(st.Chapters) > 0 {
				name = fmt.Sprintf("%s ch%d", st.ID, n+1)
			}
			t.Logf("%-24s checked=%s avg=%.1f max=%d unknownA1=%.0f%% unknownA2=%.0f%% A2grammar=%v B1grammar=%v %s",
				name, m.Level, m.AvgWords, m.MaxWords, 100*m.Unknown["A1"], 100*m.Unknown["A2"],
				uniq(m.Markers["A2"]), uniq(m.Markers["B1"]), m.Why)
			t.Logf("    outside A1: %v", uniq(m.Outside["A1"]))
			if order[m.Level] > order[level] {
				level = m.Level
			}
		}
		// A story with chapters is at the level of its hardest chapter
		if st.Level != level {
			t.Errorf("%s: declared level %q, check says %q", st.ID, st.Level, level)
		}
	}
}
