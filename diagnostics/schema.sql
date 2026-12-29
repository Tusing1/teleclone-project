CREATE TABLE IF NOT EXISTS daily (
  day TEXT NOT NULL, version TEXT NOT NULL, platform TEXT NOT NULL, kind TEXT NOT NULL, total INTEGER NOT NULL,
  PRIMARY KEY(day,version,platform,kind)
);
