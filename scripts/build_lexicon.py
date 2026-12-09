#!/usr/bin/env python3
"""Build the offline Strong's lexicon datasets for Jewel City Presenter.

Sources (public-domain text, KJV + Strong's Exhaustive Concordance):
  - kaiserlik/kjv (github): per-book KJV JSON with inline [H####]/[G####]
    Strong's tags, plus a Strong's lexicon keyed by number.

Outputs (gzipped JSON, consumed by src/lib/lexiconStore.ts):
  public/lexicon/kjv-tags.json.gz  - every verse's KJV text with Strong's tags
  public/lexicon/strongs.json.gz   - Strong's Hebrew/Greek dictionary entries

Run from a clone of kaiserlik/kjv checked out at /tmp/kjvsrc.
"""
import gzip
import html
import json
import os
import re
import sys

SRC = os.environ.get("KJV_SRC", "/tmp/kjvsrc")
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "lexicon")

REF_RE = re.compile(r"\[([HG]\d+)\]")
EM_RE = re.compile(r"</?em>")
WS_RE = re.compile(r"\s+")
TAG_RE = re.compile(r"<[^>]+>")


def clean_text(raw: str) -> str:
    text = html.unescape(raw or "")
    text = TAG_RE.sub(" ", text)
    text = WS_RE.sub(" ", text).strip(" ,;")
    return text.strip()


def clean_definition(entry: dict) -> str:
    """strongs_def is scraped and sometimes junk; fall back to outline_usage."""
    raw_def = clean_text(entry.get("strongs_def") or "")
    outline = clean_text(entry.get("outline_usage") or "")
    looks_broken = (
        not raw_def
        or raw_def.lower().startswith("null")
        or "<" in raw_def
        or "class=" in raw_def
        or len(raw_def) < 30
    )
    if looks_broken and outline:
        return outline
    return raw_def or outline


def clean_occurrences(raw: str) -> str:
    if not raw:
        return ""
    parts = [p.strip() for p in raw.split(",")]
    seen, out = set(), []
    for p in parts:
        if p and p.lower() not in seen:
            seen.add(p.lower())
            out.append(p)
    return ", ".join(out)


VERSE_RE = re.compile(r'"([A-Za-z0-9]+\|\d+\|\d+)":\s*\{\s*"en":\s*"((?:[^"\\]|\\.)*?)"')
SKIP_FILES = {"books.json", "chapter_count.json", "lexicon.json"}


def scan_verses(key_to_canonical):
    """Scan every source file and collect en verses keyed by their
    "Book|chapter|verse" prefix. Some files ship with JSON escaping defects
    (a few have unescaped quotes), so regex extraction is the primary path."""
    verse_map: dict[str, dict[tuple[int, int], str]] = {}
    for name in sorted(os.listdir(SRC)):
        if not name.endswith(".json") or name in SKIP_FILES:
            continue
        raw = open(os.path.join(SRC, name), encoding="utf-8").read()
        for verse_key, en_raw in VERSE_RE.findall(raw):
            prefix, c, v = verse_key.split("|")
            if prefix not in key_to_canonical:
                continue
            try:
                en = json.loads(f'"{en_raw}"')
            except json.JSONDecodeError:
                continue
            verse_map.setdefault(prefix, {}).setdefault((int(c), int(v)), en)
    return verse_map


def main() -> int:
    books = json.load(open(os.path.join(SRC, "books.json")))["books"]
    canonical_to_key: dict[str, str] = {}
    for mapping in books:
        for canonical, key in mapping.items():
            canonical_to_key[canonical] = key
    canonical = [m for mapping in books for m in mapping.keys()]
    assert len(canonical) == 66, f"expected 66 books, got {len(canonical)}"

    key_to_canonical = {key: book for book, key in canonical_to_key.items()}
    verse_map = scan_verses(key_to_canonical)
    missing = [b for b in canonical if canonical_to_key[b] not in verse_map]
    assert not missing, f"books missing from source: {missing}"

    verses = []
    for index, book in enumerate(canonical, start=1):
        key = canonical_to_key[book]
        for (c, v), en in sorted(verse_map[key].items()):
            text = EM_RE.sub("", en)
            verses.append([index, c, v, WS_RE.sub(" ", text).strip()])

    assert len(verses) == 31102, f"expected 31102 verses, got {len(verses)}"
    total_refs = sum(len(REF_RE.findall(row[3])) for row in verses)

    lex = json.load(open(os.path.join(SRC, "lexicon.json")))
    strongs = {}
    for num, entry in sorted(lex.items()):
        if not re.fullmatch(r"[HG]\d+", num):
            continue
        word = entry.get("Gk_word") or entry.get("Hb_word") or ""
        strongs[num] = {
            "w": word,
            "t": clean_text(entry.get("transliteration") or ""),
            "p": clean_text(entry.get("part_of_speech") or ""),
            "d": clean_definition(entry),
            "o": clean_occurrences(entry.get("occurrences") or ""),
        }

    os.makedirs(OUT, exist_ok=True)
    tags_out = os.path.join(OUT, "kjv-tags.json.gz")
    lex_out = os.path.join(OUT, "strongs.json.gz")
    with gzip.open(tags_out, "wt", encoding="utf-8", compresslevel=9) as fh:
        json.dump({"books": canonical, "verses": verses}, fh, ensure_ascii=False, separators=(",", ":"))
    with gzip.open(lex_out, "wt", encoding="utf-8", compresslevel=9) as fh:
        json.dump(strongs, fh, ensure_ascii=False, separators=(",", ":"))

    print(f"verses: {len(verses)} (31,102 expected), strongs refs: {total_refs}")
    print(f"lexicon entries: {len(strongs)}")
    print(f"kjv-tags.json.gz: {os.path.getsize(tags_out)/1e6:.2f} MB")
    print(f"strongs.json.gz:  {os.path.getsize(lex_out)/1e6:.2f} MB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
