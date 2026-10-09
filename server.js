const express = require('express');
const fs      = require('fs');
const path    = require('path');
const dotenv  = require('dotenv');
dotenv.config();

const app      = express();
const PORT     = Number(process.env.PORT) || 3000;

const DATA_SOURCE = (process.env.DATA_SOURCE || 'local').toLowerCase();
const DATA_FILE   = path.resolve(__dirname, process.env.LOCAL_JSON_PATH || 'clients.json');
const PHP_URL     = process.env.PHP_URL;
const SECRET_KEY  = process.env.SECRET_KEY;

if (DATA_SOURCE === 'remote' && !PHP_URL) {
  console.error('DATA_SOURCE=remote needs PHP_URL to be set in .env');
  process.exit(1);
}

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

async function readClients() {
  if (DATA_SOURCE === 'remote') {
    const r = await fetch(PHP_URL, { headers: { 'X-Secret-Key': SECRET_KEY } });
    const rawText = await r.text();
    if (!r.ok) throw new Error(`PHP responded ${r.status}`);
    try {
      return JSON.parse(rawText);
    } catch {
      throw new Error(`PHP did not return valid JSON (status ${r.status}): ${rawText.slice(0, 200)}`);
    }
  }

  if (!fs.existsSync(DATA_FILE)) return [];
  return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
}

async function writeClients(clients) {
  if (DATA_SOURCE === 'remote') {
    const r = await fetch(PHP_URL, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', 'X-Secret-Key': SECRET_KEY },
      body: JSON.stringify(clients)
    });
    const rawText = await r.text();
    if (!r.ok) throw new Error(`PHP responded ${r.status}`);
    try {
      JSON.parse(rawText);
    } catch {
      throw new Error(`PHP did not return valid JSON (status ${r.status}): ${rawText.slice(0, 200)}`);
    }
    return;
  }

  fs.writeFileSync(DATA_FILE, JSON.stringify(clients, null, 2));
}

// GET /api/clients
app.get('/api/clients', async (req, res) => {
  try {
    res.json(await readClients());
  } catch (e) {
    console.error('GET error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// POST /api/clients
app.post('/api/clients', async (req, res) => {
  try {
    const clients = req.body;
    if (!Array.isArray(clients)) return res.status(400).json({ error: 'Expected array' });
    await writeClients(clients);
    res.json({ ok: true, saved: clients.length });
  } catch (e) {
    console.error('POST error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

app.listen(PORT, () => {
  console.log(`\n✅ ClientTrack running  → http://localhost:${PORT}`);
  if (DATA_SOURCE === 'remote') {
    console.log(`🌐 Remote data sync    → ${PHP_URL}\n`);
  } else {
    console.log(`💾 Local data file      → ${DATA_FILE}\n`);
  }
});
