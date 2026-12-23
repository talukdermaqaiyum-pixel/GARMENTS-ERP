-- Realistic Seed Data matching TRD v1.1 (Lines A-D, 8h+2h OT shifts, ST-1045 OB = 18.00 min)

insert into public.units_floors (id, name) values
  ('11111111-1111-1111-1111-111111111101', 'Floor 1 (Woven)'),
  ('11111111-1111-1111-1111-111111111102', 'Floor 2 (Woven & Knit)')
on conflict (name) do nothing;

insert into public.sewing_lines (id, code, floor_id, machines, std_operators, std_helpers, active) values
  ('22222222-2222-2222-2222-222222222201', 'A', '11111111-1111-1111-1111-111111111101', 38, 30, 5, true),
  ('22222222-2222-2222-2222-222222222202', 'B', '11111111-1111-1111-1111-111111111101', 42, 34, 6, true),
  ('22222222-2222-2222-2222-222222222203', 'C', '11111111-1111-1111-1111-111111111102', 44, 36, 6, true),
  ('22222222-2222-2222-2222-222222222204', 'D', '11111111-1111-1111-1111-111111111102', 40, 32, 6, true)
on conflict (code) do nothing;

insert into public.shifts (id, name, start_time, end_time, break_min, net_hours, crosses_midnight, active) values
  ('33333333-3333-3333-3333-333333333301', 'Day Shift (Base 8h)', '08:00', '17:00', 60, 8.00, false, true),
  ('33333333-3333-3333-3333-333333333302', 'Day + 2h OT (10h)', '08:00', '19:00', 60, 10.00, false, true),
  ('33333333-3333-3333-3333-333333333303', 'Evening Shift', '19:00', '22:30', 30, 3.00, false, true),
  ('33333333-3333-3333-3333-333333333304', 'Night Shift (Config)', '22:30', '03:00', 30, 4.00, true, false)
on conflict (name) do nothing;

insert into public.defect_types (name) values
  ('Broken Stitch'), ('Skip Stitch'), ('Open Seam'), ('Puckering'),
  ('Oil Stain'), ('Uneven Hem'), ('Needle Cut'), ('Shade Variation')
on conflict (name) do nothing;

insert into public.npt_reasons (name) values
  ('Machine Breakdown'), ('Thread Breakage'), ('Bundle Waiting'),
  ('Power Interruption'), ('Quality Rework'), ('Style Changeover')
on conflict (name) do nothing;

insert into public.holidays (date, name) values
  (current_date + 9, 'Victory Day'),
  (current_date + 22, 'Maintenance Shutdown')
on conflict (date) do nothing;

insert into public.orders_styles (id, buyer, style_id, po_no, item_category, commodity, qty, ex_factory, gsm, dia, loss_pct, body_area_m2, status) values
  ('44444444-4444-4444-4444-444444444401', 'Northstar Apparel', 'ST-1045', 'PO-7788', 'Woven Shirt', 'WOVEN', 10000, current_date + 14, 0, 0, 0, 0.85, 'Running'),
  ('44444444-4444-4444-4444-444444444402', 'Zara Ltd', 'ST-1046', 'PO-7789', 'Chino Trousers', 'WOVEN', 12500, current_date + 18, 0, 0, 0, 0.85, 'Planned'),
  ('44444444-4444-4444-4444-444444444403', 'H&M Studio', 'ST-1047', 'PO-7790', 'Oxford Shirt', 'WOVEN', 14000, current_date + 12, 0, 0, 0, 0.85, 'In Planning'),
  ('44444444-4444-4444-4444-444444444404', 'Next Wear', 'ST-1048', 'PO-7791', 'Pique Polo', 'KNIT', 8500, current_date + 25, 220, 36, 6, 0.88, 'Planned'),
  ('44444444-4444-4444-4444-444444444405', 'Uniqlo Basic', 'ST-1049', 'PO-7792', 'Poplin Shirt', 'WOVEN', 9000, current_date + 30, 0, 0, 0, 0.85, 'Open')
on conflict (po_no, style_id) do nothing;

insert into public.ie_style_standards (id, order_style_id, version, smv, target_eff, learning_curve, cot_min, status, approved_at) values
  ('55555555-5555-5555-5555-555555555501', '44444444-4444-4444-4444-444444444401', 1, 18.0000, 70.00, array[40,60,80,100], 120, 'APPROVED', now()),
  ('55555555-5555-5555-5555-555555555502', '44444444-4444-4444-4444-444444444402', 1, 22.0000, 70.00, array[40,60,80,100], 150, 'APPROVED', now()),
  ('55555555-5555-5555-5555-555555555503', '44444444-4444-4444-4444-444444444403', 1, 16.5000, 72.00, array[45,65,85,100], 120, 'APPROVED', now()),
  ('55555555-5555-5555-5555-555555555504', '44444444-4444-4444-4444-444444444404', 1, 12.0000, 75.00, array[50,70,85,100], 90, 'APPROVED', now()),
  ('55555555-5555-5555-5555-555555555505', '44444444-4444-4444-4444-444444444405', 1, 17.5000, 70.00, array[40,60,80,100], 120, 'DRAFT', null)
on conflict (order_style_id, version) do nothing;

-- Operation Bulletin for ST-1045 (exact sum = 18.00 min across 35 direct manpower)
insert into public.ob_operations (standard_id, seq, name, machine, smv, workers) values
  ('55555555-5555-5555-5555-555555555501', 1, 'Collar Join & Topstitch', 'SNLS', 2.15, 4),
  ('55555555-5555-5555-5555-555555555501', 2, 'Cuff Making & Hem', 'SNLS', 1.85, 4),
  ('55555555-5555-5555-5555-555555555501', 3, 'Front Placket Attach', 'DNLS', 1.95, 3),
  ('55555555-5555-5555-5555-555555555501', 4, 'Pocket Set & Bartack', 'SNLS', 1.60, 3),
  ('55555555-5555-5555-5555-555555555501', 5, 'Shoulder Join & Topstitch', '4T OL', 1.45, 3),
  ('55555555-5555-5555-5555-555555555501', 6, 'Sleeve Attach', '5T OL', 2.20, 4),
  ('55555555-5555-5555-5555-555555555501', 7, 'Side Seam Close', 'FOFA', 2.10, 4),
  ('55555555-5555-5555-5555-555555555501', 8, 'Bottom Hem', 'SNLS', 1.35, 3),
  ('55555555-5555-5555-5555-555555555501', 9, 'Buttonhole & Attach', 'BH/BA', 1.85, 3),
  ('55555555-5555-5555-5555-555555555501', 10, 'Thread Trim & Check (Helper)', 'Manual', 1.50, 4);
