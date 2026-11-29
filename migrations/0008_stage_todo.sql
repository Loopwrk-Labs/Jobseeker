-- Where Alex is in a company's hiring process, and what (if anything) is waiting on him.
ALTER TABLE jobs ADD COLUMN stage TEXT CHECK (stage IN ('applied', 'screen', 'task', 'interview', 'final', 'offer'));
ALTER TABLE jobs ADD COLUMN todo TEXT;
ALTER TABLE jobs ADD COLUMN todo_due TEXT;
