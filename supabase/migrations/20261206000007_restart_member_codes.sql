lock table public.members in share row exclusive mode;

do $$
begin
  if exists (select from public.members where member_code = 'CST-001') then
    raise exception 'CST-001 sudah dipakai.';
  end if;
end $$;

create or replace function private.assign_member_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
declare digits text;
begin
  if nullif(btrim(new.member_code), '') is null then
    loop
      digits := nextval('public.member_code_seq')::text;
      new.member_code := 'CST-' || lpad(digits, greatest(3, length(digits)), '0');
      exit when not exists (select from public.members where member_code = new.member_code);
    end loop;
  end if;
  if new.card_token is null or length(btrim(new.card_token)) < 22 then
    new.card_token := private.generate_card_token();
  end if;
  new.created_by := coalesce(new.created_by, auth.uid());
  return new;
end $$;

alter sequence public.member_code_seq restart with 1;
