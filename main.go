package main

import (
	"context"
	"encoding/json"
	"fmt"
	"html/template"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"syscall"
	"time"
)

// Language describes a language code used anywhere in the story data.
// Every code used by a story, a title translation or a vocabulary
// translation must be listed in data/languages.json.
type Language struct {
	Code       string `json:"code"`           // BCP 47 code, e.g. "en", "vi"
	Name       string `json:"name"`           // English name, e.g. "Vietnamese"
	NativeName string `json:"nativeName"`     // name in the language itself
	Flag       string `json:"flag,omitempty"` // emoji flag shown before the name, optional
	Dir        string `json:"dir"`            // "ltr" or "rtl"
}

// VocabEntry is a new or difficult word or phrase from a story, written in
// the story's language, with its meaning in one or more learner languages.
type VocabEntry struct {
	Word         string            `json:"word"`
	POS          string            `json:"pos,omitempty"`   // part of speech, optional
	Forms        []string          `json:"forms,omitempty"` // spellings to highlight; defaults to Word
	Translations map[string]string `json:"translations"`    // learner language code -> meaning
}

// Chapter is one part of a longer story. Its vocabulary adds to the story's.
type Chapter struct {
	Title             string            `json:"title"`
	TitleTranslations map[string]string `json:"titleTranslations,omitempty"`
	Text              string            `json:"text"`
	Vocabulary        []VocabEntry      `json:"vocabulary,omitempty"`
}

// Story is one reading text written in Lang: either a single Text, or
// Chapters, each with its own title and text.
type Story struct {
	ID                string            `json:"id"`
	Lang              string            `json:"lang"`
	Level             string            `json:"level,omitempty"` // e.g. "A1", optional
	Title             string            `json:"title"`
	TitleTranslations map[string]string `json:"titleTranslations,omitempty"`
	Text              string            `json:"text,omitempty"`
	Chapters          []Chapter         `json:"chapters,omitempty"`
	Vocabulary        []VocabEntry      `json:"vocabulary,omitempty"` // for the whole story
}

// Parts returns the story's chapters, or its text as a single chapter. Each
// part's vocabulary includes the story-wide vocabulary.
func (st Story) Parts() []Chapter {
	if len(st.Chapters) == 0 {
		return []Chapter{{Title: st.Title, TitleTranslations: st.TitleTranslations, Text: st.Text, Vocabulary: st.Vocabulary}}
	}
	parts := make([]Chapter, len(st.Chapters))
	for i, ch := range st.Chapters {
		ch.Vocabulary = append(append([]VocabEntry{}, st.Vocabulary...), ch.Vocabulary...)
		parts[i] = ch
	}
	return parts
}

type TemplateData struct {
	BuildNum  string
	BuildTime string
	Page      string // template file of the page, e.g. "study.html"
}

var (
	languages     []Language
	stories       []Story
	mu            sync.RWMutex
	buildNum      string
	buildTime     string
	pageTemplates map[string]*template.Template
)

const (
	languagesFile = "data/languages.json"
	// storiesDir holds one JSON file per story language, named <lang>.json
	// (e.g. en.json, vi.json). Each file is an array of stories in that language.
	storiesDir = "data/stories"
)

func loadLanguages(file string) ([]Language, error) {
	data, err := os.ReadFile(file)
	if err != nil {
		return nil, err
	}
	var list []Language
	if err := json.Unmarshal(data, &list); err != nil {
		return nil, fmt.Errorf("%s: %w", file, err)
	}
	seen := make(map[string]bool)
	for i, l := range list {
		if l.Code == "" || l.Name == "" || l.NativeName == "" {
			return nil, fmt.Errorf("%s: language #%d needs code, name and nativeName", file, i+1)
		}
		if l.Dir != "ltr" && l.Dir != "rtl" {
			return nil, fmt.Errorf("%s: language %q dir must be ltr or rtl", file, l.Code)
		}
		if seen[l.Code] {
			return nil, fmt.Errorf("%s: duplicate language %q", file, l.Code)
		}
		seen[l.Code] = true
	}
	return list, nil
}

func loadStories(dir string, langs []Language) ([]Story, error) {
	known := make(map[string]bool)
	for _, l := range langs {
		known[l.Code] = true
	}
	checkLang := func(file, where, code string) error {
		if !known[code] {
			return fmt.Errorf("%s: %s uses language %q, which is not in %s", file, where, code, languagesFile)
		}
		return nil
	}

	files, err := filepath.Glob(filepath.Join(dir, "*.json"))
	if err != nil {
		return nil, err
	}
	sort.Strings(files)

	var all []Story
	seen := make(map[string]bool)
	for _, file := range files {
		fileLang := strings.TrimSuffix(filepath.Base(file), ".json")

		data, err := os.ReadFile(file)
		if err != nil {
			return nil, err
		}
		var list []Story
		if err := json.Unmarshal(data, &list); err != nil {
			return nil, fmt.Errorf("%s: %w", file, err)
		}

		for i := range list {
			st := &list[i]
			if st.Lang == "" {
				st.Lang = fileLang
			}
			if st.ID == "" || st.Title == "" {
				return nil, fmt.Errorf("%s: story #%d needs id and title", file, i+1)
			}
			if (strings.TrimSpace(st.Text) == "") == (len(st.Chapters) == 0) {
				return nil, fmt.Errorf("%s: story %q needs either text or chapters", file, st.ID)
			}
			for n, ch := range st.Chapters {
				if strings.TrimSpace(ch.Title) == "" || strings.TrimSpace(ch.Text) == "" {
					return nil, fmt.Errorf("%s: chapter %d of %q needs title and text", file, n+1, st.ID)
				}
				for code := range ch.TitleTranslations {
					if err := checkLang(file, fmt.Sprintf("title of chapter %d of %s", n+1, st.ID), code); err != nil {
						return nil, err
					}
				}
			}
			if st.Lang != fileLang {
				return nil, fmt.Errorf("%s: story %q has lang %q, expected %q", file, st.ID, st.Lang, fileLang)
			}
			if err := checkLang(file, "story "+st.ID, st.Lang); err != nil {
				return nil, err
			}
			if seen[st.ID] {
				return nil, fmt.Errorf("%s: duplicate story id %q", file, st.ID)
			}
			seen[st.ID] = true
			if st.Level != "" && !validLevels[st.Level] {
				return nil, fmt.Errorf("%s: story %q has level %q, expected one of A1, A2, B1, B2, C1, C2", file, st.ID, st.Level)
			}
			for code := range st.TitleTranslations {
				if err := checkLang(file, "title of "+st.ID, code); err != nil {
					return nil, err
				}
			}
			var vocab []VocabEntry
			for _, p := range st.Parts() {
				vocab = append(vocab, p.Vocabulary...)
			}
			for _, v := range vocab {
				if strings.TrimSpace(v.Word) == "" || len(v.Translations) == 0 {
					return nil, fmt.Errorf("%s: story %q has a vocabulary entry without word or translations", file, st.ID)
				}
				for code := range v.Translations {
					if err := checkLang(file, fmt.Sprintf("vocabulary %q in %s", v.Word, st.ID), code); err != nil {
						return nil, err
					}
				}
			}
		}
		all = append(all, list...)
	}
	if len(all) == 0 {
		return nil, fmt.Errorf("no stories found in %s", dir)
	}
	return all, nil
}

var validLevels = map[string]bool{"A1": true, "A2": true, "B1": true, "B2": true, "C1": true, "C2": true}

func getLanguagesHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	json.NewEncoder(w).Encode(languages)
}

// getStoriesHandler returns all stories, or only those in one language with
// ?lang=xx.
func getStoriesHandler(w http.ResponseWriter, r *http.Request) {
	mu.RLock()
	defer mu.RUnlock()

	result := stories
	if lang := r.URL.Query().Get("lang"); lang != "" {
		result = []Story{}
		for _, st := range stories {
			if st.Lang == lang {
				result = append(result, st)
			}
		}
	}

	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	json.NewEncoder(w).Encode(result)
}

func getStoryHandler(w http.ResponseWriter, r *http.Request) {
	mu.RLock()
	defer mu.RUnlock()

	// Path is /stories/{id}
	id := strings.TrimPrefix(r.URL.Path, "/stories/")

	for _, story := range stories {
		if story.ID == id {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			json.NewEncoder(w).Encode(story)
			return
		}
	}

	http.Error(w, "Story not found", http.StatusNotFound)
}

func renderTemplate(w http.ResponseWriter, pageName string) {
	data := TemplateData{BuildNum: buildNum, BuildTime: buildTime, Page: pageName}
	tmpl, ok := pageTemplates[pageName]
	if !ok {
		http.Error(w, "Template not found", http.StatusNotFound)
		return
	}
	err := tmpl.ExecuteTemplate(w, pageName, data)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		log.Printf("Template error: %v", err)
	}
}

func main() {
	// Get build info from environment or use defaults
	buildNum = os.Getenv("BUILD_NUM")
	if buildNum == "" {
		buildNum = fmt.Sprintf("%d", time.Now().Unix())
	}
	buildTime = os.Getenv("BUILD_TIME")
	if buildTime == "" {
		buildTime = time.Now().Format("Jan 02, 2006 at 15:04:05")
	}
	log.Printf("Build: %s (%s)", buildNum, buildTime)

	// Parse HTML templates - each page gets base + its own template
	pageTemplates = make(map[string]*template.Template)
	pages := []string{"study.html", "practice.html", "help.html"}

	for _, page := range pages {
		tmpl, err := template.ParseFiles("html/base.html", "html/shell.html", "html/"+page)
		if err != nil {
			log.Fatalf("Failed to parse template %s: %v", page, err)
		}
		pageTemplates[page] = tmpl
	}

	langs, err := loadLanguages(languagesFile)
	if err != nil {
		log.Fatalf("Failed to load languages: %v", err)
	}
	loaded, err := loadStories(storiesDir, langs)
	if err != nil {
		log.Fatalf("Failed to load stories: %v", err)
	}
	languages, stories = langs, loaded

	// Serve static assets (CSS, JS, images)
	fs := http.FileServer(http.Dir("./html"))

	// Handle HTML pages via templates
	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/" || r.URL.Path == "/study.html" {
			renderTemplate(w, "study.html")
			return
		}
		if r.URL.Path == "/practice.html" {
			renderTemplate(w, "practice.html")
			return
		}
		if r.URL.Path == "/help.html" {
			renderTemplate(w, "help.html")
			return
		}
		// Serve static files (assets)
		fs.ServeHTTP(w, r)
	})

	// API endpoints
	http.HandleFunc("/languages", getLanguagesHandler)
	http.HandleFunc("/stories", getStoriesHandler)
	http.HandleFunc("/stories/", getStoryHandler)

	port := "8080"
	server := &http.Server{Addr: ":" + port}

	// Handle graceful shutdown
	go func() {
		sigChan := make(chan os.Signal, 1)
		signal.Notify(sigChan, syscall.SIGINT, syscall.SIGTERM)
		<-sigChan
		log.Println("Shutting down server...")
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		server.Shutdown(ctx)
	}()

	fmt.Printf("Server starting on port %s...\n", port)
	fmt.Printf("Open http://localhost:%s/ to play\n", port)
	if err := server.ListenAndServe(); err != http.ErrServerClosed {
		log.Fatal(err)
	}
	log.Println("Server stopped gracefully")
}
