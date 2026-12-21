"""The one catalogue search: the website, the app and the assistant all call this.

## The steps

```
 "A.C. sarvice."
  1 Clean ......... lowercase, punctuation to space, "a c" to "ac"        "ac sarvice"
  2 Fillers ....... drop "please", "need", "not", "my", "ka"…
  3 Synonyms ...... "air conditioner" to "ac" (the `SearchSynonym` table, edited in admin)
  4 Word endings .. "servicing", "services" to "servic"
  5 Match + rank .. name > description > subcategory > category; whole phrase, then every word
  6 Spelling ...... only when 5 found nothing: "sarvice" to "service"    "ac service"
  7 Closest ....... still nothing: services that match SOME of the words
```

The text rules are in `common.search_text`; the ranking is a port of the website's `search.ts`, so
its reasons still hold: "ac" must not match "surf**ac**e" (words match by their start, and a
mid-word match needs four letters), an exact name beats a description mention, and two equal
scores order by name so the list never reshuffles.

## Why Python and not a search engine

The catalogue is a few hundred services. Matching over `public_service_index()` in memory is fast,
the assistant already did it, and `pg_trgm` or Typesense would add moving parts for no gain at this
size. Revisit when listings pass about 10,000 rows, or the endpoint's p95 goes above 150 ms.

`public_service_index()` never returns a hidden or inactive service, so neither can a search.
"""

import logging
import re
from dataclasses import dataclass, field
from difflib import get_close_matches
from typing import Final, Literal

from django.db import DatabaseError

from apps.catalog.models import SearchQueryLog, SearchSynonym, Service
from apps.catalog.selectors import public_service_index
from common.search_text import clean_words, normalise, stem, words

logger = logging.getLogger(__name__)

MatchKind = Literal["all_words", "spelling", "some_words", "none"]

#: The most services one search returns.
MAX_RESULTS: Final = 50
#: The most "closest" services returned when nothing matches exactly.
MAX_CLOSEST: Final = 10
#: A word of this length or more that the catalogue does not know is tried for a spelling fix.
SPELLING_MIN_LENGTH: Final = 4
#: 0.8 passes "sarvice" → "service" (0.86) and "geysar" → "geyser" (0.83).
SPELLING_CUTOFF: Final = 0.8
#: Below four characters, a mid-word match is noise rather than intent ("ac" in "surface").
MID_WORD_MINIMUM: Final = 4
#: A closest service must carry at least this share of the best one's weight, so one common word
#: ("repair") does not drag in every repair service next to the one rare word that was meant.
CLOSEST_WEIGHT_SHARE: Final = 0.5

NO_MATCH: Final = 0


class Score:
    """The ranking ladder. Higher is a better match; only comparable within one query."""

    EXACT_NAME: Final = 100
    NAME_PREFIX: Final = 60
    NAME_WORD_PREFIX: Final = 40
    NAME_SUBSTRING: Final = 25
    DESCRIPTION_WORD_PREFIX: Final = 12
    SUBCATEGORY: Final = 8
    CATEGORY: Final = 4


@dataclass(frozen=True)
class CategoryRef:
    slug: str
    name: str


@dataclass(frozen=True)
class SearchResult:
    """What a search found. `services` are in the order to show them."""

    query: str
    searched_for: str
    match: MatchKind
    services: list[Service] = field(default_factory=list)
    categories: list[CategoryRef] = field(default_factory=list)


@dataclass(frozen=True)
class _Entry:
    """A service with every text it can be matched on, cleaned once."""

    service: Service
    name: str
    description: str
    subcategory: str
    category: str


@dataclass(frozen=True)
class _Query:
    """One query ready to match: `phrase` for the whole-phrase step, `terms` for every-word."""

    phrase: str
    terms: tuple[str, ...]


@dataclass(frozen=True)
class _CategoryEntry:
    ref: CategoryRef
    name: str
    description: str
    subcategories: tuple[str, ...]


# --- synonyms and the query -------------------------------------------------------------------


def load_synonyms() -> dict[str, tuple[str, ...]]:
    """Every active synonym as phrase → the catalogue words it stands for."""

    return {
        row.phrase: tuple(row.means.split())
        for row in SearchSynonym.objects.filter(is_active=True)
        if row.phrase and row.means
    }


def expand(tokens: list[str], synonyms: dict[str, tuple[str, ...]]) -> tuple[list[str], list[str]]:
    """Swap synonym phrases for the words they mean; longest phrase first ("air conditioner").

    Returns `(phrase_words, terms)`: the words as the phrase step reads them, and the same words
    with endings trimmed for the every-word step. A word a synonym produced is a catalogue word
    already, so it is kept as written ("heater" must not become "heat").
    """

    phrase_words: list[str] = []
    terms: list[str] = []
    longest = SearchSynonym.MAX_PHRASE_WORDS
    index = 0
    while index < len(tokens):
        for size in range(min(longest, len(tokens) - index), 0, -1):
            means = synonyms.get(" ".join(tokens[index : index + size]))
            if means:
                phrase_words.extend(means)
                terms.extend(means)
                index += size
                break
        else:
            phrase_words.append(tokens[index])
            terms.append(stem(tokens[index]))
            index += 1
    return phrase_words, _unique(terms)


def _unique(values: list[str]) -> list[str]:
    return list(dict.fromkeys(values))


def _query(tokens: list[str], synonyms: dict[str, tuple[str, ...]]) -> _Query:
    phrase_words, terms = expand(tokens, synonyms)
    return _Query(phrase=" ".join(phrase_words), terms=tuple(terms))


def search_tokens(text: str) -> list[str]:
    """Cleaned words with fillers dropped. A text made only of fillers keeps its words."""

    return words(text) or clean_words(text)


def search_terms_for(text: str, synonyms: dict[str, tuple[str, ...]] | None = None) -> list[str]:
    """Catalogue keywords for a message: fillers dropped, synonyms mapped, endings trimmed.

    The assistant's guided chat uses this to turn "mera AC kharab hai" into ["ac"].
    """

    table = load_synonyms() if synonyms is None else synonyms
    return list(_query(words(text), table).terms)


# --- matching ----------------------------------------------------------------------------------


def _starts_a_word(haystack: str, needle: str) -> bool:
    """A word of `haystack` starts with `needle`: "ac" starts "ac service", not "surface"."""

    if not needle:
        return False
    return haystack.startswith(needle) or f" {needle}" in haystack


def _score_phrase(entry: _Entry, query: str) -> int:  # noqa: PLR0911 - the ranking ladder
    name = entry.name
    if name == query:
        return Score.EXACT_NAME
    if name.startswith(query):
        return Score.NAME_PREFIX
    if _starts_a_word(name, query):
        return Score.NAME_WORD_PREFIX
    if len(query) >= MID_WORD_MINIMUM and query in name:
        return Score.NAME_SUBSTRING
    if _starts_a_word(entry.description, query):
        return Score.DESCRIPTION_WORD_PREFIX
    if _starts_a_word(entry.subcategory, query):
        return Score.SUBCATEGORY
    if _starts_a_word(entry.category, query):
        return Score.CATEGORY
    return NO_MATCH


def _score(entry: _Entry, query: _Query) -> tuple[int, int]:
    """The whole phrase first; failing that, every word, scored one below the weakest word.

    The second number breaks a tie between two services built from the same weakest word: the one
    whose words all match better comes first ("ac cooling" puts `Cooling Issue Repair`, with its
    name starting at "cooling", ahead of a service that only has "ac" in its name).

    A match on the whole phrase always outranks one assembled from parts. A one-word query takes
    the every-word step too, but only when the words differ from the phrase (an ending was
    trimmed or a synonym applied); otherwise it would repeat the phrase step for nothing.
    """

    if not query.phrase:
        return NO_MATCH, 0
    phrase = _score_phrase(entry, query.phrase)
    if phrase > NO_MATCH:
        return phrase, phrase
    if query.terms == (query.phrase,):
        return NO_MATCH, 0
    scores = [_score_phrase(entry, term) for term in query.terms]
    if scores and all(score > NO_MATCH for score in scores):
        return max(min(scores) - 1, 1), sum(scores)
    return NO_MATCH, 0


def _ranked(entries: list[_Entry], query: _Query) -> list[_Entry]:
    scored: list[tuple[int, int, _Entry]] = []
    for entry in entries:
        score, detail = _score(entry, query)
        if score > NO_MATCH:
            scored.append((score, detail, entry))
    scored.sort(
        key=lambda row: (-row[0], -row[1], row[2].service.name.lower(), str(row[2].service.id))
    )
    return [entry for _score_value, _detail, entry in scored]


def _closest(entries: list[_Entry], query: _Query) -> list[_Entry]:
    """Services that match SOME of the words, the rarest words counting most.

    A word that few services match says much more about what was meant than one most of them
    match, so each matched word weighs 1 / (services that match it). "geyser repair" then puts the
    one geyser service ahead of the twenty repair services, and drops those twenty.
    """

    terms = query.terms
    if len(terms) < 2:  # noqa: PLR2004 - one word that matched nothing has no "some" to offer
        return []
    per_term = [{id(entry): _score_phrase(entry, term) for entry in entries} for term in terms]
    weights = [
        1 / matched if (matched := sum(1 for score in hits.values() if score)) else 0.0
        for hits in per_term
    ]
    rows: list[tuple[float, int, _Entry]] = []
    for entry in entries:
        weight = sum(w for w, hits in zip(weights, per_term, strict=True) if hits[id(entry)])
        if weight:
            total = sum(hits[id(entry)] for hits in per_term)
            rows.append((weight, total, entry))
    if not rows:
        return []
    top = max(weight for weight, _total, _entry in rows)
    rows = [row for row in rows if row[0] >= top * CLOSEST_WEIGHT_SHARE]
    rows.sort(key=lambda row: (-row[0], -row[1], row[2].service.name.lower()))
    return [entry for _weight, _total, entry in rows[:MAX_CLOSEST]]


# --- spelling ----------------------------------------------------------------------------------


def _vocabulary(entries: list[_Entry], synonyms: dict[str, tuple[str, ...]]) -> list[str]:
    vocab: set[str] = set()
    for entry in entries:
        for text in (entry.name, entry.subcategory, entry.category):
            vocab.update(text.split())
    for phrase in synonyms:
        vocab.update(phrase.split())
    return sorted(vocab)


def _fix_spelling(tokens: list[str], vocabulary: list[str]) -> list[str]:
    """Replace each unknown word of 4+ letters with its closest catalogue word, if close enough."""

    fixed: list[str] = []
    for token in tokens:
        known = any(word.startswith(stem(token)) for word in vocabulary)
        if len(token) < SPELLING_MIN_LENGTH or known:
            fixed.append(token)
            continue
        close = get_close_matches(token, vocabulary, n=1, cutoff=SPELLING_CUTOFF)
        fixed.append(close[0] if close else token)
    return fixed


# --- categories --------------------------------------------------------------------------------


def _category_matches(category: _CategoryEntry, query: _Query) -> bool:
    def hit(needle: str) -> bool:
        return (
            _starts_a_word(category.name, needle)
            or _starts_a_word(category.description, needle)
            or any(_starts_a_word(sub, needle) for sub in category.subcategories)
        )

    if query.phrase and hit(query.phrase):
        return True
    return bool(query.terms) and all(hit(term) for term in query.terms)


def _category_entries(entries: list[_Entry]) -> list[_CategoryEntry]:
    subcategories: dict[str, set[str]] = {}
    categories: dict[str, _CategoryEntry] = {}
    for entry in entries:
        category = entry.service.subcategory.category
        subcategories.setdefault(category.slug, set()).add(entry.subcategory)
        categories.setdefault(
            category.slug,
            _CategoryEntry(
                ref=CategoryRef(slug=category.slug, name=category.name),
                name=entry.category,
                description=normalise(category.description),
                subcategories=(),
            ),
        )
    return [
        _CategoryEntry(
            ref=item.ref,
            name=item.name,
            description=item.description,
            subcategories=tuple(sorted(subcategories[slug])),
        )
        for slug, item in categories.items()
    ]


# --- the search --------------------------------------------------------------------------------


def _entries() -> list[_Entry]:
    return [
        _Entry(
            service=service,
            name=normalise(service.name),
            description=normalise(service.short_description),
            subcategory=normalise(service.subcategory.name),
            category=normalise(service.subcategory.category.name),
        )
        for service in public_service_index()
    ]


def search_catalogue(text: str) -> SearchResult:
    """Find the services a customer meant. Never raises for odd text; an empty query is `none`."""

    query_text = text.strip()
    tokens = search_tokens(query_text)
    synonyms = load_synonyms()
    query = _query(tokens, synonyms)
    if not query.phrase:
        return SearchResult(query=query_text, searched_for="", match="none")

    entries = _entries()
    categories = _category_entries(entries)

    def finish(match: MatchKind, used: _Query, found: list[_Entry]) -> SearchResult:
        return SearchResult(
            query=query_text,
            searched_for=used.phrase,
            match=match,
            services=[entry.service for entry in found],
            categories=[item.ref for item in categories if _category_matches(item, used)],
        )

    found = _ranked(entries, query)
    if found:
        return finish("all_words", query, found[:MAX_RESULTS])

    fixed_tokens = _fix_spelling(tokens, _vocabulary(entries, synonyms))
    final = query
    if fixed_tokens != tokens:
        final = _query(fixed_tokens, synonyms)
        found = _ranked(entries, final)
        if found:
            return finish("spelling", final, found[:MAX_RESULTS])

    closest = _closest(entries, final)
    if closest:
        return finish("some_words", final, closest)
    return finish("none", final, [])


# --- the log -----------------------------------------------------------------------------------

#: Six digits in a row is usually a phone number, so such a query is never saved.
_PHONE_LIKE = re.compile(r"\d{6,}")
#: "98765 43210" and "98765-43210" are one number written with a gap.
_DIGIT_GAP = re.compile(r"(?<=\d)[\s.\-]+(?=\d)")


def is_phone_like(text: str) -> bool:
    """Six or more digits in a row, also when a space, dot or hyphen splits them."""

    return bool(_PHONE_LIKE.search(_DIGIT_GAP.sub("", text)))


def log_search(result: SearchResult, *, input_kind: str = "typed") -> SearchQueryLog | None:
    """Record what was searched, how many results it had and how it was entered. Nothing else.

    No user, phone number, IP or device is stored, and a query that looks like a phone number is
    not stored at all. A failing log write never fails the search.
    """

    searched_for = result.searched_for[: SearchQueryLog.MAX_QUERY_LENGTH]
    if not searched_for or is_phone_like(result.query) or is_phone_like(result.searched_for):
        return None
    kind = input_kind if input_kind in SearchQueryLog.Input.values else SearchQueryLog.Input.TYPED
    try:
        return SearchQueryLog.objects.create(
            searched_for=searched_for,
            match=result.match,
            result_count=len(result.services),
            input=kind,
        )
    except DatabaseError:
        logger.warning("catalog.search.log_failed", exc_info=True)
        return None
