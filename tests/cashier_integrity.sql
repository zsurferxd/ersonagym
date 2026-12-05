-- Run against a disposable database with the migrations applied.
begin;
insert into auth.users(id) values ('3b2cc6c4-6e90-4d83-98b7-000000000001');
insert into public.profiles(id, username, full_name, permissions)
values ('3b2cc6c4-6e90-4d83-98b7-000000000001','regression_cashier','Regression cashier',
        '{"edit_members":true,"edit_transactions":true,"dashboard":true,"manage_pricing":true}');
update public.shifts set status='closed' where status='open';
update public.settings set member_monthly_price=175000,walkin_price=30000;
alter sequence public.member_code_seq restart with 1000;
select set_config('request.jwt.claim.sub','3b2cc6c4-6e90-4d83-98b7-000000000001',true);
set local role authenticated;
do $$
declare s public.shifts; m jsonb; r jsonb; walkin jsonb; item uuid; sale public.transactions;
  member_key uuid:=gen_random_uuid(); renew_key uuid:=gen_random_uuid(); walkin_key uuid:=gen_random_uuid();
  sale_key uuid:=gen_random_uuid(); starts timestamptz:=now(); renewed timestamptz; mid uuid; before_delete uuid;
  custom_key uuid:=gen_random_uuid(); custom_end timestamptz:=starts+interval '45 days'; custom jsonb;
begin
  assert not has_table_privilege(current_user,'public.shifts','UPDATE');
  assert not has_table_privilege(current_user,'public.transactions','DELETE');
  assert not has_column_privilege(current_user,'public.transactions','total_amount','UPDATE');
  assert not has_column_privilege(current_user,'public.members','created_at','UPDATE');
  assert not has_column_privilege(current_user,'public.members','end_date','UPDATE');
  assert not has_table_privilege(current_user,'public.membership_periods','UPDATE');
  assert not has_table_privilege(current_user,'public.ledger_entries','UPDATE');
  assert has_column_privilege(current_user,'public.members','photo_url','UPDATE');
  s := public.open_cash_shift(50000);
  insert into public.pos_items(name,price,category) values ('Air uji',10000,'Minuman') returning id into item;
  sale := public.create_pos_sale_atomic(p_items=>jsonb_build_array(jsonb_build_object('id',item,'qty',2)),
    p_discount=>1000,p_request_id=>sale_key);
  assert sale.total_amount=19000;
  assert (public.create_pos_sale_atomic(p_items=>jsonb_build_array(jsonb_build_object('id',item,'qty',2)),
    p_discount=>1000,p_request_id=>sale_key)).id=sale.id;
  walkin := public.create_walkin_atomic('Walkin',2,'QRIS',null,5000,walkin_key);
  assert (walkin#>>'{transaction,total_amount}')::int=55000;
  assert (public.create_walkin_atomic('Walkin',2,'QRIS',null,5000,walkin_key)#>>'{visit,id}')=walkin#>>'{visit,id}';
  perform public.attach_payment_proof((walkin#>>'{visit,id}')::uuid,true,
    'https://media-costa.ersona.site/media/qris/3b2cc6c4-6e90-4d83-98b7-000000000011.webp');
  m := public.create_member_atomic('Member','0800000000','',null,starts,starts+interval '10 years',1,
    'Tunai',null,25000,member_key);
  mid := (m#>>'{member,id}')::uuid;
  assert m#>>'{member,member_code}'='CST-1000';
  assert (m#>>'{member,end_date}')::timestamptz<starts+interval '32 days';
  assert (public.create_member_atomic('Member','0800000000','',null,starts,null,1,'Tunai',null,25000,member_key)
    #>>'{member,id}')=mid::text;
  update public.settings set member_monthly_price=200000 where id=1;
  perform public.correct_new_member_period(mid,2,starts,null);
  assert (select total_amount=325000 and discount_amount=25000 from public.transactions where member_id=mid);
  update public.settings set member_monthly_price=175000 where id=1;
  select end_date into renewed from public.members where id=mid;
  r := public.renew_member_atomic(mid,renewed,null,1,'Transfer',null,'',5000,renew_key);
  assert (r#>>'{transaction,total_amount}')::int=170000 and r#>>'{member,id}'=mid::text;
  assert public.renew_member_atomic(mid,renewed,null,1,'Transfer',null,'',5000,renew_key)#>>'{period,id}'=r#>>'{period,id}';
  custom := public.create_member_atomic(custom_end,'Custom','0800000002','',null,starts,
    'Tunai',null,20000,custom_key);
  assert (custom#>>'{member,start_date}')::timestamptz=starts;
  assert (custom#>>'{member,end_date}')::timestamptz=custom_end;
  assert (custom#>>'{period,end_date}')::timestamptz=custom_end;
  assert (custom#>>'{period,months}')::int=1;
  assert (custom#>>'{transaction,total_amount}')::int=155000;
  assert (custom#>>'{transaction,discount_amount}')::int=20000;
  assert public.create_member_atomic(custom_end,'Custom','0800000002','',null,starts,
    'Tunai',null,20000,custom_key)#>>'{transaction,id}'=custom#>>'{transaction,id}';
  begin
    perform public.create_member_atomic(custom_end+interval '1 day','Custom','0800000002','',null,starts,
      'Tunai',null,20000,custom_key);
    raise exception 'ID pembayaran untuk tanggal berbeda seharusnya ditolak';
  exception when raise_exception then
    assert sqlerrm like 'ID pembayaran sudah digunakan%';
  end;
  begin
    perform public.create_member_atomic(p_custom_end_date=>starts-interval '1 day',p_name=>'Custom',
      p_phone=>'0800000002',p_start_date=>starts);
    raise exception 'Rentang terbalik seharusnya ditolak';
  exception when raise_exception then
    assert sqlerrm like 'Tanggal berakhir tidak boleh lebih awal%';
  end;
  perform public.delete_new_member_atomic((custom#>>'{member,id}')::uuid);
  begin
    custom := public.create_member_atomic(p_custom_end_date=>starts+interval '2 days',p_name=>'Custom',
      p_phone=>'0800000002',p_start_date=>starts+interval '1 day');
    perform public.record_member_visit_by_token(custom#>>'{member,card_token}');
    raise exception 'Check-in sebelum tanggal mulai seharusnya ditolak';
  exception when raise_exception then
    assert sqlerrm = 'Masa aktif member belum dimulai.';
  end;
  m := public.create_member_atomic('Hapus','0800000001');
  before_delete := (m#>>'{member,id}')::uuid;
  perform public.delete_new_member_atomic(before_delete);
  assert not exists(select from public.members where id=before_delete);
  assert not exists(select from public.transactions where id=(m#>>'{transaction,id}')::uuid);
  insert into public.ledger_entries(type,title,category,amount,payment_method)
    values('expense','Bukan dari laci','Operasional',20000,'Tunai');
  s := public.close_active_shift(s.id,394000);
  assert s.expected_cash=394000 and s.variance=0 and s.qris_total=55000 and s.transfer_total=170000;
  assert not exists(select from public.shifts where status='open');
  assert public.run_retention_cleanup();
  assert not public.run_retention_cleanup();
  assert public.staff_soft_delete_recent_item('transaction', sale.id, 'Salah input');
  assert exists(select from public.transactions where id=sale.id and deleted_at is not null);
end $$;

reset role;
update public.profiles set permissions = permissions || '{"edit_transactions":false}'::jsonb
where id = '3b2cc6c4-6e90-4d83-98b7-000000000001';
update public.transactions set created_at = now() - interval '1 hour'
where category = 'Tiket Harian';
set local role authenticated;
do $$
declare target uuid; checkin uuid;
begin
  checkin := (public.record_member_visit_by_token('CST-1000')#>>'{visit,id}')::uuid;
  assert checkin is not null;
  assert public.staff_soft_delete_recent_item('member_visit', checkin);
  assert exists(select from public.member_visits where id=checkin and deleted_at is not null);

  select id into strict target from public.transactions
  where category = 'Tiket Harian' and deleted_at is null;
  begin
    perform public.staff_soft_delete_recent_item('transaction', target, 'Salah input');
    raise exception 'Hapus langsung seharusnya ditolak';
  exception when raise_exception then
    assert sqlerrm like 'Batas hapus langsung 1 jam sudah lewat%';
  end;
  assert exists(select from public.transactions where id=target and deleted_at is null);
  insert into public.deletion_requests(target_type, target_id, target_summary, reason, status)
    values ('transaction', target, 'Tiket Harian', 'Salah input', 'pending');
  assert exists(select from public.deletion_requests where target_id=target and status='pending');
end $$;

reset role;
update public.profiles set permissions = permissions || '{"edit_transactions":true}'::jsonb
where id = '3b2cc6c4-6e90-4d83-98b7-000000000001';
set local role authenticated;
do $$
declare target public.transactions;
begin
  select * into strict target from public.transactions where category = 'Tiket Harian';
  assert public.staff_soft_delete_recent_item('transaction', target.id);
  assert exists(select from public.transactions where id=target.id and deleted_at is not null);
  assert exists(select from public.visits where id=target.visit_id and deleted_at is not null);
end $$;
rollback;
