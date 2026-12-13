import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export function createDb(file = process.env.DATABASE_FILE || './data/eventora.db') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('foreign_keys = ON');
  db.exec(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, event_code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
    venue TEXT NOT NULL, category TEXT NOT NULL, starts_at TEXT NOT NULL, ticket_price REAL NOT NULL CHECK(ticket_price >= 0),
    seats_available INTEGER NOT NULL CHECK(seats_available >= 0), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id),
    event_id INTEGER NOT NULL REFERENCES events(id), tickets INTEGER NOT NULL CHECK(tickets > 0),
    total_price REAL NOT NULL, status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('confirmed','cancelled')),
    booked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, cancelled_at TEXT
  );`);
  return db;
}
