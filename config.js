window.PLATFORM_CONFIG = {
  supabaseUrl: "https://squaqsuejxmjewbpkdnb.supabase.co",
  anonKey: "sb_publishable_UpRuhym4tiFMPnt98fNdyQ_WsAXkiC7",
  authRedirect: typeof location !== "undefined"
    ? location.origin + location.pathname.replace(/\/$/, "") + "/"
    : "https://akhmadullins.github.io/na-rasstoyanii/",
  /** Оплата в ЮKassa; цена пилота дублируется в PLATFORM_COURSE_PRICE_RUB на Supabase */
  coursePriceRub: 3990,
  coursePriceRegularRub: 8990,
  pricing: {
    course: {
      title: "Месяц «Ждать и жить»",
      pilotRub: 3990,
      regularRub: 8990,
      note: "4 недели: истории как в PDF, аудио, трекер, групповые созвоны по пятницам. Вход по ссылке из письма на почту.",
    },
    courseLive: {
      title: "Месяц + 4 встречи с психологом",
      priceRub: 9990,
      available: false,
      note: "Откроем после первого набора. Ориентир — около 10 000 ₽ за месяц с живыми созвонами.",
    },
  },
  /** Временно: курс по «Войти» и #/course без почты (для ссылки психологу) */
  previewOpenCourse: true,
  /** Доступ без оплаты (сервер: PLATFORM_GRANT_EMAILS в Supabase) */
  complimentaryEmails: ["seva_ah@icloud.com"],
  /** Групповые встречи — каждую пятницу недели курса */
  groupCalls: {
    note: "Каждую пятницу вашей недели курса — групповой Zoom с психологом. Ссылку и время пришлём в чат участниц.",
    duration: "около 60 минут",
  },
  deco: {
    landing: ["assets/img/zhenshchina.png", "assets/img/hearts.png", "assets/img/sobaka.png"],
    mid: ["assets/img/walks-away.png", "assets/img/trail.png"],
    pricing: ["assets/img/muzhchina.png", "assets/img/woman-third.png"],
    profile: ["assets/img/hearts.png", "assets/img/zhenshchina.png", "assets/img/walks-away.png", "assets/img/trail.png"],
    tracker: ["assets/img/sobaka.png", "assets/img/woman-third.png", "assets/img/hearts.png"],
    course: ["assets/img/walks-away.png", "assets/img/trail.png", "assets/img/hearts.png"],
    auth: ["assets/img/zhenshchina.png", "assets/img/hearts.png"],
  },
  psychologist: {
    name: "Арина",
    nameGenitive: "Арины",
    title: "Психолог, магистратура «Кризисная психология»",
    photo: "assets/img/arina.jpg",
    telegram: "https://t.me/psychologistdmb",
  },
};