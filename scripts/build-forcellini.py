#!/usr/bin/env python3
"""Build the PRIVATE Forcellini file that Lectio imports on a device ("Add Forcellini" in Settings).

The Forcellini text is a private transcription (captured from Linguax), so it is never put in dist/
or on the public site. This script writes one gzip file outside the repository's published folder;
the owner copies it to a phone or Mac and imports it there, where it is kept in IndexedDB.

    python3 scripts/build-forcellini.py [--db ~/.corpus-latinum/forcellini_edition.sqlite3] [--out work/forcellini]

File layout (gzip of UTF-8 lines, one JSON value per line):
  line 1   {"format":"lectio-forcellini","version":…,"entries":N,"aliases":M,"title":…}
  entries  ["key","DISPLAY HEAD","html","vol. 2, p. 341"]     key = lower case, no marks, v→u, j→i
  aliases  {"alias":"key", …}                                   one final line
HTML is cleaned to a small whitelist here and checked again by Lectio before it is shown.
"""
import argparse, gzip, hashlib, html as _html, json, os, re, sqlite3, unicodedata

ap = argparse.ArgumentParser()
ap.add_argument('--db', default=os.path.expanduser('~/.corpus-latinum/forcellini_edition.sqlite3'))
ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'work', 'forcellini'))
args = ap.parse_args()

_TAG = re.compile(r'<\s*(/?)\s*([a-zA-Z][a-zA-Z0-9]*)([^>]*)>')
_ALLOWED = {'div', 'span', 'i', 'b', 'br'}


def text(s):
    return _html.escape(_html.unescape(s), quote=False)


def check(cleaned):
    for m in _TAG.finditer(cleaned):
        assert m.group(2).lower() in _ALLOWED, m.group(0)[:120]
        rest = m.group(3)
        attrs = re.findall(r'([a-zA-Z-]+)\s*=', rest)
        assert set(attrs) <= {'class', 'data-word'}, m.group(0)[:120]
    return cleaned


def clean(raw):
    """Captured markup: <span style=italic|bold>, <div>, <a data-query>. Italic/bold become <i>/<b>,
    links become cross-reference spans, empty divs go; breaks at ¶ and at I.) II.) …
    (same rules as the Corpus Latīnum phone pack, pocket/build_dict.py clean_forcellini)."""
    out, stack, pos = [], [], 0
    for m in _TAG.finditer(raw):
        out.append(text(raw[pos:m.start()]))
        pos = m.end()
        closing, name, rest = m.group(1), m.group(2).lower(), m.group(3)
        if name in ('span', 'a'):
            if closing:
                for k in range(len(stack) - 1, -1, -1):
                    if stack[k][0] in ('span', 'a'):
                        out.append(stack.pop(k)[1])
                        break
                continue
            if name == 'a':
                q = re.search(r'data-query\s*=\s*"([^"]*)"', rest)
                word = _html.escape(_html.unescape(q.group(1)), quote=True) if q else ''
                out.append(f'<span class="fo-xref" data-word="{word}">')
                stack.append(('a', '</span>'))
                continue
            st = re.search(r'style\s*=\s*"([^"]*)"', rest)
            tag = {'font-style: italic': 'i', 'font-weight: bold': 'b'}.get(st.group(1).strip() if st else '')
            if tag and f'</{tag}>' not in {c for _n, c in stack}:
                out.append(f'<{tag}>')
                stack.append(('span', f'</{tag}>'))
            else:
                stack.append(('span', ''))
        elif name == 'div':
            out.append('</div>' if closing else '<div>')
        elif name == 'br':
            out.append('<br>')
    out.append(text(raw[pos:]))
    out.extend(c for _n, c in reversed(stack))
    cleaned = re.sub(r'<div>[\s ]*</div>', '', ''.join(out))
    cleaned = re.sub(r'(?<!^)\s*¶', '<span class="fo-break"></span>¶', cleaned)
    cleaned = re.sub(r'\s*(<b>)(?=[IVX]{1,4}\.\))', r'<span class="fo-break fo-major"></span>\1', cleaned)
    return check(cleaned)


def key(s):
    s = ''.join(c for c in unicodedata.normalize('NFD', s) if unicodedata.category(c) != 'Mn')
    return s.replace('æ', 'ae').replace('Æ', 'ae').replace('œ', 'oe').replace('Œ', 'oe').lower().replace('v', 'u').replace('j', 'i')


db = sqlite3.connect(f'file:{os.path.expanduser(args.db)}?mode=ro', uri=True)
meta = dict(db.execute('SELECT key, value FROM metadata'))
pages = {h: (v, p, c) for h, v, p, c in db.execute('SELECT headword_id, volume_name, printed_page, confidence FROM headword_page')}
records = {}
for h, html in db.execute('SELECT headword_id, article_html FROM article_record ORDER BY headword_id, variant_number, record_no'):
    records.setdefault(h, []).append(clean(html))
lines, keys_by_id = [], {}
for hid, search, display in db.execute('SELECT headword_id, search_lemma, display_lemma FROM headword ORDER BY search_lemma'):
    k = key(search)
    assert k == search, (search, k)
    keys_by_id[hid] = k
    page = pages.get(hid)
    where = f'vol. {page[0]}, p. {page[1]}' + ('' if page[2] == 'exact' else ' (approx.)') if page else ''
    body = '<hr>'.join(f'<div class="fo-body">{b}</div>' for b in records.get(hid, []))
    lines.append(json.dumps([k, display, body, where], ensure_ascii=False, separators=(',', ':')))
aliases = {}
for q, hid in db.execute('SELECT query_key, headword_id FROM lookup_alias ORDER BY query_key, result_rank'):
    a = key(q)
    if a not in aliases and keys_by_id.get(hid) and keys_by_id[hid] != a:
        aliases[a] = keys_by_id[hid]
content = '\n'.join(lines + [json.dumps(aliases, ensure_ascii=False, separators=(',', ':'))])
version = hashlib.sha256(content.encode()).hexdigest()[:12]
header = {'format': 'lectio-forcellini', 'version': version, 'entries': len(lines), 'aliases': len(aliases),
          'title': 'Forcellini, Lexicon Totius Latinitatis', 'corrections': meta.get('read_corrections_applied', '')}
os.makedirs(args.out, exist_ok=True)
path = os.path.join(args.out, f'Forcellini-for-Lectio-{version}.lectio.gz')
with gzip.open(path, 'wt', encoding='utf-8', compresslevel=9) as f:
    f.write(json.dumps(header) + '\n' + content + '\n')
print(f'{len(lines):,} headwords, {len(aliases):,} aliases, {os.path.getsize(path) / 1e6:.1f} MB → {os.path.abspath(path)}')
