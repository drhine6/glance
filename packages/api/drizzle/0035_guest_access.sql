CREATE TABLE guest_access (
  userId TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  spaceIds TEXT NOT NULL,
  expiresAt TEXT,
  publish INTEGER NOT NULL DEFAULT 0,
  revision TEXT NOT NULL,
  revokedAt TEXT
);
