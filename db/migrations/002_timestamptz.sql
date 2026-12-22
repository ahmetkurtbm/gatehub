-- Bütün tarih sütunlarını saat dilimli türe (TIMESTAMPTZ) çevirir. Eski tür saat dilimini
-- saklamadığı için sunucu UTC dışında çalışınca saatler kayıyordu. Var olan değerler UTC sayılır.
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = current_schema() AND data_type = 'timestamp without time zone'
  LOOP
    EXECUTE format(
      'ALTER TABLE %I ALTER COLUMN %I TYPE TIMESTAMPTZ(3) USING %I AT TIME ZONE ''UTC''',
      c.table_name, c.column_name, c.column_name
    );
  END LOOP;
END $$;
