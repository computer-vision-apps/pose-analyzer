"""Bounded process-local review sessions, keyed by a per-tab capability."""

from dataclasses import dataclass
from hmac import compare_digest
from time import monotonic
from uuid import uuid4

from fastapi import HTTPException

TTL_SECONDS = 30 * 60
MAX_SESSIONS = 12


@dataclass
class Session:
    id: str
    owner: str
    expires: float
    result: dict
    correction: int | None = None

    def summary(self) -> dict:
        return {
            "id": self.id, "source": self.result["source"], "rep_count": self.result["rep_count"],
            "count_status": self.result["count_status"],
            "correction": self.correction, "expires_in_seconds": max(0, int(self.expires - monotonic())),
        }


class SessionStore:
    def __init__(self):
        self.records: dict[str, Session] = {}

    def expire(self) -> None:
        now = monotonic()
        for session_id in [session.id for session in self.records.values() if session.expires <= now]:
            del self.records[session_id]

    def admit(self) -> None:
        self.expire()
        if len(self.records) >= MAX_SESSIONS:
            raise HTTPException(429, "session_capacity")

    def create(self, owner: str, result: dict) -> Session:
        self.admit()
        session = Session(uuid4().hex, owner, monotonic() + TTL_SECONDS, result)
        self.records[session.id] = session
        return session

    def get(self, owner: str, session_id: str) -> Session:
        self.expire()
        session = self.records.get(session_id)
        if session is None or not compare_digest(session.owner, owner):
            raise HTTPException(404, "session_missing")
        return session

    def delete(self, owner: str, session_id: str) -> None:
        del self.records[self.get(owner, session_id).id]
