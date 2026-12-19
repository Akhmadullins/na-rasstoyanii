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
  const hash = route === "landing" ? "" : `#/${route}`;
  if (location.hash !== hash) location.hash = hash;
  render();
}

function isLessonUnlocked(lessonId) {
  const list = state.enrollment?.unlocked_lessons ?? [];
  return list.includes(lessonId);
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
  await fetch(fnUrl("sync-platform-payment"), {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: cfg.anonKey },
    body: JSON.stringify({ orderId }),
  });

  if (state.session) await claimOrder(orderId);

  history.replaceState({}, "", location.pathname + location.hash);
  navigate(state.enrollment ? "course" : "auth", { pendingOrderId: orderId });
}

function renderTopbar() {
  topbarActions.innerHTML = "";
  if (state.enrollment) {
    topbarActions.append(
      btn("Курс", () => navigate("course"), state.route === "course"),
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

function renderLanding() {
  const psy = cfg.psychologist;
  const pr = cfg.pricing?.course ?? {};
  const live = cfg.pricing?.courseLive ?? {};
  const pilot = activeCoursePrice();
  const regular = pr.regularRub ?? cfg.coursePriceRegularRub ?? null;
  root.innerHTML = `
    <section class="hero section">
      <div>
        <h1>Ждать и жить</h1>
        <p class="lead">30 дней поддержки для девушек, которые ждут близкого из армии. Понять, что с вами происходит, отметить состояния в трекере и опереться на практики.</p>
        <button type="button" class="btn btn--accent" id="cta-pay">Записаться · ${formatPrice(pilot)}</button>
        <p class="muted" style="margin-top:0.75rem">${authEmailHint()}</p>
      </div>
      <div class="card card--accent">
        <p class="muted">В месяц</p>
        <ul>
          <li>первая неделя курса с первым занятием</li>
          <li>трекер состояний на 14 эмоций</li>
          <li>комментарий к дню и аналитика за неделю</li>
          <li>профиль с датами призыва и дембеля</li>
        </ul>
      </div>
    </section>
    <section class="section grid-2">
      <article class="card">
        <h2 style="margin-top:0;font-size:1.15rem">Психолог</h2>
        <div class="psy">
          <div class="psy__avatar" aria-hidden="true">${psy.name.slice(0, 1)}</div>
          <div>
            <p style="margin:0;font-weight:600">${psy.name}</p>
            <p class="muted" style="margin:0.25rem 0 0">${psy.title}</p>
            <p style="margin:0.75rem 0 0"><a href="${psy.telegram}" target="_blank" rel="noopener">Канал в Telegram</a></p>
          </div>
        </div>
      </article>
      <article class="card">
        <h2 style="margin-top:0;font-size:1.15rem">Программа</h2>
        <ol class="muted" style="margin:0;padding-left:1.2rem">
          <li>Понять — карта состояний</li>
          <li>Успокоить — дни без связи</li>
          <li>Сказать — созвон и окружение</li>
          <li>Принять и жить — план на три месяца</li>
        </ol>
      </article>
    </section>
    <section class="section" id="pricing">
      <h2 style="margin:0 0 1rem">Тарифы</h2>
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
  root.innerHTML = `
    <section class="section card" style="max-width:480px">
      <h1 style="margin:0 0 0.5rem;font-size:1.35rem">Вход по почте</h1>
      <p class="muted">${pendingOrderId
    ? "Оплата прошла. Укажите ту же почту — пришлём ссылку для входа. После перехода откроется курс."
    : authEmailHint()}</p>
      <label class="profile-form" style="display:grid;gap:0.35rem">Почта<input type="email" id="auth-email" autocomplete="email" placeholder="you@mail.ru"></label>
      <button type="button" class="btn btn--accent" id="auth-send" style="margin-top:0.75rem">Получить ссылку на почту</button>
    </section>
  `;
  const emailInput = root.querySelector("#auth-email");
  root.querySelector("#auth-send").addEventListener("click", async () => {
    const email = emailInput.value.trim().toLowerCase();
    if (!email.includes("@")) return showToast("Укажите почту");
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: cfg.authRedirect },
    });
    if (error) return showToast(error.message);
    await track("auth_email_sent");
    showToast("Ссылка отправлена на почту");
  });
}

function renderCourse() {
  if (!state.enrollment) return navigate("auth");
  const parts = [];
  for (const week of window.COURSE_WEEKS) {
    let lessonsHtml = "";
    for (const lesson of week.lessons) {
      const locked = lesson.locked || !isLessonUnlocked(lesson.id);
      lessonsHtml += `
        <article class="lesson${locked ? " is-locked" : ""}" data-lesson="${lesson.id}">
          <div class="lesson__tag">Неделя · ${week.title}</div>
          <h3 style="margin:0.15rem 0">${lesson.title}</h3>
          <p class="muted" style="margin:0">${lesson.summary ?? ""}</p>
          ${!locked && lesson.body ? `<div class="lesson__body">${lesson.body}</div>` : ""}
          ${locked ? `<p class="muted" style="margin:0.75rem 0 0">Занятие откроется позже.</p>` : ""}
        </article>`;
    }
    parts.push(`<div class="week-block"><h2>${week.title}</h2><p class="muted">${week.subtitle}</p>${lessonsHtml}</div>`);
  }
  root.innerHTML = `<section class="section"><h1 style="margin-top:0">Курс</h1>${parts.join("")}</section>`;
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

  root.innerHTML = `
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
        <article class="card" style="overflow:auto">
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
        </aside>
      </div>
    </section>
  `;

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
  root.innerHTML = `
    <section class="section card" style="max-width:520px">
      <h1 style="margin-top:0">Профиль</h1>
      <form class="profile-form" id="profile-form">
        <label>Как вас зовут<input name="display_name" value="${esc(p.display_name ?? "")}"></label>
        <label>Как называть его в материалах<input name="partner_label" placeholder="имя или «он»" value="${esc(p.partner_label ?? "")}"></label>
        <label>Дата призыва<input type="date" name="callup_date" value="${p.callup_date ?? ""}"></label>
        <label>Дата дембеля<input type="date" name="dembel_date" value="${p.dembel_date ?? ""}"></label>
        <button type="submit" class="btn btn--accent">Сохранить</button>
      </form>
      <p class="muted">Эти даты попадут в ваши материалы, когда мы подключим персональные PDF.</p>
    </section>
  `;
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
  const h = location.hash.replace(/^#\/?/, "");
  if (!h) return state.enrollment ? "course" : "landing";
  return h.split("/")[0] || "landing";
}

function render() {
  renderTopbar();
  if (state.route === "landing") renderLanding();
  else if (state.route === "auth") renderAuth(state.pendingOrderId);
  else if (state.route === "course") renderCourse();
  else if (state.route === "tracker") renderTracker();
  else if (state.route === "profile") renderProfile();
}

async function boot() {
  await refreshSession();
  await handlePaymentReturn();
  await refreshSession();

  if (state.user && !state.enrollment) {
    await claimOrder(null);
  }

  await loadEnrollment();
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
      await claimOrder(state.pendingOrderId || null);
      await loadEnrollment();
      await loadProfile();
      if (state.enrollment) navigate("course");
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