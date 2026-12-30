CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  projeto TEXT NOT NULL,
  instrucoes TEXT,
  comando_teste TEXT,
  status TEXT NOT NULL,
  resumo TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
