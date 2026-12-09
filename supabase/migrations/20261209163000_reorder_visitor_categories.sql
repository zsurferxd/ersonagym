-- Reorder default daily visitor categories: Dewasa, GYM, Anak-anak, Anak Sekolah

ALTER TABLE public.settings
  ALTER COLUMN pricing_config SET DEFAULT '{
    "categories": [
      {"id": "dewasa", "name": "Dewasa"},
      {"id": "gym", "name": "GYM"},
      {"id": "anak", "name": "Anak-anak"},
      {"id": "anak_sekolah", "name": "Anak Sekolah"}
    ],
    "schedules": [
      {
        "id": "reguler",
        "name": "Senin - Sabtu",
        "days": [1, 2, 3, 4, 5, 6],
        "prices": {"dewasa": 30000, "gym": 30000, "anak": 25000, "anak_sekolah": 20000}
      },
      {
        "id": "minggu",
        "name": "Minggu",
        "days": [0],
        "prices": {"dewasa": 40000, "gym": 40000, "anak": 30000, "anak_sekolah": 20000}
      }
    ],
    "overrides": []
  }'::jsonb;

UPDATE public.settings
SET
  pricing_config = '{
    "categories": [
      {"id": "dewasa", "name": "Dewasa"},
      {"id": "gym", "name": "GYM"},
      {"id": "anak", "name": "Anak-anak"},
      {"id": "anak_sekolah", "name": "Anak Sekolah"}
    ],
    "schedules": [
      {
        "id": "reguler",
        "name": "Senin - Sabtu",
        "days": [1, 2, 3, 4, 5, 6],
        "prices": {"dewasa": 30000, "gym": 30000, "anak": 25000, "anak_sekolah": 20000}
      },
      {
        "id": "minggu",
        "name": "Minggu",
        "days": [0],
        "prices": {"dewasa": 40000, "gym": 40000, "anak": 30000, "anak_sekolah": 20000}
      }
    ],
    "overrides": []
  }'::jsonb
WHERE id = 1;
