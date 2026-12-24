import bcrypt from "bcrypt";
import mysql from "mysql2/promise";
import dotenv from "dotenv";

dotenv.config();

const BCRYPT_ROUNDS = 12;

async function main() {
  if (process.env.NODE_ENV === "production") {
    console.error("REFUSED: seed.js is for local development/testing only and cannot run in production.");
    process.exit(1);
  }
  console.warn("WARNING: Running development seed script. Do not use default seeded credentials in production.");

  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "hemo_db",
  });

  try {
    const [existingUsers] = await connection.query(
      "SELECT COUNT(*) AS count FROM users;"
    );
    if (existingUsers[0].count > 0) {
      console.log("Database already seeded (users table is non-empty). Skipping.");
      return;
    }

    const adminPassword = process.env.SEED_ADMIN_PASSWORD || "HemoAdmin#2026!";
    const devUserPassword = process.env.SEED_USER_PASSWORD || "HemoUser#2026!";

    const [adminHash, userHash] = await Promise.all([
      bcrypt.hash(adminPassword, BCRYPT_ROUNDS),
      bcrypt.hash(devUserPassword, BCRYPT_ROUNDS),
    ]);

    await connection.beginTransaction();

    // 1. Users (no single role column; shared patient/donor + admin + org staff)
    const usersToInsert = [
      ["HEMO Admin", "admin@hemo.local", "03001110000", adminHash, 1, "patient"],
      ["Sara Khan", "sara.khan@hemo.local", "03001110001", userHash, 0, "patient"],
      ["Bilal Ahmad", "bilal.ahmad@hemo.local", "03001110002", userHash, 0, "donor"],
      ["Ayesha Tariq", "ayesha.tariq@hemo.local", "03001110003", userHash, 0, "donor"],
      ["Usman Afridi", "usman.afridi@hemo.local", "03001110004", userHash, 0, "donor"],
      ["LRH Coordinator", "lrh.staff@hemo.local", "0912211440", userHash, 0, "patient"],
      ["Blood Bank Manager", "fbb.staff@hemo.local", "0915841122", userHash, 0, "patient"],
      ["NGO Coordinator", "ngo.staff@hemo.local", "03009998877", userHash, 0, "patient"],
    ];

    const userIds = {};
    for (const [name, email, phone, passwordHash, isAdmin, activeMode] of usersToInsert) {
      const [res] = await connection.execute(
        `INSERT INTO users (name, email, phone, password_hash, is_active, is_admin, active_mode, preferred_language)
         VALUES (?, ?, ?, ?, 1, ?, ?, 'en')`,
        [name, email, phone, passwordHash, isAdmin, activeMode]
      );
      userIds[email] = res.insertId;
    }

    const adminId = userIds["admin@hemo.local"];

    // 2. Donor profiles (1:1 per user, Peshawar coordinates)
    const donorsToInsert = [
      [
        userIds["bilal.ahmad@hemo.local"],
        "O+",
        1,
        1,
        adminId,
        "University Town, Peshawar",
        34.0086,
        71.4981,
      ],
      [
        userIds["ayesha.tariq@hemo.local"],
        "B+",
        1,
        1,
        adminId,
        "Hayatabad Phase 3, Peshawar",
        33.9876,
        71.4487,
      ],
      [
        userIds["usman.afridi@hemo.local"],
        "A-",
        1,
        0,
        null,
        "Saddar, Peshawar",
        34.0052,
        71.5435,
      ],
    ];

    for (const [
      userId,
      bloodGroup,
      isAvailable,
      isVerified,
      verifiedBy,
      areaName,
      lat,
      lon,
    ] of donorsToInsert) {
      await connection.execute(
        `INSERT INTO donor_profiles
         (user_id, blood_group, is_available, is_verified, verified_by, verified_at, area_name, latitude, longitude)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          userId,
          bloodGroup,
          isAvailable,
          isVerified,
          verifiedBy,
          isVerified ? new Date() : null,
          areaName,
          lat,
          lon,
        ]
      );
    }

    // 3. Organizations (admin-created/verified; 1 hospital org with 2 facilities)
    const [hospOrgRes] = await connection.execute(
      `INSERT INTO organizations (name, type, registration_number, status, verified_by, verified_at, created_by)
       VALUES (?, 'hospital', ?, 'verified', ?, NOW(), ?)`,
      ["Peshawar Medical Network", "KP-HOSP-2026-01", adminId, adminId]
    );
    const hospOrgId = hospOrgRes.insertId;

    const [bbOrgRes] = await connection.execute(
      `INSERT INTO organizations (name, type, registration_number, status, verified_by, verified_at, created_by)
       VALUES (?, 'blood_bank', ?, 'verified', ?, NOW(), ?)`,
      ["Frontier Blood Bank", "KP-BB-2026-01", adminId, adminId]
    );
    const bbOrgId = bbOrgRes.insertId;

    const [ngoOrgRes] = await connection.execute(
      `INSERT INTO organizations (name, type, registration_number, status, verified_by, verified_at, created_by)
       VALUES (?, 'ngo', ?, 'verified', ?, NOW(), ?)`,
      ["Khyber Blood Awareness Society", "KP-NGO-2026-01", adminId, adminId]
    );
    const ngoOrgId = ngoOrgRes.insertId;

    // 4. Organization members
    await connection.execute(
      `INSERT INTO organization_members (organization_id, user_id, member_role, is_active)
       VALUES (?, ?, 'owner', 1), (?, ?, 'owner', 1), (?, ?, 'owner', 1)`,
      [
        hospOrgId,
        userIds["lrh.staff@hemo.local"],
        bbOrgId,
        userIds["fbb.staff@hemo.local"],
        ngoOrgId,
        userIds["ngo.staff@hemo.local"],
      ]
    );

    // 5. Facilities (demonstrating 1 org owning multiple facilities)
    const [lrhRes] = await connection.execute(
      `INSERT INTO facilities (organization_id, name, facility_type, address, area_name, phone, latitude, longitude, is_active)
       VALUES (?, ?, 'hospital', ?, ?, ?, ?, ?, 1)`,
      [
        hospOrgId,
        "Lady Reading Hospital",
        "Soekarno Road, Peshawar",
        "Hashtnagri, Peshawar",
        "091-9211430",
        34.0151,
        71.5649,
      ]
    );
    const lrhFacilityId = lrhRes.insertId;

    const [kthRes] = await connection.execute(
      `INSERT INTO facilities (organization_id, name, facility_type, address, area_name, phone, latitude, longitude, is_active)
       VALUES (?, ?, 'hospital', ?, ?, ?, ?, ?, 1)`,
      [
        hospOrgId,
        "Khyber Teaching Hospital",
        "University Road, Peshawar",
        "University Town, Peshawar",
        "091-9216340",
        34.0005,
        71.4846,
      ]
    );
    const kthFacilityId = kthRes.insertId;

    const [fbbRes] = await connection.execute(
      `INSERT INTO facilities (organization_id, name, facility_type, address, area_name, phone, latitude, longitude, is_active)
       VALUES (?, ?, 'blood_bank', ?, ?, ?, ?, ?, 1)`,
      [
        bbOrgId,
        "Frontier Blood Bank — Main Center",
        "Phase 4, Hayatabad, Peshawar",
        "Hayatabad, Peshawar",
        "091-5841122",
        33.9822,
        71.4418,
      ]
    );
    const fbbFacilityId = fbbRes.insertId;

    // 6. Blood inventory & initial history
    const bbManagerId = userIds["fbb.staff@hemo.local"];
    const inventorySeed = [
      ["O+", 14],
      ["O-", 4],
      ["A+", 10],
      ["B+", 8],
      ["AB+", 3],
    ];
    for (const [group, units] of inventorySeed) {
      const [invRes] = await connection.execute(
        `INSERT INTO blood_inventory (facility_id, blood_group, units_available, expires_at, updated_by)
         VALUES (?, ?, ?, DATE_ADD(CURDATE(), INTERVAL 30 DAY), ?)`,
        [fbbFacilityId, group, units, bbManagerId]
      );
      await connection.execute(
        `INSERT INTO inventory_history (inventory_id, facility_id, blood_group, delta_units, units_after, reason, changed_by)
         VALUES (?, ?, ?, ?, ?, 'Initial baseline stock', ?)`,
        [invRes.insertId, fbbFacilityId, group, units, units, bbManagerId]
      );
    }

    // 7. Clean blood requests with unique request_code
    const [req1Res] = await connection.execute(
      `INSERT INTO blood_requests
       (request_code, patient_user_id, organization_id, facility_id, blood_group, units_needed, urgency, status, area_name, latitude, longitude, notes, expires_at)
       VALUES (?, ?, ?, ?, 'O+', 2, 'Critical', 'Active', 'Hashtnagri, Peshawar', 34.0151, 71.5649, ?, DATE_ADD(NOW(), INTERVAL 24 HOUR))`,
      [
        "HEMO-2026-0001",
        userIds["sara.khan@hemo.local"],
        hospOrgId,
        lrhFacilityId,
        "Emergency surgery unit at Lady Reading Hospital",
      ]
    );

    await connection.execute(
      `INSERT INTO blood_requests
       (request_code, patient_user_id, organization_id, facility_id, blood_group, units_needed, urgency, status, area_name, latitude, longitude, notes, expires_at)
       VALUES (?, ?, ?, ?, 'B+', 1, 'Urgent', 'Active', 'University Town, Peshawar', 34.0005, 71.4846, ?, DATE_ADD(NOW(), INTERVAL 48 HOUR))`,
      [
        "HEMO-2026-0002",
        userIds["sara.khan@hemo.local"],
        hospOrgId,
        kthFacilityId,
        "Ward B admission at Khyber Teaching Hospital",
      ]
    );

    // 8. Sponsored doctor ads (for Module 12 sidebar banners)
    await connection.execute(
      `INSERT INTO ads (advertiser_name, title, subtitle, specialty, placement, starts_at, ends_at, is_active, created_by)
       VALUES
       ('Dr Neha Siddique', 'Dr Neha Siddique', 'HMC', 'Eye Specialist', 'sidebar', CURDATE(), DATE_ADD(CURDATE(), INTERVAL 90 DAY), 1, ?),
       ('Dr Mahnoor Farhan', 'Dr Mahnoor Farhan', 'PMC', 'BDS', 'sidebar', CURDATE(), DATE_ADD(CURDATE(), INTERVAL 90 DAY), 1, ?)`,
      [adminId, adminId]
    );

    // 9. Welcome notification & audit log
    await connection.execute(
      `INSERT INTO notifications (user_id, request_id, type, title, message, channel)
       VALUES (?, ?, 'request_created', 'Blood Request Created', 'Your request HEMO-2026-0001 (O+) is active.', 'in_app')`,
      [userIds["sara.khan@hemo.local"], req1Res.insertId]
    );

    await connection.execute(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata_json)
       VALUES (?, 'seed.completed', 'system', '001', JSON_OBJECT('seeded_users', 8, 'seeded_orgs', 3, 'seeded_facilities', 3))`,
      [adminId]
    );

    await connection.commit();
    console.log("Seed completed successfully (all passwords bcrypt-hashed).");
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    await connection.end();
  }
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
