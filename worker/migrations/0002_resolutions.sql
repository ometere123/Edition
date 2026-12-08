CREATE TABLE IF NOT EXISTS market_resolutions (
  market_id TEXT PRIMARY KEY,
  outcome TEXT NOT NULL CHECK(outcome IN ('yes','no')),
  observed INTEGER NOT NULL,
  result_pubkey TEXT,
  conflict INTEGER NOT NULL DEFAULT 0
);
