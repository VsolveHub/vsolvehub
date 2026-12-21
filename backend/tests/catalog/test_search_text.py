"""The cleaning rules every backend search shares (the website's `search-text.test.ts` table)."""

import pytest

from common.search_text import FILLERS, normalise, search_words, stem, words


@pytest.mark.parametrize(
    ("raw", "cleaned"),
    [
        ("AC service.", "ac service"),
        ("A.C. Service", "ac service"),
        ("a c service", "ac service"),
        ("R.O. repair", "ro repair"),
        ("Tap/leak!", "tap leak"),
        ("a plumber", "a plumber"),  # a lone letter stays
        ("2 BHK, Kukatpally.", "2 bhk kukatpally"),  # digits never join
        ("a b c service", "abc service"),
        ("ac b service", "ac b service"),
        ("\uff21\uff23\u3000\uff33\uff45\uff52\uff56\uff49\uff43\uff45", "ac service"),  # NFKC
        ("   deep   CLEAN  ", "deep clean"),
        (" ... ", ""),
        ("VSH-1234", "vsh 1234"),
    ],
)
def test_normalise(raw: str, cleaned: str) -> None:
    assert normalise(raw) == cleaned


def test_fillers_are_dropped_from_words() -> None:
    assert words("I need AC repair please.") == ["ac", "repair"]
    assert words("AC not cooling") == ["ac", "cooling"]


def test_not_and_no_are_fillers() -> None:
    assert {"not", "no"} <= FILLERS


def test_an_apostrophe_does_not_split_a_filler() -> None:
    assert words("I'm looking for AC") == ["ac"]
    assert words("don't") == []


@pytest.mark.parametrize(
    ("word", "stemmed"),
    [
        ("servicing", "servic"),
        ("services", "servic"),
        ("repairs", "repair"),
        ("cleaning", "clean"),
        ("plumbers", "plumb"),
        ("installation", "install"),
        ("gas", "gas"),
        ("tap", "tap"),
        ("fans", "fans"),
        ("ac", "ac"),
    ],
)
def test_stem_trims_one_ending_and_keeps_four_letters(word: str, stemmed: str) -> None:
    assert stem(word) == stemmed


def test_a_message_of_only_fillers_still_searches_for_its_words() -> None:
    assert search_words("home") == ["home"]
