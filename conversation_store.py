"""SQLite storage for the local office's conversations."""

from __future__ import annotations

import json
import sqlite3
from contextlib import closing, contextmanager
from pathlib import Path
from time import time_ns
from uuid import UUID

from pydantic import BaseModel

from rag.chat import ChatTurn

MAX_TITLE_LENGTH = 80
DEFAULT_DB_PATH = Path.home() / ".local/share/beoreok-sajang/conversations.sqlite3"


class ConversationSummary(BaseModel):
    id: UUID
    title: str
    updated_at: int


class StoredTurn(ChatTurn):
    id: UUID


class ConversationDetail(BaseModel):
    id: UUID
    title: str | None
    turns: list[StoredTurn]


class ConversationMissing(Exception):
    pass


class TurnConflict(Exception):
    pass


class ConversationStore:
    def __init__(self, path: Path):
        self.path = path

    @contextmanager
    def connect(self):
        with closing(sqlite3.connect(self.path)) as db:
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA foreign_keys = ON")
            with db:
                yield db

    def initialize(self):
        self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        with self.connect() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS conversations (
                    id TEXT PRIMARY KEY,
                    title TEXT,
                    updated_at INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS turns (
                    sequence INTEGER PRIMARY KEY,
                    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
                    id TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    UNIQUE (conversation_id, id)
                );
                CREATE INDEX IF NOT EXISTS turns_in_order ON turns (conversation_id, sequence);
            """)

    def create(self, conversation_id: UUID):
        with self.connect() as db:
            db.execute(
                "INSERT INTO conversations (id, updated_at) VALUES (?, ?) ON CONFLICT(id) DO NOTHING",
                (str(conversation_id), time_ns() // 1_000_000),
            )

    def list(self) -> list[ConversationSummary]:
        with self.connect() as db:
            rows = db.execute("""
                SELECT id, title, updated_at FROM conversations WHERE title IS NOT NULL
                ORDER BY updated_at DESC, id
            """)
            return [ConversationSummary(**row) for row in rows]

    def detail(self, conversation_id: UUID) -> ConversationDetail:
        identifier = str(conversation_id)
        with self.connect() as db:
            db.execute("BEGIN")
            conversation = db.execute(
                "SELECT title FROM conversations WHERE id = ?", (identifier,)
            ).fetchone()
            if conversation is None:
                raise ConversationMissing
            rows = db.execute(
                "SELECT id, payload FROM turns WHERE conversation_id = ? ORDER BY sequence",
                (identifier,),
            )
            turns = [
                StoredTurn(id=row["id"], **json.loads(row["payload"]))
                for row in rows
            ]
            return ConversationDetail(id=conversation_id, title=conversation["title"], turns=turns)

    def rename(self, conversation_id: UUID, title: str) -> ConversationSummary:
        with self.connect() as db:
            row = db.execute("""
                UPDATE conversations SET title = ? WHERE id = ? AND title IS NOT NULL
                RETURNING id, title, updated_at
            """, (title, str(conversation_id))).fetchone()
            if row is None:
                raise ConversationMissing
            return ConversationSummary(**row)

    def delete(self, conversation_id: UUID):
        with self.connect() as db:
            result = db.execute("DELETE FROM conversations WHERE id = ?", (str(conversation_id),))
            if result.rowcount == 0:
                raise ConversationMissing

    def find_turn(
        self, db: sqlite3.Connection, conversation_id: str, turn_id: UUID, message: str
    ) -> ChatTurn | None:
        row = db.execute(
            "SELECT payload FROM turns WHERE conversation_id = ? AND id = ?",
            (conversation_id, str(turn_id)),
        ).fetchone()
        if row is None:
            return None
        turn = ChatTurn.model_validate_json(row["payload"])
        if turn.message != message:
            raise TurnConflict
        return turn

    def prepare(
        self, conversation_id: UUID, turn_id: UUID, message: str, limit: int
    ) -> tuple[ChatTurn | None, list[ChatTurn]]:
        identifier = str(conversation_id)
        with self.connect() as db:
            db.execute("BEGIN")
            if db.execute("SELECT 1 FROM conversations WHERE id = ?", (identifier,)).fetchone() is None:
                raise ConversationMissing
            existing = self.find_turn(db, identifier, turn_id, message)
            if existing is not None:
                return existing, []
            rows = db.execute("""
                SELECT payload FROM turns WHERE conversation_id = ? ORDER BY sequence DESC LIMIT ?
            """, (identifier, limit)).fetchall()
            return None, [ChatTurn.model_validate_json(row["payload"]) for row in reversed(rows)]

    def save(self, conversation_id: UUID, turn_id: UUID, turn: ChatTurn) -> ChatTurn:
        identifier = str(conversation_id)
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            existing = self.find_turn(db, identifier, turn_id, turn.message)
            if existing is not None:
                return existing
            title = " ".join(turn.message.split())[:MAX_TITLE_LENGTH].strip()
            result = db.execute("""
                UPDATE conversations SET title = COALESCE(title, ?), updated_at = ? WHERE id = ?
            """, (title, time_ns() // 1_000_000, identifier))
            if result.rowcount == 0:
                raise ConversationMissing
            db.execute(
                "INSERT INTO turns (conversation_id, id, payload) VALUES (?, ?, ?)",
                (identifier, str(turn_id), turn.model_dump_json()),
            )
            return turn
