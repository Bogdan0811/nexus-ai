-- NEXUS Банк · демо — схема базы данных
-- MySQL 5.7+ / MariaDB 10.3+, InnoDB, utf8mb4
-- install.php выполняет этот файл сам: строки-комментарии удаляются, запросы разделяются точкой с запятой в конце строки
-- Все запросы идемпотентны (CREATE TABLE IF NOT EXISTS)
-- Время хранится как DATETIME в часовом поясе приложения (config.php → timezone), его подставляет PHP

CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  phone VARCHAR(16) NOT NULL,
  name VARCHAR(80) NOT NULL,
  pass_hash VARCHAR(255) NOT NULL,
  role ENUM('client','analyst') NOT NULL DEFAULT 'client',
  credit_lock TINYINT(1) NOT NULL DEFAULT 0,
  credit_unlock_at DATETIME NULL DEFAULT NULL,
  created_at DATETIME NOT NULL,
  last_login_at DATETIME NULL DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_phone (phone),
  KEY ix_users_role (role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS accounts (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  iban CHAR(20) NOT NULL,
  card CHAR(16) NOT NULL,
  balance BIGINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_accounts_user (user_id),
  UNIQUE KEY uq_accounts_iban (iban),
  UNIQUE KEY uq_accounts_card (card),
  CONSTRAINT fk_accounts_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS iocs (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  kind ENUM('iban','card','phone') NOT NULL,
  value VARCHAR(34) NOT NULL,
  status ENUM('suspected','corroborated','confirmed','revoked') NOT NULL DEFAULT 'suspected',
  hold_until DATETIME NULL DEFAULT NULL,
  hold_by INT UNSIGNED NULL DEFAULT NULL,
  confirm_by1 INT UNSIGNED NULL DEFAULT NULL,
  note VARCHAR(255) NOT NULL DEFAULT '',
  first_seen DATETIME NOT NULL,
  last_seen DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_iocs_kind_value (kind, value),
  KEY ix_iocs_status (status),
  CONSTRAINT fk_iocs_hold_by FOREIGN KEY (hold_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_iocs_confirm_by1 FOREIGN KEY (confirm_by1) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS transfers (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  from_account_id INT UNSIGNED NOT NULL,
  to_account_id INT UNSIGNED NULL DEFAULT NULL,
  to_kind ENUM('phone','iban','card') NOT NULL,
  to_value VARCHAR(34) NOT NULL,
  to_label VARCHAR(120) NOT NULL DEFAULT '',
  amount BIGINT NOT NULL,
  purpose VARCHAR(140) NOT NULL DEFAULT '',
  on_call TINYINT(1) NOT NULL DEFAULT 0,
  score TINYINT UNSIGNED NOT NULL DEFAULT 0,
  decision ENUM('allow','confirm','hold') NOT NULL,
  status ENUM('pending','done','held','rejected','stopped','cancelled') NOT NULL,
  reasons TEXT NULL,
  hold_strict TINYINT(1) NOT NULL DEFAULT 0,
  ioc_id INT UNSIGNED NULL DEFAULT NULL,
  guardian_user_id INT UNSIGNED NULL DEFAULT NULL,
  guardian_decision ENUM('approve','stop') NULL DEFAULT NULL,
  guardian_at DATETIME NULL DEFAULT NULL,
  decided_by INT UNSIGNED NULL DEFAULT NULL,
  decided_at DATETIME NULL DEFAULT NULL,
  decision_note VARCHAR(255) NULL DEFAULT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_transfers_user (user_id, created_at),
  KEY ix_transfers_status (status, created_at),
  KEY ix_transfers_to (to_kind, to_value),
  KEY ix_transfers_to_account (to_account_id),
  CONSTRAINT fk_transfers_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_transfers_from FOREIGN KEY (from_account_id) REFERENCES accounts (id) ON DELETE CASCADE,
  CONSTRAINT fk_transfers_to FOREIGN KEY (to_account_id) REFERENCES accounts (id) ON DELETE SET NULL,
  CONSTRAINT fk_transfers_ioc FOREIGN KEY (ioc_id) REFERENCES iocs (id) ON DELETE SET NULL,
  CONSTRAINT fk_transfers_guardian FOREIGN KEY (guardian_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_transfers_decided_by FOREIGN KEY (decided_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ledger (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  account_id INT UNSIGNED NOT NULL,
  transfer_id INT UNSIGNED NULL DEFAULT NULL,
  kind ENUM('opening','out','in','hold','refund') NOT NULL,
  amount BIGINT NOT NULL,
  balance_after BIGINT NOT NULL,
  note VARCHAR(160) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_ledger_account (account_id, id),
  KEY ix_ledger_transfer (transfer_id),
  CONSTRAINT fk_ledger_account FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE,
  CONSTRAINT fk_ledger_transfer FOREIGN KEY (transfer_id) REFERENCES transfers (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS message_checks (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  channel ENUM('sms','whatsapp','telegram','email','other') NOT NULL DEFAULT 'sms',
  excerpt VARCHAR(1000) NOT NULL DEFAULT '',
  score TINYINT UNSIGNED NOT NULL DEFAULT 0,
  level ENUM('low','med','high') NOT NULL DEFAULT 'low',
  category VARCHAR(80) NOT NULL DEFAULT '',
  reasons TEXT NULL,
  requisites TEXT NULL,
  reported TINYINT(1) NOT NULL DEFAULT 0,
  reported_at DATETIME NULL DEFAULT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_checks_user (user_id, created_at),
  KEY ix_checks_reported (reported, reported_at),
  CONSTRAINT fk_checks_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ioc_sources (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  ioc_id INT UNSIGNED NOT NULL,
  label VARCHAR(120) NOT NULL,
  reporter_user_id INT UNSIGNED NULL DEFAULT NULL,
  check_id INT UNSIGNED NULL DEFAULT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_sources_ioc (ioc_id),
  KEY ix_sources_reporter (reporter_user_id),
  CONSTRAINT fk_sources_ioc FOREIGN KEY (ioc_id) REFERENCES iocs (id) ON DELETE CASCADE,
  CONSTRAINT fk_sources_reporter FOREIGN KEY (reporter_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_sources_check FOREIGN KEY (check_id) REFERENCES message_checks (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ioc_history (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  ioc_id INT UNSIGNED NOT NULL,
  action VARCHAR(20) NOT NULL,
  from_status VARCHAR(20) NULL DEFAULT NULL,
  to_status VARCHAR(20) NULL DEFAULT NULL,
  by_user_id INT UNSIGNED NULL DEFAULT NULL,
  by_label VARCHAR(120) NOT NULL DEFAULT '',
  why VARCHAR(255) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_history_ioc (ioc_id, id),
  CONSTRAINT fk_history_ioc FOREIGN KEY (ioc_id) REFERENCES iocs (id) ON DELETE CASCADE,
  CONSTRAINT fk_history_user FOREIGN KEY (by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS trusted_contacts (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  contact_user_id INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_contacts_pair (user_id, contact_user_id),
  KEY ix_contacts_contact (contact_user_id),
  CONSTRAINT fk_contacts_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_contacts_contact FOREIGN KEY (contact_user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS credit_apps (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  amount BIGINT NOT NULL,
  status ENUM('rejected','approved') NOT NULL,
  reason VARCHAR(255) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_credit_user (user_id, created_at),
  CONSTRAINT fk_credit_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_log (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  analyst_id INT UNSIGNED NULL DEFAULT NULL,
  action VARCHAR(40) NOT NULL,
  target_type VARCHAR(20) NOT NULL DEFAULT '',
  target_id INT UNSIGNED NULL DEFAULT NULL,
  details VARCHAR(1000) NOT NULL DEFAULT '',
  ip_hash CHAR(16) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_audit_created (created_at),
  KEY ix_audit_analyst (analyst_id),
  CONSTRAINT fk_audit_analyst FOREIGN KEY (analyst_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rate_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  bucket VARCHAR(20) NOT NULL,
  rkey CHAR(64) NOT NULL,
  ok TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_rate_lookup (bucket, rkey, created_at),
  KEY ix_rate_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---- v2 (миграция migrate.php): единый интерфейс с основным сайтом ----
-- Состояние «клиентских» модулей кабинета (правила, «Карты для магазинов», «Безопасная сделка» и т. п.) — JSON до 200 КБ
CREATE TABLE IF NOT EXISTS user_state (
  user_id INT UNSIGNED NOT NULL,
  data MEDIUMTEXT NOT NULL,
  bytes INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_user_state_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Обращения из модулей кабинета без отдельного API («Меня обманули», «Заблокировать всё», «Безопасная сделка» …) → панель аналитика
CREATE TABLE IF NOT EXISTS client_incidents (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  client_ref VARCHAR(64) NOT NULL DEFAULT '',
  kind VARCHAR(40) NOT NULL DEFAULT '',
  title VARCHAR(200) NOT NULL DEFAULT '',
  payload TEXT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_client_incidents_ref (user_id, client_ref),
  KEY ix_client_incidents_created (created_at),
  CONSTRAINT fk_client_incidents_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
