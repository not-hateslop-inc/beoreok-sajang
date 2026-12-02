from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from unittest import TestCase
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

import app
from conversation_store import ConversationStore
from rag.chat import BossReply, ChatTurn, Finding, SourceExcerpt


def answer_to(message, history):
    return ChatTurn(
        message=message,
        answer=BossReply(
            reply=str([turn.message for turn in history]),
            emotion="growl",
            findings=[Finding(text="운영 기록 확인", chunk_ids=[1])],
            follow_up_questions=["예산은?"],
        ),
        sources={1: SourceExcerpt(
            source_id="OPS-001",
            title="워크숍 회고",
            department="운영·기획",
            url="https://example.com/ops-001",
            locator="3쪽",
            section="개선 사항",
            text="근거 문장",
        )},
    )


class ConversationsTest(TestCase):
    def setUp(self):
        temp = self.enterContext(TemporaryDirectory())
        self.path = Path(temp) / "conversations.sqlite3"
        self.enterContext(patch.object(app, "conversations", ConversationStore(self.path)))
        self.respond = self.enterContext(patch.object(app.chatbot, "respond", side_effect=answer_to))

    def client(self):
        return TestClient(app.app, base_url="http://localhost")

    def create(self, client):
        identifier = str(uuid4())
        response = client.post("/api/conversations", json={"id": identifier})
        self.assertEqual(response.status_code, 201)
        return identifier

    def send(self, client, conversation_id, message, turn_id=None):
        return client.post("/api/chat", json={
            "conversation_id": conversation_id,
            "turn_id": turn_id or str(uuid4()),
            "message": message,
        })

    def test_conversation_url_serves_chat_page_and_preserves_api(self):
        with self.client() as client:
            identifier = self.create(client)
            self.send(client, identifier, "URL 복원 확인")
            page = client.get(f"/conversations/{identifier}")
            self.assertEqual(page.status_code, 200)
            self.assertEqual(page.content, client.get("/").content)
            detail = client.get(f"/api/conversations/{identifier}").json()
            self.assertEqual(detail["turns"][0]["message"], "URL 복원 확인")

    def test_records_survive_restart_and_context_stays_local_and_bounded(self):
        with self.client() as client:
            first = self.create(client)
            second = self.create(client)
            self.assertEqual(client.get("/api/conversations").json(), [])
            early_id = str(uuid4())
            first_answer = self.send(client, first, "보고 0", early_id).json()
            self.assertEqual(self.send(client, second, "두 번째 대화").json()["answer"]["reply"], "[]")
            for index in range(1, 8):
                self.assertEqual(self.send(client, first, f"보고 {index}").status_code, 200)
            self.assertEqual(
                [turn.message for turn in self.respond.call_args.args[1]],
                [f"보고 {index}" for index in range(1, 7)],
            )
            self.assertEqual(
                [record["id"] for record in client.get("/api/conversations").json()],
                [first, second],
            )
            renamed = client.patch(f"/api/conversations/{first}", json={"title": "  보고 회의  "})
            self.assertEqual(renamed.json()["title"], "보고 회의")
            self.assertEqual(client.delete(f"/api/conversations/{second}").status_code, 204)

        with patch.object(app, "conversations", ConversationStore(self.path)), self.client() as restarted:
            detail = restarted.get(f"/api/conversations/{first}").json()
            self.assertEqual(detail["title"], "보고 회의")
            self.assertEqual([turn["message"] for turn in detail["turns"]], [
                f"보고 {index}" for index in range(8)
            ])
            self.assertEqual(detail["turns"][0], {"id": early_id, **first_answer})
            self.respond.reset_mock()
            self.assertEqual(self.send(restarted, first, "보고 0", early_id).json(), first_answer)
            self.assertEqual(self.send(restarted, first, "다른 내용", early_id).status_code, 409)
            self.respond.assert_not_called()
            self.assertEqual(restarted.get(f"/api/conversations/{second}").status_code, 404)
            self.assertEqual(self.send(restarted, second, "삭제된 대화").status_code, 404)

    def test_failed_reply_is_hidden_until_a_retry_completes(self):
        turn_id = str(uuid4())
        self.respond.side_effect = [RuntimeError("temporary failure"), answer_to("초안", [])]
        with self.client() as client:
            identifier = self.create(client)
            self.assertEqual(self.send(client, identifier, "초안", turn_id).status_code, 503)
            self.assertEqual(client.get("/api/conversations").json(), [])
            self.assertEqual(client.get(f"/api/conversations/{identifier}").json()["turns"], [])
            self.assertEqual(self.send(client, identifier, "초안", turn_id).status_code, 200)
            self.assertEqual(client.get("/api/conversations").json()[0]["title"], "초안")
            turns = client.get(f"/api/conversations/{identifier}").json()["turns"]
            self.assertEqual([turn["id"] for turn in turns], [turn_id])

    def test_deleting_a_conversation_during_generation_does_not_restore_it(self):
        started = Event()
        resume = Event()

        def delayed_answer(message, history):
            started.set()
            if not resume.wait(timeout=5):
                raise TimeoutError
            return answer_to(message, history)

        with self.client() as client, ThreadPoolExecutor() as pool:
            identifier = self.create(client)
            self.assertEqual(self.send(client, identifier, "첫 보고").status_code, 200)
            self.respond.side_effect = delayed_answer
            future = pool.submit(self.send, client, identifier, "늦게 완료되는 보고")
            try:
                self.assertTrue(started.wait(timeout=5))
                self.assertEqual(client.delete(f"/api/conversations/{identifier}").status_code, 204)
            finally:
                resume.set()
            self.assertEqual(future.result(timeout=5).status_code, 404)
            self.assertEqual(client.get("/api/conversations").json(), [])
