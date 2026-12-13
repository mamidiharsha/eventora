import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createDb } from './db.js';

const secret = () => process.env.JWT_SECRET || 'eventora-development-secret';
const eventColumns = 'id, event_code AS eventCode, name, venue, category, starts_at AS startsAt, ticket_price AS ticketPrice, seats_available AS seatsAvailable';
const validEvent = ({ eventCode, name, venue, category, startsAt, ticketPrice, seatsAvailable }) =>
  [eventCode, name, venue, category].every(value => typeof value === 'string' && value.trim()) &&
  typeof startsAt === 'string' && startsAt.trim() && !Number.isNaN(Date.parse(startsAt)) &&
  ticketPrice !== null && ticketPrice !== '' && seatsAvailable !== null && seatsAvailable !== '' &&
  Number.isFinite(Number(ticketPrice)) && Number(ticketPrice) >= 0 &&
  Number.isInteger(Number(seatsAvailable)) && Number(seatsAvailable) >= 0;

export function makeApp(db = createDb()) {
  const app = express(); app.use(cors()); app.use(express.json());
  const auth = (req, res, next) => { try { req.user = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), secret()); next(); } catch { res.status(401).json({ error: 'Authentication required.' }); } };
  const admin = (req, res, next) => req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Admin access required.' });
  const eventById = id => db.prepare(`SELECT ${eventColumns} FROM events WHERE id = ?`).get(id);
  const transaction = db.transaction((eventId, userId, tickets) => {
    const event = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
    if (!event) throw new Error('Event not found.');
    if (new Date(event.starts_at) <= new Date()) throw new Error('This event has already started.');
    if (tickets > event.seats_available) throw new Error('Not enough seats available.');
    db.prepare('UPDATE events SET seats_available = seats_available - ? WHERE id = ?').run(tickets, eventId);
    return db.prepare('INSERT INTO bookings (user_id, event_id, tickets, total_price) VALUES (?, ?, ?, ?)').run(userId, eventId, tickets, event.ticket_price * tickets).lastInsertRowid;
  });

  app.post('/api/auth/register', async (req, res) => {
    const { name, email, password } = req.body;
    if (!name?.trim() || !/^\S+@\S+\.\S+$/.test(email || '') || !password || password.length < 8) return res.status(400).json({ error: 'Name, valid email, and a password of at least 8 characters are required.' });
    try { const result = db.prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)').run(name.trim(), email.toLowerCase(), await bcrypt.hash(password, 10)); const user = { id: result.lastInsertRowid, name: name.trim(), email: email.toLowerCase(), role: 'user' }; res.status(201).json({ user, token: jwt.sign(user, secret(), { expiresIn: '7d' }) }); }
    catch (e) { res.status(409).json({ error: e.message.includes('UNIQUE') ? 'An account with this email already exists.' : 'Could not create account.' }); }
  });
  app.post('/api/auth/login', async (req, res) => {
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get((req.body.email || '').toLowerCase());
    if (!user || !await bcrypt.compare(req.body.password || '', user.password_hash)) return res.status(401).json({ error: 'Incorrect email or password.' });
    const safe = { id: user.id, name: user.name, email: user.email, role: user.role }; res.json({ user: safe, token: jwt.sign(safe, secret(), { expiresIn: '7d' }) });
  });
  app.get('/api/events', (req, res) => res.json(db.prepare(`SELECT ${eventColumns} FROM events WHERE starts_at > ? ORDER BY starts_at`).all(new Date().toISOString())));
  app.get('/api/events/search', (req, res) => {
    const q = req.query; let sql = `SELECT ${eventColumns} FROM events WHERE starts_at > @now`; const p = { now: new Date().toISOString() };
    if (q.name) { sql += ' AND name LIKE @name'; p.name = `%${q.name}%`; } if (q.venue) { sql += ' AND venue LIKE @venue'; p.venue = `%${q.venue}%`; } if (q.category) { sql += ' AND category = @category'; p.category = q.category; }
    if (q.from && Number.isNaN(Date.parse(q.from))) return res.status(400).json({ error: 'The start date filter is invalid.' });
    if (q.to && Number.isNaN(Date.parse(q.to))) return res.status(400).json({ error: 'The end date filter is invalid.' });
    if (q.from && q.to && Date.parse(q.from) > Date.parse(q.to)) return res.status(400).json({ error: 'Start date cannot be after end date.' });
    if (q.minPrice !== undefined && (!Number.isFinite(Number(q.minPrice)) || Number(q.minPrice) < 0)) return res.status(400).json({ error: 'Minimum price must be a non-negative number.' });
    if (q.maxPrice !== undefined && (!Number.isFinite(Number(q.maxPrice)) || Number(q.maxPrice) < 0)) return res.status(400).json({ error: 'Maximum price must be a non-negative number.' });
    if (q.minPrice !== undefined && q.maxPrice !== undefined && Number(q.minPrice) > Number(q.maxPrice)) return res.status(400).json({ error: 'Minimum price cannot exceed maximum price.' });
    if (q.from) { sql += ' AND starts_at >= @from'; p.from = q.from.length === 10 ? `${q.from}T00:00:00.000Z` : q.from; }
    if (q.to) {
      const end = q.to.length === 10 ? new Date(Date.parse(`${q.to}T00:00:00.000Z`) + 86400000).toISOString() : q.to;
      sql += q.to.length === 10 ? ' AND starts_at < @to' : ' AND starts_at <= @to';
      p.to = end;
    }
    if (q.minPrice !== undefined) { sql += ' AND ticket_price >= @minPrice'; p.minPrice = Number(q.minPrice); }
    if (q.maxPrice !== undefined) { sql += ' AND ticket_price <= @maxPrice'; p.maxPrice = Number(q.maxPrice); }
    res.json(db.prepare(sql + ' ORDER BY starts_at').all(p));
  });
  app.post('/api/events', auth, admin, (req, res) => { if (!validEvent(req.body)) return res.status(400).json({ error: 'Provide all event details; price and available seats must be valid.' }); try { const b = req.body; const id = db.prepare('INSERT INTO events (event_code,name,venue,category,starts_at,ticket_price,seats_available) VALUES (?,?,?,?,?,?,?)').run(b.eventCode.trim(),b.name.trim(),b.venue.trim(),b.category.trim(),new Date(b.startsAt).toISOString(),Number(b.ticketPrice),Number(b.seatsAvailable)).lastInsertRowid; res.status(201).json(eventById(id)); } catch (e) { res.status(409).json({ error: e.message.includes('UNIQUE') ? 'Event code already exists.' : 'Could not create event.' }); } });
  app.put('/api/events/:id', auth, admin, (req, res) => { if (!eventById(req.params.id)) return res.status(404).json({ error: 'Event not found.' }); if (!validEvent(req.body)) return res.status(400).json({ error: 'Provide all valid event details.' }); try { const b = req.body; db.prepare('UPDATE events SET event_code=?,name=?,venue=?,category=?,starts_at=?,ticket_price=?,seats_available=? WHERE id=?').run(b.eventCode.trim(),b.name.trim(),b.venue.trim(),b.category.trim(),new Date(b.startsAt).toISOString(),Number(b.ticketPrice),Number(b.seatsAvailable),req.params.id); res.json(eventById(req.params.id)); } catch (e) { res.status(409).json({ error: e.message.includes('UNIQUE') ? 'Event code already exists.' : 'Could not update event.' }); } });
  app.delete('/api/events/:id', auth, admin, (req, res) => { try { const r = db.prepare('DELETE FROM events WHERE id = ?').run(req.params.id); if (!r.changes) return res.status(404).json({ error: 'Event not found.' }); res.status(204).end(); } catch (e) { if (e.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') return res.status(409).json({ error: 'Events with bookings cannot be deleted.' }); throw e; } });
  app.post('/api/events/:id/add-seats', auth, admin, (req, res) => { const seats = Number(req.body.seats); if (!Number.isInteger(seats) || seats < 1) return res.status(400).json({ error: 'Seats must be a whole number of at least 1.' }); const r = db.prepare('UPDATE events SET seats_available = seats_available + ? WHERE id = ?').run(seats, req.params.id); if (!r.changes) return res.status(404).json({ error: 'Event not found.' }); res.json(eventById(req.params.id)); });
  app.post('/api/events/:id/book', auth, (req, res) => { const tickets = Number(req.body.tickets); if (!Number.isInteger(tickets) || tickets < 1) return res.status(400).json({ error: 'Tickets must be a whole number of at least 1.' }); try { const id = transaction(req.params.id, req.user.id, tickets); res.status(201).json(db.prepare('SELECT id, event_id AS eventId, tickets, total_price AS totalPrice, status, booked_at AS bookedAt FROM bookings WHERE id=?').get(id)); } catch (e) { res.status(e.message === 'Event not found.' ? 404 : 400).json({ error: e.message }); } });
  app.get('/api/bookings/me', auth, (req, res) => res.json(db.prepare(`SELECT b.id,b.tickets,b.total_price AS totalPrice,b.status,b.booked_at AS bookedAt,e.id AS eventId,e.name,e.venue,e.starts_at AS startsAt,e.ticket_price AS ticketPrice FROM bookings b JOIN events e ON e.id=b.event_id WHERE b.user_id=? ORDER BY b.booked_at DESC`).all(req.user.id)));
  app.post('/api/bookings/:id/cancel', auth, (req, res) => { const cancel = db.transaction(() => { const b = db.prepare('SELECT b.*,e.starts_at FROM bookings b JOIN events e ON e.id=b.event_id WHERE b.id=?').get(req.params.id); if (!b) throw new Error('Booking not found.'); if (b.user_id !== req.user.id) throw new Error('You can only cancel your own bookings.'); if (b.status === 'cancelled') throw new Error('This booking is already cancelled.'); if (new Date(b.starts_at) <= new Date()) throw new Error('Bookings cannot be cancelled after the event starts.'); db.prepare("UPDATE bookings SET status='cancelled', cancelled_at=CURRENT_TIMESTAMP WHERE id=?").run(b.id); db.prepare('UPDATE events SET seats_available=seats_available+? WHERE id=?').run(b.tickets,b.event_id); }) ; try { cancel(); res.json({ message: 'Booking cancelled; tickets have been returned.' }); } catch (e) { res.status(e.message === 'Booking not found.' ? 404 : 400).json({ error: e.message }); } });
  return app;
}
