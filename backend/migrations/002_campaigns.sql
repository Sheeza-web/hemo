-- Module 11: NGO Awareness & Campaign Coordination (limited scope)

CREATE TABLE IF NOT EXISTS campaigns (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(180) NOT NULL,
  location_name VARCHAR(180) NOT NULL,
  description TEXT NULL,
  target_units INT UNSIGNED NOT NULL DEFAULT 50,
  units_collected INT UNSIGNED NOT NULL DEFAULT 0,
  starts_at DATE NULL,
  ends_at DATE NULL,
  status ENUM('Planned', 'Active', 'Completed', 'Cancelled') NOT NULL DEFAULT 'Active',
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_campaigns_org_status (organization_id, status),
  CONSTRAINT fk_campaigns_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_campaigns_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
