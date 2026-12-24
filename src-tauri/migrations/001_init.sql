CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  raw_text TEXT NOT NULL,
  parsed_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kanban_cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('backlog','todo','doing','done')),
  assignee TEXT NOT NULL DEFAULT '我',
  subtask_done INTEGER NOT NULL DEFAULT 0,
  subtask_total INTEGER NOT NULL DEFAULT 0,
  sort_order REAL NOT NULL DEFAULT 0,
  planned_seconds INTEGER NOT NULL DEFAULT 0,
  effective_seconds INTEGER NOT NULL DEFAULT 0,
  source_doc_id INTEGER,
  instance_id INTEGER,
  priority TEXT NOT NULL DEFAULT 'normal',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT,
  deleted_at TEXT,
  FOREIGN KEY (source_doc_id) REFERENCES documents(id)
);

CREATE INDEX IF NOT EXISTS idx_cards_status_sort ON kanban_cards(status, sort_order);
CREATE INDEX IF NOT EXISTS idx_cards_updated ON kanban_cards(updated_at);
CREATE INDEX IF NOT EXISTS idx_cards_doc ON kanban_cards(source_doc_id);

CREATE TABLE IF NOT EXISTS task_instances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id INTEGER NOT NULL,
  instance_date TEXT NOT NULL,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending',
  planned_seconds INTEGER NOT NULL DEFAULT 0,
  effective_seconds INTEGER NOT NULL DEFAULT 0,
  remind_flags INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (card_id) REFERENCES kanban_cards(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_instances_date ON task_instances(instance_date);
CREATE INDEX IF NOT EXISTS idx_instances_card ON task_instances(card_id);
CREATE INDEX IF NOT EXISTS idx_instances_state ON task_instances(state);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  instance_id INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  active_since TEXT,
  heartbeat_at TEXT,
  effective_seconds INTEGER NOT NULL DEFAULT 0,
  pause_log TEXT NOT NULL DEFAULT '[]',
  state TEXT NOT NULL DEFAULT 'running',
  manual INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (instance_id) REFERENCES task_instances(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_instance ON sessions(instance_id);
CREATE INDEX IF NOT EXISTS idx_sessions_state ON sessions(state);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL,
  generated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reminder_triggers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  instance_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  planned_at TEXT,
  fired_at TEXT NOT NULL,
  late INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_triggers_instance ON reminder_triggers(instance_id);

CREATE TABLE IF NOT EXISTS card_activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  detail_json TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_activity_card ON card_activity(card_id);
