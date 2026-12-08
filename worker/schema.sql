PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS challenges(id TEXT PRIMARY KEY, wallet TEXT NOT NULL, message TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, wallet TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS editions(id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL, deck TEXT NOT NULL, category TEXT NOT NULL, questions TEXT NOT NULL, sources TEXT NOT NULL, created INTEGER NOT NULL, closes INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS editions_recent ON editions(hidden,created DESC);
CREATE TABLE IF NOT EXISTS forecasts(edition TEXT NOT NULL REFERENCES editions(id), wallet TEXT NOT NULL, answers TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(edition,wallet));
CREATE INDEX IF NOT EXISTS forecasts_edition ON forecasts(edition,created);
CREATE TABLE IF NOT EXISTS trade_tickets(id TEXT PRIMARY KEY, wallet TEXT NOT NULL, action TEXT NOT NULL, unsigned_tx TEXT NOT NULL, context TEXT, order_key TEXT, quote TEXT NOT NULL, expires INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0, signature TEXT, state TEXT NOT NULL DEFAULT 'prepared');
CREATE INDEX IF NOT EXISTS tickets_wallet ON trade_tickets(wallet,expires);
CREATE TABLE IF NOT EXISTS rate_windows(k TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires INTEGER NOT NULL);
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
CREATE TABLE IF NOT EXISTS market_resolutions (
  market_id TEXT PRIMARY KEY,
  outcome TEXT NOT NULL CHECK(outcome IN ('yes','no')),
  observed INTEGER NOT NULL,
  result_pubkey TEXT,
  conflict INTEGER NOT NULL DEFAULT 0
);
