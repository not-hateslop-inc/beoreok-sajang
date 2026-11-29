"""Local animated web chat for 버럭사장."""

import logging
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from threading import Lock
from uuid import UUID

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, UUID4
from starlette.middleware.trustedhost import TrustedHostMiddleware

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
app = FastAPI(title="버럭사장", docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    conversation_id: UUID4
    turn_id: UUID4
    message: str = Field(min_length=1, max_length=MAX_MESSAGE_LENGTH)


@dataclass
class Conversation:
    lock: Lock = field(default_factory=Lock)
    turns: deque[tuple[UUID, ChatTurn]] = field(
        default_factory=lambda: deque(maxlen=MAX_HISTORY_TURNS)
    )


conversations: dict[UUID, Conversation] = {}
conversations_lock = Lock()


@app.get("/api/chat/config")
def chat_config():
    return {
        "greeting": BOSS_GREETING,
        "emotions": EMOTION_LABELS,
        "max_message_length": MAX_MESSAGE_LENGTH,
    }


@app.post("/api/chat", response_model=ChatTurn)
def send_report(report: ChatRequest) -> ChatTurn:
    with conversations_lock:
        conversation = conversations.get(report.conversation_id)
        if conversation is None:
            conversation = conversations[report.conversation_id] = Conversation()

    with conversation.lock:
        for turn_id, turn in conversation.turns:
            if turn_id == report.turn_id:
                if turn.message != report.message:
                    raise HTTPException(status_code=409, detail="같은 보고 번호에 다른 내용이 들어왔어요.")
                return turn

        try:
            turn = chatbot.respond(report.message, [turn for _, turn in conversation.turns])
        except Exception as error:
            logger.error("답변 생성 실패 (%s)", type(error).__name__)
            raise HTTPException(
                status_code=503, detail="사장님의 답변을 가져오지 못했어요."
            ) from None
        conversation.turns.append((report.turn_id, turn))
        return turn


@app.middleware("http")
async def cache_control(request: Request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-cache" if request.url.path.startswith("/ui/") else "no-store"
    return response


@app.get("/")
def chat_page():
    return FileResponse(APP_DIR / "index.html")


app.mount("/ui", StaticFiles(directory=APP_DIR / "web"), name="ui")
