# Kanji Draw

Draw a kanji you don't recognise and find out what it is: https://rbxxaxa.github.io/mira-kanji-draw/

- Matches 6,414 kanji and lists the closest first. Stroke order, stroke direction, joined strokes and a missing stroke
  are all tolerated. "In order" makes order count. "Shape" ignores the strokes and compares only the finished picture.
- Tapping a match shows its stroke order, meanings, readings and common words, with links to Jisho and Takoboto.
- Everything runs on the device. Add it to the iPhone home screen (Share, Add to Home Screen), open it once while
  online, and it keeps working with no connection.

## How matching works

`src/recogniser.js` first compares where the ink is and which way it runs against every kanji, and keeps the closest
few hundred. For each of those it pairs the drawn strokes with the kanji's strokes at the lowest total cost (Hungarian
algorithm), allowing joined, split and missing strokes, then nudges the kanji towards the drawing and scores it again.
Common kanji get a small head start.

KanjiVG has kanji as they are written by hand. A few strokes look different in print, and many people draw those: the
roof stroke at the top left of 斤, 氏 and 后 and on the right of 派 is short and steep by hand, but long and almost level in
print. Kanji with such a stroke are in the running twice, once in each form.

Shape mode, which also feeds into the other two, turns the drawing and each kanji into about 70 evenly spaced ink points
with directions. A rougher version of the same comparison first picks a few hundred kanji to look at closely. Each point
looks for its nearest partner on the other side, with gaps along a line counting less than gaps across it, so a line drawn
too long or too short still finds its own line. The kanji is stretched and then gently bent to fit the drawing, and what
still doesn't line up is the cost. One missing line costs more than the same gap spread thinly over the whole kanji, and a kanji that
had to be flattened to fit is marked down, because anything fits a straight line that way. How
the drawing was split into strokes has no effect.

Those quick results show first. Then a deeper search looks at two and a half times as many kanji and redraws each one onto
the drawing: every stroke may move, turn and change size, from two different starting points (one in Shape mode), followed
by a last gentle bend. The score counts what still doesn't line up and how far the strokes had to go. Its weights (`W`)
were fitted on distorted kanji, and the final order is half the quick search's and half the deeper one's. Everything runs
in a worker in short slices, so the page never waits for it and a new stroke cuts it short.

The final list should be there within 0.2 seconds of a stroke. `src/simd.js` does the two busiest loops in WebAssembly (with
plain loops as the fallback), `src/helper.js` runs in up to three more workers that share the redrawing, and
`src/worker.js` stops redrawing 150 ms after the stroke and ranks what it has, most likely kanji first.

## Working on it

`src/` is the app, `docs/` is the built copy that GitHub Pages serves.

- `node tools/build.mjs` copies `src/` to `docs/` and stamps the offline cache with a new version. The small hash under the
  buttons is the last commit that changed `src/` or `tools/`, so commit those first, then build and commit `docs/`.
- `KANJI_SRC=<folder> node tools/build-data.mjs` rebuilds the data. The folder needs `kanjivg-*.xml.gz`,
  `kanjidic2-en-*.json.tgz` (jmdict-simplified), `JMdict_e.gz`, and `kanji-data.json` (davidluzgouveia/kanji-data).
- `python tools/icons.py` redraws the icons (needs Pillow).
- `node test/bench.cjs` measures accuracy on distorted kanji and the hand-drawn samples.
- `node test/simd.cjs` checks the WebAssembly loops against plain ones.
- `node test/update.mjs` checks that an installed older version updates itself, downloading only what changed.
- `node test/browser.mjs <url>` runs the app in headless Chrome at iPhone size, including offline and the 0.2 second limit.

## Data and licences

The files in `docs/*.json` and the icons are derived from these sources and stay under their licences:

- Stroke data: [KanjiVG](https://kanjivg.tagaini.net), copyright Ulrich Apel,
  [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). Paths are rounded and simplified.
- Meanings, readings and words: [KANJIDIC2](https://www.edrdg.org/wiki/index.php/KANJIDIC_Project) and
  [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project), property of the
  [Electronic Dictionary Research and Development Group](https://www.edrdg.org/), used in conformance with the Group's
  [licence](https://www.edrdg.org/edrdg/licence.html) (CC BY-SA 4.0). KANJIDIC2 was read through
  [jmdict-simplified](https://github.com/scriptin/jmdict-simplified).
- JLPT levels: [Jonathan Waller's JLPT Resources](https://www.tanos.co.uk/jlpt/), through
  [kanji-data](https://github.com/davidluzgouveia/kanji-data).
