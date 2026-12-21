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

// Story is one reading text. Lang is a BCP 47 code (e.g. "en", "vi") for the
// language the story is written in. Translations maps a target language code
// to a glossary of story-language words and their meanings.
type Story struct {
	ID           string                       `json:"id"`
	Title        string                       `json:"title"`
	Lang         string                       `json:"lang"`
	Text         string                       `json:"text"`
	Translations map[string]map[string]string `json:"translations,omitempty"`
}

type TemplateData struct {
	BuildNum  string
	BuildTime string
}

var (
	stories       []Story
	mu            sync.RWMutex
	buildNum      string
	buildTime     string
	pageTemplates map[string]*template.Template
)

// storiesDir holds one JSON file per story language, named <lang>.json
// (e.g. en.json, vi.json). Each file is an array of stories in that language.
const storiesDir = "data/stories"

func loadStories(dir string) ([]Story, error) {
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
			if st.Lang != fileLang {
				return nil, fmt.Errorf("%s: story %q has lang %q, expected %q", file, st.ID, st.Lang, fileLang)
			}
			if st.ID == "" || st.Title == "" || strings.TrimSpace(st.Text) == "" {
				return nil, fmt.Errorf("%s: story #%d needs id, title and text", file, i+1)
			}
			if seen[st.ID] {
				return nil, fmt.Errorf("%s: duplicate story id %q", file, st.ID)
			}
			seen[st.ID] = true
		}
		all = append(all, list...)
	}
	if len(all) == 0 {
		return nil, fmt.Errorf("no stories found in %s", dir)
	}
	return all, nil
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
	data := TemplateData{BuildNum: buildNum, BuildTime: buildTime}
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
		tmpl, err := template.ParseFiles("html/base.html", "html/"+page)
		if err != nil {
			log.Fatalf("Failed to parse template %s: %v", page, err)
		}
		pageTemplates[page] = tmpl
	}

	loaded, err := loadStories(storiesDir)
	if err != nil {
		log.Fatalf("Failed to load stories: %v", err)
	}
	stories = loaded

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
