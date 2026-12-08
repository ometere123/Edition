CREATE TABLE IF NOT EXISTS theses (
  wallet TEXT NOT NULL,
  edition TEXT NOT NULL REFERENCES editions(id),
  budget_micros INTEGER NOT NULL,
  legs TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  PRIMARY KEY(wallet, edition)
);
CREATE INDEX IF NOT EXISTS theses_wallet_updated ON theses(wallet, updated DESC);
CREATE TABLE IF NOT EXISTS thesis_orders (
  ticket TEXT PRIMARY KEY REFERENCES trade_tickets(id) ON DELETE CASCADE,
  wallet TEXT NOT NULL,
  edition TEXT NOT NULL,
  thesis_version INTEGER NOT NULL,
  FOREIGN KEY (wallet, edition) REFERENCES theses(wallet, edition)
);
CREATE INDEX IF NOT EXISTS thesis_orders_wallet_edition ON thesis_orders(wallet, edition);
CREATE INDEX IF NOT EXISTS challenges_expiry ON challenges(expires);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
CREATE INDEX IF NOT EXISTS rate_windows_expiry ON rate_windows(expires);
CREATE INDEX IF NOT EXISTS tickets_expiry ON trade_tickets(used, expires);
