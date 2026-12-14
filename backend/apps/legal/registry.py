"""The legal documents, read from `documents/*.md` and served as blocks.

Each document is one Markdown file, reviewed in git like code. A file starts with a small front
matter block (slug, title, group, status, audience and an optional "In short" summary), then a
deliberately small Markdown subset: `## ` and `### ` headings, paragraphs, `- ` lists and `|`
tables. The website and both apps render the same blocks, so a document reads the same
everywhere and no client carries its own copy of the text.

Contact details are written in the files as `{{tokens}}` and filled in from `apps.legal.company`
and the live booking settings, so a phone number or a dispute window is stated in one place only.
A token nobody fills in is a broken document: loading it raises rather than publishing the braces.

`documents/drafts/` holds terms for services V Solve Hub does not offer yet. They are never
served.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import Final, Literal, cast

from django.conf import settings
from django.utils.text import slugify

from apps.legal import company
from apps.rides.access import rides_open_to

DOCUMENTS_DIR: Final = Path(__file__).resolve().parent / "documents"

Group = Literal["platform", "service", "policy"]
Status = Literal["published", "gated"]
Audience = Literal["all", "customer", "partner"]
BlockType = Literal["heading", "paragraph", "list", "table"]

GROUPS: Final = ("platform", "service", "policy")
STATUSES: Final = ("published", "gated")
AUDIENCES: Final = ("all", "customer", "partner")

# Rides and Pick up & Drop are in `main` before their launch. Their terms are published with
# them: only once `RIDES_ACCESS` opens Rides to everyone (see `apps.rides.access`).
RIDES_DOCUMENTS: Final = frozenset({"ride-mobility-terms", "courier-delivery-terms"})

_TOKEN = re.compile(r"\{\{\s*([a-z_]+)\s*\}\}")


class LegalDocumentError(ValueError):
    """A document file that cannot be published as it stands."""


@dataclass(frozen=True)
class Block:
    type: BlockType
    text: str = ""
    level: int = 0
    anchor: str = ""
    items: tuple[str, ...] = ()
    rows: tuple[tuple[str, ...], ...] = ()


@dataclass(frozen=True)
class LegalDocument:
    slug: str
    title: str
    group: Group
    status: Status
    audience: Audience
    summary: tuple[str, ...]
    blocks: tuple[Block, ...]

    @property
    def version(self) -> str:
        return company.DOCUMENTS_VERSION

    @property
    def consent_purpose(self) -> str:
        """The `ConsentReceipt.purpose` an acceptance of this document is recorded under."""
        return f"legal-{self.slug}"


def tokens() -> dict[str, str]:
    """Every value a document may name. Read at load time, so tests can change settings."""
    return {
        "company_name": company.COMPANY_NAME,
        "registered_office": company.REGISTERED_OFFICE,
        "support_email": company.SUPPORT_EMAIL,
        "support_phone": company.SUPPORT_PHONE,
        "support_hours": company.SUPPORT_HOURS,
        "grievance_officer": company.GRIEVANCE_OFFICER,
        "effective_date": format_date_long(),
        "quality_dispute_window_hours": str(settings.M1_QUALITY_DISPUTE_WINDOW_HOURS),
        "reschedule_free_notice_hours": str(settings.M1_RESCHEDULE_FREE_NOTICE_HOURS),
    }


def format_date_long() -> str:
    """`1 December 2026`: the date as every page prints it."""
    day = company.EFFECTIVE_DATE
    return f"{day.day} {day.strftime('%B')} {day.year}"


def fill(text: str, values: dict[str, str], *, where: str) -> str:
    def replace(match: re.Match[str]) -> str:
        name = match.group(1)
        if name not in values:
            raise LegalDocumentError(f"{where}: unknown token {{{{{name}}}}}")
        return values[name]

    return _TOKEN.sub(replace, text)


def parse_document(source: str, *, where: str, values: dict[str, str]) -> LegalDocument:
    match = re.match(r"^---\n(.*?)\n---\n(.*)$", source.replace("\r\n", "\n"), re.S)
    if match is None:
        raise LegalDocumentError(f"{where}: missing front matter")
    meta, summary = _parse_front_matter(match.group(1), where=where)
    body = fill(match.group(2), values, where=where)
    blocks = tuple(_parse_blocks(body))
    if not any(block.type == "heading" for block in blocks):
        raise LegalDocumentError(f"{where}: no headings")
    for key in ("slug", "title", "group", "status", "audience"):
        if not meta.get(key):
            raise LegalDocumentError(f"{where}: front matter needs {key!r}")
    if meta["group"] not in GROUPS:
        raise LegalDocumentError(f"{where}: group {meta['group']!r} is not one of {GROUPS}")
    if meta["status"] not in STATUSES:
        raise LegalDocumentError(f"{where}: status {meta['status']!r} is not one of {STATUSES}")
    if meta["audience"] not in AUDIENCES:
        raise LegalDocumentError(
            f"{where}: audience {meta['audience']!r} is not one of {AUDIENCES}"
        )
    return LegalDocument(
        slug=meta["slug"],
        title=meta["title"],
        group=cast("Group", meta["group"]),
        status=cast("Status", meta["status"]),
        audience=cast("Audience", meta["audience"]),
        summary=tuple(fill(line, values, where=where) for line in summary),
        blocks=blocks,
    )


def _parse_front_matter(text: str, *, where: str) -> tuple[dict[str, str], list[str]]:
    meta: dict[str, str] = {}
    summary: list[str] = []
    in_summary = False
    for line in text.splitlines():
        if in_summary and line.startswith("  - "):
            summary.append(line[4:].strip())
            continue
        in_summary = False
        key, sep, value = line.partition(":")
        if not sep:
            raise LegalDocumentError(f"{where}: cannot read front matter line {line!r}")
        if key == "summary" and not value.strip():
            in_summary = True
            continue
        meta[key.strip()] = value.strip()
    return meta, summary


def _parse_blocks(body: str) -> Iterable[Block]:
    anchors: set[str] = set()
    list_items: list[str] = []
    table_rows: list[tuple[str, ...]] = []

    def flush() -> Iterable[Block]:
        if list_items:
            yield Block(type="list", items=tuple(list_items))
            list_items.clear()
        if table_rows:
            yield Block(type="table", rows=tuple(table_rows))
            table_rows.clear()

    for raw in body.split("\n"):
        line = raw.strip()
        if line.startswith("- "):
            if table_rows:
                yield from flush()
            list_items.append(line[2:].strip())
            continue
        if line.startswith("|"):
            if list_items:
                yield from flush()
            cells = tuple(cell.strip() for cell in line.strip("|").split("|"))
            if not all(re.fullmatch(r"-{3,}", cell) for cell in cells):
                table_rows.append(cells)
            continue
        yield from flush()
        if not line:
            continue
        heading = re.match(r"^(#{2,3}) (.+)$", line)
        if heading:
            text = heading.group(2).strip()
            anchor = _unique_anchor(text, anchors)
            yield Block(type="heading", text=text, level=len(heading.group(1)), anchor=anchor)
            continue
        yield Block(type="paragraph", text=line)
    yield from flush()


def _unique_anchor(text: str, taken: set[str]) -> str:
    base = slugify(text) or "section"
    anchor = base
    suffix = 2
    while anchor in taken:
        anchor = f"{base}-{suffix}"
        suffix += 1
    taken.add(anchor)
    return anchor


@cache
def _load(values_key: tuple[tuple[str, str], ...]) -> dict[str, LegalDocument]:
    values = dict(values_key)
    documents: dict[str, LegalDocument] = {}
    for path in sorted(DOCUMENTS_DIR.glob("*.md")):
        document = parse_document(path.read_text(encoding="utf-8"), where=path.name, values=values)
        if document.slug != path.stem:
            raise LegalDocumentError(f"{path.name}: slug {document.slug!r} must match the file")
        documents[document.slug] = document
    return documents


def all_documents() -> dict[str, LegalDocument]:
    """Every document in `documents/` (not drafts), whether or not it is visible right now."""
    return _load(tuple(sorted(tokens().items())))


def rides_terms_published() -> bool:
    return rides_open_to(None)


def is_visible(document: LegalDocument) -> bool:
    if document.status == "gated" and document.slug in RIDES_DOCUMENTS:
        return rides_terms_published()
    return document.status == "published"


def published_documents() -> list[LegalDocument]:
    """The documents anyone can read today, in reading order: platform, services, policies."""
    order = {group: index for index, group in enumerate(GROUPS)}
    visible = [document for document in all_documents().values() if is_visible(document)]
    return sorted(visible, key=lambda document: (order[document.group], document.title))


def get_published(slug: str) -> LegalDocument | None:
    document = all_documents().get(slug)
    return document if document is not None and is_visible(document) else None
