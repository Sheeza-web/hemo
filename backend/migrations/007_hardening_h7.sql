-- H7: Notification delivery states (created -> emitted -> read / failed)
ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS delivery_status ENUM('created', 'emitted', 'read', 'failed') NOT NULL DEFAULT 'created' AFTER is_read,
  ADD COLUMN IF NOT EXISTS emitted_at DATETIME NULL AFTER delivery_status,
  ADD COLUMN IF NOT EXISTS delivery_error VARCHAR(255) NULL AFTER emitted_at;

UPDATE notifications
SET delivery_status = 'read'
WHERE is_read = 1 AND delivery_status = 'created';
