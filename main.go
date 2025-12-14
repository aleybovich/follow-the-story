package main

import (
	"context"
	"encoding/json"
	"fmt"
	"html/template"
	"io"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"sync"
	"syscall"
	"time"
)

type Story struct {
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

func loadStories() error {
	file, err := os.Open("data/stories.json")
	if err != nil {
		return err
	}
	defer file.Close()

	bytes, err := io.ReadAll(file)
	if err != nil {
		return err
	}

	return json.Unmarshal(bytes, &stories)
}

func getStoriesHandler(w http.ResponseWriter, r *http.Request) {
	mu.RLock()
	defer mu.RUnlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(stories)
}

func getStoryHandler(w http.ResponseWriter, r *http.Request) {
	mu.RLock()
	defer mu.RUnlock()

	// Extract title from URL path
	// Assuming /stories/{title}
	path := r.URL.Path
	title := filepath.Base(path)

	for _, story := range stories {
		if story.Title == title {
			w.Header().Set("Content-Type", "application/json")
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

	if err := loadStories(); err != nil {
		log.Fatalf("Failed to load stories: %v", err)
	}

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
	fmt.Printf("Open http://localhost:%s/play.html to play\n", port)
	if err := server.ListenAndServe(); err != http.ErrServerClosed {
		log.Fatal(err)
	}
	log.Println("Server stopped gracefully")
}
