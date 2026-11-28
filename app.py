"""Local Streamlit chat for 버럭사장."""

import logging
from urllib.parse import urlsplit

import streamlit as st

from rag.chat import EMOTION_LABELS, MAX_MESSAGE_LENGTH, BossChat, ChatTurn


@st.cache_resource(show_spinner=False)
def chatbot():
    return BossChat()


def show_answer(turn: ChatTurn):
    with st.chat_message("버럭사장", avatar=":material/person:"):
        st.caption(f"감정 · {EMOTION_LABELS[turn.answer.emotion]}")
        st.text(turn.answer.reply)
        for finding in turn.answer.findings:
            st.text(finding.text)
            excerpts_by_source = {}
            for chunk_id in dict.fromkeys(finding.chunk_ids):
                source = turn.sources[chunk_id]
                excerpts_by_source.setdefault(source.source_id, []).append(source)
            with st.expander("근거 보기"):
                for excerpts in excerpts_by_source.values():
                    source = excerpts[0]
                    url = urlsplit(source.url)
                    if url.scheme in {"https", "http"} and url.netloc:
                        st.link_button(source.title, source.url, icon=":material/open_in_new:")
                    else:
                        st.text(source.title)
                    for excerpt in excerpts:
                        location = " · ".join(filter(None, (excerpt.department, excerpt.locator, excerpt.section)))
                        st.caption(location)
                        st.text(excerpt.text)
        for question in turn.answer.follow_up_questions:
            st.text(question)


def main():
    st.set_page_config(page_title="버럭사장", page_icon=":material/forum:")
    st.title("버럭사장")

    if "turns" not in st.session_state:
        st.session_state.turns = []
        st.session_state.pending = None

    with st.chat_message("버럭사장", avatar=":material/person:"):
        st.caption(f"감정 · {EMOTION_LABELS['neutral']}")
        st.text("그래, 들어와. 무슨 일인데? 요점부터 말해 봐.")

    for turn in st.session_state.turns:
        with st.chat_message("user"):
            st.text(turn.message)
        show_answer(turn)

    message = st.chat_input("사장님께 보고하기", max_chars=MAX_MESSAGE_LENGTH)
    attempt = bool(message and message.strip())
    if attempt:
        st.session_state.pending = message.strip()

    pending = st.session_state.pending
    if pending is None:
        return

    with st.chat_message("user"):
        st.text(pending)

    if not attempt:
        st.error("답변을 가져오지 못했습니다.")
        attempt = st.button("다시 시도")

    if attempt:
        with st.spinner("사장님이 보고를 검토하는 중입니다…"):
            try:
                turn = chatbot().respond(pending, st.session_state.turns)
            except Exception as error:
                logging.getLogger(__name__).error("답변 생성 실패 (%s)", type(error).__name__)
                st.rerun()
            st.session_state.turns.append(turn)
            st.session_state.pending = None
        st.rerun()


if __name__ == "__main__":
    main()
