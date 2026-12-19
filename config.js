window.PLATFORM_CONFIG = {
  supabaseUrl: "https://squaqsuejxmjewbpkdnb.supabase.co",
  anonKey: "sb_publishable_UpRuhym4tiFMPnt98fNdyQ_WsAXkiC7",
  authRedirect: typeof location !== "undefined"
    ? location.origin + location.pathname.replace(/\/$/, "") + "/"
    : "https://akhmadullins.github.io/na-rasstoyanii/",
  /** Оплата в ЮKassa; цена пилота дублируется в PLATFORM_COURSE_PRICE_RUB на Supabase */
  coursePriceRub: 4990,
  coursePriceRegularRub: 6990,
  pricing: {
    course: {
      title: "Месяц «Ждать и жить»",
      pilotRub: 4990,
      regularRub: 6990,
      note: "Материалы, аудио, трекер, первая неделя курса. Вход после оплаты по ссылке из письма на почту.",
    },
    courseLive: {
      title: "Месяц + 4 встречи с психологом",
      priceRub: 9990,
      available: false,
      note: "Откроем после первого набора. Ориентир — около 10 000 ₽ за месяц с живыми созвонами.",
    },
  },
  psychologist: {
    name: "Арина",
    title: "Психолог, магистратура «Кризисная психология»",
    photo: "",
    telegram: "https://t.me/psychologistdmb",
  },
};