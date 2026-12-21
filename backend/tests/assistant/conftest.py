"""Shared set-up for the assistant suites."""

import pytest

from tests.catalog.synonyms import reseed_synonyms


def pytest_collection_modifyitems(items: list[pytest.Item]) -> None:
    """`search_terms` reads the synonym table, so `test_guided_understand.py` needs the database.

    The tests themselves are unchanged and still pure in what they assert; they only run against
    the migrated (and seeded) test database now, instead of an empty or absent one.
    """

    for item in items:
        if item.path.name == "test_guided_understand.py":
            item.add_marker(pytest.mark.django_db)


@pytest.fixture(autouse=True)
def _synonym_table(request: pytest.FixtureRequest) -> None:
    """A transactional test flushes the seeded synonyms; put them back for the next test."""

    if request.node.get_closest_marker("django_db") is not None:
        request.getfixturevalue("db")
        reseed_synonyms()
