-- A formula is read in the order it was written: its components in the order they are added, its properties as the lab
-- lists them. jsonb sorts an object's keys (shortest first), so a file came back with water fourth. Development files and
-- the versions they replace are kept as json, which keeps them exactly as written. Files saved before keep the order
-- jsonb gave them.
alter table developments alter column doc type json using doc::json;
alter table development_history alter column doc type json using doc::json;
