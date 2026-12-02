"""Local animated web chat for 버럭사장."""

import logging
import os
from asyncio import to_thread
from html import escape
from contextlib import asynccontextmanager
from pathlib import Path
from threading import Lock
from uuid import UUID
from weakref import WeakValueDictionary

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, UUID4
from starlette.middleware.trustedhost import TrustedHostMiddleware

from conversation_store import (
    DEFAULT_DB_PATH,
    MAX_TITLE_LENGTH,
    ConversationDetail,
    ConversationMissing,
    ConversationStore,
    ConversationSummary,
    TurnConflict,
)
from rag.chat import (
    BOSS_GREETING,
    EMOTION_LABELS,
    MAX_HISTORY_TURNS,
    MAX_MESSAGE_LENGTH,
    BossChat,
    ChatTurn,
)

logger = logging.getLogger(__name__)
chatbot = BossChat()
APP_DIR = Path(__file__).resolve().parent
conversations = ConversationStore(Path(os.getenv("BEOREOK_CHAT_DB_PATH") or DEFAULT_DB_PATH).expanduser())
turn_locks = WeakValueDictionary()
turn_locks_guard = Lock()


@asynccontextmanager
async def lifespan(_app):
    conversations.initialize()
    if os.getenv("BEOREOK_WARMUP") == "1":
        from rag.index import SearchIndex

        with SearchIndex() as index:
            index.stats()
        await to_thread(chatbot._encoder.query, "서비스 준비")
    yield


app = FastAPI(title="버럭사장", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
allowed_hosts = ["127.0.0.1", "localhost"] + [
    host.strip() for host in os.getenv("BEOREOK_ALLOWED_HOSTS", "").split(",") if host.strip()
]
app.add_middleware(TrustedHostMiddleware, allowed_hosts=allowed_hosts)


@app.get("/healthz")
def health():
    return {"status": "ok"}


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    conversation_id: UUID4
    turn_id: UUID4
    message: str = Field(min_length=1, max_length=MAX_MESSAGE_LENGTH)


class CreateConversation(BaseModel):
    id: UUID4


class RenameConversation(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    title: str = Field(min_length=1, max_length=MAX_TITLE_LENGTH)


@app.exception_handler(ConversationMissing)
async def missing_conversation(_request: Request, _error: ConversationMissing):
    return JSONResponse({"detail": "대화를 찾을 수 없어요."}, status_code=404)


@app.get("/api/conversations")
def list_conversations() -> list[ConversationSummary]:
    return conversations.list()


@app.post("/api/conversations", status_code=201)
def create_conversation(conversation: CreateConversation) -> CreateConversation:
    conversations.create(conversation.id)
    return conversation


@app.get("/api/conversations/{conversation_id}")
def get_conversation(conversation_id: UUID4) -> ConversationDetail:
    return conversations.detail(conversation_id)


@app.patch("/api/conversations/{conversation_id}")
def rename_conversation(conversation_id: UUID4, change: RenameConversation) -> ConversationSummary:
    return conversations.rename(conversation_id, change.title)


@app.delete("/api/conversations/{conversation_id}", status_code=204)
def delete_conversation(conversation_id: UUID4):
    conversations.delete(conversation_id)


@app.get("/api/chat/config")
def chat_config():
    return {
        "greeting": BOSS_GREETING,
        "emotions": EMOTION_LABELS,
        "max_message_length": MAX_MESSAGE_LENGTH,
        "max_title_length": MAX_TITLE_LENGTH,
    }


@app.post("/api/chat", response_model=ChatTurn)
def send_report(report: ChatRequest) -> ChatTurn:
    with turn_locks_guard:
        lock = turn_locks.get(report.conversation_id)
        if lock is None:
            lock = turn_locks[report.conversation_id] = Lock()

    with lock:
        try:
            existing, history = conversations.prepare(
                report.conversation_id, report.turn_id, report.message, MAX_HISTORY_TURNS
            )
            if existing is not None:
                return existing

            try:
                turn = chatbot.respond(report.message, history)
            except Exception as error:
                logger.error("답변 생성 실패 (%s)", type(error).__name__)
                raise HTTPException(
                    status_code=503, detail="사장님의 답변을 가져오지 못했어요."
                ) from None
            return conversations.save(report.conversation_id, report.turn_id, turn)
        except TurnConflict:
            raise HTTPException(status_code=409, detail="같은 보고 번호에 다른 내용이 들어왔어요.") from None


@app.middleware("http")
async def cache_control(request: Request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-cache" if request.url.path.startswith("/ui/") else "no-store"
    return response


@app.get("/")
@app.get("/conversations/{conversation_id:uuid}")
def chat_page(request: Request):
    site_url = (os.getenv("BEOREOK_PUBLIC_URL") or str(request.base_url)).rstrip("/")
    page = (APP_DIR / "index.html").read_text(encoding="utf-8")
    return HTMLResponse(page.replace("__SITE_URL__", escape(site_url, quote=True)))


app.mount("/ui", StaticFiles(directory=APP_DIR / "web"), name="ui")
