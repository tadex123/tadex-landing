-- TADEX CHINA F2: server-side check (everything is rolled back).
-- Expected: non-admins BLOCKED (42501) on cn_suppliers / cn_quotes / cn_approve_bank and see 0 rows.
-- Admin: new account -> pending; direct "approved" -> BLOCKED; cn_approve_bank -> approved;
--        changed account -> pending + bank_prev holds the approved one; quote on another case's item -> BLOCKED;
--        second chosen quote per item -> BLOCKED (unique).
-- Result 8. 12. 2026: strong.office, magdalena, sales@ -> BLOCKED (42501), 0 rows; tadija@ -> insert pending; direct approve blocked 42501;
--   rpc approved; change pending prev=…0001; cross-case blocked 23514; two chosen blocked 23505; log=4.
do $$
declare em text; res text := ''; n int; uid uuid; sid uuid; cid uuid; cid2 uuid; iid uuid; st text; prev jsonb;
begin
  for em in select email from public.profiles order by is_admin loop
    select id into uid from public.profiles where email = em;
    perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role','authenticated')::text, true);
    execute 'set local role authenticated';
    res := res || em || ': ';
    begin
      insert into public.cn_suppliers(name_en, bank_account, bank_holder) values ('TEST supplier', '6222 0000 0000 0001', 'Test Co') returning id, bank_status into sid, st;
      res := res || 'insert ' || st || '; ';
      begin update public.cn_suppliers set bank_status = 'approved' where id = sid; res := res || 'DIRECT APPROVE OK (BAD); ';
      exception when others then res := res || 'direct approve blocked ' || sqlstate || '; '; end;
      select bank_status into st from public.cn_approve_bank(sid); res := res || 'rpc ' || st || '; ';
      update public.cn_suppliers set bank_account = '6222 0000 0000 0002' where id = sid returning bank_status, bank_prev into st, prev;
      res := res || 'change ' || st || ' prev=' || coalesce(prev->>'bank_account', 'null') || '; ';
      insert into public.cn_cases(conversation_id) values (gen_random_uuid()) returning id into cid;
      insert into public.cn_cases(conversation_id) values (gen_random_uuid()) returning id into cid2;
      insert into public.cn_case_items(case_id, product, quantity) values (cid, 'test', 100) returning id into iid;
      insert into public.cn_quotes(case_id, item_id, supplier_id, price, chosen) values (cid, iid, sid, 12.5, true);
      begin insert into public.cn_quotes(case_id, item_id, supplier_id, price) values (cid2, iid, sid, 1);
        res := res || 'CROSS CASE OK (BAD); ';
      exception when others then res := res || 'cross-case blocked ' || sqlstate || '; '; end;
      begin insert into public.cn_quotes(case_id, item_id, supplier_id, price, chosen) values (cid, iid, sid, 11, true);
        res := res || 'TWO CHOSEN OK (BAD); ';
      exception when others then res := res || 'two chosen blocked ' || sqlstate || '; '; end;
    exception when others then res := res || 'BLOCKED (' || sqlstate || '); ';
    end;
    select count(*) into n from public.cn_suppliers; res := res || 'vidi suppliers=' || n;
    select count(*) into n from public.cn_quotes; res := res || ' quotes=' || n;
    select count(*) into n from public.cn_log where entity in ('cn_suppliers','cn_quotes'); res := res || ' log=' || n || ' | ';
    execute 'reset role';
  end loop;
  raise exception 'RESULT %', res;  -- rolls everything back
end $$;
