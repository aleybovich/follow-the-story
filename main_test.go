package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestLoadStoriesFromRepoData(t *testing.T) {
	list, err := loadStories(storiesDir)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) == 0 {
		t.Fatal("no stories loaded")
	}
}

func TestLoadStoriesRejectsBadData(t *testing.T) {
	cases := map[string]string{
		"wrong lang":   `[{"id":"a","title":"A","lang":"vi","text":"x"}]`,
		"missing id":   `[{"title":"A","text":"x"}]`,
		"duplicate id": `[{"id":"a","title":"A","text":"x"},{"id":"a","title":"B","text":"y"}]`,
	}
	for name, body := range cases {
		dir := t.TempDir()
		if err := os.WriteFile(filepath.Join(dir, "en.json"), []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
		if _, err := loadStories(dir); err == nil {
			t.Errorf("%s: expected an error", name)
		}
	}
}

func TestLoadStoriesDefaultsLangFromFileName(t *testing.T) {
	dir := t.TempDir()
	body := `[{"id":"vi-a","title":"Một ngày vui","text":"Nam sống ở Đà Nẵng."}]`
	if err := os.WriteFile(filepath.Join(dir, "vi.json"), []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
	list, err := loadStories(dir)
	if err != nil {
		t.Fatal(err)
	}
	if list[0].Lang != "vi" {
		t.Errorf("lang = %q, want vi", list[0].Lang)
	}
}
