import sqlite3
from pathlib import Path

DB_PATH = Path(__file__).parent / "polls.db"
SCHEMA_PATH = Path(__file__).parent / "schema.sql"

SEED_POLLS = [
    {
        "question": "Which backend stack do you prefer for rapid full-stack prototyping?",
        "category": "Tech Stack",
        "options": [
            ("Python + FastAPI", 14),
            ("Node.js + Express", 11),
            ("Next.js API Routes", 8),
            ("Django REST Framework", 5),
        ],
    },
    {
        "question": "What is your preferred work model for software engineering roles?",
        "category": "Career",
        "options": [
            ("100% Remote", 22),
            ("Hybrid (2-3 days office)", 13),
            ("On-site Office", 4),
        ],
    },
    {
        "question": "Which database is best suited for lightweight real-time apps?",
        "category": "Databases",
        "options": [
            ("SQLite (WAL mode)", 12),
            ("PostgreSQL", 18),
            ("MongoDB", 9),
        ],
    },
]


def seed_database(force: bool = False):
    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA foreign_keys = ON;")

    with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
        conn.executescript(f.read())

    existing_count = conn.execute("SELECT COUNT(*) FROM polls").fetchone()[0]
    if existing_count > 0 and not force:
        conn.close()
        return

    if force:
        conn.execute("DELETE FROM vote_records;")
        conn.execute("DELETE FROM poll_options;")
        conn.execute("DELETE FROM polls;")

    for poll in SEED_POLLS:
        cursor = conn.execute(
            "INSERT INTO polls (question, category) VALUES (?, ?)",
            (poll["question"], poll["category"]),
        )
        poll_id = cursor.lastrowid
        for option_text, initial_votes in poll["options"]:
            conn.execute(
                "INSERT INTO poll_options (poll_id, option_text, votes) VALUES (?, ?, ?)",
                (poll_id, option_text, initial_votes),
            )

    conn.commit()
    conn.close()


if __name__ == "__main__":
    seed_database(force=True)
    print("Database seeded successfully with initial polls.")