// Forgiving comparison between an STT transcript and the expected Amharic
// line for Speaking lessons.
//
// Exact string equality is the wrong bar for two reasons:
// 1. Amharic has homophone letter series — ሀ/ሐ/ኀ/ኸ, ሰ/ሠ, አ/ዐ, ጸ/ፀ all sound
//    identical in modern speech. The STT model and the lesson author can each
//    legitimately pick a different spelling of the same spoken word.
// 2. The STT model itself mishears the odd character; a one-letter slip on an
//    otherwise correct sentence shouldn't fail the learner.

// Ethiopic consonant families sit in contiguous 8-codepoint blocks (7 vowel
// orders + labialized form), so each redundant series folds onto its
// canonical series with a fixed codepoint offset.
const FOLD_RANGES = [
  { start: 0x1210, end: 0x1217, offset: -0x10 }, // ሐ-series → ሀ-series
  { start: 0x1280, end: 0x1287, offset: -0x80 }, // ኀ-series → ሀ-series
  { start: 0x12b8, end: 0x12bf, offset: -0xb8 }, // ኸ-series → ሀ-series
  { start: 0x1220, end: 0x1227, offset: +0x10 }, // ሠ-series → ሰ-series
  { start: 0x12d0, end: 0x12d7, offset: -0x30 }, // ዐ-series → አ-series
  { start: 0x1340, end: 0x1347, offset: -0x08 }, // ፀ-series → ጸ-series
];

// In the laryngeal families the 1st and 4th vowel orders sound the same in
// modern Amharic (ሀ=ሃ "ha", አ=ኣ "a"), so after series folding those two
// orders collapse as well — ውሀ and ውሃ are the same spoken word.
const ORDER_FOLDS = {
  0x1203: 0x1200, // ሃ → ሀ
  0x12a3: 0x12a0, // ኣ → አ
};

function foldChar(ch) {
  let cp = ch.codePointAt(0);
  for (const { start, end, offset } of FOLD_RANGES) {
    if (cp >= start && cp <= end) {
      cp += offset;
      break;
    }
  }
  cp = ORDER_FOLDS[cp] || cp;
  return String.fromCodePoint(cp);
}

// Lower-case, strip punctuation (Latin + Ethiopic ። ፡ ፣ ፤ ፥ ፦), collapse
// whitespace, then fold homophone series to canonical characters.
export function normalizeAmharic(text = "") {
  return String(text)
    .trim()
    .toLowerCase()
    .replace(/[።፡፣፤፥፦,.!?;:'"“”‘’]/g, "")
    .replace(/\s+/g, " ")
    .split("")
    .map(foldChar)
    .join("");
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    for (let j = 1; j <= b.length; j++) {
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = curr;
  }
  return prev[b.length];
}

// How many character edits to tolerate, by expected length: none for very
// short answers (1 edit on a 2-char word is half the word), one slip for
// normal words, ~20% of length for full sentences.
function editBudget(len) {
  if (len < 3) return 0;
  return Math.max(1, Math.floor(len * 0.2));
}

/**
 * @returns {boolean} whether the transcript should count as a correct
 * rendition of the expected line.
 */
export function isSpeechMatch(transcript, expected) {
  const a = normalizeAmharic(transcript);
  const b = normalizeAmharic(expected);
  if (!a || !b) return false;
  if (a === b) return true;
  return levenshtein(a, b) <= editBudget(b.length);
}
