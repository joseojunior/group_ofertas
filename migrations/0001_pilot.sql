CREATE TABLE settings(
 id INTEGER PRIMARY KEY CHECK(id=1), paused INTEGER NOT NULL DEFAULT 1,
 start TEXT NOT NULL DEFAULT '08:00', end TEXT NOT NULL DEFAULT '22:00',
 interval_min INTEGER NOT NULL DEFAULT 15, daily_max INTEGER NOT NULL DEFAULT 30,
 cooldown INTEGER NOT NULL DEFAULT 24, phase TEXT NOT NULL DEFAULT 'internal',
 epoch INTEGER NOT NULL DEFAULT 1, revision INTEGER NOT NULL DEFAULT 1, last_tick INTEGER
);
INSERT INTO settings(id) VALUES(1);
CREATE TABLE destinations(
 id TEXT PRIMARY KEY, name TEXT NOT NULL, platform TEXT NOT NULL, kind TEXT NOT NULL,
 external TEXT NOT NULL, phase TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 0,
 UNIQUE(platform,external)
);
CREATE TABLE sources(
 id TEXT PRIMARY KEY, name TEXT NOT NULL, provider TEXT NOT NULL, external TEXT NOT NULL,
 active INTEGER NOT NULL DEFAULT 0, auto INTEGER NOT NULL DEFAULT 0, last_sync INTEGER,
 note TEXT, UNIQUE(provider,external)
);
INSERT INTO sources VALUES ('manual','Cadastro manual','manual','',1,0,NULL,NULL);
CREATE TABLE media(id TEXT PRIMARY KEY, mime TEXT NOT NULL, bytes INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE TABLE events(
 id TEXT PRIMARY KEY, source TEXT NOT NULL REFERENCES sources(id), epoch INTEGER NOT NULL,
 payload TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending', created INTEGER NOT NULL, updated INTEGER NOT NULL, note TEXT
);
CREATE TABLE offers(
 id TEXT PRIMARY KEY, source TEXT NOT NULL REFERENCES sources(id), epoch INTEGER NOT NULL,
 version INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)), created INTEGER NOT NULL, updated INTEGER NOT NULL
);
CREATE INDEX offers_status ON offers(epoch,status,created DESC);
CREATE TABLE publications(
 id TEXT PRIMARY KEY, offer TEXT NOT NULL REFERENCES offers(id), version INTEGER NOT NULL,
 epoch INTEGER NOT NULL, snapshot TEXT NOT NULL, created INTEGER NOT NULL, actor TEXT NOT NULL,
 product TEXT NOT NULL, started INTEGER, day TEXT, UNIQUE(offer,version,epoch)
);
CREATE INDEX by_time ON publications(epoch,started,created);
CREATE TABLE deliveries(
 id TEXT PRIMARY KEY, pub TEXT NOT NULL REFERENCES publications(id), dest TEXT NOT NULL REFERENCES destinations(id),
 state TEXT NOT NULL DEFAULT 'waiting', available INTEGER NOT NULL DEFAULT 0,
 tries INTEGER NOT NULL DEFAULT 0, touched INTEGER NOT NULL, message TEXT, note TEXT,
 checked INTEGER NOT NULL DEFAULT 0, UNIQUE(pub,dest)
);
CREATE INDEX by_due ON deliveries(state,available);
CREATE TABLE attempts(
 id TEXT PRIMARY KEY, delivery TEXT NOT NULL REFERENCES deliveries(id), n INTEGER NOT NULL,
 created INTEGER NOT NULL, result TEXT, note TEXT, UNIQUE(delivery,n)
);
CREATE TABLE audit(id INTEGER PRIMARY KEY, created INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, entity TEXT);
CREATE TABLE requests(id TEXT PRIMARY KEY, result TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE checks(provider TEXT PRIMARY KEY, note TEXT NOT NULL, updated INTEGER NOT NULL);

-- O mesmo INSERT valida, congela o conteúdo e reserva todos os destinos.
CREATE TRIGGER guard BEFORE INSERT ON publications BEGIN
 SELECT CASE WHEN NOT EXISTS (
 SELECT 1 FROM offers o,settings s WHERE o.id=NEW.offer AND o.version=NEW.version
 AND o.status='review' AND o.epoch=s.epoch AND NEW.epoch=s.epoch AND NEW.snapshot=o.data)
 THEN RAISE(ABORT,'outdated') END;
 SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM destinations d, settings s WHERE d.active=1 AND d.phase=s.phase)
 THEN RAISE(ABORT,'no_targets') END;
 SELECT CASE WHEN EXISTS (
 SELECT 1 FROM publications p JOIN deliveries t ON p.id=t.pub JOIN destinations d ON d.id=t.dest, settings s
 WHERE p.product=NEW.product AND d.active=1 AND d.phase=s.phase
 AND (t.state IN ('waiting','sending','unknown','retry') OR
 (t.state IN ('accepted','simulated') AND t.touched > NEW.created-s.cooldown*3600000)))
 THEN RAISE(ABORT,'recent_product') END;
END;
CREATE TRIGGER distribute AFTER INSERT ON publications BEGIN
 UPDATE offers SET status='queued',updated=NEW.created WHERE id=NEW.offer;
 INSERT INTO deliveries(id,pub,dest,touched)
 SELECT lower(hex(randomblob(16))),NEW.id,d.id,NEW.created FROM destinations d,settings s WHERE d.active=1 AND d.phase=s.phase;
END;
CREATE TRIGGER disable_dest AFTER UPDATE OF active ON destinations WHEN NEW.active=0 BEGIN
 UPDATE deliveries SET state='cancelled',note='Destino desativado' WHERE dest=NEW.id AND state IN ('waiting','retry');
END;
CREATE TRIGGER end_round AFTER UPDATE OF epoch ON settings WHEN OLD.epoch<>NEW.epoch BEGIN
 UPDATE deliveries SET state='cancelled',note='Rodada encerrada' WHERE state IN ('waiting','retry');
 UPDATE destinations SET active=0;
 UPDATE sources SET auto=0;
END;
