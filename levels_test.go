package main

// Automatic CEFR level check for stories. See data/README.md for the rubric.
// It measures sentence length, words outside a basic word list for the level,
// and grammar markers that belong to a higher level. It is a consistency
// check, not a substitute for a teacher or a native speaker.

import (
	"bufio"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"unicode"
)

const levelsDir = "data/levels"

// levelRule is the most a story may have and still be at a level.
type levelRule struct {
	Level       string
	AvgWords    float64  // average words (Vietnamese: syllables) per sentence
	MaxWords    int      // longest sentence
	MaxUnknown  float64  // share of words outside the word lists up to this level
	BlockedBy   []string // grammar markers from higher levels
	markerLevel string   // level the markers in BlockedBy belong to
}

type langRubric struct {
	Rules   []levelRule // A1 first
	Markers map[string][]*regexp.Regexp
}

func words(re ...string) []*regexp.Regexp {
	out := make([]*regexp.Regexp, len(re))
	for i, r := range re {
		out[i] = regexp.MustCompile(`(?i)(^|[^\p{L}])(` + r + `)($|[^\p{L}])`)
	}
	return out
}

var rubrics = map[string]langRubric{
	"en": {
		Rules: []levelRule{
			{Level: "A1", AvgWords: 8, MaxWords: 12, MaxUnknown: 0.05, markerLevel: "A2"},
			{Level: "A2", AvgWords: 11, MaxWords: 18, MaxUnknown: 0.05, markerLevel: "B1"},
		},
		Markers: map[string][]*regexp.Regexp{
			// Past simple, future, modals and subordinate clauses (CEFR A2)
			"A2": words(`was|were|did|had|went|saw|came|said|took|made|got|ran|sat|ate|drank|found|gave|felt|thought|bought|told|knew|left|met|slept|woke|wrote`,
				`will|going to|could|should|must|might`, `because|if|when|while|until|before`),
			// Present perfect, conditionals, relative clauses (CEFR B1)
			"B1": words(`(has|have) (\w+ed|been|done|gone|seen|taken|eaten|written|given|had)`, `would`, `, (who|which)`, `although|though|unless`),
		},
	},
	"vi": {
		Rules: []levelRule{
			{Level: "A1", AvgWords: 10, MaxWords: 15, MaxUnknown: 0.05, markerLevel: "A2"},
			{Level: "A2", AvgWords: 14, MaxWords: 22, MaxUnknown: 0.05, markerLevel: "B1"},
		},
		Markers: map[string][]*regexp.Regexp{
			// Tense and aspect words, cause, contrast, condition, comparison,
			// ability "được", passive "bị" (Bậc 2 / A2)
			"A2": words(`đã|sẽ|rồi|vì|nên|nhưng|nếu|khi|hơn|nhất|bị`, `\p{L}+ được`),
			// Concession, relative "mà", "càng ... càng" (Bậc 3 / B1)
			"B1": words(`mặc dù|tuy|mà|càng`),
		},
	},
}

// levelMetrics is what the check measured for one story.
type levelMetrics struct {
	Sentences int
	AvgWords  float64
	MaxWords  int
	Unknown   map[string]float64  // level -> share of words outside its lists
	Outside   map[string][]string // level -> the words outside its lists
	Markers   map[string][]string
	Level     string
	Why       string // the first rule that pushed it above the level below
}

var levelWordLists = map[string]map[string]bool{} // "en-A1" -> words

// wordList returns the words allowed at a level: its own list plus the lists
// of the levels below it.
func wordList(lang, level string) (map[string]bool, error) {
	key := lang + "-" + level
	if w, ok := levelWordLists[key]; ok {
		return w, nil
	}
	set := map[string]bool{}
	for _, r := range rubrics[lang].Rules {
		f, err := os.Open(filepath.Join(levelsDir, lang+"-"+r.Level+".txt"))
		if err != nil {
			return nil, err
		}
		sc := bufio.NewScanner(f)
		for sc.Scan() {
			line := sc.Text()
			if strings.HasPrefix(line, "#") {
				continue
			}
			for _, w := range tokenize(line) {
				set[strings.ToLower(w)] = true
			}
		}
		f.Close()
		if r.Level == level {
			break
		}
	}
	levelWordLists[key] = set
	return set, nil
}

func tokenize(s string) []string {
	return strings.FieldsFunc(s, func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsMark(r) && !unicode.IsDigit(r) && r != '\''
	})
}

var sentenceRe = regexp.MustCompile(`[^.!?]+[.!?]*["”’]*`)

// englishForms are the forms a word may be listed under.
func englishForms(w string) []string {
	w = strings.TrimSuffix(strings.TrimSuffix(w, "'s"), "'")
	forms := []string{w}
	add := func(f string) { forms = append(forms, f) }
	irregular := map[string]string{"had": "have", "went": "go", "saw": "see", "came": "come", "said": "say", "took": "take",
		"made": "make", "got": "get", "ran": "run", "sat": "sit", "ate": "eat", "drank": "drink", "was": "be", "were": "be",
		"did": "do", "found": "find", "gave": "give", "felt": "feel", "thought": "think", "bought": "buy", "told": "tell",
		"knew": "know", "left": "leave", "met": "meet", "slept": "sleep", "woke": "wake", "wrote": "write", "children": "child",
		"people": "person", "her": "she", "him": "he", "both": "all", "isn't": "is", "can't": "can", "cannot": "can"}
	if base, ok := irregular[w]; ok {
		add(base)
	}
	for _, suf := range []string{"s", "es", "ed", "d", "ing", "er", "est", "ly"} {
		if strings.HasSuffix(w, suf) && len(w) >= len(suf)+2 {
			stem := strings.TrimSuffix(w, suf)
			add(stem)
			add(stem + "e")
			if n := len(stem); n > 2 && stem[n-1] == stem[n-2] {
				add(stem[:n-1]) // running -> run
			}
			if strings.HasSuffix(stem, "i") {
				add(strings.TrimSuffix(stem, "i") + "y") // tries -> try
			}
		}
	}
	return forms
}

// assessLevel measures a story and returns the lowest level whose rules it meets.
func assessLevel(st Story) (levelMetrics, error) {
	rub, ok := rubrics[st.Lang]
	if !ok {
		return levelMetrics{}, fmt.Errorf("no level rubric for language %q", st.Lang)
	}
	m := levelMetrics{Unknown: map[string]float64{}, Outside: map[string][]string{}, Markers: map[string][]string{}}

	// Names: words written with a capital letter in the middle of a sentence,
	// or capitalized every time they appear
	names := map[string]bool{}
	lowerSeen := map[string]bool{}
	for _, t := range tokenize(st.Text) {
		if !unicode.IsUpper([]rune(t)[0]) {
			lowerSeen[strings.ToLower(t)] = true
		}
	}
	var sentences [][]string
	for _, line := range strings.Split(st.Text, "\n") {
		for _, s := range sentenceRe.FindAllString(line, -1) {
			toks := tokenize(s)
			if len(toks) == 0 {
				continue
			}
			for i, t := range toks {
				if i > 0 && unicode.IsUpper([]rune(t)[0]) {
					names[strings.ToLower(t)] = true
				}
			}
			sentences = append(sentences, toks)
		}
	}
	list, err := wordList(st.Lang, rub.Rules[len(rub.Rules)-1].Level)
	if err != nil {
		return m, err
	}
	for _, t := range tokenize(st.Text) {
		w := strings.ToLower(t)
		if !lowerSeen[w] && !list[w] {
			names[w] = true
		}
	}
	// Words glossed in the story's vocabulary list are taught, not unknown
	glossed := map[string]bool{}
	for _, v := range st.Vocabulary {
		for _, f := range append([]string{v.Word}, v.Forms...) {
			for _, t := range tokenize(f) {
				glossed[strings.ToLower(t)] = true
			}
		}
	}

	total := 0
	for _, s := range sentences {
		total += len(s)
		if len(s) > m.MaxWords {
			m.MaxWords = len(s)
		}
	}
	m.Sentences = len(sentences)
	if m.Sentences > 0 {
		m.AvgWords = float64(total) / float64(m.Sentences)
	}

	text := strings.Join(strings.Fields(st.Text), " ")
	for lvl, res := range rub.Markers {
		for _, re := range res {
			for _, match := range re.FindAllStringSubmatch(text, -1) {
				m.Markers[lvl] = append(m.Markers[lvl], strings.ToLower(match[2]))
			}
		}
	}

	if st.Lang == "en" {
		// Regular past tense: an -ed word that is not itself a listed word but
		// whose stem is, and is not an adjective after be/feel/look/get.
		all, err := wordList("en", rub.Rules[len(rub.Rules)-1].Level)
		if err != nil {
			return m, err
		}
		linking := map[string]bool{"is": true, "am": true, "are": true, "be": true, "feel": true, "feels": true,
			"look": true, "looks": true, "get": true, "gets": true, "very": true, "so": true}
		for _, s := range sentences {
			for i, t := range s {
				w := strings.ToLower(t)
				if !strings.HasSuffix(w, "ed") || len(w) < 5 || all[w] || (i > 0 && linking[strings.ToLower(s[i-1])]) {
					continue
				}
				for _, f := range englishForms(w)[1:] {
					if all[f] {
						m.Markers["A2"] = append(m.Markers["A2"], w)
						break
					}
				}
			}
		}
	}

	m.Level = "B1"
	for _, r := range rub.Rules {
		list, err := wordList(st.Lang, r.Level)
		if err != nil {
			return m, err
		}
		unknown, counted := 0, 0
		for _, s := range sentences {
			for _, t := range s {
				w := strings.ToLower(t)
				if names[w] || glossed[w] || unicode.IsDigit([]rune(w)[0]) {
					continue
				}
				counted++
				known := list[w]
				if st.Lang == "en" && !known {
					for _, f := range englishForms(w) {
						if list[f] || glossed[f] {
							known = true
							break
						}
					}
				}
				if !known {
					unknown++
					m.Outside[r.Level] = append(m.Outside[r.Level], w)
				}
			}
		}
		if counted > 0 {
			m.Unknown[r.Level] = float64(unknown) / float64(counted)
		}
	}

	for _, r := range rub.Rules {
		var why string
		switch {
		case m.AvgWords > r.AvgWords:
			why = fmt.Sprintf("average sentence %.1f words > %.0f", m.AvgWords, r.AvgWords)
		case m.MaxWords > r.MaxWords:
			why = fmt.Sprintf("longest sentence %d words > %d", m.MaxWords, r.MaxWords)
		case m.Unknown[r.Level] > r.MaxUnknown:
			why = fmt.Sprintf("%.0f%% words outside the %s list > %.0f%%", 100*m.Unknown[r.Level], r.Level, 100*r.MaxUnknown)
		case len(m.Markers[r.markerLevel]) > 0:
			why = fmt.Sprintf("%s grammar: %s", r.markerLevel, strings.Join(uniq(m.Markers[r.markerLevel]), ", "))
		}
		if why == "" {
			m.Level = r.Level
			return m, nil
		}
		m.Why = fmt.Sprintf("not %s: %s", r.Level, why)
		// try the next level up
		if r.Level != rub.Rules[len(rub.Rules)-1].Level {
			continue
		}
	}
	return m, nil
}

func uniq(xs []string) []string {
	seen := map[string]bool{}
	var out []string
	for _, x := range xs {
		if !seen[x] {
			seen[x] = true
			out = append(out, x)
		}
	}
	return out
}
