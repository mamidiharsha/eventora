import { createDb } from './db.js';

const db = createDb();
const daysFromNow = days => new Date(Date.now() + days * 86400000).toISOString();
const demoEvents = [
  ['EVT-LIVE-001', 'Afterglow: An Evening of Jazz', 'The Blue Note, Mumbai', 'concert', 12, 1250, 120],
  ['EVT-TALK-001', 'Ideas in Motion', 'NCPA Experimental Theatre, Mumbai', 'conference', 18, 850, 200],
  ['EVT-SPORT-001', 'City Lights Football Derby', 'Cooperage Ground, Mumbai', 'sports', 25, 650, 800],
  ['EVT-PLAY-001', 'The Last Monsoon', 'Prithvi Theatre, Mumbai', 'theatre', 32, 500, 90],
  ['EVT-WORK-001', 'The Art of Slow Living', 'Kala Ghoda Arts Precinct, Mumbai', 'workshop', 40, 1000, 35]
];

const seed = db.transaction(events => {
  if (db.prepare('SELECT COUNT(*) AS count FROM events').get().count > 0) return 0;
  const insert = db.prepare('INSERT INTO events (event_code,name,venue,category,starts_at,ticket_price,seats_available) VALUES (?,?,?,?,?,?,?)');
  for (const [code, name, venue, category, days, price, seats] of events) {
    insert.run(code, name, venue, category, daysFromNow(days), price, seats);
  }
  return events.length;
});

try {
  const inserted = seed(demoEvents);
  console.log(inserted ? `Seeded ${inserted} sample events.` : 'Events already exist; seed skipped.');
} finally {
  db.close();
}
