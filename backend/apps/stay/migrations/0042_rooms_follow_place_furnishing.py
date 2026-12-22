"""Withdrawn: furnishing stays a room question (see 0043).

This once dropped rooms' own furnishing where the place answered it. It is kept, doing
nothing, only so databases that already ran it keep a consistent migration history.
"""

from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [("stay", "0041_merge_documents_and_featured_slots")]

    operations = []
