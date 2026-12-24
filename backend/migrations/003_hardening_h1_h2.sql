-- Hardening H1 & H2: Configurable matching policy & donor consent timestamp

ALTER TABLE donor_profiles
  ADD COLUMN IF NOT EXISTS consent_accepted_at TIMESTAMP NULL AFTER last_donated_at;

CREATE TABLE IF NOT EXISTS matching_settings (
  id TINYINT UNSIGNED PRIMARY KEY,
  require_verified_donors TINYINT(1) NOT NULL DEFAULT 1,
  cooldown_days INT UNSIGNED NOT NULL DEFAULT 90,
  max_radius_km DECIMAL(6, 2) NOT NULL DEFAULT 50.00,
  wave_size_critical INT UNSIGNED NOT NULL DEFAULT 25,
  wave_size_urgent INT UNSIGNED NOT NULL DEFAULT 15,
  wave_size_normal INT UNSIGNED NOT NULL DEFAULT 10,
  updated_by BIGINT UNSIGNED NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_matching_settings_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT IGNORE INTO matching_settings
  (id, require_verified_donors, cooldown_days, max_radius_km, wave_size_critical, wave_size_urgent, wave_size_normal)
VALUES
  (1, 1, 90, 50.00, 25, 15, 10);
