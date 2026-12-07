-- Run against a disposable database with the migrations applied.
begin;
insert into auth.users(id) values ('3b2cc6c4-6e90-4d83-98b7-000000000001');
insert into public.profiles(id, username, full_name, permissions)
values ('3b2cc6c4-6e90-4d83-98b7-000000000001','regression_cashier','Regression cashier',
        '{"edit_members":true,"edit_transactions":true,"dashboard":true,"manage_pricing":true}');
update public.shifts set status='closed' where status='open';
update public.settings set member_monthly_price=175000,walkin_price=30000;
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
  assert m#>>'{member,member_code}'='CST-001';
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
  perform public.correct_new_member_period((custom#>>'{member,id}')::uuid,1,starts,custom_end+interval '2 days');
  assert exists(select from public.membership_periods where member_id=(custom#>>'{member,id}')::uuid
    and end_date=custom_end+interval '2 days' and total_amount=155000 and discount_amount=20000);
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
  perform public.create_cashier_expense('Beli sapu',20000,'Tunai','');
  perform public.create_cashier_expense('Beli lampu',5000,'QRIS','');
  assert exists(select from public.cashier_expenses where title='Beli sapu' and amount=20000);
  s := public.record_shift((now() at time zone 'Asia/Jakarta')::date,'00:00','23:59',50000,394000);
  assert s.status='closed' and s.variance=394000-s.expected_cash
    and s.expected_cash=s.opening_cash+s.cash_total-20000
    and s.qris_total=55000 and s.transfer_total=170000;
  assert exists(select from public.shifts where id=s.id and status='closed');
  begin
    perform public.delete_shift(s.id);
    raise exception 'Hapus shift oleh staf seharusnya ditolak';
  exception when raise_exception then
    assert sqlerrm like 'Hanya Owner%';
  end;
  custom:=public.import_legacy_member('Arsip','0800000003','',starts-interval '3 years',starts-interval '2 years');
  perform public.correct_new_member_period((custom->>'id')::uuid,1,starts-interval '4 years',starts-interval '2 years');
  assert not exists(select from public.transactions where member_id=(custom->>'id')::uuid);
  assert public.run_retention_cleanup();
  assert exists(select from public.members where id=(custom->>'id')::uuid and start_date=starts-interval '4 years');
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
  checkin := (public.record_member_visit_by_token('CST-001')#>>'{visit,id}')::uuid;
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
reset role;
update public.profiles set role='owner' where id=auth.uid();
insert into public.shifts(cashier_user_id,cashier_name,shift_label,time_range,opened_at,status,opening_cash)
values(auth.uid(),'Test','Shift','Test',now()-interval '2 days','open',0);
set local role authenticated;
do $$
declare inv jsonb; sale public.transactions; iid uuid;
begin
  assert public.close_stale_shifts()=0;
  assert (public.ensure_active_shift()).id is null;
  inv:=public.inventory_create_item('Air','botol',2,0,0,1000); iid:=(inv->>'id')::uuid;
  sale:=public.create_pos_sale_atomic(p_items=>jsonb_build_array(jsonb_build_object('id',inv->>'pos_item_id','qty',2)));
  perform public.staff_soft_delete_recent_item('transaction',sale.id,'Salah');
  assert (select stock=2 from public.inventory_items where id=iid);
  perform public.inventory_record_movement(iid,'out',1);
  begin
    perform public.owner_restore_deleted_item('transaction',sale.id);
    raise exception 'Pemulihan harus gagal';
  exception when raise_exception then assert sqlerrm like 'Stok % tidak cukup:%'; end;
  assert (select stock=1 from public.inventory_items where id=iid);
  assert exists(select from public.transactions where id=sale.id and deleted_at is not null);
  perform public.inventory_record_movement(iid,'in',1);
  perform public.owner_restore_deleted_item('transaction',sale.id);
  assert (select stock=0 from public.inventory_items where id=iid);
end $$;
rollback;

begin;
insert into auth.users(id) values ('3b2cc6c4-6e90-4d83-98b7-000000000001');
insert into public.profiles(id, username, full_name)
values ('3b2cc6c4-6e90-4d83-98b7-000000000001','regression_owner','Regression owner');
select set_config('request.jwt.claim.sub','3b2cc6c4-6e90-4d83-98b7-000000000001',true);
insert into public.shifts(id,cashier_name,opening_cash,status,closed_at)
values('3b2cc6c4-6e90-4d83-98b7-000000000099','Owner hapus',0,'closed',now());
update public.profiles set role='owner' where id=auth.uid();
set local role authenticated;
do $$
begin
  perform public.delete_shift('3b2cc6c4-6e90-4d83-98b7-000000000099');
  assert exists(select from public.shifts where id='3b2cc6c4-6e90-4d83-98b7-000000000099' and deleted_at is not null);
  perform public.restore_shift('3b2cc6c4-6e90-4d83-98b7-000000000099');
  assert exists(select from public.shifts where id='3b2cc6c4-6e90-4d83-98b7-000000000099' and deleted_at is null);
end $$;
rollback;

begin;
do $$
declare code text;
begin
  insert into public.members(member_code,name,phone,start_date,end_date)
  values('CST-002','Member lama','0800000001',now(),now());
  insert into public.members(name,phone,start_date,end_date)
  values('Member baru','0800000002',now(),now()) returning member_code into code;
  assert code = 'CST-001';
  insert into public.members(name,phone,start_date,end_date)
  values('Member berikutnya','0800000003',now(),now()) returning member_code into code;
  assert code = 'CST-003';
  delete from public.members where member_code = 'CST-001';
  insert into public.members(name,phone,start_date,end_date)
  values('Isi ulang','0800000004',now(),now()) returning member_code into code;
  assert code = 'CST-001';
end $$;
rollback;

begin;
insert into auth.users(id) values ('3b2cc6c4-6e90-4d83-98b7-000000000002');
insert into public.profiles(id, username, full_name)
values ('3b2cc6c4-6e90-4d83-98b7-000000000002','staff_no_perms','Staff tanpa izin');
select set_config('request.jwt.claim.sub','3b2cc6c4-6e90-4d83-98b7-000000000002',true);
set local role authenticated;
do $$
declare m jsonb;
begin
  m := public.import_legacy_member('Member lama staf','0812000000','',now(),now()+interval '1 month');
  assert m->>'member_code' like 'CST-%';
end $$;
rollback;

begin;
insert into auth.users(id) values ('3b2cc6c4-6e90-4d83-98b7-000000000003');
insert into public.profiles(id, username, full_name)
values ('3b2cc6c4-6e90-4d83-98b7-000000000003','free_test_staff','Staf free test');
select set_config('request.jwt.claim.sub','3b2cc6c4-6e90-4d83-98b7-000000000003',true);
set local role authenticated;
do $$
declare
  mid uuid := '3b2cc6c4-6e90-4d83-98b7-000000000123';
  free_member public.members;
begin
  free_member := public.create_free_member(mid,'Warga Griya','0813000000','Kartu perumahan',null,
    now(), now()+interval '1 year');
  assert free_member.is_free;
  assert free_member.member_code like 'CST-%';
  assert (select count(*) from public.transactions where member_id=mid)=0;

  free_member := public.create_free_member(mid,'Warga Griya','0813000000','Kartu perumahan',null,
    now(), now()+interval '1 year');
  assert free_member.id=mid;

  begin
    perform public.create_free_member(mid,'Nama lain','0813000000','',null,now(),now()+interval '1 year');
    raise exception 'Idempotensi harus menolak data berbeda';
  exception when raise_exception then
    assert sqlerrm like 'Pendaftaran ini sudah dipakai%';
  end;

  begin
    perform public.renew_member_atomic(mid);
    raise exception 'Member Free tidak boleh diperpanjang berbayar';
  exception when raise_exception then
    assert sqlerrm like 'Member Free tidak memakai perpanjangan%';
  end;

  begin
    perform public.update_free_member_access(mid,now(),now()+interval '2 years');
    raise exception 'Izin edit member diperlukan';
  exception when raise_exception then
    assert sqlerrm like 'Izin edit member diperlukan%';
  end;
end $$;
rollback;

begin;
insert into auth.users(id) values ('3b2cc6c4-6e90-4d83-98b7-000000000004');
insert into public.profiles(id, username, full_name)
values ('3b2cc6c4-6e90-4d83-98b7-000000000004','free_test_owner','Owner free test');
select set_config('request.jwt.claim.sub','3b2cc6c4-6e90-4d83-98b7-000000000004',true);
update public.profiles set role='owner' where id=auth.uid();
set local role authenticated;
do $$
declare
  mid uuid := '3b2cc6c4-6e90-4d83-98b7-000000000124';
  res jsonb;
begin
  perform public.create_free_member(mid,'Warga Griya 2','0813000001','',null,now(),now()+interval '1 year');
  perform public.update_free_member_access(mid,now(),now()+interval '2 years');
  assert (select end_date > now()+interval '700 days' from public.members where id=mid);
  res := public.record_member_visit_by_token(mid::text,'manual',false);
  assert res->>'status'='checked_in';
end $$;
rollback;
