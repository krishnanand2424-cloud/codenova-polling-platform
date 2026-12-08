import hashlib
import math
import sqlite3
from pathlib import Path
from typing import List, Optional

from fastapi import FastAPI, Header, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from seed import DB_PATH, seed_database

app = FastAPI(title="Real-Time Polling & Survey API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ConnectionManager:
    def __init__(self):
        self.active_connections: List[WebSocket] = []

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.append(websocket)

    def disconnect(self, websocket: WebSocket):
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)

    async def broadcast(self, message: dict):
        disconnected = []
        for connection in self.active_connections:
            try:
                await connection.send_json(message)
            except Exception:
                disconnected.append(connection)
        for conn in disconnected:
            self.disconnect(conn)


manager = ConnectionManager()


class PollCreate(BaseModel):
    question: str = Field(..., min_length=5, max_length=300)
    category: str = Field(default="General", max_length=50)
    options: List[str] = Field(..., min_length=2, max_length=10)


class VoteRequest(BaseModel):
    option_id: int


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def get_client_ip_hash(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    client_ip = forwarded.split(",")[0].strip() if forwarded else (request.client.host if request.client else "127.0.0.1")
    user_agent = request.headers.get("user-agent", "unknown")
    raw = f"{client_ip}:{user_agent}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]


def compute_exact_percentages(votes: List[int]) -> List[float]:
    total = sum(votes)
    if total == 0:
        return [0.0 for _ in votes]

    raw_tenths = [(v * 1000.0) / total for v in votes]
    floored = [int(math.floor(x)) for x in raw_tenths]
    remainder = 1000 - sum(floored)

    remainders_order = sorted(
        range(len(votes)),
        key=lambda i: raw_tenths[i] - floored[i],
        reverse=True,
    )
    for idx in remainders_order[:remainder]:
        floored[idx] += 1

    return [round(val / 10.0, 1) for val in floored]


def format_poll(conn: sqlite3.Connection, poll_row: sqlite3.Row, ip_hash: str, session_id: str) -> dict:
    poll_id = poll_row["id"]
    options_rows = conn.execute(
        "SELECT id, option_text, votes FROM poll_options WHERE poll_id = ? ORDER BY id ASC",
        (poll_id,),
    ).fetchall()

    votes_list = [opt["votes"] for opt in options_rows]
    percentages = compute_exact_percentages(votes_list)
    total_votes = sum(votes_list)

    voted_record = conn.execute(
        "SELECT option_id FROM vote_records WHERE poll_id = ? AND (ip_hash = ? OR session_id = ?)",
        (poll_id, ip_hash, session_id),
    ).fetchone()

    options_data = []
    for opt, pct in zip(options_rows, percentages):
        options_data.append(
            {
                "id": opt["id"],
                "option_text": opt["option_text"],
                "votes": opt["votes"],
                "percentage": pct,
            }
        )

    return {
        "id": poll_id,
        "question": poll_row["question"],
        "category": poll_row["category"],
        "created_at": poll_row["created_at"],
        "total_votes": total_votes,
        "has_voted": voted_record is not None,
        "voted_option_id": voted_record["option_id"] if voted_record else None,
        "options": options_data,
    }


@app.on_event("startup")
def on_startup():
    seed_database(force=False)


@app.get("/api/polls")
def list_polls(request: Request, x_session_id: Optional[str] = Header(default="anonymous")):
    ip_hash = get_client_ip_hash(request)
    session_id = (x_session_id or "anonymous").strip()

    conn = get_db()
    try:
        polls = conn.execute("SELECT * FROM polls ORDER BY id DESC").fetchall()
        return [format_poll(conn, p, ip_hash, session_id) for p in polls]
    finally:
        conn.close()


@app.post("/api/polls", status_code=201)
async def create_poll(
    payload: PollCreate,
    request: Request,
    x_session_id: Optional[str] = Header(default="anonymous"),
):
    cleaned_options = [opt.strip() for opt in payload.options if opt.strip()]
    if len(cleaned_options) < 2:
        raise HTTPException(status_code=400, detail="Please provide at least 2 non-empty answer choices.")
    if len(set(opt.lower() for opt in cleaned_options)) != len(cleaned_options):
        raise HTTPException(status_code=400, detail="Duplicate answer choices are not allowed in the same poll.")

    ip_hash = get_client_ip_hash(request)
    session_id = (x_session_id or "anonymous").strip()

    conn = get_db()
    try:
        cursor = conn.execute(
            "INSERT INTO polls (question, category) VALUES (?, ?)",
            (payload.question.strip(), payload.category.strip() or "General"),
        )
        poll_id = cursor.lastrowid
        for opt_text in cleaned_options:
            conn.execute(
                "INSERT INTO poll_options (poll_id, option_text, votes) VALUES (?, ?, 0)",
                (poll_id, opt_text),
            )
        conn.commit()
        poll_row = conn.execute("SELECT * FROM polls WHERE id = ?", (poll_id,)).fetchone()
        formatted = format_poll(conn, poll_row, ip_hash, session_id)
    finally:
        conn.close()

    await manager.broadcast({"type": "POLL_CREATED", "poll_id": poll_id})
    return formatted


@app.post("/api/polls/{poll_id}/vote")
async def cast_vote(
    poll_id: int,
    payload: VoteRequest,
    request: Request,
    x_session_id: Optional[str] = Header(default="anonymous"),
):
    ip_hash = get_client_ip_hash(request)
    session_id = (x_session_id or "anonymous").strip()

    conn = get_db()
    try:
        poll_row = conn.execute("SELECT * FROM polls WHERE id = ?", (poll_id,)).fetchone()
        if not poll_row:
            raise HTTPException(status_code=404, detail="Poll not found.")

        option_row = conn.execute(
            "SELECT id FROM poll_options WHERE id = ? AND poll_id = ?",
            (payload.option_id, poll_id),
        ).fetchone()
        if not option_row:
            raise HTTPException(status_code=400, detail="Invalid option selected for this poll.")

        existing_vote = conn.execute(
            "SELECT id FROM vote_records WHERE poll_id = ? AND (ip_hash = ? OR session_id = ?)",
            (poll_id, ip_hash, session_id),
        ).fetchone()
        if existing_vote:
            raise HTTPException(
                status_code=409,
                detail="Duplicate vote detected: You have already voted on this poll.",
            )

        try:
            conn.execute(
                "INSERT INTO vote_records (poll_id, option_id, ip_hash, session_id) VALUES (?, ?, ?, ?)",
                (poll_id, payload.option_id, ip_hash, session_id),
            )
            conn.execute(
                "UPDATE poll_options SET votes = votes + 1 WHERE id = ?",
                (payload.option_id,),
            )
            conn.commit()
        except sqlite3.IntegrityError:
            conn.rollback()
            raise HTTPException(
                status_code=409,
                detail="Duplicate vote detected: You have already voted on this poll.",
            )

        formatted = format_poll(conn, poll_row, ip_hash, session_id)
    finally:
        conn.close()

    await manager.broadcast({"type": "VOTE_CAST", "poll_id": poll_id})
    return formatted
@app.delete("/api/polls/{poll_id}")
async def delete_poll(poll_id: int):
    conn = get_db()
    try:
        poll_row = conn.execute("SELECT id FROM polls WHERE id = ?", (poll_id,)).fetchone()
        if not poll_row:
            raise HTTPException(status_code=404, detail="Poll not found.")

        conn.execute("DELETE FROM polls WHERE id = ?", (poll_id,))
        conn.commit()
    finally:
        conn.close()

    await manager.broadcast({"type": "POLL_DELETED", "poll_id": poll_id})
    return {"message": "Poll deleted successfully.", "poll_id": poll_id}


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await manager.connect(websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket)