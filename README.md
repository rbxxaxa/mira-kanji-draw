# draw a kanji!

Draw a kanji you don't recognise and find out what it is, or look up a whole word by drawing or typing it:
https://rbxxaxa.github.io/mira-kanji-draw/

The kanji tab:

- Matches 6,414 kanji and lists the closest first. It compares the shape of the finished drawing, so stroke order, stroke
  direction and joined strokes make no difference.
- Tapping a match shows its stroke order, meanings, readings and common words, with links to Jisho and Takoboto, and
  buttons that search Jisho for words starting with, ending with or containing the kanji. The common words open in the
  dictionary tab.
- With nothing drawn, the start screen shows your last 500 drawings, newest first. Only the strokes are kept, on the device.
  Tapping a drawing puts it back on the pad and searches again.

The dictionary tab:

- Has all 219,002 words of JMdict. The text box takes kanji, kana, romaji and English, and what is drawn on the pad counts
  as the next character of the word, kana included.
- A word of two kanji takes one tap: draw the first, tap it, draw the second, and the word is already in the list. Which
  character the drawing is gets decided together with the dictionary, so 経 and then a rough 済 finds 経済.
- A `*` in the text box stands for anything: 間* starts with 間, *間 ends with it, *間* contains it and 間*く has something in
  between. It works for kanji, kana, romaji and English (`nihon*`, `econom*`), and together with a drawing. Only words that
  fit are listed.
- Lists the word itself first, then words starting with, ending with and containing it, common words first. A word's page
  shows its readings, meanings, other spellings and kanji, with links to Jisho and Takoboto.

Both:

- In a wide window the tab follows the page beside it: a kanji opens in the kanji tab and a word in the dictionary tab, also
  from a link on another page. Each tab keeps its results and its page while the other one is open.
- Everything runs on the device. Add it to the iPhone home screen (Share, Add to Home Screen), open it once while
  online, and it keeps working with no connection.

## How matching works

1. **A small neural network looks at the drawing as a picture** (`src/network.js`) and says how likely each of the 6,414
   kanji and 177 kana and signs is. The kanji tab leaves out the kana. It sees only where the lines are and which way they run, so stroke order and how the lines were split into
   strokes make no difference. The 80 most likely go on to the next step.
2. **Each of those is compared with the drawing** (`src/recogniser.js`). About 70 evenly spaced points on each side look for
   their nearest partners, and the kanji is stretched and gently bent to fit. What still doesn't line up is the cost. This
   gives the quick results, which show first.
3. **Each one is redrawn onto the drawing**: every stroke may move, turn and change size, followed by a last gentle bend.
   The score counts what still doesn't line up and how far the strokes had to go. This gives the final order.

What the network said counts in both lists, next to the measures from the comparison. How much each one counts (`QUICK` and
`W`) was fitted on distorted drawings.

Everything runs in a worker in short slices, so the page never waits for it and a new stroke cuts it short. The final list
should be there within 0.2 seconds of a stroke. `src/simd.js` does the busiest loops in WebAssembly (with plain loops as the
fallback), `src/helper.js` runs in up to three more workers that share the redrawing, and `src/worker.js` stops redrawing
150 ms after the stroke and ranks what it has, most likely kanji first.

## How the dictionary works

`tools/build-words.mjs` packs JMdict into ten compressed files (`docs/words-*.bin`, 7.4 MB), sorted from common to rare.
`src/lookup.js` is a worker that unpacks them when the dictionary tab is first opened, and `src/dictionary.js` searches them:
the spellings, the readings and the meanings are each one long text, so a search reads straight through and takes a few
hundredths of a second at most. Katakana, small kana and long vowels are evened out first, so きつて finds 切手 and koohii
finds コーヒー.

A drawing can be several characters: `dictionary.js` tries the recogniser's matches after the typed text, and weighs how likely
each match is against which words exist and how common they are. When no word fits, it falls back to the start of the text.

## How the network was trained

KanjiVG has each kanji in one shape, as it's written by hand. In print some strokes look different: the stroke at the top
right of 派 is short and steep by hand, but long and almost level in print, and many people draw it that way. So the
network learned from KanjiVG and eight fonts. `training/` has the scripts:

1. `lines.py` thins every kanji and kana of a font down to lines, and `strokes.cjs` (with `pairs.cjs`) redraws KanjiVG's strokes in
   that font's shape, so that each shape comes with real strokes. `parts.py` finds which strokes belong to which part of a
   kanji.
2. `forms.py` collects all those shapes, about 111,000, and `train.py` trains on endless distorted copies of them, made on
   the graphics card: parts and strokes move, turn and change size, strokes get joined or left out, and the whole drawing
   is bent, stretched and tilted. The network was first trained on kanji alone, then trained further with kana added.
3. `export.py` writes `docs/network.bin`, with every weight rounded to one byte.
4. `drawings.cjs` makes drawings for fitting the weights and for the tests, with another distortion program (`distort.cjs`).
   The test drawings also use four fonts that the network never saw. `measure.cjs` and `weights.py` fit the weights, write
   them into `src/recogniser.js` and print the test results. The weights in use were fitted before kana were added: fitting
   them again made no real difference.

The scripts read and write their data in the folder they are run from. They need Python with PyTorch, NumPy and Pillow, an
NVIDIA graphics card, and the font files.

## Working on it

`src/` is the app, `docs/` is the built copy that GitHub Pages serves.

- `node tools/build.mjs` copies `src/` to `docs/` and stamps the offline cache with a new version. The small hash under the
  buttons is the last commit that changed `src/` or `tools/`, so commit those first, then build and commit `docs/`.
- `KANJI_SRC=<folder> node tools/build-data.mjs` rebuilds the data for the kanji and kana, and
  `KANJI_SRC=<folder> node tools/build-words.mjs` the dictionary. The folder needs `kanjivg-*.xml.gz`,
  `kanjidic2-en-*.json.tgz` (jmdict-simplified), `JMdict_e.gz`, and `kanji-data.json` (davidluzgouveia/kanji-data).
- `python tools/icons.py` redraws the icons (needs Pillow).
- `node test/samples.cjs` runs the hand-drawn samples through the whole search, and checks the network's WebAssembly.
- `node test/simd.cjs` checks the WebAssembly loops against plain ones.
- `node test/update.mjs` checks that an installed older version updates itself, downloading only what changed.
- `node test/browser.mjs <url>` runs the app in headless Chrome at iPhone size, including offline and the 0.2 second limit.
- `node test/dictionary.mjs <url>` does the same for the dictionary tab: drawing words, typing, `*`, kana, window sizes, and how pages and tabs go together.

## Data and licences

The files in `docs/*.json`, `docs/words-*.bin` and the icons are derived from these sources and stay under their licences:

- Stroke data: [KanjiVG](https://kanjivg.tagaini.net), copyright Ulrich Apel,
  [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). Paths are rounded and simplified.
- The network (`docs/network.bin`) learned from KanjiVG's strokes and from the shapes in eight fonts under the
  [SIL Open Font License](https://openfontlicense.org): Klee One, Yomogi, Zen Kurenaido, Yusei Magic, Kiwi Maru, Zen Maru
  Gothic, Noto Sans JP and Hachi Maru Pop, all from [Google Fonts](https://github.com/google/fonts). No font is included.
- Meanings, readings and words: [KANJIDIC2](https://www.edrdg.org/wiki/index.php/KANJIDIC_Project) and
  [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project), property of the
  [Electronic Dictionary Research and Development Group](https://www.edrdg.org/), used in conformance with the Group's
  [licence](https://www.edrdg.org/edrdg/licence.html) (CC BY-SA 4.0). KANJIDIC2 was read through
  [jmdict-simplified](https://github.com/scriptin/jmdict-simplified).
- JLPT levels: [Jonathan Waller's JLPT Resources](https://www.tanos.co.uk/jlpt/), through
  [kanji-data](https://github.com/davidluzgouveia/kanji-data).
