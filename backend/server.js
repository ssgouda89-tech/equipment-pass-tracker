import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { nanoid } from "nanoid";
import { db } from "./db.js";
import { seedDemoData } from "./seed.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 4000);
const JWT_SECRET = process.env.JWT_SECRET;
const DEMO_MODE = process.env.SEED_DEMO === "true";

if (!JWT_SECRET) {
  throw new Error("JWT_SECRET is required. Copy .env.example to .env and set a strong secret.");
}

if (DEMO_MODE) {
  seedDemoData();
}

app.set("trust proxy", 1);

app.use(
  helmet({
    hsts: process.env.NODE_ENV === "production",
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
        imgSrc: ["'self'", "data:", "blob:"],
        connectSrc: ["'self'"],
        mediaSrc: ["'self'", "blob:"],
        upgradeInsecureRequests: process.env.NODE_ENV === "production" ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);

const allowedOrigins = (process.env.CLIENT_ORIGIN || "http://localhost:5173")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      // Allow same-origin requests, curl/server requests, or explicitly listed origins
      if (!origin || allowedOrigins.includes("*") || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: false,
  })
);

app.use(express.json({ limit: "1mb" }));
app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));

// Lightweight in-memory rate limiter for auth endpoints
const authHits = new Map();
function authRateLimit(req, res, next) {
  const key = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const maxRequests = 60;
  const entry = authHits.get(key) || { count: 0, resetAt: now + windowMs };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + windowMs;
  }
  entry.count += 1;
  authHits.set(key, entry);
  if (entry.count > maxRequests) {
    return res.status(429).json({ error: "Too many authentication attempts. Please try again later." });
  }
  return next();
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of authHits.entries()) {
    if (now > v.resetAt) authHits.delete(k);
  }
}, 5 * 60 * 1000).unref();

const cleanUser = (u) => ({ id: u.id, name: u.name, email: u.email });
const tokenFor = (u) => jwt.sign({ sub: u.id }, JWT_SECRET, { expiresIn: "7d" });

function auth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  try {
    if (!token) throw new Error("Missing token");
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db.prepare("SELECT id, name, email FROM users WHERE id=?").get(payload.sub);
    if (!user) throw new Error("User not found");
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: "Please sign in again." });
  }
}

const notify = (userId, title, body, entityType = "", entityId = "") => {
  db.prepare(`
    INSERT INTO notifications(id, user_id, title, body, entity_type, entity_id)
    VALUES(?, ?, ?, ?, ?, ?)
  `).run(nanoid(), userId, title, body, entityType, entityId);
};

const getEquipment = (id) => {
  const item = db.prepare(`
    SELECT e.*, o.name AS owner_name, o.email AS owner_email,
           h.name AS holder_name, h.email AS holder_email,
           (SELECT id FROM transfers t WHERE t.equipment_id = e.id AND t.status = 'pending' LIMIT 1) AS pending_transfer_id,
           (SELECT id FROM returns r WHERE r.equipment_id = e.id AND r.status = 'pending' LIMIT 1) AS pending_return_id
    FROM equipment e
    JOIN users o ON o.id = e.owner_id
    JOIN users h ON h.id = e.current_holder_id
    WHERE e.id = ?
  `).get(id);
  return item;
};

const clampStr = (val, max) => String(val ?? "").trim().slice(0, max);

// Health & public config
app.get("/api/health", (_req, res) =>
  res.json({
    ok: true,
    service: "Equipment Pass Tracker API",
    timestamp: new Date().toISOString(),
  })
);

app.get("/api/config", (_req, res) => {
  res.json({
    demoMode: DEMO_MODE,
    demoAccounts: DEMO_MODE
      ? [
          { name: "Alex Rivera", email: "alex@demo.local" },
          { name: "Maya Patel", email: "maya@demo.local" },
          { name: "Sam Brooks", email: "sam@demo.local" },
        ]
      : [],
  });
});

// Auth routes
app.post("/api/auth/register", authRateLimit, (req, res) => {
  const { name, email, password } = req.body || {};
  const cleanName = clampStr(name, 80);
  const normalized = clampStr(email, 160).toLowerCase();
  if (!cleanName || !normalized || !password || String(password).length < 8) {
    return res.status(400).json({ error: "Name, valid email and password (at least 8 characters) are required." });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    return res.status(400).json({ error: "Enter a valid email address." });
  }
  try {
    const user = { id: nanoid(), name: cleanName, email: normalized };
    const hash = bcrypt.hashSync(String(password), 12);
    db.prepare("INSERT INTO users(id, name, email, password_hash) VALUES(?, ?, ?, ?)").run(
      user.id,
      user.name,
      user.email,
      hash
    );
    return res.status(201).json({ user, token: tokenFor(user) });
  } catch (e) {
    if (String(e).includes("UNIQUE")) {
      return res.status(409).json({ error: "This email is already registered." });
    }
    throw e;
  }
});

app.post("/api/auth/login", authRateLimit, (req, res) => {
  const { email, password } = req.body || {};
  const user = db.prepare("SELECT * FROM users WHERE email=? COLLATE NOCASE").get(clampStr(email, 160));
  if (!user || !bcrypt.compareSync(String(password || ""), user.password_hash)) {
    return res.status(401).json({ error: "Incorrect email or password." });
  }
  return res.json({ user: cleanUser(user), token: tokenFor(user) });
});

app.get("/api/auth/me", auth, (req, res) => res.json({ user: cleanUser(req.user) }));

app.patch("/api/auth/me", auth, (req, res) => {
  const cleanName = clampStr(req.body?.name, 80);
  if (!cleanName) return res.status(400).json({ error: "Display name cannot be empty." });
  db.prepare("UPDATE users SET name=? WHERE id=?").run(cleanName, req.user.id);
  return res.json({ user: { ...cleanUser(req.user), name: cleanName } });
});

// Equipment routes
app.get("/api/equipment", auth, (req, res) => {
  const rows = db.prepare(`
    SELECT e.*, o.name AS owner_name, h.name AS holder_name,
           (SELECT id FROM transfers t WHERE t.equipment_id = e.id AND t.status = 'pending' LIMIT 1) AS pending_transfer_id,
           (SELECT id FROM returns r WHERE r.equipment_id = e.id AND r.status = 'pending' LIMIT 1) AS pending_return_id
    FROM equipment e
    JOIN users o ON o.id = e.owner_id
    JOIN users h ON h.id = e.current_holder_id
    WHERE e.owner_id = ? OR e.current_holder_id = ?
    ORDER BY e.updated_at DESC, e.created_at DESC
  `).all(req.user.id, req.user.id);
  res.json({ equipment: rows });
});

app.post("/api/equipment", auth, (req, res) => {
  const name = clampStr(req.body?.name, 120);
  const category = clampStr(req.body?.category, 60);
  const description = clampStr(req.body?.description, 1000);
  if (!name) return res.status(400).json({ error: "Equipment name is required." });
  const id = `EQ-${nanoid(10).toUpperCase().replace(/[-_]/g, "X")}`;
  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO equipment(id, owner_id, current_holder_id, name, category, description, status)
      VALUES(?, ?, ?, ?, ?, ?, 'with_owner')
    `).run(id, req.user.id, req.user.id, name, category, description);
    db.prepare(`
      INSERT INTO history(equipment_id, actor_id, from_user_id, to_user_id, event_type, note)
      VALUES(?, ?, NULL, ?, 'registered', 'Equipment registered')
    `).run(id, req.user.id, req.user.id);
  });
  tx();
  return res.status(201).json({ equipment: getEquipment(id) });
});

app.get("/api/equipment/:id", auth, (req, res) => {
  const item = getEquipment(clampStr(req.params.id, 64));
  if (!item) return res.status(404).json({ error: "Equipment not found." });
  if (item.owner_id !== req.user.id && item.current_holder_id !== req.user.id) {
    return res.status(403).json({ error: "You do not have access to this equipment." });
  }
  return res.json({ equipment: item });
});

app.patch("/api/equipment/:id", auth, (req, res) => {
  const item = getEquipment(clampStr(req.params.id, 64));
  if (!item) return res.status(404).json({ error: "Equipment not found." });
  if (item.owner_id !== req.user.id) {
    return res.status(403).json({ error: "Only the owner can edit equipment." });
  }
  const name = req.body?.name !== undefined ? clampStr(req.body.name, 120) : item.name;
  const category = req.body?.category !== undefined ? clampStr(req.body.category, 60) : item.category;
  const description = req.body?.description !== undefined ? clampStr(req.body.description, 1000) : item.description;
  if (!name) return res.status(400).json({ error: "Equipment name cannot be empty." });

  const changed = name !== item.name || category !== item.category || description !== item.description;
  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE equipment SET name=?, category=?, description=?, updated_at=datetime('now') WHERE id=?
    `).run(name, category, description, item.id);
    if (changed) {
      db.prepare(`
        INSERT INTO history(equipment_id, actor_id, from_user_id, to_user_id, event_type, note)
        VALUES(?, ?, NULL, NULL, 'updated', 'Equipment details updated')
      `).run(item.id, req.user.id);
    }
  });
  tx();
  return res.json({ equipment: getEquipment(item.id) });
});

app.delete("/api/equipment/:id", auth, (req, res) => {
  const item = getEquipment(clampStr(req.params.id, 64));
  if (!item) return res.status(404).json({ error: "Equipment not found." });
  if (item.owner_id !== req.user.id || item.current_holder_id !== req.user.id) {
    return res.status(403).json({ error: "Only the owner can delete equipment that is currently with them." });
  }
  if (item.pending_transfer_id || item.pending_return_id) {
    return res.status(409).json({ error: "Resolve or cancel pending requests before deleting." });
  }
  const tx = db.transaction(() => {
    const transferIds = db.prepare("SELECT id FROM transfers WHERE equipment_id=?").all(item.id).map((r) => r.id);
    const returnIds = db.prepare("SELECT id FROM returns WHERE equipment_id=?").all(item.id).map((r) => r.id);
    const entityIds = [item.id, ...transferIds, ...returnIds];
    const delNote = db.prepare("DELETE FROM notifications WHERE entity_id=?");
    for (const eid of entityIds) delNote.run(eid);
    db.prepare("DELETE FROM history WHERE equipment_id=?").run(item.id);
    db.prepare("DELETE FROM transfers WHERE equipment_id=?").run(item.id);
    db.prepare("DELETE FROM returns WHERE equipment_id=?").run(item.id);
    db.prepare("DELETE FROM equipment WHERE id=?").run(item.id);
  });
  tx();
  return res.json({ ok: true });
});

// Transfer routes
app.post("/api/transfers", auth, (req, res) => {
  const equipmentId = clampStr(req.body?.equipmentId, 64);
  const recipientEmail = clampStr(req.body?.recipientEmail, 160);
  const note = clampStr(req.body?.note, 500);
  const item = getEquipment(equipmentId);
  if (!item) return res.status(404).json({ error: "Equipment not found." });
  if (item.current_holder_id !== req.user.id) {
    return res.status(403).json({ error: "Only the current holder can pass this equipment." });
  }
  const recipient = db.prepare("SELECT id, name, email FROM users WHERE email=? COLLATE NOCASE").get(recipientEmail);
  if (!recipient) return res.status(404).json({ error: "Recipient must register before receiving equipment." });
  if (recipient.id === req.user.id) return res.status(400).json({ error: "You cannot pass equipment to yourself." });
  if (item.pending_transfer_id) {
    return res.status(409).json({ error: "A transfer is already pending for this equipment." });
  }
  if (item.pending_return_id) {
    return res.status(409).json({ error: "A return request is already pending for this equipment." });
  }
  const id = nanoid();
  db.prepare("INSERT INTO transfers(id, equipment_id, from_user_id, to_user_id, note) VALUES(?, ?, ?, ?, ?)").run(
    id,
    item.id,
    req.user.id,
    recipient.id,
    note
  );
  notify(recipient.id, "Equipment transfer request", `${req.user.name} wants to pass ${item.name} to you.`, "transfer", id);
  return res.status(201).json({
    transfer: { id, status: "pending" },
    message: "Request sent. The recipient must accept it.",
  });
});

app.get("/api/transfers/inbox", auth, (req, res) => {
  const rows = db.prepare(`
    SELECT t.*, e.name AS equipment_name, e.id AS equipment_code, e.category AS equipment_category,
           f.name AS from_name, f.email AS from_email, u.name AS to_name, u.email AS to_email
    FROM transfers t
    JOIN equipment e ON e.id = t.equipment_id
    JOIN users f ON f.id = t.from_user_id
    JOIN users u ON u.id = t.to_user_id
    WHERE t.to_user_id = ?
    ORDER BY t.created_at DESC
  `).all(req.user.id);
  res.json({ transfers: rows });
});

app.get("/api/transfers/outbox", auth, (req, res) => {
  const rows = db.prepare(`
    SELECT t.*, e.name AS equipment_name, e.id AS equipment_code, e.category AS equipment_category,
           f.name AS from_name, u.name AS to_name, u.email AS to_email
    FROM transfers t
    JOIN equipment e ON e.id = t.equipment_id
    JOIN users f ON f.id = t.from_user_id
    JOIN users u ON u.id = t.to_user_id
    WHERE t.from_user_id = ?
    ORDER BY t.created_at DESC
  `).all(req.user.id);
  res.json({ transfers: rows });
});

app.post("/api/transfers/:id/cancel", auth, (req, res) => {
  const transfer = db.prepare("SELECT * FROM transfers WHERE id=?").get(req.params.id);
  if (!transfer) return res.status(404).json({ error: "Transfer request not found." });
  if (transfer.from_user_id !== req.user.id) {
    return res.status(403).json({ error: "Only the sender can cancel this request." });
  }
  if (transfer.status !== "pending") {
    return res.status(409).json({ error: "This request has already been handled." });
  }
  const item = getEquipment(transfer.equipment_id);
  const tx = db.transaction(() => {
    db.prepare("UPDATE transfers SET status='cancelled', responded_at=datetime('now') WHERE id=?").run(transfer.id);
    if (item) {
      notify(transfer.to_user_id, "Transfer cancelled", `${req.user.name} cancelled the transfer request for ${item.name}.`, "equipment", item.id);
    }
  });
  tx();
  return res.json({ ok: true, status: "cancelled" });
});

app.post("/api/transfers/:id/respond", auth, (req, res) => {
  const { decision } = req.body || {};
  if (!["accept", "reject"].includes(decision)) {
    return res.status(400).json({ error: "Decision must be accept or reject." });
  }
  const transfer = db.prepare("SELECT * FROM transfers WHERE id=?").get(req.params.id);
  if (!transfer) return res.status(404).json({ error: "Transfer request not found." });
  if (transfer.to_user_id !== req.user.id) {
    return res.status(403).json({ error: "Only the recipient can respond." });
  }
  if (transfer.status !== "pending") {
    return res.status(409).json({ error: "This request has already been handled." });
  }
  const item = getEquipment(transfer.equipment_id);
  if (!item || item.current_holder_id !== transfer.from_user_id) {
    return res.status(409).json({ error: "The equipment holder changed. This request is no longer valid." });
  }

  const status = decision === "accept" ? "accepted" : "rejected";
  const nextEquipStatus = item.owner_id === req.user.id ? "with_owner" : "with_user";
  const tx = db.transaction(() => {
    db.prepare("UPDATE transfers SET status=?, responded_at=datetime('now') WHERE id=?").run(status, transfer.id);
    if (decision === "accept") {
      db.prepare("UPDATE equipment SET current_holder_id=?, status=?, updated_at=datetime('now') WHERE id=?").run(
        req.user.id,
        nextEquipStatus,
        item.id
      );
      db.prepare(`
        INSERT INTO history(equipment_id, actor_id, from_user_id, to_user_id, event_type, note)
        VALUES(?, ?, ?, ?, 'passed', ?)
      `).run(item.id, req.user.id, transfer.from_user_id, req.user.id, transfer.note);
    }
    notify(
      transfer.from_user_id,
      decision === "accept" ? "Transfer accepted" : "Transfer declined",
      `${req.user.name} ${decision === "accept" ? "accepted" : "rejected"} your request for ${item.name}.`,
      "equipment",
      item.id
    );
  });
  tx();
  return res.json({ ok: true, status });
});

// Return routes
app.post("/api/returns", auth, (req, res) => {
  const equipmentId = clampStr(req.body?.equipmentId, 64);
  const note = clampStr(req.body?.note, 500);
  const item = getEquipment(equipmentId);
  if (!item) return res.status(404).json({ error: "Equipment not found." });
  if (item.current_holder_id !== req.user.id) {
    return res.status(403).json({ error: "Only the current holder can request a return." });
  }
  if (item.owner_id === req.user.id) {
    return res.status(400).json({ error: "This equipment is already with its owner." });
  }
  if (item.pending_return_id) {
    return res.status(409).json({ error: "A return request is already pending." });
  }
  if (item.pending_transfer_id) {
    return res.status(409).json({ error: "A transfer request is already pending for this equipment." });
  }
  const id = nanoid();
  db.prepare("INSERT INTO returns(id, equipment_id, requester_id, owner_id, note) VALUES(?, ?, ?, ?, ?)").run(
    id,
    item.id,
    req.user.id,
    item.owner_id,
    note
  );
  notify(item.owner_id, "Return awaiting confirmation", `${req.user.name} says ${item.name} is ready to return.`, "return", id);
  return res.status(201).json({
    returnRequest: { id, status: "pending" },
    message: "Return request sent to the owner.",
  });
});

app.get("/api/returns/inbox", auth, (req, res) => {
  const rows = db.prepare(`
    SELECT r.*, e.name AS equipment_name, e.id AS equipment_code, e.category AS equipment_category,
           u.name AS requester_name, u.email AS requester_email, o.name AS owner_name
    FROM returns r
    JOIN equipment e ON e.id = r.equipment_id
    JOIN users u ON u.id = r.requester_id
    JOIN users o ON o.id = r.owner_id
    WHERE r.owner_id = ?
    ORDER BY r.created_at DESC
  `).all(req.user.id);
  res.json({ returns: rows });
});

app.get("/api/returns/outbox", auth, (req, res) => {
  const rows = db.prepare(`
    SELECT r.*, e.name AS equipment_name, e.id AS equipment_code, e.category AS equipment_category,
           u.name AS requester_name, o.name AS owner_name, o.email AS owner_email
    FROM returns r
    JOIN equipment e ON e.id = r.equipment_id
    JOIN users u ON u.id = r.requester_id
    JOIN users o ON o.id = r.owner_id
    WHERE r.requester_id = ?
    ORDER BY r.created_at DESC
  `).all(req.user.id);
  res.json({ returns: rows });
});

app.post("/api/returns/:id/cancel", auth, (req, res) => {
  const r = db.prepare("SELECT * FROM returns WHERE id=?").get(req.params.id);
  if (!r) return res.status(404).json({ error: "Return request not found." });
  if (r.requester_id !== req.user.id) {
    return res.status(403).json({ error: "Only the requester can cancel this return request." });
  }
  if (r.status !== "pending") {
    return res.status(409).json({ error: "This request has already been handled." });
  }
  const item = getEquipment(r.equipment_id);
  const tx = db.transaction(() => {
    db.prepare("UPDATE returns SET status='cancelled', responded_at=datetime('now') WHERE id=?").run(r.id);
    if (item) {
      notify(r.owner_id, "Return cancelled", `${req.user.name} cancelled the return request for ${item.name}.`, "equipment", item.id);
    }
  });
  tx();
  return res.json({ ok: true, status: "cancelled" });
});

app.post("/api/returns/:id/respond", auth, (req, res) => {
  const { decision } = req.body || {};
  if (!["confirm", "reject"].includes(decision)) {
    return res.status(400).json({ error: "Decision must be confirm or reject." });
  }
  const r = db.prepare("SELECT * FROM returns WHERE id=?").get(req.params.id);
  if (!r) return res.status(404).json({ error: "Return request not found." });
  if (r.owner_id !== req.user.id) {
    return res.status(403).json({ error: "Only the owner can confirm receipt." });
  }
  if (r.status !== "pending") {
    return res.status(409).json({ error: "This request has already been handled." });
  }
  const item = getEquipment(r.equipment_id);
  if (!item || item.current_holder_id !== r.requester_id) {
    return res.status(409).json({ error: "The current holder changed. This request is no longer valid." });
  }
  const status = decision === "confirm" ? "confirmed" : "rejected";
  const tx = db.transaction(() => {
    db.prepare("UPDATE returns SET status=?, responded_at=datetime('now') WHERE id=?").run(status, r.id);
    if (decision === "confirm") {
      db.prepare("UPDATE equipment SET current_holder_id=owner_id, status='with_owner', updated_at=datetime('now') WHERE id=?").run(
        item.id
      );
      db.prepare(`
        INSERT INTO history(equipment_id, actor_id, from_user_id, to_user_id, event_type, note)
        VALUES(?, ?, ?, ?, 'returned', ?)
      `).run(item.id, req.user.id, r.requester_id, r.owner_id, r.note);
    }
    notify(
      r.requester_id,
      decision === "confirm" ? "Return confirmed" : "Return not confirmed",
      `${req.user.name} ${decision === "confirm" ? "confirmed receipt of" : "did not confirm"} ${item.name}.`,
      "equipment",
      item.id
    );
  });
  tx();
  return res.json({ ok: true, status });
});

// History & activity routes
app.get("/api/equipment/:id/history", auth, (req, res) => {
  const item = getEquipment(clampStr(req.params.id, 64));
  if (!item) return res.status(404).json({ error: "Equipment not found." });
  if (item.owner_id !== req.user.id && item.current_holder_id !== req.user.id) {
    return res.status(403).json({ error: "You do not have access to this history." });
  }
  const rows = db.prepare(`
    SELECT h.*, a.name AS actor_name, f.name AS from_name, t.name AS to_name
    FROM history h
    JOIN users a ON a.id = h.actor_id
    LEFT JOIN users f ON f.id = h.from_user_id
    LEFT JOIN users t ON t.id = h.to_user_id
    WHERE h.equipment_id = ?
    ORDER BY h.created_at DESC, h.id DESC
  `).all(item.id);
  res.json({ history: rows });
});

app.get("/api/activity", auth, (req, res) => {
  const rows = db.prepare(`
    SELECT h.*, e.name AS equipment_name, a.name AS actor_name, f.name AS from_name, t.name AS to_name
    FROM history h
    JOIN equipment e ON e.id = h.equipment_id
    JOIN users a ON a.id = h.actor_id
    LEFT JOIN users f ON f.id = h.from_user_id
    LEFT JOIN users t ON t.id = h.to_user_id
    WHERE e.owner_id = ? OR e.current_holder_id = ?
       OR h.from_user_id = ? OR h.to_user_id = ?
    ORDER BY h.created_at DESC, h.id DESC
    LIMIT 40
  `).all(req.user.id, req.user.id, req.user.id, req.user.id);
  res.json({ activity: rows });
});

// Notifications
app.get("/api/notifications", auth, (req, res) => {
  const rows = db.prepare(
    "SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 100"
  ).all(req.user.id);
  res.json({ notifications: rows });
});

app.post("/api/notifications/:id/read", auth, (req, res) => {
  const result = db.prepare("UPDATE notifications SET is_read=1 WHERE id=? AND user_id=?").run(
    req.params.id,
    req.user.id
  );
  if (!result.changes) return res.status(404).json({ error: "Notification not found." });
  return res.json({ ok: true });
});

app.post("/api/notifications/read-all", auth, (req, res) => {
  db.prepare("UPDATE notifications SET is_read=1 WHERE user_id=? AND is_read=0").run(req.user.id);
  res.json({ ok: true });
});

// Serve frontend production build (single-origin deployment for free hosts like Render / Railway / Fly.io)
const frontendDist = path.resolve(here, "../frontend/dist");
const frontendIndex = path.join(frontendDist, "index.html");
if (fs.existsSync(frontendIndex)) {
  app.use(express.static(frontendDist));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api/")) return next();
    return res.sendFile(frontendIndex);
  });
}

app.use("/api/*", (_req, res) => {
  res.status(404).json({ error: "API route not found." });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "Unexpected server error." });
});

const server = app.listen(PORT, "0.0.0.0", () => {
  console.log(`Equipment Pass Tracker running at http://localhost:${PORT}`);
  if (fs.existsSync(frontendIndex)) {
    console.log(`Serving built frontend from ${frontendDist}`);
  }
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
