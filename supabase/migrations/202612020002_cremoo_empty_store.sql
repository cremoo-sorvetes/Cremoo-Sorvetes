update public.cremoo_shop
set data = '{
  "products": [],
  "addons": [],
  "orders": [],
  "shift": null,
  "shifts": [],
  "cashMonths": {},
  "movements": [],
  "cashOperations": [],
  "suppliers": [],
  "settings": {"name": "CREMOO", "unit": "", "operator": "", "fee": 0}
}'::jsonb,
revision = revision + 1
where id = 1 and data = '{}'::jsonb;
