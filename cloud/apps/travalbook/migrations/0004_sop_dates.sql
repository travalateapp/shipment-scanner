-- SOP on fixed dates of the month instead of weekdays: a JSON list, 1 to 31, and 32 = the last day of the month. Empty = the weekdays in days count.
ALTER TABLE sops ADD COLUMN dates TEXT NOT NULL DEFAULT '[]';
