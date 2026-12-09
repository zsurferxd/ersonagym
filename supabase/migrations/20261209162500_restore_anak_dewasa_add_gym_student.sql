-- Keep Anak-anak & Dewasa and add Anak Sekolah (20k) + Gym (30k Mon-Sat, 40k Sun)

ALTER TABLE public.settings
  ALTER COLUMN pricing_config SET DEFAULT '{
    "categories": [
      {"id": "anak", "name": "Anak-anak"},
      {"id": "dewasa", "name": "Dewasa"},
      {"id": "anak_sekolah", "name": "Anak Sekolah"},
      {"id": "gym", "name": "Gym"}
    ],
    "schedules": [
      {
        "id": "reguler",
        "name": "Senin - Sabtu",
        "days": [1, 2, 3, 4, 5, 6],
        "prices": {"anak": 25000, "dewasa": 30000, "anak_sekolah": 20000, "gym": 30000}
      },
      {
        "id": "minggu",
        "name": "Minggu",
        "days": [0],
        "prices": {"anak": 30000, "dewasa": 40000, "anak_sekolah": 20000, "gym": 40000}
      }
    ],
    "overrides": []
  }'::jsonb;

UPDATE public.settings
SET
  walkin_price = 30000,
  pricing_config = '{
    "categories": [
      {"id": "anak", "name": "Anak-anak"},
      {"id": "dewasa", "name": "Dewasa"},
      {"id": "anak_sekolah", "name": "Anak Sekolah"},
      {"id": "gym", "name": "Gym"}
    ],
    "schedules": [
      {
        "id": "reguler",
        "name": "Senin - Sabtu",
        "days": [1, 2, 3, 4, 5, 6],
        "prices": {"anak": 25000, "dewasa": 30000, "anak_sekolah": 20000, "gym": 30000}
      },
      {
        "id": "minggu",
        "name": "Minggu",
        "days": [0],
        "prices": {"anak": 30000, "dewasa": 40000, "anak_sekolah": 20000, "gym": 40000}
      }
    ],
    "overrides": []
  }'::jsonb
WHERE id = 1;
