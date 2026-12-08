-- TADEX CHINA: server-side access check (run in the SQL Editor or via MCP; everything is rolled back).
-- Expected: every non-admin -> INSERT BLOCKED (42501), sees 0 rows; the admin -> INSERT OK and the log has 3 entries.
-- Result 8. 12. 2026: magdalena, sales@ (direktor), strong.office -> BLOCKED, 0 rows; tadija@ -> OK, log=3.
do $$
declare em text; res text := ''; n int; uid uuid; cid uuid;
begin
  for em in select email from public.profiles order by is_admin loop
    select id into uid from public.profiles where email = em;
    perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role','authenticated')::text, true);
    execute 'set local role authenticated';
    begin
      insert into public.cn_cases(conversation_id, note) values (gen_random_uuid(), 'RLS test') returning id into cid;
      insert into public.cn_case_items(case_id, product, quantity) values (cid, 'test', 5);
      update public.cn_cases set status = 'placeno' where id = cid;
      res := res || em || ': INSERT OK; ';
    exception when others then res := res || em || ': INSERT BLOCKED (' || sqlstate || '); ';
    end;
    select count(*) into n from public.cn_cases; res := res || 'vidi cases=' || n;
    select count(*) into n from public.cn_log; res := res || ' log=' || n || ' | ';
    execute 'reset role';
  end loop;
  raise exception 'RESULT %', res;  -- rolls everything back
end $$;
