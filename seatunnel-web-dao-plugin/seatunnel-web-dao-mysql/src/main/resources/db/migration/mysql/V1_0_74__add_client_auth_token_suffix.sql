-- Store only the visible suffix for newly issued credentials. Existing credentials stay fully masked.
ALTER TABLE t_seatunnel_web_client_auth ADD COLUMN token_suffix VARCHAR(4) NULL COMMENT 'Auth Token 脱敏展示尾号';
