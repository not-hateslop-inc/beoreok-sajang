"""Convert participant source snapshots into searchable documents and records."""

import csv
import json
import re
import subprocess
from dataclasses import dataclass, field
from datetime import date, datetime
from pathlib import Path
from urllib.parse import quote

from bs4 import BeautifulSoup
from icalendar import Calendar
from openpyxl import load_workbook
from openpyxl.utils import get_column_letter

ID_PATTERN = re.compile(
    r"\b(?:EVT-\d{3}|OPS-\d{3}|EDU-\d{4}-H[12]-\d+|"
    r"(?:TXN|CLM|PAY|BUD)-\d{4}-H[12]-\d+|APP-\d{4}H[12]-\d+|POL-\d+)\b",
    re.IGNORECASE,
)
GROUPS = {
    "company": "공통",
    "sessions": "교육·지식관리",
    "education": "교육·지식관리",
    "events": "운영·기획",
    "operations": "운영·기획",
}
FINANCE_URL = "https://docs.google.com/spreadsheets/d/1Adfyu2guK1JCacHwyz3zZoWtpF5fx_lFcVGc3zjfkOw/edit"
HIRING_URL = "https://docs.google.com/spreadsheets/d/1SvY1T8lI2o0y9kKcX9pIl3CHLfHVvpg9/edit"
HIRING_CSV_URL = "https://app.notion.com/p/f6ba0048876b83418e8c01a754b69010#421a0048876b83f085a88198aabf9b59"
CALENDAR_URL = (
    "https://calendar.google.com/calendar/embed?src="
    "d8f7f014139209acc9ed34555c676340231dc96aa8491f1c2c62078b8cbe3f18"
    "%40group.calendar.google.com&ctz=Asia%2FSeoul"
)
FINANCE_TABS = {
    "예산": (588724716, {7, 16}),
    "거래내역": (1052694386, {6}),
    "정산요청": (1334794307, {6}),
    "지급예정": (1303548427, {6}),
    "권한기준": (819857610, {6}),
}
HIRING_TABS = {"채용 현황": (None, {6}), "지원자 기록": (None, {1})}
TEXT_SUFFIXES = {
    ".md", ".txt", ".rst", ".html", ".ipynb", ".py", ".json", ".jsonl", ".csv",
    ".yml", ".yaml", ".toml", ".graphml",
}
CONFIG_NAMES = {".env.example", ".gitignore", ".gitkeep"}


@dataclass
class Source:
    id: str
    provider: str
    department: str
    kind: str
    title: str
    url: str
    locator: str
    sections: list[tuple[str, str]]
    metadata: dict = field(default_factory=dict)
    explicit_ids: list[str] = field(default_factory=list)


def load_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def markdown_sections(body):
    heading, lines = "", []
    for line in body.splitlines():
        match = re.fullmatch(r"\s*#{1,6}\s+(.+)", line)
        if match:
            if "\n".join(lines).strip():
                yield heading, "\n".join(lines).strip()
            heading, lines = match.group(1).strip(), []
        else:
            lines.append(line)
    if "\n".join(lines).strip():
        yield heading, "\n".join(lines).strip()


def notion_plain_text(body, page_titles):
    soup = BeautifulSoup(body, "html.parser")
    for tag in soup.find_all("date"):
        values = [tag.get(key, "") for key in ("start", "start-time", "end", "end-time")]
        tag.replace_with(" ".join(value for value in values if value))
    for tag in soup.find_all("mention"):
        target = tag.get("url", "")
        tag.replace_with(tag.get_text(strip=True) or page_titles.get(target, ""))
    for tag in soup.find_all(["file", "pdf"]):
        name = tag.get("source", "").partition("&name=")[2]
        tag.replace_with(name)
    for tag in soup.find_all(["image", "embed", "database", "colgroup"]):
        tag.decompose()
    for tag in soup.find_all("br"):
        tag.replace_with("\n")
    for row in soup.find_all("tr"):
        cells = [cell.get_text(" ", strip=True) for cell in row.find_all(["th", "td"], recursive=False)]
        row.replace_with("\n" + " | ".join(cells) + "\n")
    for item in soup.find_all(["li", "p", "table", "column", "callout", "page"]):
        item.append("\n")
    text = soup.get_text()
    text = re.sub(r"!?(?:\[([^\[\]]*)\])\(https?://[^)]+\)", r"\1", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def notion_sources(raw):
    row_by_url = {}
    for path in sorted(raw.glob("*.rows.json")):
        payload = load_json(path)
        for row in payload["rows"]["results"]:
            row_by_url[row["url"]] = {**row, "data_source_id": payload["id"]}
    pages = [load_json(path) for path in sorted(raw.glob("*.page.json"))]
    page_titles = {page["url"]: page["title"] for page in pages}
    expected = set(row_by_url) - set(page_titles)
    if expected:
        raise ValueError(f"{len(expected)} Notion DB rows have no page snapshot")
    for page in pages:
        body = page["body"].partition("<content>")[2].partition("</content>")[0]
        if not body or page["truncated"] or page["unknown_block_ids"]:
            raise ValueError(f"Incomplete Notion page: {page['id']}")
        fields = row_by_url.get(page["url"], {})
        explicit_ids = [fields[key] for key in ("EDU-ID", "EVT-ID", "문서 ID") if fields.get(key)]
        relations = {}
        for key, value in fields.items():
            if isinstance(value, str) and value.startswith('["https://app.notion.com/'):
                relations[key] = json.loads(value)
        explicit_ids.extend(
            row_by_url[url][key]
            for urls in relations.values()
            for url in urls
            for key in ("EDU-ID", "EVT-ID", "문서 ID")
            if row_by_url.get(url, {}).get(key)
        )
        clean = notion_plain_text(body, page_titles)
        sections = list(markdown_sections(clean)) or [("", page["title"])]
        yield Source(
            f"notion:{page['id']}", "notion", GROUPS[page["group"]], "document",
            page["title"], page["url"], "", sections,
            {"properties": fields, "relations": relations, "edited_at": page["edited"]},
            explicit_ids,
        )


def docs_elements(elements):
    for element in elements:
        if "paragraph" in element:
            paragraph = element["paragraph"]
            text = "".join(item.get("textRun", {}).get("content", "") for item in paragraph["elements"])
            style = paragraph.get("paragraphStyle", {}).get("namedStyleType", "")
            yield style, text.strip()
        if "table" in element:
            for row in element["table"]["tableRows"]:
                cells = [
                    " ".join(value for _, value in docs_elements(cell["content"]))
                    for cell in row["tableCells"]
                ]
                yield "TABLE", " | ".join(cells)
        if "tableOfContents" in element:
            yield from docs_elements(element["tableOfContents"]["content"])


def google_docs(path):
    document = load_json(path)
    for tab in document["tabs"]:
        lines = []
        for style, text in docs_elements(tab.get("body", {}).get("content", [])):
            if text:
                lines.append(f"# {text}" if style.startswith("HEADING_") else text)
        if not lines:
            continue
        yield Source(
            f"gdocs:{document['documentId']}:{tab['tabId']}", "google_docs", "재무·회계",
            "document", document["title"], document["document_url"], tab["title"],
            list(markdown_sections("\n\n".join(lines))),
            {"tab_id": tab["tabId"], "parent_tab_id": tab.get("parentTabId")},
        )


def clean_cell(value):
    if isinstance(value, datetime) and value.time().isoformat() == "00:00:00":
        return value.date().isoformat()
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    return value


def workbook_rows(path, source_name, url, tabs):
    values = load_workbook(path, read_only=True, data_only=True)
    formulas = load_workbook(path, read_only=True, data_only=False)
    try:
        for sheet in values:
            sheet_id, header_rows = tabs[sheet.title]
            header = ()
            raw_rows = zip(sheet.values, formulas[sheet.title].values, strict=True)
            for number, (row, expressions) in enumerate(raw_rows, 1):
                if number in header_rows:
                    header = row
                    continue
                if not any(value is not None for value in expressions):
                    continue
                if sheet.title == "예산" and 11 <= number < 16:
                    header = ()
                if sheet.title == "채용 현황" and number > 10:
                    header = ()
                fields = {}
                for position, (value, expression) in enumerate(zip(row, expressions, strict=True)):
                    if expression is None:
                        continue
                    column = get_column_letter(position + 1)
                    name = str(header[position]) if position < len(header) and header[position] else column
                    fields[column] = {"label": name, "value": clean_cell(value)}
                    if isinstance(expression, str) and expression.startswith("="):
                        fields[column]["formula"] = expression
                line = "\n".join(
                    f"{cell['label']}: {cell['value']}" for cell in fields.values() if cell["value"] is not None
                )
                first = str(row[0] or "").strip()
                locator = f"{sheet.title} · {number}행"
                direct = f"{url}#gid={sheet_id}&range={number}:{number}" if sheet_id is not None else url
                yield Source(
                    f"sheet:{source_name}:{sheet.title}:{number}", "google_sheets",
                    "재무·회계" if source_name == "finance" else "운영·기획", "row",
                    f"{sheet.title} {first or number}", direct, locator, [("", line or first)],
                    {"sheet": sheet.title, "sheet_id": sheet_id, "row": number, "cells": fields},
                    ID_PATTERN.findall(first),
                )
    finally:
        values.close()
        formulas.close()


def hiring_sources(raw):
    with (raw / "notion/recruitment.csv").open(encoding="utf-8-sig", newline="") as file:
        supplement = {row["지원자 ID"]: row for row in csv.DictReader(file)}
    seen = set()
    for source in workbook_rows(raw / "google/hire.xlsx", "hire", HIRING_URL, HIRING_TABS):
        fields = source.metadata["cells"]
        if source.metadata["sheet"] == "지원자 기록":
            by_label = {cell["label"]: cell["value"] for cell in fields.values()}
            applicant = by_label["지원자 ID"]
            if applicant in seen or applicant not in supplement:
                raise ValueError(f"Recruitment sources do not align for {applicant}")
            seen.add(applicant)
            csv_fields = supplement[applicant]
            differences = {
                key: {"workbook": by_label.get(key), "csv": value}
                for key, value in csv_fields.items()
                if str(by_label.get(key) or "").strip() != value.strip()
            }
            source.metadata["csv_url"] = HIRING_CSV_URL
            if differences:
                source.metadata["csv_differences"] = differences
        yield source
    if seen != set(supplement):
        raise ValueError("Recruitment CSV has unmatched applicant IDs")


def github_sources(root):
    refs = load_json(root / "raw/github/commits.json")
    for repo, commit in sorted(refs.items()):
        if not re.fullmatch(r"edu-[a-z0-9-]+", repo) or not re.fullmatch(r"[0-9a-f]{40}", commit):
            raise ValueError(f"Invalid GitHub snapshot metadata for {repo}")
        checkout = root / "git" / repo
        listing = subprocess.check_output(["git", "ls-tree", "-rz", commit], cwd=checkout)
        for entry in listing.decode().strip("\0").split("\0"):
            if not entry:
                continue
            spec, name = entry.split("\t", 1)
            mode, object_type, object_id = spec.split()
            suffix = Path(name).suffix.lower()
            if object_type != "blob" or mode == "120000" or name in CONFIG_NAMES:
                continue
            if suffix not in TEXT_SUFFIXES and Path(name).name not in {"LICENSE", "Dockerfile", "Makefile"}:
                continue
            raw = subprocess.check_output(["git", "cat-file", "blob", object_id], cwd=checkout).decode("utf-8-sig")
            if suffix == ".ipynb":
                raw = "\n\n".join("".join(cell["source"]) for cell in json.loads(raw)["cells"])
            elif suffix == ".html":
                raw = BeautifulSoup(raw, "html.parser").get_text("\n", strip=True)
            if not raw.strip():
                continue
            kind = "document" if suffix in {".md", ".txt", ".rst", ".html", ".ipynb"} else "code"
            yield Source(
                f"github:{repo}:{name}", "github", "교육·지식관리", kind,
                f"{repo} · {name}", f"https://github.com/not-hateslop-inc/{repo}/blob/{commit}/{quote(name)}",
                name, list(markdown_sections(raw)),
                {"repository": repo, "commit": commit, "path": name},
            )


def schedule_sources(path):
    calendar = Calendar.from_ical(path.read_bytes())
    for event in calendar.walk("VEVENT"):
        title = str(event["SUMMARY"])
        uid = str(event["UID"])
        recurrence = event.get("RECURRENCE-ID")
        dates = {key.lower(): clean_cell(event.decoded(key)) for key in ("DTSTART", "DTEND") if key in event}
        detail = {"uid": uid, "summary": title, **dates}
        for key in ("RRULE", "RECURRENCE-ID", "STATUS", "DESCRIPTION", "LOCATION"):
            if key in event:
                detail[key.lower()] = event[key].to_ical().decode()
        detail["all_day"] = not isinstance(event.decoded("DTSTART"), datetime)
        line = "\n".join(f"{key}: {value}" for key, value in detail.items() if key != "uid")
        yield Source(
            f"calendar:{uid}:{recurrence or ''}", "calendar", "공통", "event",
            title, CALENDAR_URL, dates["dtstart"], [("", line)], detail,
        )


def all_sources(root: Path):
    raw = root / "raw"
    yield from notion_sources(raw / "notion")
    yield from google_docs(raw / "google/finance-scenario.json")
    yield from workbook_rows(raw / "google/finance.xlsx", "finance", FINANCE_URL, FINANCE_TABS)
    yield from hiring_sources(raw)
    yield from github_sources(root)
    yield from schedule_sources(raw / "calendar/company.ics")
