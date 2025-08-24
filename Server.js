import express from 'express';
import helmet from 'helmet';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { nanoid } from 'nanoid';
import mime from 'mime-types';
import dotenv from 'dotenv';
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// Security & parsing
app.use(helmet({
  contentSecurityPolicy: false
}));
app.use(express.json());

// Static files
app.use(express.static(path.join(__dirname, 'public')));

// Ensure data and uploads directories exist
const DATA_DIR = path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const DB_FILE = path.join(DATA_DIR, 'tickets.json');

// Simple JSON store utilities
function readDB() {
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify({ tickets: [] }, null, 2));
  }
  const raw = fs.readFileSync(DB_FILE, 'utf-8');
  return JSON.parse(raw);
}
function writeDB(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

// Ticket helpers
const STATUS_STEPS = [
  'received',
  'in_queue',
  'diagnosing',
  'in_progress',
  'waiting_for_parts',
  'ready',
  'completed',
  'cancelled'
];

function newTicketId() {
  // Prefix for Kassel + short id
  return `KSL-${nanoid(6).toUpperCase()}`;
}

// Multer for attachments
const upload = multer({
  dest: UPLOAD_DIR,
  limits: { fileSize: 5 * 1024 * 1024, files: 5 }, // 5MB each, up to 5 files
  fileFilter: (req, file, cb) => {
    const allowed = ['png', 'jpg', 'jpeg', 'pdf', 'txt', 'log'];
    const ext = mime.extension(file.mimetype) || file.originalname.split('.').pop()?.toLowerCase();
    if (ext && allowed.includes(ext.toLowerCase())) cb(null, true);
    else cb(new Error('Unsupported file type'));
  }
});

// Create ticket
app.post('/api/tickets', upload.array('attachments', 5), (req, res) => {
  try {
    const { name, email, phone, deviceType, brandModel, problemDescription, preferredContact } = req.body;

    if (!name || !email || !phone || !deviceType || !brandModel || !problemDescription || !preferredContact) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const ticket = {
      ticketId: newTicketId(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      name, email, phone, preferredContact,
      deviceType, brandModel, problemDescription,
      status: 'received',
      statusHistory: [{ status: 'received', at: new Date().toISOString() }],
      attachments: (req.files || []).map(f => ({
        originalName: f.originalname,
        storedName: path.basename(f.path),
        mimeType: f.mimetype,
        size: f.size
      })),
      notes: ''
    };

    const db = readDB();
    db.tickets.push(ticket);
    writeDB(db);

    // Optional: send confirmation email (requires SMTP config)
    // await sendMail({
    //   to: email,
    //   subject: `Ticket ${ticket.ticketId} received`,
    //   text: `Hi ${name}, your request is in the queue. Ticket: ${ticket.ticketId}`
    // });

    return res.status(201).json({ ticketId: ticket.ticketId });
  } catch (err) {
    return res.status(500).json({ error: 'Server error' });
  }
});

// Public: get ticket (requires matching email for privacy)
app.get('/api/tickets/:ticketId', (req, res) => {
  const { ticketId } = req.params;
  const { email } = req.query;
  if (!email) return res.status(400).json({ error: 'Email is required' });

  const db = readDB();
  const t = db.tickets.find(x => x.ticketId === ticketId && x.email.toLowerCase() === String(email).toLowerCase());
  if (!t) return res.status(404).json({ error: 'Ticket not found' });

  // Return limited fields
  const { name, phone, ...publicFields } = t;
  return res.json(publicFields);
});

// Admin middleware
function requireAdmin(req, res, next) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : req.query.token;
  if (!token || token !== process.env.ADMIN_TOKEN) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

// Admin: list tickets
app.get('/api/admin/tickets', requireAdmin, (req, res) => {
  const { status } = req.query;
  const db = readDB();
  let list = db.tickets.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  if (status && STATUS_STEPS.includes(status)) {
    list = list.filter(t => t.status === status);
  }
  res.json(list);
});

// Admin: update status/notes
app.patch('/api/admin/tickets/:ticketId', requireAdmin, express.json(), (req, res) => {
  const { ticketId } = req.params;
  const { status, notes } = req.body;

  if (status && !STATUS_STEPS.includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }

  const db = readDB();
  const t = db.tickets.find(x => x.ticketId === ticketId);
  if (!t) return res.status(404).json({ error: 'Ticket not found' });

  if (typeof notes === 'string') t.notes = notes;
  if (status && status !== t.status) {
    t.status = status;
    t.statusHistory.push({ status, at: new Date().toISOString() });
  }
  t.updatedAt = new Date().toISOString();
  writeDB(db);

  res.json({ ok: true });
});

// Serve SPA routes to index.html (optional)
app.get('*', (req, res, next) => {
  const file = path.join(__dirname, 'public', 'index.html');
  if (fs.existsSync(file)) res.sendFile(file);
  else next();
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
