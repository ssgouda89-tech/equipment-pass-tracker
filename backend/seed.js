import bcrypt from "bcryptjs";
import { db } from "./db.js";

/**
 * Populates idempotent demo accounts and sample equipment custody records
 * so a fresh local or preview instance immediately feels alive.
 */
export function seedDemoData() {
  const existing = db.prepare("SELECT COUNT(*) AS cnt FROM users").get();
  if (existing.cnt > 0) return false;

  const passwordHash = bcrypt.hashSync("demo1234", 10);

  const tx = db.transaction(() => {
    const insertUser = db.prepare(
      "INSERT INTO users(id, name, email, password_hash) VALUES(?, ?, ?, ?)"
    );
    insertUser.run("user-alex", "Alex Rivera", "alex@demo.local", passwordHash);
    insertUser.run("user-maya", "Maya Patel", "maya@demo.local", passwordHash);
    insertUser.run("user-sam", "Sam Brooks", "sam@demo.local", passwordHash);

    const insertEquip = db.prepare(`
      INSERT INTO equipment(id, owner_id, current_holder_id, name, category, description, status)
      VALUES(?, ?, ?, ?, ?, ?, ?)
    `);
    insertEquip.run(
      "EQ-CAM2048FX",
      "user-alex",
      "user-maya",
      "Sony A7 IV Camera Kit",
      "Camera & Video",
      "Full-frame body with 24-70mm f/2.8 lens, two NP-FZ100 batteries, and hard case.",
      "with_user"
    );
    insertEquip.run(
      "EQ-PRO9120LT",
      "user-alex",
      "user-alex",
      "Epson 4K Portable Projector",
      "AV & Presentation",
      "Includes HDMI cable, wireless presenter remote, and padded carry sleeve.",
      "with_owner"
    );
    insertEquip.run(
      "EQ-DRN4410SK",
      "user-maya",
      "user-alex",
      "DJI Mini 4 Pro Drone",
      "Field Gear",
      "Fly More combo with RC 2 controller, 3 batteries, charging hub, and ND filters.",
      "with_user"
    );
    insertEquip.run(
      "EQ-MIC7721RX",
      "user-alex",
      "user-alex",
      "Rode Wireless PRO Mic Set",
      "Audio",
      "Dual-channel wireless lavalier kit with charging case and two fur windshields.",
      "with_owner"
    );
    insertEquip.run(
      "EQ-LPT3380MB",
      "user-sam",
      "user-alex",
      "MacBook Pro 16 Test Rig",
      "Computers",
      "QA testing machine configured with iOS/Android build tools and 140W charger.",
      "with_user"
    );

    const insertHistory = db.prepare(`
      INSERT INTO history(equipment_id, actor_id, from_user_id, to_user_id, event_type, note, created_at)
      VALUES(?, ?, ?, ?, ?, ?, ?)
    `);
    insertHistory.run("EQ-CAM2048FX", "user-alex", null, "user-alex", "registered", "Added to studio inventory", "2026-12-10 09:00:00");
    insertHistory.run("EQ-CAM2048FX", "user-maya", "user-alex", "user-maya", "passed", "Client shoot in Bangalore office", "2026-12-18 11:30:00");
    insertHistory.run("EQ-PRO9120LT", "user-alex", null, "user-alex", "registered", "Conference room kit", "2026-12-11 10:15:00");
    insertHistory.run("EQ-PRO9120LT", "user-sam", "user-alex", "user-sam", "passed", "Quarterly townhall", "2026-12-14 08:20:00");
    insertHistory.run("EQ-PRO9120LT", "user-alex", "user-sam", "user-alex", "returned", "Returned cleanly with all cables", "2026-12-16 17:45:00");
    insertHistory.run("EQ-DRN4410SK", "user-maya", null, "user-maya", "registered", "Aerial documentation kit", "2026-12-12 14:00:00");
    insertHistory.run("EQ-DRN4410SK", "user-alex", "user-maya", "user-alex", "passed", "Site survey walkthrough", "2026-12-20 09:40:00");
    insertHistory.run("EQ-MIC7721RX", "user-alex", null, "user-alex", "registered", "Podcast and event recording kit", "2026-12-15 12:10:00");
    insertHistory.run("EQ-LPT3380MB", "user-sam", null, "user-sam", "registered", "Engineering test device", "2026-12-13 15:25:00");
    insertHistory.run("EQ-LPT3380MB", "user-alex", "user-sam", "user-alex", "passed", "Release verification", "2026-12-22 10:05:00");

    // Incoming transfer request for Alex from Maya (demo)
    db.prepare(`
      INSERT INTO transfers(id, equipment_id, from_user_id, to_user_id, note, status, created_at)
      VALUES(?, ?, ?, ?, ?, 'pending', ?)
    `).run("tr-demo-1", "EQ-CAM2048FX", "user-maya", "user-alex", "Shoot wrapped early — handing back camera kit.", "2026-12-27 16:00:00");

    // Outgoing transfer request from Alex to Sam
    db.prepare(`
      INSERT INTO transfers(id, equipment_id, from_user_id, to_user_id, note, status, created_at)
      VALUES(?, ?, ?, ?, ?, 'pending', ?)
    `).run("tr-demo-2", "EQ-MIC7721RX", "user-alex", "user-sam", "For tomorrow's product demo recording.", "2026-12-27 18:10:00");

    const insertNote = db.prepare(`
      INSERT INTO notifications(id, user_id, title, body, entity_type, entity_id, is_read, created_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertNote.run("nt-demo-1", "user-alex", "Incoming transfer request", "Maya Patel wants to pass Sony A7 IV Camera Kit to you.", "transfer", "tr-demo-1", 0, "2026-12-27 16:00:00");
    insertNote.run("nt-demo-2", "user-alex", "Return confirmed", "Sam Brooks's return of Epson 4K Portable Projector was logged.", "equipment", "EQ-PRO9120LT", 1, "2026-12-16 17:45:00");
    insertNote.run("nt-demo-3", "user-maya", "Transfer requested", "You offered Sony A7 IV Camera Kit to Alex Rivera.", "transfer", "tr-demo-1", 0, "2026-12-27 16:00:00");
  });

  tx();
  return true;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const inserted = seedDemoData();
  console.log(
    inserted
      ? "Seeded demo users (alex@demo.local, maya@demo.local, sam@demo.local / demo1234)."
      : "Database already contains users; skipping seed."
  );
}
