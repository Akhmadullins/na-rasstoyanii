const cfg = window.PLATFORM_CONFIG;
const { createClient } = window.supabase;
const supabase = createClient(cfg.supabaseUrl, cfg.anonKey);

const root = document.getElementById("root");
const topbarActions = document.getElementById("topbar-actions");
const toastEl = document.getElementById("toast");
const brandHome = document.getElementById("brand-home");

const state = {
  user: null,
  session: null,
  enrollment: null,
  profile: null,
  route: "landing",
  selectedLesson: null,
  trackerWeekStart: startOfWeek(new Date()),
  trackerSelectedDate: formatDate(new Date()),
  weekEntries: {},
};

brandHome.addEventListener("click", (e) => {
  e.preventDefault();
  if (state.enrollment) navigate("course");
  else navigate("landing");
});

function visitorId() {
  const key = "nr_visitor";
  let id = localStorage.getItem(key);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(key, id);
  }
  return id;
}

const PENDING_ORDER_KEY = "nr_pending_order";
const PENDING_EMAIL_KEY = "nr_pending_email";

function pendingOrderId() {
  return state.pendingOrderId || localStorage.getItem(PENDING_ORDER_KEY) || null;
}

function clearPendingCheckout() {
  localStorage.removeItem(PENDING_ORDER_KEY);
  localStorage.removeItem(PENDING_EMAIL_KEY);
  state.pendingOrderId = null;
}

async function ensureEnrollmentAccess() {
  if (!state.user) return;
  await loadEnrollment();
  if (state.enrollment) {
    clearPendingCheckout();
    return;
  }
  const orderId = pendingOrderId();
  if (orderId) await claimOrder(orderId);
  if (!state.enrollment) await claimOrder(null);
  if (isComplimentaryEmail() && state.enrollment) await claimOrder(null);
  if (state.enrollment) clearPendingCheckout();
}

function fnUrl(name) {
  return `${cfg.supabaseUrl.replace(/\/$/, "")}/functions/v1/${name}`;
}

async function track(event, meta = {}) {
  try {
    await fetch(fnUrl("track-platform-event"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: cfg.anonKey,
        Authorization: state.session?.access_token ? `Bearer ${state.session.access_token}` : "",
      },
      body: JSON.stringify({ event, visitor_id: visitorId(), meta }),
    });
  } catch (_) { /* ignore */ }
}

function showToast(text) {
  toastEl.textContent = text;
  toastEl.classList.add("is-visible");
  setTimeout(() => toastEl.classList.remove("is-visible"), 2800);
}

function formatDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function startOfWeek(date) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

function weekDates(start) {
  return Array.from({ length: 7 }, (_, i) => formatDate(addDays(start, i)));
}

function navigate(route, extra = {}) {
  state.route = route;
  Object.assign(state, extra);
  let hash = "";
  if (route === "landing") hash = "";
  else if (route === "lesson" && extra.lessonId) hash = `#/lesson/${extra.lessonId}`;
  else hash = `#/${route}`;
  if (location.hash !== hash) location.hash = hash;
  render();
}

function openLesson(lessonId) {
  navigate("lesson", { lessonId });
}

function isLessonUnlocked(lessonId) {
  if (isComplimentaryEmail()) return true;
  const list = state.enrollment?.unlocked_lessons ?? [];
  return list.includes(lessonId);
}

function isItemLocked(item) {
  if (item.kind === "call") return false;
  if (isComplimentaryEmail()) return false;
  return !isLessonUnlocked(item.id);
}

async function refreshSession() {
  const { data } = await supabase.auth.getSession();
  state.session = data.session;
  state.user = data.session?.user ?? null;
}

async function loadEnrollment() {
  if (!state.user) {
    state.enrollment = null;
    return;
  }
  const res = await supabase.from("platform_enrollments").select("*").eq("user_id", state.user.id).maybeSingle();
  state.enrollment = res.data;
}

async function loadProfile() {
  if (!state.user) {
    state.profile = null;
    return;
  }
  const res = await supabase.from("platform_profiles").select("*").eq("user_id", state.user.id).maybeSingle();
  state.profile = res.data;
}

async function loadWeekEntries() {
  if (!state.user) return;
  const dates = weekDates(state.trackerWeekStart);
  const weekRes = await supabase.from("platform_tracker_entries")
    .select("*")
    .eq("user_id", state.user.id)
    .in("entry_date", dates);
  const map = { ...state.weekEntries };
  for (const row of weekRes.data ?? []) map[row.entry_date] = row;

  const since = formatDate(addDays(new Date(), -6));
  const recentRes = await supabase.from("platform_tracker_entries")
    .select("*")
    .eq("user_id", state.user.id)
    .gte("entry_date", since);
  for (const row of recentRes.data ?? []) map[row.entry_date] = row;
  state.weekEntries = map;
}

function isComplimentaryEmail() {
  const email = state.user?.email?.trim().toLowerCase();
  if (!email) return false;
  return (cfg.complimentaryEmails ?? []).some((e) => String(e).trim().toLowerCase() === email);
}

async function claimOrder(orderId) {
  if (!state.session?.access_token) return false;
  const res = await fetch(fnUrl("claim-platform-order"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: cfg.anonKey,
      Authorization: `Bearer ${state.session.access_token}`,
    },
    body: JSON.stringify({ orderId: orderId || undefined }),
  });
  if (!res.ok) return false;
  await track("enrollment_claimed", { orderId });
  await loadEnrollment();
  return Boolean(state.enrollment);
}

async function handlePaymentReturn() {
  const params = new URLSearchParams(location.search);
  const orderId = params.get("order");
  if (!params.get("paid") || !orderId) return;

  await track("pay_return", { orderId });
  localStorage.setItem(PENDING_ORDER_KEY, orderId);
  state.pendingOrderId = orderId;

  let paidEmail = "";
  try {
    const res = await fetch(fnUrl("sync-platform-payment"), {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: cfg.anonKey },
      body: JSON.stringify({ orderId }),
    });
    const data = await res.json().catch(() => ({}));
    if (data.status === "paid" && data.email) {
      paidEmail = String(data.email).trim().toLowerCase();
      localStorage.setItem(PENDING_EMAIL_KEY, paidEmail);
    }
  } catch (_) { /* sync/webhook may finish seconds later */ }

  await refreshSession();
  if (state.session) await ensureEnrollmentAccess();

  history.replaceState({}, "", location.pathname + location.hash);
  if (state.enrollment) navigate("course");
  else navigate("auth", { pendingOrderId: orderId, pendingPaidEmail: paidEmail });
}

function renderTopbar() {
  topbarActions.innerHTML = "";
  if (state.enrollment) {
    topbarActions.append(
      btn("Курс", () => navigate("course"), state.route === "course" || state.route === "lesson"),
      btn("Трекер", () => navigate("tracker"), state.route === "tracker"),
      btn("Профиль", () => navigate("profile"), state.route === "profile"),
      btn("Выйти", () => supabase.auth.signOut(), false, true),
    );
    return;
  }
  topbarActions.append(
    btn("Войти", () => navigate("auth"), state.route === "auth", true),
    btn(`Записаться · ${formatPrice(activeCoursePrice())}`, () => openPayModal(), false, false, true),
  );
}

function btn(label, onClick, active, ghost, accent) {
  const el = document.createElement("button");
  el.type = "button";
  el.textContent = label;
  el.className = "btn" + (ghost ? " btn--ghost" : "") + (accent ? " btn--accent" : "");
  if (active) el.style.fontWeight = "700";
  el.addEventListener("click", onClick);
  return el;
}

function formatPrice(n) {
  return new Intl.NumberFormat("ru-RU").format(n) + " ₽";
}

function activeCoursePrice() {
  return cfg.coursePriceRub ?? cfg.pricing?.course?.pilotRub ?? 4990;
}

function authEmailHint() {
  return "Регистрация по почте: на тот же адрес придёт ссылка для входа. Пароль не нужен — откройте письмо и нажмите ссылку.";
}

function appPageDecos(variant) {
  const list = cfg.deco?.[variant] ?? [];
  const slots = [
    "app-deco app-deco--a",
    "app-deco app-deco--b",
    "app-deco app-deco--c",
    "app-deco app-deco--d",
  ];
  return list.map((src, i) =>
    `<img class="${slots[i] ?? "app-deco"}" src="${src}" alt="" aria-hidden="true">`).join("");
}

function wrapAppPage(variant, innerHtml) {
  return `
    <div class="app-page app-page--${variant}">
      <div class="app-page__mesh" aria-hidden="true"></div>
      <div class="app-page__glow" aria-hidden="true"></div>
      ${appPageDecos(variant)}
      <div class="app-page__content">${innerHtml}</div>
    </div>`;
}

function renderLanding() {
  const psy = cfg.psychologist;
  const pr = cfg.pricing?.course ?? {};
  const live = cfg.pricing?.courseLive ?? {};
  const pilot = activeCoursePrice();
  const regular = pr.regularRub ?? cfg.coursePriceRegularRub ?? null;
  const psyPhoto = psy.photo?.trim();
  const avatarHtml = psyPhoto
    ? `<img class="psy__photo" src="${psyPhoto}" alt="${esc(psy.name)}" width="72" height="72">`
    : `<div class="psy__avatar" aria-hidden="true">${psy.name.slice(0, 1)}</div>`;
  root.innerHTML = `
    <section class="hero section hero--clean">
      <div class="hero__copy">
        <p class="hero__kicker">На расстоянии</p>
        <h1>Ждать и жить</h1>
        <p class="lead">30 дней для девушек, которые ждут близкого из армии: истории как в PDF, аудио-практики, трекер и групповые созвоны по пятницам.</p>
        <button type="button" class="btn btn--accent" id="cta-pay">Записаться · ${formatPrice(pilot)}</button>
        <p class="muted hero__hint">${authEmailHint()}</p>
      </div>
      <div class="hero__side">
        <div class="card card--accent hero__card">
          <p class="muted">В месяц</p>
          <ul class="hero__list">
            <li>4 недели — карта состояний, SOS, созвон, план</li>
            <li>4 аудио-практики в кабинете</li>
            <li>4 групповых встречи с психологом (пятницы)</li>
            <li>трекер на 14 эмоций и профиль с датами</li>
          </ul>
        </div>
      </div>
    </section>
    <div class="landing-icons" aria-hidden="true">
      <img src="assets/img/hearts.png" alt="">
      <img src="assets/img/zhenshchina.png" alt="">
      <img src="assets/img/walks-away.png" alt="">
    </div>
    <section class="section grid-2 landing-mid">
      <article class="card">
        <h2 class="card__title">Психолог</h2>
        <div class="psy">
          ${avatarHtml}
          <div>
            <p style="margin:0;font-weight:600">${psy.name}</p>
            <p class="muted" style="margin:0.25rem 0 0">${psy.title}</p>
            <p style="margin:0.75rem 0 0"><a href="${psy.telegram}" target="_blank" rel="noopener">Канал в Telegram</a></p>
          </div>
        </div>
      </article>
      <article class="card">
        <h2 class="card__title">Программа</h2>
        <ol class="muted card__list-ol">
          <li>Понять — карта + заземление</li>
          <li>Успокоить — SOS, дни без связи, дыхание и сон</li>
          <li>Сказать — созвон и фразы</li>
          <li>Принять и жить — план + письмо себе</li>
          <li>Каждую пятницу — созвон с психологом</li>
        </ol>
      </article>
    </section>
    <section class="section landing-pricing" id="pricing">
      <h2 class="section__title">Тарифы</h2>
      <div class="grid-2">
        <article class="card card--accent">
          <p class="muted" style="margin:0">Первый набор</p>
          <h3 style="margin:0.35rem 0">${pr.title ?? "Месяц курса"}</h3>
          <p class="price">${formatPrice(pilot)}${regular ? ` <span class="muted" style="font-size:1rem;font-weight:500;text-decoration:line-through">${formatPrice(regular)}</span>` : ""}</p>
          <p class="muted" style="margin:0">${pr.note ?? ""}</p>
          <button type="button" class="btn btn--accent" id="cta-pay-2" style="margin-top:1rem">Оплатить</button>
        </article>
        <article class="card">
          <p class="muted" style="margin:0">Следующий шаг</p>
          <h3 style="margin:0.35rem 0">${live.title ?? "С встречами"}</h3>
          <p class="price">${live.available ? formatPrice(live.priceRub) : "Скоро"}</p>
          <p class="muted" style="margin:0">${live.note ?? ""}</p>
        </article>
      </div>
    </section>
    <section class="section card reviews" id="reviews"></section>
  `;
  root.querySelector("#cta-pay").addEventListener("click", () => openPayModal());
  const cta2 = root.querySelector("#cta-pay-2");
  if (cta2) cta2.addEventListener("click", () => openPayModal());
  track("landing_view");
}

function renderAuth(pendingOrderId) {
  const savedEmail = state.pendingPaidEmail
    || localStorage.getItem(PENDING_EMAIL_KEY)
    || "";
  root.innerHTML = wrapAppPage("auth", `
    <section class="section auth-panel card card--accent">
      <img class="auth-panel__deco" src="assets/img/sobaka.png" alt="" aria-hidden="true">
      <h1 style="margin:0 0 0.5rem;font-size:1.35rem">Вход по почте</h1>
      <p class="muted">${pendingOrderId || localStorage.getItem(PENDING_ORDER_KEY)
    ? "Оплата прошла. Введите <strong>ту же почту</strong>, что при оплате — на неё придёт ссылка для входа. После перехода откроется курс."
    : authEmailHint()}</p>
      <label class="profile-form" style="display:grid;gap:0.35rem">Почта<input type="email" id="auth-email" autocomplete="email" placeholder="you@mail.ru" value="${esc(savedEmail)}"></label>
      <button type="button" class="btn btn--accent" id="auth-send" style="margin-top:0.75rem">Получить ссылку на почту</button>
      ${pendingOrderId ? "<p class=\"muted\" style=\"margin-top:0.75rem;font-size:0.82rem\">Если письма нет — проверьте «Спам». Ссылка действует ограниченное время.</p>" : ""}
    </section>
  `);
  const emailInput = root.querySelector("#auth-email");
  root.querySelector("#auth-send").addEventListener("click", async () => {
    const email = emailInput.value.trim().toLowerCase();
    if (!email.includes("@")) return showToast("Укажите почту");
    if (pendingOrderId || localStorage.getItem(PENDING_ORDER_KEY)) {
      const expected = (localStorage.getItem(PENDING_EMAIL_KEY) || "").toLowerCase();
      if (expected && email !== expected) {
        showToast("Используйте ту же почту, что при оплате");
        return;
      }
    }
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: cfg.authRedirect },
    });
    if (error) return showToast(error.message);
    await track("auth_email_sent");
    showToast("Ссылка отправлена на почту");
  });
}

function itemKindLabel(item) {
  if (item.kind === "audio") return "Аудио";
  if (item.kind === "call") return "Пятница";
  return "Чтение";
}

function renderItemExtras(item, week) {
  const calls = cfg.groupCalls ?? {};
  let extra = "";
  if (item.kind === "audio" && item.audioSrc) {
    extra = `
      <div class="lesson-audio">
        <audio controls preload="metadata" src="${item.audioSrc}"></audio>
        <p class="muted">Можно слушать с телефона.</p>
      </div>`;
  }
  if (item.kind === "call") {
    extra = `
      <div class="lesson-call card card--accent">
        <p><strong>Пятница ${item.callWeek ?? week.num}-й недели курса</strong></p>
        <p class="muted">${calls.note ?? "Групповой созвон с психологом — ссылку пришлём в чат участниц."}</p>
        <p class="muted">${calls.duration ? `Длительность: ${calls.duration}.` : ""}</p>
        <p>К созвону можно принести вопросы из трекера и из истории этой недели.</p>
      </div>`;
  }
  if (item.pdfTitle) {
    extra += `<p class="lesson-pdf-note muted">Текст PDF «${esc(item.pdfTitle)}» — читайте здесь; файл для сохранения можно скачать позже.</p>`;
  }
  return extra;
}

function renderCourseItemArticle(item, week) {
  const locked = isItemLocked(item);
  const kind = itemKindLabel(item);
  const callClass = item.kind === "call" ? " course-lesson--call" : "";
  const body = locked
    ? `<p class="muted">Материал откроется, когда дойдёте до этой недели по расписанию набора.</p>`
    : `${renderItemExtras(item, week)}<div class="lesson-prose">${item.body ?? ""}</div>`;
  return `
    <article class="course-lesson${callClass}${locked ? " is-locked" : ""}" id="lesson-${item.id}">
      <header class="course-lesson__head">
        <span class="course-card__kind">${kind}</span>
        <h3>${esc(item.title)}</h3>
        <p class="muted">${item.summary ?? ""}</p>
      </header>
      ${body}
    </article>`;
}

function renderWeekRhythm(week) {
  if (!week.dailyRhythm?.length) return "";
  const rows = week.dailyRhythm.map((row) => `
    <li><span class="rhythm__day">${esc(row.day)}</span><span>${esc(row.text)}</span></li>`).join("");
  return `
    <div class="week-rhythm card">
      <h3 class="week-rhythm__title">Ритм недели</h3>
      <p class="muted week-rhythm__hint">Не обязательная «школа» — подсказки, что можно делать между трекером и созвоном.</p>
      <ul class="week-rhythm__list">${rows}</ul>
    </div>`;
}

function renderCourse() {
  if (!state.enrollment) return navigate("auth");
  const calls = cfg.groupCalls ?? {};
  let weeksHtml = "";
  for (const week of window.COURSE_WEEKS) {
    const lessons = week.items.map((item) => renderCourseItemArticle(item, week)).join("");
    weeksHtml += `
      <article class="course-week" id="week-${week.id}">
        <div class="course-week__head">
          ${week.deco ? `<img class="course-week__deco" src="${week.deco}" alt="" aria-hidden="true">` : ""}
          <div>
            <p class="course-week__num">Неделя ${week.num}</p>
            <h2>${week.title}</h2>
            <p class="muted">${week.subtitle}</p>
          </div>
        </div>
        ${renderWeekRhythm(week)}
        <div class="course-week__lessons">${lessons}</div>
      </article>`;
  }
  const jump = window.COURSE_WEEKS.map((w) =>
    `<a class="course-jump" href="#week-${w.id}">Нед. ${w.num}</a>`).join("");
  root.innerHTML = wrapAppPage("course", `
    <section class="section course-hub">
      <img class="course-hub__float course-hub__float--l" src="assets/img/woman-third.png" alt="" aria-hidden="true">
      <img class="course-hub__float course-hub__float--r" src="assets/img/sobaka.png" alt="" aria-hidden="true">
      <div class="course-hub__hero">
        <img class="course-hub__deco" src="assets/img/muzhchina.png" alt="" aria-hidden="true">
        <div>
          <h1 style="margin:0">Курс · 4 недели</h1>
          <p class="muted">Все материалы ниже на одной странице: читайте сверху вниз или переходите по неделям.</p>
          <p class="muted course-hub__calls">${calls.note ?? ""}</p>
          <nav class="course-jump-nav" aria-label="Недели">${jump}</nav>
        </div>
      </div>
      ${weeksHtml}
    </section>`);
}

function renderLesson() {
  if (!state.enrollment) return navigate("auth");
  const id = state.lessonId;
  const found = window.findCourseItem(id);
  if (!found) {
    showToast("Урок не найден");
    return navigate("course");
  }
  const { week, item } = found;
  if (isItemLocked(item)) {
    showToast("Материал ещё закрыт");
    return navigate("course");
  }
  const kind = itemKindLabel(item);
  root.innerHTML = `
    <article class="section lesson-page">
      <button type="button" class="btn btn--ghost lesson-back" id="lesson-back">← К курсу</button>
      <header class="lesson-page__head">
        ${week.deco ? `<img class="lesson-page__deco" src="${week.deco}" alt="" aria-hidden="true">` : ""}
        <div>
          <p class="lesson-page__meta">Неделя ${week.num} · ${week.title} · ${kind}</p>
          <h1>${esc(item.title)}</h1>
          <p class="muted">${item.summary ?? ""}</p>
        </div>
      </header>
      ${renderItemExtras(item, week)}
      <div class="lesson-prose">${item.body ?? ""}</div>
    </article>`;
  root.querySelector("#lesson-back").addEventListener("click", () => navigate("course"));
  window.scrollTo(0, 0);
}

function emotionStats(days = 7) {
  const counts = Object.fromEntries(window.TRACKER_EMOTIONS.map((e) => [e.id, 0]));
  const today = new Date();
  for (let i = 0; i < days; i++) {
    const iso = formatDate(addDays(today, -i));
    const entry = state.weekEntries[iso];
    if (!entry) continue;
    for (const id of entry.emotions ?? []) {
      if (counts[id] !== undefined) counts[id] += 1;
    }
  }
  const max = Math.max(1, ...Object.values(counts));
  return { counts, max };
}

function renderTracker() {
  if (!state.enrollment) return navigate("auth");
  const dates = weekDates(state.trackerWeekStart);
  const selected = state.trackerSelectedDate;
  const selectedEntry = state.weekEntries[selected] ?? { emotions: [], comment: "" };
  const stats = emotionStats(7);

  let gridHead = `<tr><th></th>${dates.map((d, i) => {
    const active = d === selected ? " is-active" : "";
    return `<th><button type="button" class="tracker-day-pick${active}" data-date="${d}">${window.WEEKDAY_LABELS[i]}<br><span class="muted" style="font-weight:400">${d.slice(8)}</span></button></th>`;
  }).join("")}</tr>`;

  let gridBody = "";
  for (const emo of window.TRACKER_EMOTIONS) {
    gridBody += `<tr><td><span class="emo-num">${emo.num}</span>${emo.label}</td>`;
    for (const d of dates) {
      const on = (state.weekEntries[d]?.emotions ?? []).includes(emo.id);
      gridBody += `<td><button type="button" class="tracker-cell${on ? " is-on" : ""}" data-date="${d}" data-emo="${emo.id}" aria-label="${emo.label}"></button></td>`;
    }
    gridBody += "</tr>";
  }

  let bars = "";
  const sorted = [...window.TRACKER_EMOTIONS].sort((a, b) => stats.counts[b.id] - stats.counts[a.id]);
  for (const emo of sorted.slice(0, 6)) {
    const v = stats.counts[emo.id];
    const w = Math.round((v / stats.max) * 100);
    bars += `<div class="bar-row"><span>${emo.label}</span><div class="bar-track"><div class="bar-fill" style="width:${w}%"></div></div><span>${v}</span></div>`;
  }

  root.innerHTML = wrapAppPage("tracker", `
    <section class="section">
      <div class="tracker-head">
        <h1 style="margin:0">Дневник состояний</h1>
        <div>
          <button type="button" class="btn btn--ghost" id="week-prev">← Неделя</button>
          <button type="button" class="btn btn--ghost" id="week-next">Неделя →</button>
        </div>
      </div>
      <p class="muted">Отметьте круги за день. Неделя с ${dates[0]} по ${dates[6]}.</p>
      <div class="tracker-layout">
        <article class="card tracker-card" style="overflow:auto">
          <table class="tracker-grid"><thead>${gridHead}</thead><tbody>${gridBody}</tbody></table>
          <label class="muted">Комментарий к ${selected}
            <textarea class="comment-box" id="tracker-comment" placeholder="Что было сегодня, если хотите записать">${selectedEntry.comment ?? ""}</textarea>
          </label>
          <button type="button" class="btn btn--accent" id="tracker-save" style="margin-top:0.75rem">Сохранить день</button>
        </article>
        <aside class="card analytics">
          <h3>За 7 дней</h3>
          <p class="muted" style="margin-top:0">Чаще всего отмечали:</p>
          ${bars || "<p class=\"muted\">Пока нет отметок.</p>"}
          <div class="tracker-aside-deco" aria-hidden="true">
            <img src="assets/img/trail.png" alt="">
          </div>
        </aside>
      </div>
    </section>
  `);

  root.querySelector("#week-prev").addEventListener("click", () => {
    state.trackerWeekStart = addDays(state.trackerWeekStart, -7);
    refreshTracker();
  });
  root.querySelector("#week-next").addEventListener("click", () => {
    state.trackerWeekStart = addDays(state.trackerWeekStart, 7);
    refreshTracker();
  });

  root.querySelectorAll(".tracker-day-pick").forEach((el) => {
    el.addEventListener("click", () => {
      state.trackerSelectedDate = el.dataset.date;
      renderTracker();
    });
  });

  root.querySelectorAll(".tracker-cell").forEach((el) => {
    el.addEventListener("click", async () => {
      const date = el.dataset.date;
      const emo = el.dataset.emo;
      const entry = state.weekEntries[date] ?? { emotions: [], comment: "" };
      const set = new Set(entry.emotions ?? []);
      if (set.has(emo)) set.delete(emo);
      else set.add(emo);
      const emotions = [...set];
      state.weekEntries[date] = { ...entry, emotions, entry_date: date };
      await saveTrackerDay(date, emotions, entry.comment ?? "");
      renderTracker();
    });
  });

  root.querySelector("#tracker-save").addEventListener("click", async () => {
    const comment = root.querySelector("#tracker-comment").value.trim();
    const entry = state.weekEntries[selected] ?? { emotions: [] };
    await saveTrackerDay(selected, entry.emotions ?? [], comment);
    showToast("Сохранено");
  });
}

async function saveTrackerDay(entryDate, emotions, comment) {
  if (!state.user) return;
  const payload = {
    user_id: state.user.id,
    entry_date: entryDate,
    emotions,
    comment: comment || null,
    updated_at: new Date().toISOString(),
  };
  await supabase.from("platform_tracker_entries").upsert(payload, { onConflict: "user_id,entry_date" });
  await track("tracker_save", { entryDate });
  state.weekEntries[entryDate] = payload;
}

async function refreshTracker() {
  await loadWeekEntries();
  renderTracker();
}

function renderProfile() {
  if (!state.enrollment) return navigate("auth");
  const p = state.profile ?? {};
  const psy = cfg.psychologist;
  const psyFrom = psy.nameGenitive ?? psy.name;
  root.innerHTML = wrapAppPage("profile", `
    <section class="section profile-layout">
      <article class="card profile-card">
        <header class="profile-card__head">
          <div>
            <h1 style="margin:0">Профиль</h1>
            <p class="muted" style="margin:0.35rem 0 0">Для курса и будущих персональных материалов</p>
          </div>
        </header>
        <form class="profile-form" id="profile-form">
          <label>Как вас зовут<input name="display_name" value="${esc(p.display_name ?? "")}"></label>
          <label>Как называть его в материалах<input name="partner_label" placeholder="имя или «он»" value="${esc(p.partner_label ?? "")}"></label>
          <label>Дата призыва<input type="date" name="callup_date" value="${p.callup_date ?? ""}"></label>
          <label>Дата дембеля<input type="date" name="dembel_date" value="${p.dembel_date ?? ""}"></label>
          <button type="submit" class="btn btn--accent">Сохранить</button>
        </form>
        <p class="muted">Даты подставятся в ваши PDF, когда включим выгрузку.</p>
      </article>
      <aside class="profile-aside">
        <div class="card card--accent profile-aside__tip">
          <p class="muted" style="margin:0 0 0.35rem">Совет от ${esc(psyFrom)}</p>
          <p style="margin:0;font-size:0.95rem;line-height:1.45">Имя и «как называть его» помогают материалам звучать про вас, а не абстрактно. Даты — не для счётчика, а чтобы план на месяц был с опорой на реальность.</p>
        </div>
        <div class="profile-aside__visual card">
          <img src="assets/img/muzhchina.png" alt="" aria-hidden="true">
          <img src="assets/img/hearts.png" alt="" aria-hidden="true" class="profile-aside__hearts">
          <p class="muted" style="margin:0;font-size:0.85rem">Ожидание — это марафон. Профиль помогает курсу и трекеру быть ближе к вашей ситуации.</p>
        </div>
        <ul class="profile-aside__list muted">
          <li>Трекер — каждый вечер</li>
          <li>Курс — сверху вниз по неделям</li>
          <li>Пятница — созвон с психологом</li>
        </ul>
      </aside>
    </section>
  `);
  root.querySelector("#profile-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const row = {
      user_id: state.user.id,
      display_name: String(fd.get("display_name") || "").trim() || null,
      partner_label: String(fd.get("partner_label") || "").trim() || null,
      callup_date: fd.get("callup_date") || null,
      dembel_date: fd.get("dembel_date") || null,
      updated_at: new Date().toISOString(),
    };
    await supabase.from("platform_profiles").upsert(row);
    state.profile = row;
    await track("profile_save");
    showToast("Профиль сохранён");
  });
}

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
}

function openPayModal() {
  track("pay_click");
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <div class="modal" role="dialog" aria-labelledby="pay-title">
      <h2 id="pay-title">Запись на курс</h2>
      <p class="muted">Почта для чека и для входа: после оплаты на неё же придёт ссылка для регистрации в курсе.</p>
      <input type="email" id="pay-email" placeholder="you@mail.ru" autocomplete="email">
      <button type="button" class="btn btn--accent" id="pay-go" style="width:100%">Перейти к оплате · ${formatPrice(activeCoursePrice())}</button>
      <button type="button" class="btn btn--ghost" id="pay-cancel" style="width:100%;margin-top:0.5rem">Отмена</button>
    </div>
  `;
  document.body.appendChild(backdrop);
  const close = () => backdrop.remove();
  backdrop.querySelector("#pay-cancel").addEventListener("click", close);
  backdrop.addEventListener("click", (e) => { if (e.target === backdrop) close(); });
  backdrop.querySelector("#pay-go").addEventListener("click", async () => {
    const email = backdrop.querySelector("#pay-email").value.trim().toLowerCase();
    if (!email.includes("@")) return showToast("Укажите почту");
    const res = await fetch(fnUrl("create-platform-checkout"), {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: cfg.anonKey },
      body: JSON.stringify({ email, visitor_id: visitorId() }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.confirmationUrl) {
      showToast(data.message || "Оплата не открылась");
      return;
    }
    await track("checkout_created", { orderId: data.orderId });
    location.href = data.confirmationUrl;
  });
}

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, "");
  const parts = raw.split("/").filter(Boolean);
  if (!parts.length) return state.enrollment ? "course" : "landing";
  if (parts[0] === "lesson" && parts[1]) {
    state.lessonId = parts[1];
    return "lesson";
  }
  state.lessonId = null;
  return parts[0] || "landing";
}

function render() {
  renderTopbar();
  if (state.route === "landing") renderLanding();
  else if (state.route === "auth") renderAuth(state.pendingOrderId);
  else if (state.route === "course") renderCourse();
  else if (state.route === "lesson") renderLesson();
  else if (state.route === "tracker") renderTracker();
  else if (state.route === "profile") renderProfile();
}

async function boot() {
  await refreshSession();
  await handlePaymentReturn();
  await refreshSession();

  if (state.user) await ensureEnrollmentAccess();
  await loadProfile();

  state.route = parseHash();
  if (state.enrollment && (state.route === "landing" || state.route === "auth")) {
    state.route = "course";
  }

  if (state.route === "tracker") await loadWeekEntries();

  supabase.auth.onAuthStateChange(async (event, session) => {
    state.session = session;
    state.user = session?.user ?? null;
    if (event === "SIGNED_IN") {
      await track("auth_success");
      await ensureEnrollmentAccess();
      await loadProfile();
      if (state.enrollment) navigate("course");
    }
    if (event === "SIGNED_OUT") {
      state.enrollment = null;
      state.profile = null;
    }
    renderTopbar();
  });

  render();
}

window.addEventListener("hashchange", () => {
  state.route = parseHash();
  if (state.route === "tracker") loadWeekEntries().then(render);
  else render();
});

boot().catch((err) => {
  console.error(err);
  root.innerHTML = "<p>Не удалось загрузить платформу. Обновите страницу.</p>";
});