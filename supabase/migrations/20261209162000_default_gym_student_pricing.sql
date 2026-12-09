-- Set default daily visitor categories: Gym (30k Mon-Sat, 40k Sun) & Anak Sekolah (20k)

ALTER TABLE public.settings
  ALTER COLUMN pricing_config SET DEFAULT '{
    "categories": [
      {"id": "gym", "name": "Gym"},
      {"id": "anak_sekolah", "name": "Anak Sekolah"}
    ],
    "schedules": [
      {
        "id": "reguler",
        "name": "Senin - Sabtu",
        "days": [1, 2, 3, 4, 5, 6],
        "prices": {"gym": 30000, "anak_sekolah": 20000}
      },
      {
        "id": "minggu",
        "name": "Minggu",
        "days": [0],
        "prices": {"gym": 40000, "anak_sekolah": 20000}
      }
    ],
    "overrides": []
  }'::jsonb;

UPDATE public.settings
SET
  walkin_price = 30000,
  pricing_config = '{
    "categories": [
      {"id": "gym", "name": "Gym"},
      {"id": "anak_sekolah", "name": "Anak Sekolah"}
    ],
    "schedules": [
      {
        "id": "reguler",
        "name": "Senin - Sabtu",
        "days": [1, 2, 3, 4, 5, 6],
        "prices": {"gym": 30000, "anak_sekolah": 20000}
      },
      {
        "id": "minggu",
        "name": "Minggu",
        "days": [0],
        "prices": {"gym": 40000, "anak_sekolah": 20000}
      }
    ],
    "overrides": []
  }'::jsonb
WHERE id = 1;
