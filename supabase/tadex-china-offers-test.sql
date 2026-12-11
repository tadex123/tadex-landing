-- Provjera migracije tadex_china_offers. Sve u transakciji koja se poništava: ništa ne ostaje u bazi.
-- Pokreni kao service role (SQL editor / MCP execute_sql). Očekivano: svaki red "OK".
begin;
create temp table r(t text) on commit drop;
do $$
declare cid uuid; oid uuid;
begin
  insert into public.cn_cases(kind, client_label, status, note) values ('rucni', 'TEST ponude (rollback)', 'ponuda', 'test') returning id into cid;

  begin insert into public.cn_offers(case_id, number, storage_path, status) values (cid, 'PRO-TEST-9001', cid || '/PRO-TEST-9001.pdf', 'odobreno');
        insert into r values ('GREŠKA: insert odmah kao odobreno prošao');
  exception when others then insert into r values ('OK insert mora biti ceka_pregled'); end;

  insert into public.cn_offers(case_id, number, amount, currency, valid_until, storage_path)
  values (cid, 'PRO-TEST-9001', 1234.5, 'EUR', current_date + 14, cid || '/PRO-TEST-9001.pdf') returning id into oid;
  insert into r values ('OK upis ceka_pregled');

  begin update public.cn_offers set status = 'poslano' where id = oid; insert into r values ('GREŠKA: poslano bez odobrenja');
  exception when others then insert into r values ('OK poslano bez odobrenja odbijeno'); end;

  update public.cn_offers set status = 'vraceno', review_note = 'Dodaj CE certifikat' where id = oid;
  insert into r select case when reviewed_at is not null then 'OK vraceno + reviewed_at' else 'GREŠKA reviewed_at' end from public.cn_offers where id = oid;

  update public.cn_offers set status = 'ceka_pregled', storage_path = cid || '/PRO-TEST-9001.pdf', amount = 1200 where id = oid;
  insert into r select case when reviewed_at is null then 'OK nova verzija čeka pregled' else 'GREŠKA' end from public.cn_offers where id = oid;

  update public.cn_offers set status = 'odobreno' where id = oid;
  begin update public.cn_offers set amount = 1 where id = oid; insert into r values ('GREŠKA: odobrena ponuda izmijenjena');
  exception when others then insert into r values ('OK odobrena ponuda zaključana'); end;

  update public.cn_offers set status = 'poslano' where id = oid;
  insert into r select case when sent_at is not null then 'OK poslano + sent_at' else 'GREŠKA sent_at' end from public.cn_offers where id = oid;

  begin update public.cn_offers set status = 'vraceno' where id = oid; insert into r values ('GREŠKA: poslano vraćeno');
  exception when others then insert into r values ('OK poslano je konačno'); end;

  begin insert into public.cn_offers(case_id, number, storage_path) values (cid, 'PRO-2026-12', cid || '/x.pdf'); insert into r values ('GREŠKA: loš broj');
  exception when others then insert into r values ('OK loš broj / putanja odbijeni'); end;

  insert into r select case when count(*) >= 5 then 'OK dnevnik cn_log (' || count(*) || ')' else 'GREŠKA dnevnik' end from public.cn_log where entity = 'cn_offers' and case_id = cid;
end $$;
select t from r;
rollback;
