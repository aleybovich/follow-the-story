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

The server refuses to start if a story or translation uses a language code
that is not in `languages.json`, or if ids repeat. `go test ./...` checks the data.
