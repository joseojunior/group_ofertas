CREATE TABLE credentials (
 provider TEXT PRIMARY KEY CHECK(provider IN ('whatsapp','telegram','ml','shopee','tiktok')),
 envelope TEXT NOT NULL, revision TEXT NOT NULL, updated INTEGER NOT NULL
);
