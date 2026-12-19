# На расстоянии

Платформа курса: лендинг, оплата ЮKassa, вход по magic link, курс, трекер, профиль.

**Прод:** https://akhmadullins.github.io/na-rasstoyanii/

## Что происходит после оплаты

1. Пользователь вводит почту в окне «Записаться» → редирект в ЮKassa → оплачивает **3 990 ₽** (секрет `PLATFORM_COURSE_PRICE_RUB` в Supabase).
2. ЮKassa возвращает на сайт: `…/na-rasstoyanii/?order=<uuid>&paid=1`.
3. Сайт вызывает `sync-platform-payment` (и параллельно вебхук `yookassa-webhook` помечает заказ `paid` в `platform_orders`).
4. Если пользователь **ещё не вошёл** — экран «Вход по почте» с подсказкой ввести **ту же почту**. На неё Supabase присылает magic link (без пароля).
5. После перехода по ссылке из письма вызывается `claim-platform-order`: заказ привязывается к `user_id`, создаётся `platform_enrollments` → открываются курс, трекер, профиль.
6. Если почта при входе не совпадает с почтой заказа — доступ не выдаётся (403).

Тестовый бесплатный доступ только для почт из `PLATFORM_GRANT_EMAILS` (Supabase) и `complimentaryEmails` в `config.js` (сейчас `seva_ah@icloud.com`).

## Локально

```bash
cd na-rasstoyanii
python3 -m http.server 8765
```

http://127.0.0.1:8765/ — origin в allowlist edge-функций.

## GitHub Pages

1. Push в `main` репозитория `Akhmadullins/na-rasstoyanii`.
2. `config.js` → `authRedirect` = URL сайта со слэшем при необходимости.
3. Supabase **Authentication → URL Configuration**: Site URL и Redirect URLs включают  
   `https://akhmadullins.github.io/na-rasstoyanii/` (и `/**` по желанию).

## Supabase (проект romance)

1. Миграция `20261219120000_platform_na_rasstoyanii.sql`.
2. Функции: `create-platform-checkout`, `sync-platform-payment`, `claim-platform-order`, `track-platform-event`, обновлён `yookassa-webhook`.
3. Секреты: ЮKassa как у календаря, `PLATFORM_COURSE_PRICE_RUB=3990`, `PLATFORM_GRANT_EMAILS=seva_ah@icloud.com` (тест).
4. Перед публичным запуском: проверить одну реальную оплату и вход с той же почты.

## Аналитика

События в `platform_events`: `landing_view`, `pay_click`, `checkout_created`, `pay_return`, `auth_success`, `enrollment_claimed`, `tracker_save`, …