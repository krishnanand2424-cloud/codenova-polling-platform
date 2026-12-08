import { useEffect, useRef, useState } from "react";
import "./App.css";

const API_HOST = window.location.hostname;
const API_BASE = `http://${API_HOST}:8000`;
const WS_URL = `ws://${API_HOST}:8000/ws`;
function getOrCreateSessionId() {
  let sid = localStorage.getItem("codenova_poll_session_id");
  if (!sid) {
    sid =
      "sess_" +
      Math.random().toString(36).substring(2, 10) +
      "_" +
      Date.now().toString(36);
    localStorage.setItem("codenova_poll_session_id", sid);
  }
  return sid;
}

export default function App() {
  const [polls, setPolls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [showCreateForm, setShowCreateForm] = useState(false);

  const [question, setQuestion] = useState("");
  const [category, setCategory] = useState("Tech Stack");
  const [options, setOptions] = useState(["", ""]);
  const [submittingPoll, setSubmittingPoll] = useState(false);

  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);
  const sessionIdRef = useRef(getOrCreateSessionId());

  const showToast = (message, type = "success") => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToast({ message, type });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 4500);
  };

  const fetchPolls = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/polls`, {
        headers: {
          "X-Session-Id": sessionIdRef.current,
        },
      });
      if (!res.ok) throw new Error("Failed to load polls.");
      const data = await res.json();
      setPolls(data);
    } catch (err) {
      showToast(err.message || "Unable to connect to backend server.", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPolls();

    let ws;
    let reconnectTimeout;

    const connectWebSocket = () => {
      ws = new WebSocket(WS_URL);

      ws.onopen = () => {
        setWsConnected(true);
      };

      ws.onmessage = () => {
        fetchPolls();
      };

      ws.onclose = () => {
        setWsConnected(false);
        reconnectTimeout = setTimeout(connectWebSocket, 3000);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connectWebSocket();

    return () => {
      clearTimeout(reconnectTimeout);
      if (ws) ws.close();
    };
  }, []);

  const handleOptionChange = (index, value) => {
    const updated = [...options];
    updated[index] = value;
    setOptions(updated);
  };

  const addOptionField = () => {
    if (options.length < 8) {
      setOptions([...options, ""]);
    }
  };

  const removeOptionField = (index) => {
    if (options.length > 2) {
      setOptions(options.filter((_, idx) => idx !== index));
    }
  };

  const handleCreatePoll = async (e) => {
    e.preventDefault();
    const trimmedQuestion = question.trim();
    const cleanedOptions = options.map((o) => o.trim()).filter(Boolean);

    if (trimmedQuestion.length < 5) {
      showToast("Please enter a poll question (at least 5 characters).", "warning");
      return;
    }
    if (cleanedOptions.length < 2) {
      showToast("Please provide at least 2 answer choices.", "warning");
      return;
    }

    setSubmittingPoll(true);
    try {
      const res = await fetch(`${API_BASE}/api/polls`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Session-Id": sessionIdRef.current,
        },
        body: JSON.stringify({
          question: trimmedQuestion,
          category,
          options: cleanedOptions,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Could not create poll.");
      }

      setPolls((prev) => [data, ...prev]);
      setQuestion("");
      setOptions(["", ""]);
      setShowCreateForm(false);
      showToast("New poll published! Respondents can now vote live.", "success");
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setSubmittingPoll(false);
    }
  };

  const handleVote = async (pollId, optionId) => {
    try {
      const res = await fetch(`${API_BASE}/api/polls/${pollId}/vote`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Session-Id": sessionIdRef.current,
        },
        body: JSON.stringify({ option_id: optionId }),
      });

      const data = await res.json();

      if (res.status === 409) {
        showToast(
          data.detail ||
            "Duplicate vote prevented: You have already voted on this poll.",
          "warning"
        );
        return;
      }

      if (!res.ok) {
        throw new Error(data.detail || "Failed to record vote.");
      }

      setPolls((prev) =>
        prev.map((poll) => (poll.id === pollId ? data : poll))
      );
      showToast(
        "Vote confirmed! Live percentage breakdown updated to 100%.",
        "success"
      );
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  const handleDeletePoll = async (pollId) => {
    try {
      const res = await fetch(`${API_BASE}/api/polls/${pollId}`, {
        method: "DELETE",
        headers: {
          "X-Session-Id": sessionIdRef.current,
        },
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Failed to delete poll.");
      }

      setPolls((prev) => prev.filter((poll) => poll.id !== pollId));
      showToast("Poll deleted successfully.", "success");
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  const categories = ["All", ...new Set(polls.map((p) => p.category))];
  const filteredPolls =
    selectedCategory === "All"
      ? polls
      : polls.filter((p) => p.category === selectedCategory);

  return (
    <div className="app-wrapper">
      <header className="navbar">
        <div className="navbar-inner">
          <div className="brand">
            <div className="brand-icon">P</div>
            <div>
              <h1>PulsePoll Live</h1>
              <p>Real-Time Polling &amp; Survey Platform</p>
            </div>
          </div>

          <div className="nav-actions">
            <span className={`ws-badge ${wsConnected ? "" : "offline"}`}>
              <span className="ws-dot" />
              {wsConnected ? "Live Sync Active" : "Reconnecting..."}
            </span>
            <button
              type="button"
              className="btn-primary"
              onClick={() => setShowCreateForm((prev) => !prev)}
            >
              {showCreateForm ? "Close Form" : "+ Create Poll"}
            </button>
          </div>
        </div>
      </header>

      <main className="main-container">
        {showCreateForm && (
          <section className="create-card">
            <div className="create-header">
              <h2>Author a New Poll</h2>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowCreateForm(false)}
              >
                Cancel
              </button>
            </div>

            <form onSubmit={handleCreatePoll}>
              <div className="form-grid">
                <div className="form-group">
                  <label htmlFor="poll-question">Poll Question</label>
                  <input
                    id="poll-question"
                    type="text"
                    className="form-input"
                    placeholder="e.g., Which frontend framework do you prefer in 2026?"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="poll-category">Category</label>
                  <select
                    id="poll-category"
                    className="form-input"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    <option value="Tech Stack">Tech Stack</option>
                    <option value="Career">Career</option>
                    <option value="Databases">Databases</option>
                    <option value="General">General</option>
                  </select>
                </div>
              </div>

              <div className="options-builder">
                <label
                  style={{
                    fontSize: "0.82rem",
                    fontWeight: 600,
                    color: "var(--text-secondary)",
                  }}
                >
                  Answer Choices (Minimum 2)
                </label>
                {options.map((opt, idx) => (
                  <div key={idx} className="option-input-row">
                    <input
                      type="text"
                      className="form-input"
                      placeholder={`Option ${idx + 1}`}
                      value={opt}
                      onChange={(e) => handleOptionChange(idx, e.target.value)}
                      required
                    />
                    {options.length > 2 && (
                      <button
                        type="button"
                        className="btn-remove-opt"
                        onClick={() => removeOptionField(idx)}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="create-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={addOptionField}
                  disabled={options.length >= 8}
                >
                  + Add Another Option
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={submittingPoll}
                >
                  {submittingPoll ? "Publishing..." : "Publish Poll"}
                </button>
              </div>
            </form>
          </section>
        )}

        <div className="toolbar">
          <div className="category-tabs">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`tab-btn ${selectedCategory === cat ? "active" : ""}`}
                onClick={() => setSelectedCategory(cat)}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="session-pill">
            Session Guard: <strong>{sessionIdRef.current.slice(0, 12)}...</strong>
          </div>
        </div>

        {loading ? (
          <div className="empty-state">Loading live polls...</div>
        ) : filteredPolls.length === 0 ? (
          <div className="empty-state">
            No polls found in this category. Click <strong>+ Create Poll</strong>{" "}
            to start one!
          </div>
        ) : (
          <section className="polls-grid">
            {filteredPolls.map((poll) => {
              const pctSum = poll.options
                .reduce((acc, item) => acc + item.percentage, 0)
                .toFixed(1);

              return (
                <article key={poll.id} className="poll-card">
                  <div>
                    <div className="poll-top-meta">
                      <span className="category-tag">{poll.category}</span>
                      <div className="poll-meta-actions">
                        {poll.has_voted && (
                          <span className="voted-status">✓ Vote Recorded</span>
                        )}
                        <button
                          type="button"
                          className="btn-delete-poll"
                          onClick={() => handleDeletePoll(poll.id)}
                          title="Delete this poll"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                    <h3 className="poll-question">{poll.question}</h3>
                  </div>

                  <div className="options-list">
                    {poll.options.map((opt) => {
                      const isSelected = poll.voted_option_id === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          className={`option-item ${isSelected ? "selected" : ""}`}
                          onClick={() => handleVote(poll.id, opt.id)}
                          title={
                            poll.has_voted
                              ? "Click to verify duplicate vote protection"
                              : "Click to cast your vote"
                          }
                        >
                          <div
                            className="progress-fill"
                            style={{ width: `${opt.percentage}%` }}
                          />
                          <div className="option-content">
                            <span className="option-label">
                              {opt.option_text}
                              {isSelected && (
                                <span className="your-choice-chip">Your Vote</span>
                              )}
                            </span>
                            <span className="option-stats">
                              <span className="vote-count">
                                ({opt.votes} {opt.votes === 1 ? "vote" : "votes"})
                              </span>
                              <span className="vote-pct">
                                {opt.percentage.toFixed(1)}%
                              </span>
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="poll-footer">
                    <span>
                      Total Votes: <strong>{poll.total_votes}</strong>
                    </span>
                    <span>
                      {poll.has_voted
                        ? `Breakdown Sum: ${pctSum}%`
                        : "Select an option to vote"}
                    </span>
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </main>

      {toast && (
        <div className={`toast-banner ${toast.type}`} role="status">
          <span>{toast.message}</span>
          <button
            type="button"
            className="toast-close"
            onClick={() => setToast(null)}
            aria-label="Close notification"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}