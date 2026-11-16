ALTER TABLE email_campaign_deliveries
  ADD COLUMN IF NOT EXISTS error_code varchar(64),
  ADD COLUMN IF NOT EXISTS error_category varchar(32);

ALTER TABLE email_campaign_retries
  ADD COLUMN IF NOT EXISTS error_category varchar(32);

ALTER TABLE email_campaign_retry_recoveries
  ADD COLUMN IF NOT EXISTS prior_error_category varchar(32);