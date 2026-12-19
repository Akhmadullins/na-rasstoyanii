# На расстоянии

Платформа курса: лендинг, оплата, вход по почте, курс, трекер состояний, профиль.

## Локально

```bash
cd na-rasstoyanii
python3 -m http.server 8765
```

Открыть http://127.0.0.1:8765/ (в `create-platform-checkout` этот origin уже в allowlist).

## GitHub Pages

1. Репозиторий `Akhmadullins/na-rasstoyanii` или папка в Pages-репо.
2. Сайт: https://akhmadullins.github.io/na-rasstoyanii/
3. В `config.js` поле `authRedirect` должно совпадать с этим URL (со слэшем в конце при необходимости — см. Supabase Auth → URL Configuration).

### Свой домен (не akhmadullins.github.io)

Купить домен (например `na-rasstoyanii.ru`), в настройках GitHub Pages указать custom domain, положить файл `CNAME` с именем домена, в Supabase Auth добавить этот URL в Redirect URLs. Быстрее на старте — оставить GitHub Pages.

## Supabase

1. Применить миграцию `romance/supabase/migrations/20261219120000_platform_na_rasstoyanii.sql` (SQL Editor или `supabase db push`).
2. Задеплоить функции:
   - `create-platform-checkout`
   - `sync-platform-payment`
   - `claim-platform-order`
   - `track-platform-event`
3. Обновить `yookassa-webhook` (уже в репозитории).
4. Опционально: секрет `PLATFORM_COURSE_PRICE_RUB` (по умолчанию 4990).

## Аналитика

События в таблице `platform_events`: воронка от `landing_view` до `tracker_save`.