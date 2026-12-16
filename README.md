# Kanji Draw

Draw a kanji you don't recognise and find out what it is: https://rbxxaxa.github.io/mira-kanji-draw/

- Matches 6,414 kanji and lists the closest first. Stroke order, stroke direction, joined strokes and a missing stroke
  are all tolerated. "In order" makes order count. "Shape", the default, ignores the strokes and compares only the
  finished picture.
- Tapping a match shows its stroke order, meanings, readings and common words, with links to Jisho and Takoboto.
- With nothing drawn, the start screen shows your last 500 drawings, newest first. Only the strokes are kept, on the device.
  Tapping a drawing puts it back on the pad and searches again.
- Everything runs on the device. Add it to the iPhone home screen (Share, Add to Home Screen), open it once while
  online, and it keeps working with no connection.

## How matching works

1. **A small neural network looks at the drawing as a picture** (`src/network.js`) and says how likely each of the 6,414
   kanji is. It sees only where the lines are and which way they run, so stroke order and how the lines were split into
   strokes make no difference. The 80 most likely kanji go on to the next step.
2. **Each of those is compared with the drawing** (`src/recogniser.js`). Strokes and In order pair the drawn strokes with
   the kanji's strokes at the lowest total cost (Hungarian algorithm), allowing joined, split and missing strokes, then
   nudge the kanji towards the drawing and score it again. Every mode also compares the ink: about 70 evenly spaced
   points on each side look for their nearest partners, and the kanji is stretched and gently bent to fit. What still
   doesn't line up is the cost. This gives the quick results, which show first.
3. **Each one is redrawn onto the drawing**: every stroke may move, turn and change size, from two different starting points
   (one in Shape mode), followed by a last gentle bend. The score counts what still doesn't line up and how far the strokes
   had to go. This gives the final order.

What the network said counts in both lists, next to the measures from the comparison. How much each one counts (`QUICK` and
`W`) was fitted on distorted drawings.

Everything runs in a worker in short slices, so the page never waits for it and a new stroke cuts it short. The final list
should be there within 0.2 seconds of a stroke. `src/simd.js` does the busiest loops in WebAssembly (with plain loops as the
fallback), `src/helper.js` runs in up to three more workers that share the redrawing, and `src/worker.js` stops redrawing
150 ms after the stroke and ranks what it has, most likely kanji first.

## How the network was trained

KanjiVG has each kanji in one shape, as it's written by hand. In print some strokes look different: the stroke at the top
right of 派 is short and steep by hand, but long and almost level in print, and many people draw it that way. So the
network learned from KanjiVG and eight fonts. `training/` has the scripts:

1. `lines.py` thins every kanji of a font down to lines, and `strokes.cjs` redraws KanjiVG's strokes in that font's shape, so
   that each shape comes with real strokes. `parts.py` finds which strokes belong to which part of a kanji.
2. `forms.py` collects all those shapes, about 109,000, and `train.py` trains on endless distorted copies of them, made on
   the graphics card: parts and strokes move, turn and change size, strokes get joined or left out, and the whole drawing
   is bent, stretched and tilted.
3. `export.py` writes `docs/network.bin`, with every weight rounded to one byte.
4. `drawings.cjs` makes drawings for fitting the weights and for the tests, with another distortion program (`distort.cjs`).
   The test drawings also use four fonts that the network never saw. `measure.cjs` and `weights.py` fit the weights, write
   them into `src/recogniser.js` and print the test results.

The scripts read and write their data in the folder they are run from. They need Python with PyTorch, NumPy and Pillow, an
NVIDIA graphics card, and the font files.

## Working on it

`src/` is the app, `docs/` is the built copy that GitHub Pages serves.

- `node tools/build.mjs` copies `src/` to `docs/` and stamps the offline cache with a new version. The small hash under the
  buttons is the last commit that changed `src/` or `tools/`, so commit those first, then build and commit `docs/`.
- `KANJI_SRC=<folder> node tools/build-data.mjs` rebuilds the data. The folder needs `kanjivg-*.xml.gz`,
  `kanjidic2-en-*.json.tgz` (jmdict-simplified), `JMdict_e.gz`, and `kanji-data.json` (davidluzgouveia/kanji-data).
- `python tools/icons.py` redraws the icons (needs Pillow).
- `node test/samples.cjs` runs the hand-drawn samples through the whole search, and checks the network's WebAssembly.
- `node test/simd.cjs` checks the WebAssembly loops against plain ones.
- `node test/update.mjs` checks that an installed older version updates itself, downloading only what changed.
- `node test/browser.mjs <url>` runs the app in headless Chrome at iPhone size, including offline and the 0.2 second limit.

## Data and licences

The files in `docs/*.json` and the icons are derived from these sources and stay under their licences:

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
