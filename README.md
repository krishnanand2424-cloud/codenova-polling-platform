# PulsePoll Live — Real-Time Polling & Survey Platform

A full-stack real-time polling and survey web application built for **Task 3** of the **CodeNova Full Stack Development Internship (Batch 02)**. Users can author custom polls, cast votes with immediate visual confirmation, view live percentage breakdowns that always normalize to **100.0%**, and experience automatic duplicate vote prevention across desktop and mobile devices.

---

## Core Features

- **Custom Poll Creation:** Author questions with categories and 2 to 8 customizable answer choices.
- **Real-Time WebSocket Synchronization:** Live vote counts and percentage bars update automatically across open browser sessions without page reloads.
- **Exact 100% Percentage Normalization:** Uses the **Largest Remainder Method** on the backend so displayed option percentages always sum to `100.0%`.
- **Dual-Layer Duplicate Vote Prevention:** Validates both client session tokens (`X-Session-Id`) and SHA-256 hashed client IP/User-Agent signatures with database `UNIQUE` constraints, displaying a non-intrusive warning notice on repeat attempts without skewing results.
- **Responsive Mobile & Desktop UI:** Card-based layout tested across desktop browsers and mobile viewports over local network hosting.

---

## Tech Stack

- **Frontend:** React 19, Vite, CSS3 (Responsive Grid & Animated Progress Bars), WebSocket Client
- **Backend:** Python, FastAPI, Uvicorn (ASGI + WebSockets), Pydantic
- **Database:** SQLite3 with Foreign Key enforcement & automated seed script (`server/seed.py`)

---

## Database Schema & Entity-Relationship Diagram

The SQLite database (`server/polls.db`) consists of three normalized tables defined in `server/schema.sql`:

```text
+-----------------------------------+       +-----------------------------------+
|               polls               |       |           poll_options            |
+-----------------------------------+       +-----------------------------------+
| PK | id          | INTEGER        |<---+  | PK | id          | INTEGER        |
|    | question    | TEXT NOT NULL  |    +--| FK | poll_id     | INTEGER        |
|    | category    | TEXT           |       |    | option_text | TEXT NOT NULL  |
|    | created_at  | TIMESTAMP      |       |    | votes       | INTEGER        |
+-----------------------------------+       +-----------------------------------+
                 ^                                            ^
                 |                                            |
                 |        +-----------------------------------+---+
                 |        |             vote_records              |
                 |        +---------------------------------------+
                 |        | PK     | id         | INTEGER         |
                 +--------| FK, UQ | poll_id    | INTEGER         |
                          | FK     | option_id  | INTEGER         |
                          | UQ     | ip_hash    | TEXT NOT NULL   |
                          | UQ     | session_id | TEXT NOT NULL   |
                          |        | voted_at   | TIMESTAMP       |
                          +---------------------------------------+