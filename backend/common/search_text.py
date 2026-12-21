"""The low-level rules every backend search shares: cleaning, filler words, word endings.

Speech engines do not return bare words. They return formatted text: a capital letter, often a full
stop at the end, sometimes "A.C." for the letters. Comparing that raw text to a catalogue name meant
`service.` never matched `service`. Everything that searches goes through `normalise` first, on the
query **and** on the text it is compared with, so both sides are in the same shape.

The website and the customer app have the same cleaning rules in `lib/search-text.ts`
(`normalizeSearchText`). Keep the two in step: `tests/catalog/test_search_text.py` and
`search-text.test.ts` carry the same table of examples.

Nothing here touches the database, except `match_all_words`, which only builds a filter.
"""

import unicodedata
from collections.abc import Iterable, Sequence
from functools import reduce
from operator import or_

from django.db.models import Model, Q, QuerySet

#: A word never gets shorter than this when its ending is trimmed, so "gas" and "tap" stay as typed.
MIN_STEM = 4
#: Longest first, so "installation" loses "ation" rather than a shorter ending.
SUFFIXES = ("ation", "ing", "ers", "er", "es", "s")

#: One string split into words: a 170-word list literal would bury the words in quotes.
#:
#: Words that carry no meaning for a catalogue search — pleasantries, "I need", Hindi and Telugu
#: fillers written in English letters — so "I need AC repair please" searches for "ac repair".
FILLERS = frozenset(
    """
    i im me my mine we us our you your a an the to for of in on at is are am was be been it its
    this that there here and or with from by as so very too also just please pls plz kindly need
    needs needed want wanted wants looking look require required get got some someone somebody
    any anyone can could would will do does did done not no dont cant isnt working work works
    broken damaged problem problems issue issues help book booking booked home house flat today
    tomorrow now asap urgent urgently immediately morning evening afternoon night hi hello hey sir
    madam bro bhai bhaiya anna ji hai hain ho hota hoga nahi nahin na kar karo karna karwana
    karvana raha rahi rahe rha rhi chahiye chahie chaiye mera meri mere mujhe humko hamara ka ki
    ke ko se mein main aur bhi kuch koi jaldi abhi aaj kal kharab band chal chalta gaya gayi
    hogaya wala wali thik theek naaku naku kavali kaavali ledu undi cheyali cheyyali cheyandi
    emaina oka mana am pm
    """.split()  # noqa: SIM905
)

_APOSTROPHES = str.maketrans("", "", "'\u2019\u2018`")


def normalise(text: str) -> str:
    """Clean text for comparing: "A.C. Service." and "ac service" become the same string.

    In order:
    1. Unicode NFKC, then lowercase.
    2. Every character that is not a letter or a digit becomes a space.
    3. Two or more single letters in a row join into one word ("a c" becomes "ac"). A single
       letter on its own stays, and digits never join.
    4. Spaces collapse and the ends are trimmed.
    """

    folded = unicodedata.normalize("NFKC", text).lower()
    spaced = "".join(char if char.isalnum() else " " for char in folded)
    return " ".join(_join_single_letters(spaced.split()))


def _join_single_letters(tokens: Sequence[str]) -> list[str]:
    joined: list[str] = []
    run: list[str] = []
    for token in tokens:
        if len(token) == 1 and token.isalpha():
            run.append(token)
            continue
        if run:
            joined.append("".join(run))
            run = []
        joined.append(token)
    if run:
        joined.append("".join(run))
    return joined


def clean_words(text: str) -> list[str]:
    """The normalised words of `text`, fillers kept. "don't" is read as "dont", not "don" + "t"."""

    return normalise(text.translate(_APOSTROPHES)).split()


def words(text: str) -> list[str]:
    """The normalised words of `text`, fillers dropped: "I need AC repair please" → ac repair."""

    return [word for word in clean_words(text) if word not in FILLERS]


def stem(word: str) -> str:
    """Trim one ending, keeping at least four letters: "servicing" and "services" → "servic".

    Words are matched by their start, so "servic" finds "Service".
    """

    for suffix in SUFFIXES:
        if word.endswith(suffix) and len(word) - len(suffix) >= MIN_STEM:
            return word[: -len(suffix)]
    return word


def search_words(text: str) -> list[str]:
    """The words a search looks for: cleaned, fillers dropped, endings trimmed.

    A message that is *only* fillers ("home") falls back to its own words rather than searching
    for nothing, which would match every row.
    """

    return [stem(word) for word in words(text) or clean_words(text)]


def match_all_words[ModelT: Model](
    queryset: QuerySet[ModelT],
    fields: Iterable[str],
    text: str,
) -> QuerySet[ModelT]:
    """Keep the rows where every word of `text` appears in at least one of `fields`.

    Word order no longer matters: "bike in Hanamkonda", "Hanamkonda bike" and a trailing "." from
    voice all find the same listing. Each word is cleaned, fillers are dropped and its ending is
    trimmed, then looked for with `icontains` in each field. The caller names the fields, so a
    search never reaches into a column it did not choose. Text with no words leaves the queryset as
    it was.
    """

    field_names = tuple(fields)
    terms = search_words(text)
    if not terms or not field_names:
        return queryset
    for term in terms:
        queryset = queryset.filter(
            reduce(or_, (Q(**{f"{field}__icontains": term}) for field in field_names))
        )
    return queryset


__all__ = [
    "FILLERS",
    "MIN_STEM",
    "SUFFIXES",
    "clean_words",
    "match_all_words",
    "normalise",
    "search_words",
    "stem",
    "words",
]
