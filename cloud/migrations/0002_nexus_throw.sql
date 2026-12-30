-- NEXUS-THROW Schema Migration

CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  pair_code TEXT UNIQUE NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  name TEXT NOT NULL,
  device_type TEXT NOT NULL, -- desktop | tablet | mobile
  token TEXT NOT NULL,
  last_seen_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  push_subscription_json TEXT,
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  sender_device_id TEXT NOT NULL,
  target_device_id TEXT, -- NULL = broadcast
  card_type TEXT NOT NULL, -- text | code | link | note | image_data_url | action
  title TEXT,
  content TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME,
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  FOREIGN KEY (sender_device_id) REFERENCES devices(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_rooms_pair_code ON rooms(pair_code);
CREATE INDEX IF NOT EXISTS idx_devices_room ON devices(room_id);
CREATE INDEX IF NOT EXISTS idx_cards_room ON cards(room_id);
