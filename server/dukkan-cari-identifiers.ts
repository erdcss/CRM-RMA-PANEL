import type {Pool} from "pg";

/** The primary key is already allocated when a BEFORE INSERT trigger runs.
 * Internal identifiers are based on that immutable key, not a row count.
 * Preserve all existing/imported nonblank numbers and only fill missing fields.
 */
export const CARI_IDENTIFIER_SCHEMA_SQL = `
LOCK TABLE dukkan_parties IN SHARE ROW EXCLUSIVE MODE;
CREATE OR REPLACE FUNCTION dukkan_claim_cari_identifier(
  p_store BIGINT, p_party BIGINT, p_kind TEXT, p_requested TEXT DEFAULT NULL
) RETURNS TEXT LANGUAGE plpgsql AS $fn$
DECLARE
  base_value TEXT;
  candidate TEXT;
  suffix_number INTEGER := 0;
BEGIN
  IF p_kind NOT IN ('cari','account') THEN
    RAISE EXCEPTION 'Unknown cari identifier kind';
  END IF;
  -- Serialize generated and explicitly supplied reserved codes within one store,
  -- without changing or requiring uniqueness of historical accounting codes.
  PERFORM pg_advisory_xact_lock(hashtext('dukkan-cari-identifiers:' || p_store::text));
  base_value := COALESCE(p_requested,
    (CASE WHEN p_kind = 'cari' THEN 'CARI-' ELSE 'HK-' END)
      || lpad(p_party::text,GREATEST(6,length(p_party::text)),'0'));
  LOOP
    candidate := base_value || CASE WHEN suffix_number = 0 THEN '' ELSE '-' || suffix_number::text END;
    IF NOT EXISTS (
      SELECT 1 FROM dukkan_parties p
      WHERE p.store_id = p_store AND p.id <> p_party
        AND upper(btrim(CASE WHEN p_kind = 'cari' THEN p.source_cari_no ELSE p.account_code END))
            = upper(btrim(candidate))
    ) THEN
      RETURN candidate;
    END IF;
    IF p_requested IS NOT NULL THEN
      RAISE EXCEPTION 'Cari identifier already exists' USING ERRCODE = '23505';
    END IF;
    suffix_number := suffix_number + 1;
  END LOOP;
END;
$fn$;

CREATE OR REPLACE FUNCTION dukkan_fill_cari_identifiers() RETURNS TRIGGER LANGUAGE plpgsql AS $fn$
DECLARE
  check_cari BOOLEAN := true;
  check_account BOOLEAN := true;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- Old clients or an accidental clear must not renumber an existing card.
    IF NULLIF(btrim(NEW.source_cari_no),'') IS NULL AND NULLIF(btrim(OLD.source_cari_no),'') IS NOT NULL THEN
      NEW.source_cari_no := OLD.source_cari_no;
    END IF;
    IF NULLIF(btrim(NEW.account_code),'') IS NULL AND NULLIF(btrim(OLD.account_code),'') IS NOT NULL THEN
      NEW.account_code := OLD.account_code;
    END IF;
    check_cari := NEW.source_cari_no IS DISTINCT FROM OLD.source_cari_no OR NEW.store_id IS DISTINCT FROM OLD.store_id;
    check_account := NEW.account_code IS DISTINCT FROM OLD.account_code OR NEW.store_id IS DISTINCT FROM OLD.store_id;
  END IF;
  IF NULLIF(btrim(NEW.source_cari_no),'') IS NULL THEN
    NEW.source_cari_no := dukkan_claim_cari_identifier(NEW.store_id,NEW.id,'cari');
  ELSIF check_cari AND btrim(NEW.source_cari_no) ~* '^CARI-[0-9]+(-[0-9]+)?$' THEN
    NEW.source_cari_no := dukkan_claim_cari_identifier(NEW.store_id,NEW.id,'cari',NEW.source_cari_no);
  END IF;
  IF NULLIF(btrim(NEW.account_code),'') IS NULL THEN
    NEW.account_code := dukkan_claim_cari_identifier(NEW.store_id,NEW.id,'account');
  ELSIF check_account AND btrim(NEW.account_code) ~* '^HK-[0-9]+(-[0-9]+)?$' THEN
    NEW.account_code := dukkan_claim_cari_identifier(NEW.store_id,NEW.id,'account',NEW.account_code);
  END IF;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS dukkan_fill_cari_identifiers_trigger ON dukkan_parties;
CREATE TRIGGER dukkan_fill_cari_identifiers_trigger
  BEFORE INSERT OR UPDATE OF source_cari_no,account_code,store_id ON dukkan_parties
  FOR EACH ROW EXECUTE FUNCTION dukkan_fill_cari_identifiers();
`;

export const CARI_IDENTIFIER_COUNTS_SQL = `
SELECT COUNT(*)::integer AS total,
  COUNT(*) FILTER (WHERE NULLIF(btrim(source_cari_no),'') IS NULL)::integer AS missing_cari_no,
  COUNT(*) FILTER (WHERE NULLIF(btrim(account_code),'') IS NULL)::integer AS missing_account_code
FROM dukkan_parties
`;

export const CARI_IDENTIFIER_BACKFILL_SQL = `
WITH filled AS (
  UPDATE dukkan_parties
  SET source_cari_no = source_cari_no, account_code = account_code
  WHERE NULLIF(btrim(source_cari_no),'') IS NULL OR NULLIF(btrim(account_code),'') IS NULL
  RETURNING id
) SELECT COUNT(*)::integer AS updated FROM filled
`;

/** Install the trigger and backfill in the same transaction, across all stores. */
export async function ensureDukkanCariIdentifiers(db:Pool) {
  const c=await db.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL lock_timeout = '10s'");
    await c.query(CARI_IDENTIFIER_SCHEMA_SQL);
    const before=(await c.query(CARI_IDENTIFIER_COUNTS_SQL)).rows[0];
    const updated=(await c.query(CARI_IDENTIFIER_BACKFILL_SQL)).rows[0].updated;
    const after=(await c.query(CARI_IDENTIFIER_COUNTS_SQL)).rows[0];
    if(after.missing_cari_no!==0||after.missing_account_code!==0)throw Error("Cari kimlik numaralandırması eksik kaldı");
    await c.query("COMMIT");
    return {total:after.total,updated,assignedCariNo:before.missing_cari_no,assignedAccountCode:before.missing_account_code,missingCariNo:after.missing_cari_no,missingAccountCode:after.missing_account_code};
  } catch(error) {
    await c.query("ROLLBACK").catch(()=>undefined);
    throw error;
  } finally {
    c.release();
  }
}
