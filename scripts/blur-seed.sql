-- Sentinel data for scripts/blur-audit.mjs (LOCAL QA database only). Every ZQ* marker, 4321/5321 and zqmail/zqco.example must be blurred.
UPDATE users SET name='ZQSELF Lukovic' WHERE id=1;
DELETE FROM jobs WHERE id BETWEEN 950 AND 959;
INSERT INTO jobs (id,company,title,status,source,level,risks,applied_at,next_step,description,salary_min,salary_max,salary_currency,salary_period,url,stage,todo,follow_up_on,follow_up_to,follow_up_text,process,process_at,notes,trust_notes) VALUES
(950,'ZQCO Alpha','Delivery Manager','applied','manual','mid','Grupa: Mid; ZQCO risk','2026-12-01','09.12. (10:00): ZQPERSON Nikola poslao poziv','About ZQCO Alpha ...',4321,5321,'EUR','month','https://zqco.example/jobs/1','applied',NULL,'2026-12-20','zqmail@zqco.com','Hi ZQPERSON','Prijava
Intervju sa ZQPERSON
Ponuda',0,'ZQNOTE moja beleska','ZQCO trust'),
(951,'ZQCO Beta','Head of Ops','interview','manual','head','Grupa: Head/Senior','2026-12-02','10.12.: ZQPERSON Ana','ZQCO Beta desc',4321,NULL,'EUR','month','https://zqco.example/jobs/2','screen','Pošalji ZQPERSON dokumenta','2026-12-20',NULL,NULL,NULL,NULL,NULL,NULL),
(952,'ZQCO Gamma','Ops Coordinator','review','agent','mid','Grupa: Junior ops/admin',NULL,'08.12.: Agent našao ZQCO','ZQCO desc',4321,NULL,'EUR','month','https://zqco.example/jobs/3',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL),
(953,'ZQCO Delta','PM','rejected','manual','mid','Grupa: Mid','2026-11-25','odbijenica ZQCO','ZQCO',NULL,NULL,NULL,NULL,'https://zqco.example/jobs/4','applied',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL),
(954,'ZQCO Eps','Ops Lead','ready','agent','mid','Grupa: Mid',NULL,'ZQCO paket','ZQCO',4321,NULL,'EUR','month','https://zqco.example/jobs/5',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT INTO job_events (job_id,actor,body) VALUES (950,'agent','Mejl od ZQPERSON (ZQCO Alpha)'),(951,'agent','ZQPERSON intervju');
INSERT INTO contacts (name,email,company,job_id,role,phone,linkedin) VALUES ('ZQPERSON Nikola','zqmail@zqco.com','ZQCO Alpha',950,'Recruiter','+381 600 ZQPHONE','https://linkedin.com/in/zqperson');
INSERT INTO emails (job_id,gmail_id,thread_id,direction,from_name,from_email,to_emails,subject,sent_at,body) VALUES (950,'zq1','zqt1','in','ZQPERSON Nikola','zqmail@zqco.com','aleks.lukovic@gmail.com','ZQCO Alpha: next steps','2026-12-09T10:00:00Z','Hi Aleksandar, ZQCO Alpha would like ... ZQPERSON');
INSERT INTO interviews (job_id,title,starts_at,duration_min,location,with_whom,source,brief,brief_status) VALUES (951,'Intro ZQCO','2026-12-20T10:00:00Z',30,'https://meet.google.com/zq','ZQPERSON Ana (ZQCO Beta)','agent','## Zaključak ZQCO Beta, ZQPERSON','ready');
INSERT INTO rejections (job_id,received_on,from_name,from_email,stage,message,reason,reply) VALUES (953,'2026-12-05','ZQPERSON Mila','zqmail@zqco.com','application','Unfortunately ZQCO Delta','ZQCO razlog','Hi ZQPERSON');
INSERT INTO assessments (job_id,company,provider,name,kind,status,score,result) VALUES (951,'ZQCO Beta','Criteria','CCAT','cognitive','result','ZQSCORE 40','ZQCO');
INSERT INTO excluded (company,title,reason,url) VALUES ('ZQCO Omega','PM','ZQCO razlog','https://zqco.example/x');
INSERT INTO agent_runs (added,closed,updated,drafts,summary) VALUES (1,0,2,0,'**Jutarnji** dodato ZQCO Alpha, ZQPERSON');
INSERT INTO packages (job_id,cover_letter,answers) VALUES (954,'Dear ZQPERSON at ZQCO Eps','ZQCO answer');
