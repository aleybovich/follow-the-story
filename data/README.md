# Story data

- `languages.json`: every language code used in the data, with its English
  name, native name, an optional emoji `flag` shown in the language list, and
  text direction (`ltr` or `rtl`).
- `stories/<lang>.json`: an array of stories written in `<lang>`.

```json
{
  "id": "vi-mot-ngay-vui",            // unique across all files
  "lang": "vi",                       // must match the file name
  "level": "A1",                      // optional
  "title": "Một ngày vui",
  "titleTranslations": { "en": "A Happy Day" },   // optional
  "text": "Nam sống ở Đà Nẵng. ...",
  "vocabulary": [                     // optional: new or difficult words
    {
      "word": "thức dậy",             // in the story language
      "pos": "verb",                  // optional
      "forms": ["thức dậy"],          // optional spellings to highlight; defaults to word
      "translations": { "en": "to wake up" }   // learner language -> meaning
    }
  ]
}
```

A longer story has `chapters` instead of `text`. Each chapter has a `title`,
optional `titleTranslations`, its `text` and an optional `vocabulary` that adds
to the story's own:

```json
{
  "id": "vi-nam-va-lan", "lang": "vi", "level": "A2",
  "title": "Nam và Lan", "titleTranslations": { "en": "Nam and Lan" },
  "chapters": [
    { "title": "Một ngày vui", "titleTranslations": { "en": "A Happy Day" },
      "text": "...", "vocabulary": [ ... ] }
  ]
}
```

The reader can move back and forth between chapters. A story's `level` is
the level of its hardest chapter.

Story `text` is plain text (no HTML) with a simple layout:

- a blank line (`\n\n`) starts a new paragraph
- a single `\n` starts a new line in the same paragraph
- a `\t` at the start of a line indents it; use it only for a line that opens
  with the spoken words (a quote or a dialogue dash), not for one that opens
  with narration like `Lan nói: "..."`

```json
"text": "Mia walks outside and calls,\n\t“Lulu! Lulu!”\n\nLan nói: \"Chào anh!\"\nNam cười và nói: \"Anh khỏe.\""
```

Sentences never cross a line break; the layout whitespace is never read aloud
or used in practice answers.

The server refuses to start if a story or translation uses a language code
that is not in `languages.json`, or if ids repeat. `go test ./...` checks the data.

## Levels (CEFR)

Each story's `level` (A1 to C2) is checked automatically by
`go test -run TestStoryLevels -v ./...`, which prints the measurements for
every story and fails if the declared level doesn't match. A story gets the
lowest level whose rules it meets; anything above A2 is reported as B1.

| Rule | English A1 | English A2 | Vietnamese A1 (Bậc 1) | Vietnamese A2 (Bậc 2) |
|---|---|---|---|---|
| Average sentence length | ≤ 8 words | ≤ 11 words | ≤ 10 syllables | ≤ 14 syllables |
| Longest sentence | ≤ 12 words | ≤ 18 words | ≤ 15 syllables | ≤ 22 syllables |
| Words outside the level's word list | ≤ 5% | ≤ 5% | ≤ 5% | ≤ 5% |
| Grammar that pushes it up a level | past simple (had, went, -ed verbs), will / going to, could / should / must / might, because, if, when, while, until, before | present perfect, would, ", who/which" clauses, although / unless | đã, sẽ, rồi, vì, nên, nhưng, nếu, khi, hơn, nhất, bị, ability "V + được" | mặc dù, tuy, relative "mà", càng ... càng |

How the rules were chosen:

- **Grammar:** CEFR descriptors (Council of Europe), the grammar items that
  English course books and the English Grammar Profile place at A1/A2, and
  Vietnam's 6-level framework for Vietnamese (Bậc 1–6, matching A1–C2;
  Thông tư 17/2015/TT-BGDĐT), where Bậc 1 is the present with simple time
  words and Bậc 2 adds tense/aspect words, cause, contrast, condition and
  comparison.
- **Words:** `levels/<lang>-<level>.txt` are basic word lists compiled from
  common A1/A2 lists and beginner course books. They are not the official
  English Vocabulary Profile (licensed) or an official Vietnamese list.
  English words are matched with simple inflections (picks → pick); names
  and the words glossed in the story's `vocabulary` are not counted, since a
  graded reader teaches them.
- **Sentence length:** typical graded-reader limits; Vietnamese counts
  syllables because each syllable is written as a separate word.

This is a consistent, repeatable check, not an exam. A teacher or native
speaker should still read new stories, and the word lists will need words
added as more stories come in (add only words that genuinely belong to the
level).
