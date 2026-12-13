import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createDb } from '../server/db.js';
import { makeApp } from '../server/app.js';

let db, app, adminToken, userToken;
const future = () => new Date(Date.now() + 86400000 * 10).toISOString();
const event = (extra = {}) => ({ eventCode: 'JAZZ-001', name: 'Midnight Jazz', venue: 'Blue Room', category: 'concert', startsAt: future(), ticketPrice: 950, seatsAvailable: 10, ...extra });
const token = async (role, email) => { const r = await request(app).post('/api/auth/login').send({ email, password: 'password123' }); return r.body.token; };
beforeEach(async () => { db = createDb(':memory:'); app = makeApp(db); const hash = await bcrypt.hash('password123', 4); db.prepare('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)').run('Admin','admin@test.com',hash,'admin'); db.prepare('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)').run('User','user@test.com',hash,'user'); adminToken = await token('admin', 'admin@test.com'); userToken = await token('user', 'user@test.com'); });
afterEach(() => db.close());
describe('authentication', () => {
  it('registers a user and returns a bearer token', async () => { const r = await request(app).post('/api/auth/register').send({ name: 'Mira', email: 'mira@test.com', password: 'password123' }); expect(r.status).toBe(201); expect(r.body.token).toBeTruthy(); expect(r.body.user.role).toBe('user'); });
  it('rejects duplicate email', async () => { const r = await request(app).post('/api/auth/register').send({ name: 'Other', email: 'user@test.com', password: 'password123' }); expect(r.status).toBe(409); });
});
describe('event administration', () => {
  it('protects event creation for admins', async () => { const r = await request(app).post('/api/events').set('Authorization', `Bearer ${userToken}`).send(event()); expect(r.status).toBe(403); });
  it('rejects missing numeric event details instead of treating them as zero', async () => {
    const r = await request(app).post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(event({ ticketPrice: null, seatsAvailable: null }));
    expect(r.status).toBe(400);
    expect(db.prepare('SELECT COUNT(*) AS count FROM events').get().count).toBe(0);
  });
  it('rejects a duplicate event code', async () => { await request(app).post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(event()); const r = await request(app).post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(event({ name: 'Another' })); expect(r.status).toBe(409); expect(r.body.error).toMatch(/code/i); });
  it('rejects an event code already used by another event during updates', async () => {
    const first = await request(app).post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(event());
    const second = await request(app).post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(event({ eventCode: 'JAZZ-002' }));
    const r = await request(app).put(`/api/events/${second.body.id}`).set('Authorization', `Bearer ${adminToken}`).send(event({ eventCode: first.body.eventCode }));
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/code/i);
  });
  it('searches by event details', async () => { await request(app).post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(event()); const r = await request(app).get('/api/events/search?venue=Blue'); expect(r.status).toBe(200); expect(r.body).toHaveLength(1); });
  it('filters by a minimum price of zero and an inclusive date range', async () => {
    const startsAt = new Date(Date.now() + 86400000 * 10);
    await request(app).post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(event({ startsAt: startsAt.toISOString(), ticketPrice: 0 }));
    const day = startsAt.toISOString().slice(0, 10);
    const r = await request(app).get(`/api/events/search?minPrice=0&from=${day}&to=${day}`);
    expect(r.status).toBe(200);
    expect(r.body).toHaveLength(1);
  });
  it('rejects an inverted date range with a clear error', async () => {
    const r = await request(app).get('/api/events/search?from=2027-01-02&to=2027-01-01');
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/start date/i);
  });
});
describe('booking lifecycle', () => {
  it('atomically books, cancels, and restores seats', async () => { const created = await request(app).post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(event()); const id = created.body.id; const booked = await request(app).post(`/api/events/${id}/book`).set('Authorization', `Bearer ${userToken}`).send({ tickets: 3 }); expect(booked.status).toBe(201); expect(booked.body.totalPrice).toBe(2850); expect(db.prepare('SELECT seats_available FROM events WHERE id=?').get(id).seats_available).toBe(7); const cancelled = await request(app).post(`/api/bookings/${booked.body.id}/cancel`).set('Authorization', `Bearer ${userToken}`); expect(cancelled.status).toBe(200); expect(db.prepare('SELECT seats_available FROM events WHERE id=?').get(id).seats_available).toBe(10); });
  it('rejects overbooking without changing seats', async () => { const created = await request(app).post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(event({ seatsAvailable: 2 })); const r = await request(app).post(`/api/events/${created.body.id}/book`).set('Authorization', `Bearer ${userToken}`).send({ tickets: 3 }); expect(r.status).toBe(400); expect(db.prepare('SELECT seats_available FROM events WHERE id=?').get(created.body.id).seats_available).toBe(2); });
  it.each([0, -1, 1.5, '2.5'])('rejects invalid ticket count %s without changing seats', async tickets => {
    const created = await request(app).post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(event());
    const r = await request(app).post(`/api/events/${created.body.id}/book`).set('Authorization', `Bearer ${userToken}`).send({ tickets });
    expect(r.status).toBe(400);
    expect(db.prepare('SELECT seats_available FROM events WHERE id=?').get(created.body.id).seats_available).toBe(10);
  });
  it('rejects bookings for events that have already started', async () => {
    const created = await request(app).post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(event({ startsAt: new Date(Date.now() - 60000).toISOString() }));
    const r = await request(app).post(`/api/events/${created.body.id}/book`).set('Authorization', `Bearer ${userToken}`).send({ tickets: 1 });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/started/i);
    expect(db.prepare('SELECT seats_available FROM events WHERE id=?').get(created.body.id).seats_available).toBe(10);
  });
  it('does not list past events as upcoming', async () => {
    await request(app).post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(event({ startsAt: new Date(Date.now() - 60000).toISOString() }));
    const r = await request(app).get('/api/events');
    expect(r.status).toBe(200);
    expect(r.body).toHaveLength(0);
  });
  it('only lets the booking owner cancel a booking', async () => {
    const created = await request(app).post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(event());
    const booking = await request(app).post(`/api/events/${created.body.id}/book`).set('Authorization', `Bearer ${userToken}`).send({ tickets: 2 });
    const r = await request(app).post(`/api/bookings/${booking.body.id}/cancel`).set('Authorization', `Bearer ${adminToken}`);
    expect(r.status).toBe(400);
    expect(db.prepare('SELECT seats_available FROM events WHERE id=?').get(created.body.id).seats_available).toBe(8);
  });
  it('does not allow a booking to be cancelled twice', async () => { const created = await request(app).post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(event()); const booking = await request(app).post(`/api/events/${created.body.id}/book`).set('Authorization', `Bearer ${userToken}`).send({ tickets: 1 }); await request(app).post(`/api/bookings/${booking.body.id}/cancel`).set('Authorization', `Bearer ${userToken}`); const r = await request(app).post(`/api/bookings/${booking.body.id}/cancel`).set('Authorization', `Bearer ${userToken}`); expect(r.status).toBe(400); });
  it('returns a clear conflict when deleting an event with bookings', async () => {
    const created = await request(app).post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(event());
    await request(app).post(`/api/events/${created.body.id}/book`).set('Authorization', `Bearer ${userToken}`).send({ tickets: 1 });
    const r = await request(app).delete(`/api/events/${created.body.id}`).set('Authorization', `Bearer ${adminToken}`);
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/bookings/i);
  });
});
