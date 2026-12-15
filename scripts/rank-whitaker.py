#!/usr/bin/env python3
"""Order each word's Whitaker readings most likely first.

Many forms belong to several headwords (generis: genus or gener; iam: iam or eo).
For every form that hand-lemmatized treebanks contain, readings are ordered by how
often annotators gave that form each headword; Whitaker's own frequency code, then
Whitaker's row order, decide the rest. The app shows readings in the stored order.

Measured on held-out treebank text (train on PROIEL train, test on PROIEL dev/test
and Perseus; 13,899 ambiguous words, 2026-12-15): the first reading is the
annotators' headword for 88.2%, against 76.1% for Whitaker's codes alone. Sharing
library counts among candidate headwords (expectation-maximisation) scored 69.2%
alone and +0.3 points on top, so it is not used.

Treebanks (sources/treebanks/, not in Git), Universal Dependencies Latin:
  https://github.com/UniversalDependencies/UD_Latin-PROIEL   (CC BY-NC-SA 4.0)
  https://github.com/UniversalDependencies/UD_Latin-Perseus  (CC BY-NC-SA 2.5)
the la_*-ud-*.conllu files. Rewrites dist/whitaker/forms/*.json in place; run after
build-whitaker.py, then finalize.py. Re-running changes nothing.

  python3 scripts/rank-whitaker.py [--treebank DIR] [--out DIR] [--eval DIR [--codes-only]]
"""
import argparse, collections, glob, json, re, unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ap = argparse.ArgumentParser()
ap.add_argument('--treebank', default=str(ROOT / 'sources' / 'treebanks'))
ap.add_argument('--out', default=str(ROOT / 'dist' / 'whitaker'))
ap.add_argument('--eval', help='score against the .conllu files in this folder instead of writing')
ap.add_argument('--codes-only', action='store_true', help="with --eval: Whitaker's codes alone, for comparison")
args = ap.parse_args()
W = Path(args.out)

def lemma_key(s):
    s = unicodedata.normalize('NFD', s.lower())
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return re.sub(r'\d+$', '', s.replace('æ', 'ae').replace('œ', 'oe').replace('j', 'i').replace('v', 'u'))

def treebank(folder):
    counts = collections.defaultdict(collections.Counter)
    for f in sorted(glob.glob(str(Path(folder) / '*.conllu'))):
        for line in open(f, encoding='utf-8'):
            c = line.split('\t')
            if c[0].isdigit():
                counts[lemma_key(c[1])][lemma_key(c[2])] += 1
    return counts

info = {}
for p in W.glob('entries-*.json'):
    info.update({int(i): e for i, e in json.loads(p.read_text()).items()})
lemma_of = {i: lemma_key(re.split(r'[, ]', e[0])[0]) for i, e in info.items()}
gold = {} if args.codes_only else treebank(args.treebank)

def order(tok, rows):
    seen = gold.get(tok, {})
    place = {id(r): n for n, r in enumerate(rows)}
    return sorted(rows, key=lambda r: (-seen.get(lemma_of.get(r[0]), 0), info.get(r[0], [9] * 5)[4], place[id(r)]))

shards = {p: json.loads(p.read_text()) for p in (W / 'forms').glob('*.json')}
if args.eval:
    right = total = 0
    for tok, lemmas in treebank(args.eval).items():
        rows = [r for r in shards.get(W / 'forms' / f"{tok[0] if 'a' <= tok[0] <= 'z' else '_'}.json", {}).get(tok, []) if r[0] in info]
        if len({lemma_of[r[0]] for r in rows}) < 2:
            continue
        top = lemma_of[order(tok, rows)[0][0]]
        for lemma, n in lemmas.items():
            if any(lemma_of[r[0]] == lemma for r in rows):
                total += n
                right += n * (top == lemma)
    print(f'first reading right for {right / total:.1%} of {total:,} ambiguous words')
    raise SystemExit
if not gold:
    raise SystemExit(f'No treebank files in {args.treebank}; see the note at the top of this script.')
moved = 0
for p, shard in shards.items():
    for tok, rows in shard.items():
        new = order(tok, rows)
        moved += new[0] is not rows[0]
        shard[tok] = new
    p.write_text(json.dumps(shard, ensure_ascii=False, separators=(',', ':')))
print(f'{len(gold):,} treebank forms · first reading changed for {moved:,} forms')
