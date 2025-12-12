package main

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"sync"
)

type Story struct {
	Title string `json:"title"`
	Lang  string `json:"lang"`
	Text  string `json:"text"`
}

var (
	stories []Story
	mu      sync.RWMutex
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

func main() {
	if err := loadStories(); err != nil {
		log.Fatalf("Failed to load stories: %v", err)
	}

	// Serve static files from html directory
	fs := http.FileServer(http.Dir("./html"))

	// Handle root path to serve play.html
	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/" {
			http.ServeFile(w, r, "./html/play.html")
			return
		}
		fs.ServeHTTP(w, r)
	})

	// API endpoints
	http.HandleFunc("/stories", getStoriesHandler)
	http.HandleFunc("/stories/", getStoryHandler)

	port := "8080"
	fmt.Printf("Server starting on port %s...\n", port)
	fmt.Printf("Open http://localhost:%s/play.html to play\n", port)
	if err := http.ListenAndServe(":"+port, nil); err != nil {
		log.Fatal(err)
	}
}
