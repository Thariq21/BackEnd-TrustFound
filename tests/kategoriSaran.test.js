// Uji route saran kategori tanpa database: node --test tests/
// Kasus "normal" memanggil layanan AI sungguhan di AUTOKATEGORI_URL (default http://192.168.100.51:8000);
// set SKIP_AI_LIVE=1 bila layanan tidak terjangkau dari mesin ini.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'rahasia-uji';
const { default: kategoriSaranRoutes } = await import('../routes/kategoriSaranRoutes.js');

const LIVE_URL = process.env.AUTOKATEGORI_URL || 'http://192.168.100.51:8000';
const token = jwt.sign({ id: 1, role: 'Mahasiswa' }, process.env.JWT_SECRET, { expiresIn: '5m' });
let server;
let base;

before(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/kategori', kategoriSaranRoutes);
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}/api/kategori/saran`;
});
after(() => server.close());

const saran = (body, { auth = true } = {}) => fetch(base, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
});

test('tanpa token ditolak 401', async () => {
    const r = await saran({ deskripsi: 'dompet kulit hitam' }, { auth: false });
    assert.equal(r.status, 401);
});

test('deskripsi kosong ditolak 422 tanpa memanggil layanan AI', async () => {
    process.env.AUTOKATEGORI_URL = 'http://127.0.0.1:9';
    const r = await saran({ deskripsi: '   ' });
    assert.equal(r.status, 422);
});

test('deskripsi bukan string ditolak 422', async () => {
    const r = await saran({ deskripsi: 123 });
    assert.equal(r.status, 422);
});

test('fallback: layanan AI mati -> 503 tidak_tersedia', async () => {
    process.env.AUTOKATEGORI_URL = 'http://127.0.0.1:9'; // port tertutup
    const r = await saran({ deskripsi: 'dompet kulit hitam di kantin' });
    const j = await r.json();
    assert.equal(r.status, 503);
    assert.equal(j.status, 'tidak_tersedia');
    assert.ok(j.request_id);
});

test('fallback: layanan AI lambat -> 503 setelah timeout', async () => {
    process.env.AUTOKATEGORI_URL = 'http://10.255.255.1:8000'; // tidak dapat dirute, koneksi menggantung
    process.env.AUTOKATEGORI_TIMEOUT_MS = '500';
    const t0 = Date.now();
    const r = await saran({ deskripsi: 'dompet kulit hitam di kantin' });
    const ms = Date.now() - t0;
    assert.equal(r.status, 503);
    assert.ok(ms < 2000, `harus berhenti dekat timeout 500 ms, nyatanya ${ms} ms`);
    delete process.env.AUTOKATEGORI_TIMEOUT_MS;
});

test('normal: dompet -> saran dompet / Sensitif', { skip: process.env.SKIP_AI_LIVE === '1' }, async () => {
    process.env.AUTOKATEGORI_URL = LIVE_URL;
    const r = await saran({ deskripsi: 'Hilang dompet kulit hitam di kantin, isinya KTM dan uang' });
    const j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j));
    assert.equal(j.status, 'ok');
    assert.equal(j.kategori, 'dompet');
    assert.equal(j.sensitivitas, 'Sensitif');
    assert.equal(j.kandidat.length, 3);
});

test('normal: teks terlalu pendek diteruskan sebagai 422 dari model', { skip: process.env.SKIP_AI_LIVE === '1' }, async () => {
    process.env.AUTOKATEGORI_URL = LIVE_URL;
    const r = await saran({ deskripsi: 'ok' });
    assert.equal(r.status, 422);
});

test('normal: luar domain -> tidak_yakin', { skip: process.env.SKIP_AI_LIVE === '1' }, async () => {
    process.env.AUTOKATEGORI_URL = LIVE_URL;
    const r = await saran({ deskripsi: 'wifi kampus lemot banget hari ini' });
    const j = await r.json();
    assert.equal(r.status, 200);
    assert.equal(j.status, 'tidak_yakin');
});
