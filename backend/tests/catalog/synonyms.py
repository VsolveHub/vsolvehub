"""The seeded synonym table, put back after a transactional test has flushed the database."""

from importlib import import_module

from django.apps import apps


def reseed_synonyms() -> None:
    import_module("apps.catalog.migrations.0029_seed_search_synonyms").seed(apps, None)
