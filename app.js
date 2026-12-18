(function () {
  "use strict";

  // ---------- الثوابت ----------
  const MONTHS = [
    "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
    "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
  ];
  const WEEKDAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
  const EXPENSE_CATEGORIES = ["معدات وأجهزة", "صيانة", "إيجار معدات", "نقل ومواصلات", "مساعدين وفنيين", "اشتراكات موسيقى", "تسويق", "أخرى"];
  const PAGE_TITLES = { bookings: "الحجوزات", expenses: "المصاريف", finance: "المالية", settings: "الإعدادات" };
  const STATUS_LABELS = { confirmed: "مؤكد", pending: "غير مؤكد" };

  const DEFAULT_POLICY = [
    "سياسة الإلغاء والاسترجاع:",
    "- الإلغاء قبل 14 يومًا من تاريخ الحجز يسترد المبلغ بالكامل.",
    "- الإلغاء خلال 7-13 يومًا يسترد 50% من العربون.",
    "- الإلغاء أقل من 7 أيام لا يسترد العربون.",
    "- يتم تحويل المبلغ المسترد إلى الحساب البنكي خلال 14 يوم عمل.",
  ].join("\n");

  const DEFAULT_SETTINGS = {
    name: "DJ Remax - دي جي ريمكس",
    phone: "0566452281",
    location: "الشرقية - الأحساء",
    eventTypes: ["زواج", "سبحة", "شبكة", "اصباحية", "عيد ميلاد", "حفل تخرج"],
    serviceTypes: ["تشغيل دي جي", "بدون مشغل", "إيجار مكسر", "إيجار سماعات"],
    extras: ["بدون إضافات", "زيادة سماعة", "زيادة سماعتين"],
    paymentMethods: ["تحويل بنكي", "كاش", "مدى", "STC Pay"],
    periods: ["عصر", "ليل"],
    offeredServices: [],
    policy: DEFAULT_POLICY,
  };

  // قوائم الاختيارات اللي تتعدل من الإعدادات
  const OPTION_LISTS = [
    { key: "eventTypes", label: "أنواع المناسبات" },
    { key: "serviceTypes", label: "نوع الخدمة" },
    { key: "extras", label: "الإضافات" },
    { key: "paymentMethods", label: "طرق الدفع" },
    { key: "periods", label: "فترات المناسبة" },
  ];
  // قوائم ما تظهر في نموذج الحجز (لها مكان مستقل في الإعدادات)
  const EXTRA_LISTS = [{ key: "offeredServices", label: "الخدمات المتوفرة" }];
  const ALL_LISTS = [...OPTION_LISTS, ...EXTRA_LISTS];
  const OLD_EVENT_TYPES = "زواج, ملكة, حفل تخرج, عيد ميلاد, حفلة خاصة, فعالية شركة";

  function normalizeSettings(raw) {
    const s = { ...DEFAULT_SETTINGS, ...(raw || {}) };
    ALL_LISTS.forEach(({ key }) => {
      let v = s[key];
      if (typeof v === "string") v = v === OLD_EVENT_TYPES ? null : v.split(/[,،]/);
      s[key] = Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : [...DEFAULT_SETTINGS[key]];
    });
    return s;
  }

  // تحويل الأرقام العربية/الفارسية إلى إنجليزية
  function toEnDigits(v) {
    return String(v ?? "")
      .replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x0660)
      .replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 0x06f0)
      .replace(/٫/g, ".");
  }

  // ---------- التخزين ----------
  const KEYS = { bookings: "djremax_bookings", expenses: "djremax_expenses", settings: "djremax_settings" };

  function load(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }
  function save(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      toast("تعذّر حفظ البيانات في المتصفح");
    }
  }

  const state = {
    bookings: load(KEYS.bookings, []),
    expenses: load(KEYS.expenses, []),
    settings: normalizeSettings(load(KEYS.settings, {})),
    page: "bookings",
    year: new Date().getFullYear(),
    month: new Date().getMonth(),
    activeBookingId: null,
  };

  const cloud = window.Cloud && window.Cloud.enabled ? window.Cloud : null;
  const DIRTY_KEY = "djremax_dirty";

  const persistBookings = () => save(KEYS.bookings, state.bookings);
  const persistExpenses = () => save(KEYS.expenses, state.expenses);
  const persistSettings = () => save(KEYS.settings, state.settings);

  // ---------- أدوات ----------
  const $ = (id) => document.getElementById(id);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
  const todayStr = () => {
    const t = new Date();
    return ymd(t.getFullYear(), t.getMonth(), t.getDate());
  };
  const monthPrefix = (y, m) => `${y}-${pad(m + 1)}`;
  const num = (v) => Number(toEnDigits(v).replace(/[,٬\s]/g, "")) || 0;
  const money = (v) => `${num(v).toLocaleString("en-US", { maximumFractionDigits: 2 })} ر.س`;
  // الدفعات: [{ id, date, amount, method }]. الحجوزات القديمة فيها deposit و remainingPaid بس
  function paymentsOf(b) {
    if (Array.isArray(b.payments)) return b.payments;
    const list = [];
    const created = (b.createdAt || "").slice(0, 10); // تاريخ العربون غير معروف في النسخ القديمة
    if (num(b.deposit) > 0) list.push({ id: "dep", date: created, amount: num(b.deposit), method: b.depositMethod || "" });
    const rest = num(b.total) - num(b.deposit);
    if (b.remainingPaid && rest > 0) list.push({ id: "rem", date: "", amount: rest, method: b.remainingMethod || "" });
    return list;
  }
  const paymentLabel = (i) => (i === 0 ? "العربون" : `دفعة ${i + 1}`);
  const paidOf = (b) => paymentsOf(b).reduce((s, p) => s + num(p.amount), 0);
  const remainingOf = (b) => num(b.total) - paidOf(b);
  const isFullyPaid = (b) => num(b.total) > 0 && remainingOf(b) <= 0;

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function parseDate(str) {
    const [y, m, d] = str.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function formatDateLong(str) {
    if (!str) return "";
    const d = parseDate(str);
    return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  }

  function formatTime(t) {
    if (!t) return "";
    const [h, m] = t.split(":").map(Number);
    const suffix = h < 12 ? "ص" : "م";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:${pad(m)} ${suffix}`;
  }

  function timeRange(b) {
    if (b.timeFrom && b.timeTo) return `من ${formatTime(b.timeFrom)} إلى ${formatTime(b.timeTo)}`;
    if (b.timeFrom) return `من ${formatTime(b.timeFrom)}`;
    if (b.timeTo) return `إلى ${formatTime(b.timeTo)}`;
    return "";
  }

  // فترات المناسبة: [{ name, from, to }]. الحجوزات القديمة فيها timeFrom/timeTo فقط
  function periodsOf(b) {
    if (Array.isArray(b.periods)) return b.periods;
    return b.timeFrom || b.timeTo ? [{ name: "", from: b.timeFrom || "", to: b.timeTo || "" }] : [];
  }
  const periodNames = (b) => periodsOf(b).map((p) => p.name).filter(Boolean).join(" + ");
  const periodText = (p) => [p.name, timeRange({ timeFrom: p.from, timeTo: p.to })].filter(Boolean).join(" — ");
  const periodsText = (b) => periodsOf(b).map(periodText).join("، ");

  // رقم الجوال داخل نص عربي: نشيل الفواصل ونحط علامة اتجاه (LRM) عشان يظهر مرتب في الواتساب
  const LRM = "\u200E";
  const cleanPhone = (v) => toEnDigits(v).replace(/[\s\-().]/g, "");
  const ltrPhone = (v) => LRM + cleanPhone(v) + LRM;

  const sortBookings = (a, b) => (a.date + (a.timeFrom || "")).localeCompare(b.date + (b.timeFrom || ""));

  let toastTimer;
  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2200);
  }

  // نافذة تأكيد داخل الصفحة بدل confirm()
  function askConfirm(message, yesLabel = "تأكيد") {
    return new Promise((resolve) => {
      $("confirmText").textContent = message;
      $("confirmYes").textContent = yesLabel;
      const done = (val) => {
        $("confirmModal").classList.add("hidden");
        $("confirmYes").onclick = $("confirmNo").onclick = null;
        resolve(val);
      };
      $("confirmYes").onclick = () => done(true);
      $("confirmNo").onclick = () => done(false);
      $("confirmModal").classList.remove("hidden");
    });
  }

  function openModal(id) {
    $(id).classList.remove("hidden");
  }
  function closeModal(id) {
    $(id).classList.add("hidden");
  }
  document.querySelectorAll(".overlay").forEach((ov) => {
    ov.addEventListener("click", (e) => {
      if (e.target === ov || e.target.closest("[data-close]")) ov.classList.add("hidden");
    });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") document.querySelectorAll(".overlay").forEach((ov) => ov.classList.add("hidden"));
  });

  // ---------- التنقل ----------
  function setPage(page) {
    state.page = page;
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.page === page));
    document.querySelectorAll(".page").forEach((p) => p.classList.toggle("hidden", p.id !== `page-${page}`));
    $("pageTitle").textContent = PAGE_TITLES[page];
    $("monthNav").classList.toggle("hidden", page === "settings");
    try {
      localStorage.setItem("djremax_page", page);
    } catch {}
    render();
  }

  document.querySelectorAll(".nav-item").forEach((btn) => btn.addEventListener("click", () => setPage(btn.dataset.page)));

  function shiftMonth(delta) {
    const d = new Date(state.year, state.month + delta, 1);
    state.year = d.getFullYear();
    state.month = d.getMonth();
    render();
  }
  $("prevMonth").addEventListener("click", () => shiftMonth(-1));
  $("nextMonth").addEventListener("click", () => shiftMonth(1));
  $("monthLabel").addEventListener("click", () => {
    const t = new Date();
    state.year = t.getFullYear();
    state.month = t.getMonth();
    render();
  });

  function render() {
    $("monthLabel").textContent = `${MONTHS[state.month]} ${state.year}`;
    updateDueDot();
    updateBackupReminder();
    if (state.page === "bookings") {
      renderCalendar();
      renderUpcoming();
      renderSearch();
    }
    else if (state.page === "expenses") renderExpenses();
    else if (state.page === "finance") renderFinance();
    else if (state.page === "settings") renderSettings();
  }

  // ---------- التقويم ----------
  $("calHead").innerHTML = WEEKDAYS.map((w) => `<div>${w}</div>`).join("");

  function renderCalendar() {
    const { year, month } = state;
    const first = new Date(year, month, 1).getDay();
    const days = new Date(year, month + 1, 0).getDate();
    const today = todayStr();
    const prefix = monthPrefix(year, month);

    const byDate = {};
    state.bookings
      .filter((b) => b.date.startsWith(prefix))
      .sort(sortBookings)
      .forEach((b) => (byDate[b.date] = byDate[b.date] || []).push(b));

    const cells = [];
    for (let i = 0; i < first; i++) cells.push(`<div class="day out"></div>`);
    for (let d = 1; d <= days; d++) {
      const date = ymd(year, month, d);
      const chips = (byDate[date] || [])
        .map(
          (b) => `<button type="button" class="chip ${b.status}" data-booking="${b.id}" title="${esc(b.name)}">
            ${esc(b.name)}${
              periodNames(b) ? `<small>${esc(periodNames(b))}</small>` : b.timeFrom ? `<small>${formatTime(b.timeFrom)}</small>` : ""
            }
          </button>`
        )
        .join("");
      cells.push(`<div class="day${date === today ? " today" : ""}" data-date="${date}">
        <div class="day-num"><span>${d}</span><span class="add">+</span></div>
        ${chips}
      </div>`);
    }
    while (cells.length % 7) cells.push(`<div class="day out"></div>`);
    $("calGrid").innerHTML = cells.join("");
  }

  // ---------- الحجوزات القادمة والبحث ----------
  const UPCOMING_DAYS = 7;

  // صف حجز مختصر: اليوم، الاسم، الفترات بأوقاتها، القاعة، المتبقي
  function bookingRow(b) {
    const d = daysUntil(b.date);
    const level = d < 0 ? "past" : d === 0 ? "today" : d === 1 ? "soon" : "";
    const periods = periodsOf(b).map((p) => esc(periodText(p))).join("<br>");
    const info = [b.eventType && esc(b.eventType), b.venue && `📍 ${esc(b.venue)}`].filter(Boolean).join(" · ");
    const rem = remainingOf(b);
    return `<button type="button" class="bk-row ${level}" data-booking="${b.id}">
      <div class="bk-when"><b>${d < 0 ? "سابق" : daysLabel(d)}</b><span>${formatDateLong(b.date)}</span></div>
      <div class="bk-main">
        <div class="bk-name">${esc(b.name)} ${b.status !== "confirmed" ? '<span class="tag pending">غير مؤكد</span>' : ""}</div>
        ${periods ? `<div class="bk-periods">⏰ ${periods}</div>` : ""}
        ${info ? `<div class="muted bk-sub">${info}</div>` : ""}
      </div>
      ${rem > 0 && b.status === "confirmed" ? `<div class="bk-rem">باقي ${money(rem)}</div>` : ""}
    </button>`;
  }

  function renderUpcoming() {
    const list = state.bookings
      .filter((b) => {
        const d = daysUntil(b.date);
        return d >= 0 && d <= UPCOMING_DAYS;
      })
      .sort(sortBookings);
    $("upcomingCount").textContent = list.length;
    $("upcomingList").innerHTML = list.length
      ? list.map(bookingRow).join("")
      : `<div class="empty">ما فيه حجوزات خلال الأسبوع الجاي</div>`;
  }

  // البحث: نوحّد الحروف العربية، والأرقام تتقارن بدون صفر/966 في البداية
  const normText = (v) =>
    toEnDigits(v)
      .toLowerCase()
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي")
      .replace(/[\u064B-\u0652\u0640]/g, "")
      .trim();
  const normPhone = (v) => toEnDigits(v).replace(/\D/g, "").replace(/^(00)?966/, "").replace(/^0/, "");

  function renderSearch() {
    const q = $("searchInput").value.trim();
    $("searchClear").classList.toggle("hidden", !q);
    $("searchCard").classList.toggle("hidden", !q);
    $("upcomingCard").classList.toggle("hidden", Boolean(q));
    if (!q) return;
    const text = normText(q);
    const digits = normPhone(q);
    const matches = state.bookings.filter(
      (b) => normText(b.name).includes(text) || (digits.length >= 3 && normPhone(b.phone || "").includes(digits))
    );
    // القادمة أول (الأقرب)، بعدها السابقة (الأحدث)
    const today = todayStr();
    const upcoming = matches.filter((b) => b.date >= today).sort(sortBookings);
    const past = matches.filter((b) => b.date < today).sort((a, b) => sortBookings(b, a));
    $("searchCount").textContent = matches.length;
    $("searchList").innerHTML = matches.length
      ? [...upcoming, ...past].map(bookingRow).join("")
      : `<div class="empty">ما فيه حجز بهذا الاسم أو الرقم</div>`;
  }

  $("searchInput").addEventListener("input", renderSearch);
  $("searchClear").addEventListener("click", () => {
    $("searchInput").value = "";
    renderSearch();
    $("searchInput").focus();
  });
  [$("upcomingList"), $("searchList")].forEach((el) =>
    el.addEventListener("click", (e) => {
      const row = e.target.closest("[data-booking]");
      if (row) openActions(row.dataset.booking);
    })
  );

  $("calGrid").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-booking]");
    if (chip) {
      openActions(chip.dataset.booking);
      return;
    }
    const day = e.target.closest("[data-date]");
    if (day) openBookingForm(null, day.dataset.date);
  });

  // ---------- نموذج الحجز ----------
  // أي رقم عربي يُكتب في أي خانة يتحول مباشرة للإنجليزي
  const HAS_AR_DIGIT = /[٠-٩۰-۹٫]/;
  const isTextField = (el) => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;

  // الكتابة: نستبدل الحرف قبل إدخاله عشان يبقى المؤشر في مكانه
  document.addEventListener(
    "beforeinput",
    (e) => {
      const el = e.target;
      if (!isTextField(el) || e.isComposing || !e.data || !HAS_AR_DIGIT.test(e.data)) return;
      let start, end;
      try {
        start = el.selectionStart;
        end = el.selectionEnd;
      } catch {}
      if (start == null) return;
      e.preventDefault();
      el.setRangeText(toEnDigits(e.data), start, end, "end");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    },
    true
  );

  // اللصق والتعبئة التلقائية: نحوّل القيمة كاملة
  document.addEventListener(
    "input",
    (e) => {
      const el = e.target;
      if (!isTextField(el) || !HAS_AR_DIGIT.test(el.value)) return;
      el.value = toEnDigits(el.value);
    },
    true
  );

  // يعبّي القائمة المنسدلة، ويحافظ على القيمة القديمة حتى لو انحذفت من الإعدادات
  function fillSelect(id, items, value, placeholder = "— اختر —") {
    const list = [...items];
    if (value && !list.includes(value)) list.push(value);
    $(id).innerHTML =
      (placeholder ? `<option value="">${placeholder}</option>` : "") +
      list.map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join("");
    $(id).value = value || "";
  }

  const isNoExtras = (x) => !x || x.startsWith("بدون");
  const withMethod = (amount, method) => (method ? `${money(amount)} (${method})` : money(amount));

  // ---------- الدفعات في نموذج الحجز ----------
  function paymentRow(p, i) {
    const methods = [...state.settings.paymentMethods];
    if (p.method && !methods.includes(p.method)) methods.push(p.method);
    return `<div class="pay-row" data-pid="${esc(p.id || "")}">
      <span class="pay-label">${paymentLabel(i)}</span>
      <input type="date" data-pdate value="${esc(p.date || "")}" aria-label="تاريخ الدفعة" />
      <input type="text" data-pamount inputmode="decimal" dir="ltr" placeholder="المبلغ" value="${esc(p.amount === "" ? "" : p.amount)}" aria-label="مبلغ الدفعة" />
      <select data-pmethod aria-label="طريقة الدفع"><option value="">— طريقة الدفع —</option>${methods
        .map((m) => `<option${m === p.method ? " selected" : ""}>${esc(m)}</option>`)
        .join("")}</select>
      <button type="button" class="icon-btn" data-premove title="حذف الدفعة">×</button>
    </div>`;
  }

  function renderPaymentRows(list) {
    $("bPayments").innerHTML = list.map(paymentRow).join("");
    updateRemaining();
  }

  // الدفعات المكتوبة في النموذج (نتجاهل الصفوف الفاضية)
  function readPaymentRows() {
    return [...document.querySelectorAll("#bPayments .pay-row")]
      .map((row) => ({
        id: row.dataset.pid && !["dep", "rem"].includes(row.dataset.pid) ? row.dataset.pid : uid(),
        date: row.querySelector("[data-pdate]").value,
        amount: num(row.querySelector("[data-pamount]").value),
        method: row.querySelector("[data-pmethod]").value,
      }))
      .filter((p) => p.amount > 0);
  }

  function relabelPayments() {
    document.querySelectorAll("#bPayments .pay-label").forEach((el, i) => (el.textContent = paymentLabel(i)));
  }

  $("bAddPayment").addEventListener("click", () => {
    const i = document.querySelectorAll("#bPayments .pay-row").length;
    const rem = Math.max(0, num($("bTotal").value) - readPaymentRows().reduce((s, p) => s + p.amount, 0));
    $("bPayments").insertAdjacentHTML(
      "beforeend",
      paymentRow({ date: todayStr(), amount: i && rem ? rem : "", method: $("bRemainingMethod").value }, i)
    );
    updateRemaining();
    $("bPayments").lastElementChild.querySelector("[data-pamount]").focus();
  });
  $("bPayments").addEventListener("click", (e) => {
    if (!e.target.closest("[data-premove]")) return;
    e.target.closest(".pay-row").remove();
    relabelPayments();
    updateRemaining();
  });
  $("bPayments").addEventListener("input", updateRemaining);

  function updateRemaining() {
    const total = num($("bTotal").value);
    const rem = total - readPaymentRows().reduce((s, p) => s + p.amount, 0);
    $("bRemaining").textContent = total > 0 && rem <= 0 ? (rem < 0 ? `${money(rem)} ⚠️` : "تم السداد ✓") : money(rem);
    $("bRemaining").classList.toggle("paid", total > 0 && rem === 0);
  }
  $("bTotal").addEventListener("input", updateRemaining);

  // صفوف الفترات في نموذج الحجز: كل فترة لها مربع اختيار ووقت من/إلى
  function renderPeriodRows(b) {
    let current = b ? periodsOf(b).map((p) => ({ ...p })) : [];
    const names = [...state.settings.periods];
    // حجز قديم بدون اسم فترة: نحطه في الليل لو بدأ من 4 العصر وطالع، وإلا في أول فترة
    current.forEach((p) => {
      if (p.name) return;
      const h = Number((p.from || "").split(":")[0]);
      const night = names.find((n) => n.includes("ليل"));
      p.name = (p.from && (h >= 16 || h < 4) && night) || names[0] || "الوقت";
    });
    current.forEach((p) => names.includes(p.name) || names.push(p.name));
    $("bPeriods").innerHTML = names
      .map((name) => {
        const p = current.find((x) => x.name === name);
        return `<div class="period-row${p ? " on" : ""}" data-period="${esc(name)}">
          <label class="period-check"><input type="checkbox"${p ? " checked" : ""} /><span>${esc(name)}</span></label>
          <div class="period-times">
            <input type="time" data-from value="${esc(p?.from || "")}" aria-label="${esc(name)} من" />
            <span class="muted">إلى</span>
            <input type="time" data-to value="${esc(p?.to || "")}" aria-label="${esc(name)} إلى" />
          </div>
        </div>`;
      })
      .join("");
  }

  $("bPeriods").addEventListener("change", (e) => {
    if (e.target.type !== "checkbox") return;
    const row = e.target.closest(".period-row");
    row.classList.toggle("on", e.target.checked);
    if (e.target.checked) row.querySelector("[data-from]").focus();
  });

  function readPeriodRows() {
    return [...document.querySelectorAll("#bPeriods .period-row.on")].map((row) => ({
      name: row.dataset.period,
      from: row.querySelector("[data-from]").value,
      to: row.querySelector("[data-to]").value,
    }));
  }

  function openBookingForm(bookingId, date) {
    const b = bookingId ? state.bookings.find((x) => x.id === bookingId) : null;
    const s = state.settings;
    fillSelect("bEventType", s.eventTypes, b ? b.eventType : "");
    fillSelect("bService", s.serviceTypes, b ? b.service || "" : s.serviceTypes[0] || "");
    fillSelect("bExtras", s.extras, b ? b.extras || "" : s.extras[0] || "");
    fillSelect("bRemainingMethod", s.paymentMethods, b ? b.remainingMethod || "" : "");
    $("bookingModalTitle").textContent = b ? "تعديل الحجز" : `حجز جديد — ${formatDateLong(date)}`;
    $("bId").value = b ? b.id : "";
    $("bDate").value = b ? b.date : date;
    $("bName").value = b ? b.name : "";
    $("bPhone").value = b ? b.phone : "";
    $("bTotal").value = b ? b.total : "";
    renderPaymentRows(b ? paymentsOf(b) : [{ date: todayStr(), amount: "", method: "" }]);
    $("bVenue").value = b ? b.venue || "" : "";
    $("bPackage").value = b ? b.package || "" : "";
    renderPeriodRows(b);
    $("bNotes").value = b ? b.notes : "";
    document.querySelector(`input[name="bStatus"][value="${b ? b.status : "confirmed"}"]`).checked = true;
    updateRemaining();
    openModal("bookingModal");
    setTimeout(() => $("bName").focus(), 50);
  }

  // ---------- تعارض الحجوزات ----------
  const toMin = (t) => {
    const [h, m] = t.split(":").map(Number);
    return h * 60 + m;
  };
  // مدى الفترة بالدقائق، واللي تعدّي منتصف الليل (مثل 9 م إلى 1 ص) نكمّلها لليوم الثاني
  function periodSpan(p) {
    if (!p.from || !p.to) return null;
    const a = toMin(p.from);
    let z = toMin(p.to);
    if (z <= a) z += 1440;
    return [a, z];
  }
  function periodsClash(p, q) {
    if (p.name && q.name && p.name === q.name) return true;
    const a = periodSpan(p);
    const b = periodSpan(q);
    return Boolean(a && b && a[0] < b[1] && b[0] < a[1]);
  }

  // الحجوزات الثانية في نفس اليوم اللي تتعارض فترتها، أو ما لها فترة محددة (ما نقدر نتأكد)
  function findConflicts(booking) {
    const mine = periodsOf(booking);
    return state.bookings
      .filter((b) => b.id !== booking.id && b.date === booking.date)
      .map((b) => {
        const theirs = periodsOf(b);
        if (!mine.length || !theirs.length) return { b, unsure: true };
        const clash = mine.some((p) => theirs.some((q) => periodsClash(p, q)));
        return clash ? { b, unsure: false } : null;
      })
      .filter(Boolean);
  }

  function conflictMessage(list) {
    const lines = list.map(({ b }) => {
      const when = periodsText(b) || "بدون فترة محددة";
      const status = b.status === "confirmed" ? "" : " (غير مؤكد)";
      return `• ${b.name}${status} — ${when}`;
    });
    const sure = list.some((x) => !x.unsure);
    return `${sure ? "⚠️ فيه تعارض! هذي الفترة محجوزة في نفس اليوم:" : "فيه حجز ثاني في نفس اليوم:"}\n${lines.join("\n")}\n\nتبي تحفظ الحجز على أي حال؟`;
  }

  $("bookingForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const total = num($("bTotal").value);
    const payments = readPaymentRows(); // بترتيب الإدخال: أول دفعة هي العربون
    const paid = payments.reduce((s, p) => s + p.amount, 0);
    if (paid > total) {
      toast("مجموع الدفعات أكبر من السعر الإجمالي");
      return;
    }
    const id = $("bId").value;
    const existing = id ? state.bookings.find((x) => x.id === id) : null;
    const periods = readPeriodRows();
    const booking = {
      id: id || uid(),
      date: $("bDate").value,
      name: $("bName").value.trim(),
      phone: toEnDigits($("bPhone").value.trim()),
      total,
      payments,
      // للتوافق مع النسخ القديمة: أول دفعة = العربون
      deposit: payments[0]?.amount || 0,
      depositMethod: payments[0]?.method || "",
      status: document.querySelector('input[name="bStatus"]:checked').value,
      eventType: $("bEventType").value,
      service: $("bService").value,
      extras: $("bExtras").value,
      remainingMethod: $("bRemainingMethod").value,
      venue: $("bVenue").value.trim(),
      package: $("bPackage").value.trim(),
      periods,
      // نخلي أول وآخر وقت عشان الترتيب والتوافق مع النسخ القديمة
      timeFrom: periods.find((p) => p.from)?.from || "",
      timeTo: [...periods].reverse().find((p) => p.to)?.to || "",
      notes: $("bNotes").value.trim(),
      createdAt: existing ? existing.createdAt : new Date().toISOString(),
    };
    const conflicts = findConflicts(booking);
    if (conflicts.length && !(await askConfirm(conflictMessage(conflicts), "حفظ على أي حال"))) return;
    if (existing) {
      Object.assign(existing, booking);
      delete existing.remainingPaid; // الحقل القديم، صار مكانه payments
    }
    else state.bookings.push(booking);
    persistBookings();
    sync(() => cloud.upsert("bookings", booking));
    closeModal("bookingModal");
    toast(existing ? "تم تعديل الحجز" : "تم إضافة الحجز");
    render();
  });

  // ---------- خيارات الحجز ----------
  function openActions(id) {
    const b = state.bookings.find((x) => x.id === id);
    if (!b) return;
    state.activeBookingId = id;
    $("actionsTitle").textContent = `${b.name} — ${formatDateLong(b.date)}`;
    openModal("actionsModal");
  }

  const activeBooking = () => state.bookings.find((x) => x.id === state.activeBookingId);

  $("actInfo").addEventListener("click", () => {
    closeModal("actionsModal");
    showInfo(activeBooking());
  });
  $("actWhatsapp").addEventListener("click", () => {
    closeModal("actionsModal");
    sendWhatsapp(activeBooking());
  });
  // ---------- إضافة للتقويم (ملف ics) ----------
  // التقويم في الجوال هو اللي يرسل التنبيهات، حتى والتطبيق مسكّر
  const icsEsc = (v) => String(v ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

  // سطور ics لازم ما تتعدى 75 بايت، والباقي يكمل في سطر يبدأ بمسافة
  function icsFold(line) {
    const enc = new TextEncoder();
    const out = [];
    let cur = "";
    for (const ch of line) {
      if (enc.encode(cur + ch).length > (out.length ? 73 : 74)) {
        out.push(cur);
        cur = "";
      }
      cur += ch;
    }
    out.push(cur);
    return out.join("\r\n ");
  }

  const icsDate = (date) => date.replace(/-/g, "");
  const icsDateTime = (date, time) => `${icsDate(date)}T${time.replace(":", "")}00`;
  function addDays(date, n) {
    const d = parseDate(date);
    d.setDate(d.getDate() + n);
    return ymd(d.getFullYear(), d.getMonth(), d.getDate());
  }

  // تنبيه بالدقائق من بداية الموعد (سالب = قبل)
  function icsAlarm(title, minutes) {
    const trigger = `${minutes < 0 ? "-" : ""}PT${Math.abs(minutes)}M`;
    return ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsEsc(title)}`, `TRIGGER:${trigger}`, "END:VALARM"];
  }

  function bookingEvents(b) {
    const set = state.settings;
    const rem = remainingOf(b);
    const desc = [
      b.phone && `العميل: ${b.name} — ${cleanPhone(b.phone)}`,
      b.eventType && `المناسبة: ${b.eventType}`,
      b.service && `الخدمة: ${b.service}`,
      !isNoExtras(b.extras) && `الإضافات: ${b.extras}`,
      b.package && `الباقة: ${b.package}`,
      `القيمة: ${money(b.total)} · المدفوع: ${money(paidOf(b))}`,
      rem > 0 ? `⚠️ المتبقي للتحصيل: ${withMethod(rem, b.remainingMethod)}` : "المتبقي: تم السداد ✓",
      b.status !== "confirmed" && "الحالة: غير مؤكد",
      b.notes && `ملاحظات: ${b.notes}`,
    ]
      .filter(Boolean)
      .join("\n");
    const title = `🎧 ${b.name}${b.eventType ? ` — ${b.eventType}` : ""}${rem > 0 ? ` (باقي ${money(rem)})` : ""}${
      b.status !== "confirmed" ? " [غير مؤكد]" : ""
    }`;
    const periods = periodsOf(b).length ? periodsOf(b) : [{ name: "", from: "", to: "" }];
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");

    return periods.map((p, i) => {
      const lines = [
        "BEGIN:VEVENT",
        `UID:${b.id}-${i}@djremax`,
        `DTSTAMP:${stamp}`,
        `SUMMARY:${icsEsc(p.name && periods.length > 1 ? `${title} · ${p.name}` : title)}`,
        `DESCRIPTION:${icsEsc(desc)}`,
        b.venue ? `LOCATION:${icsEsc(b.venue)}` : "",
      ];
      if (p.from) {
        // بدون منطقة زمنية: الجوال يعتبرها بتوقيته المحلي
        let end = p.to ? icsDateTime(p.to <= p.from ? addDays(b.date, 1) : b.date, p.to) : null;
        if (!end) {
          const [h, m] = p.from.split(":").map(Number);
          const t = (h + 3) % 24;
          end = icsDateTime(h + 3 >= 24 ? addDays(b.date, 1) : b.date, `${pad(t)}:${pad(m)}`);
        }
        lines.push(`DTSTART:${icsDateTime(b.date, p.from)}`, `DTEND:${end}`);
        // تنبيه الساعة 9 الصبح قبلها بيوم، وتنبيه الساعة 9 الصبح يوم الحجز
        // (لو الحجز بدري قبل 11 الصبح، تنبيه يوم الحجز يصير قبله بساعتين)
        const start = toMin(p.from);
        const morning = 9 * 60;
        // التنبيهات على أول فترة بس، عشان ما يتكرر التنبيه لو الحجز عصر وليل
        if (i === 0) {
          lines.push(...icsAlarm(title, -(1440 + start - morning)));
          lines.push(...icsAlarm(title, start >= morning + 120 ? -(start - morning) : -120));
        }
      } else {
        // بدون وقت: حدث طول اليوم، والتنبيه الساعة 9 الصبح قبلها بيوم ويوم الحجز
        lines.push(`DTSTART;VALUE=DATE:${icsDate(b.date)}`, `DTEND;VALUE=DATE:${icsDate(addDays(b.date, 1))}`);
        lines.push(...icsAlarm(title, -15 * 60), ...icsAlarm(title, 9 * 60));
      }
      lines.push("END:VEVENT");
      return lines.filter(Boolean).map(icsFold).join("\r\n");
    });
  }

  function downloadIcs(bookings, fileName) {
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//DJ Remax//Bookings//AR",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      ...bookings.flatMap(bookingEvents),
      "END:VCALENDAR",
    ].join("\r\n");
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${fileName}.ics`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function addToCalendar(b) {
    if (!b) return;
    downloadIcs([b], `djremax-booking-${b.date}`);
    toast("افتح الملف واختر «إضافة» عشان ينضاف للتقويم");
  }

  $("actCalendar").addEventListener("click", () => {
    closeModal("actionsModal");
    addToCalendar(activeBooking());
  });
  $("infoCalendar").addEventListener("click", () => addToCalendar(activeBooking()));
  $("calendarAllBtn").addEventListener("click", () => {
    const list = state.bookings.filter((b) => b.date >= todayStr()).sort(sortBookings);
    if (!list.length) {
      toast("ما فيه حجوزات قادمة");
      return;
    }
    downloadIcs(list, `djremax-bookings-${todayStr()}`);
    toast(`${list.length} حجز — افتح الملف واختر «إضافة الكل»`);
  });

  $("actReceipt").addEventListener("click", () => {
    closeModal("actionsModal");
    printReceipt(activeBooking());
  });
  $("actCopy").addEventListener("click", () => {
    closeModal("actionsModal");
    copyMessage(activeBooking());
  });

  function linkedExpenses(bookingId) {
    return state.expenses.filter((x) => x.bookingId === bookingId);
  }

  function showInfo(b) {
    if (!b) return;
    const exps = linkedExpenses(b.id);
    const expTotal = exps.reduce((s, x) => s + num(x.amount), 0);
    const rows = [
      ["اسم العميل", esc(b.name)],
      ["رقم الجوال", b.phone ? `<a href="tel:${esc(b.phone)}" dir="ltr">${esc(b.phone)}</a>` : "—"],
      ["تاريخ الحدث", formatDateLong(b.date)],
      ["فترة المناسبة", periodsOf(b).length ? periodsOf(b).map((p) => esc(periodText(p))).join("<br>") : "—"],
      ["نوع المناسبة", esc(b.eventType) || "—"],
      ["الموقع / القاعة", esc(b.venue) || "—"],
      ["نوع الخدمة", esc(b.service) || "—"],
      ["الإضافات", esc(b.extras) || "—"],
      ["وصف الباقة", b.package ? esc(b.package).replace(/\n/g, "<br>") : "—"],
      ["الحالة", `<span class="tag ${b.status}">${STATUS_LABELS[b.status]}</span>`],
      ["السعر الإجمالي", money(b.total)],
      [
        "الدفعات",
        paymentsOf(b).length
          ? paymentsOf(b)
              .map((p, i) => `${paymentLabel(i)}: ${esc(withMethod(p.amount, p.method))}${p.date ? ` <span class="muted">— ${p.date}</span>` : ""}`)
              .join("<br>")
          : "لا توجد دفعات",
      ],
      ["إجمالي المدفوع", money(paidOf(b))],
      [
        "المتبقي للدفع",
        isFullyPaid(b)
          ? `<span class="pos">تم السداد ✓</span>`
          : `<span class="${remainingOf(b) > 0 ? "neg" : "pos"}">${esc(withMethod(remainingOf(b), b.remainingMethod))}</span>`,
      ],
    ];
    if (exps.length) {
      rows.push(["مصاريف الحجز", money(expTotal)]);
      rows.push(["صافي الحجز", `<span class="${num(b.total) - expTotal >= 0 ? "pos" : "neg"}">${money(num(b.total) - expTotal)}</span>`]);
    }
    if (b.notes) rows.push(["ملاحظات", esc(b.notes).replace(/\n/g, "<br>")]);
    $("infoBody").innerHTML = `<dl class="info-list">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>`;
    openModal("infoModal");
  }

  $("infoEdit").addEventListener("click", () => {
    closeModal("infoModal");
    openBookingForm(state.activeBookingId);
  });
  $("infoCopy").addEventListener("click", () => copyMessage(activeBooking()));
  $("infoReceipt").addEventListener("click", () => printReceipt(activeBooking()));
  $("infoPay").addEventListener("click", () => {
    const b = activeBooking();
    if (b && remainingOf(b) <= 0) toast("الحجز مدفوع بالكامل ✓");
    else if (b) openPaymentForm(b.id);
  });
  $("infoWhatsapp").addEventListener("click", () => sendWhatsapp(activeBooking()));
  $("infoDelete").addEventListener("click", async () => {
    const b = activeBooking();
    if (!b || !(await askConfirm(`حذف حجز ${b.name}؟`, "حذف"))) return;
    state.bookings = state.bookings.filter((x) => x.id !== b.id);
    // المصاريف المرتبطة تبقى لكن تصير مصاريف عامة
    const unlinked = state.expenses.filter((x) => x.bookingId === b.id);
    unlinked.forEach((x) => (x.bookingId = ""));
    persistBookings();
    persistExpenses();
    sync(async () => {
      await cloud.remove("bookings", b.id);
      await cloud.upsert("expenses", unlinked);
    });
    closeModal("infoModal");
    toast("تم حذف الحجز");
    render();
  });

  // ---------- رسالة الحجز ----------
  function periodsLines(b) {
    const list = periodsOf(b);
    if (!list.length) return "";
    if (list.length === 1) {
      const p = list[0];
      const t = timeRange({ timeFrom: p.from, timeTo: p.to });
      return p.name ? `⏰ الفترة: ${p.name}${t ? ` (${t})` : ""}` : `⏰ الوقت: ${t}`;
    }
    return `⏰ الفترات:\n${list.map((p) => `▫️ ${periodText(p)}`).join("\n")}`;
  }

  function paymentsLines(b) {
    const pays = paymentsOf(b);
    if (pays.length <= 1) return `💵 العربون المدفوع: ${withMethod(pays[0]?.amount || 0, pays[0]?.method)}`;
    return [
      "💵 الدفعات المستلمة:",
      ...pays.map((p, i) => `▫️ ${paymentLabel(i)}: ${withMethod(p.amount, p.method)}`),
      `💵 إجمالي المدفوع: ${money(paidOf(b))}`,
    ].join("\n");
  }

  function buildMessage(b) {
    const s = state.settings;
    const line = "━━━━━━━━━━━━";
    const parts = [
      `🎧 تأكيد حجز ${s.name}`.trim(),
      line,
      `👤 اسم العميل: ${b.name}`,
      b.phone ? `📱 رقم الجوال: ${ltrPhone(b.phone)}` : "",
      `📅 تاريخ الحدث: ${formatDateLong(b.date)}`,
      periodsLines(b),
      b.eventType ? `🎉 نوع المناسبة: ${b.eventType}` : "",
      b.venue ? `📍 الموقع / القاعة: ${b.venue}` : "",
      b.service ? `🎛️ نوع الخدمة: ${b.service}` : "",
      !isNoExtras(b.extras) ? `🔊 الإضافات: ${b.extras}` : "",
      b.package ? `🎶 الباقة: ${b.package}` : "",
      `📌 حالة الحجز: ${STATUS_LABELS[b.status]}`,
      line,
      `💰 السعر الإجمالي: ${money(b.total)}`,
      paymentsLines(b),
      isFullyPaid(b) ? "🧾 المتبقي: تم السداد ✓" : `🧾 المتبقي: ${withMethod(remainingOf(b), b.remainingMethod)}`,
      line,
      s.offeredServices.length ? `🎛️ خدماتنا المتوفرة:\n${s.offeredServices.map((x) => `▫️ ${x}`).join("\n")}` : "",
      s.offeredServices.length ? line : "",
      s.policy ? `📋 ${s.policy.trim()}` : "",
      s.policy ? line : "",
      s.location ? `🗺️ ${s.location}` : "",
      s.phone ? `📞 للتواصل: ${ltrPhone(s.phone)}` : "",
      "شاكرين لكم ثقتكم، ونتمنى لكم مناسبة سعيدة 🎵",
    ];
    return parts.filter(Boolean).join("\n");
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch {}
      ta.remove();
      return ok;
    }
  }

  // رقم الجوال بالصيغة الدولية للواتساب: 05xxxxxxxx ← 9665xxxxxxxx
  function waNumber(phone) {
    let d = cleanPhone(phone || "").replace(/^\+/, "").replace(/\D/g, "");
    if (d.startsWith("00")) d = d.slice(2);
    if (/^05\d{8}$/.test(d)) d = "966" + d.slice(1);
    else if (/^5\d{8}$/.test(d)) d = "966" + d;
    return d.length >= 8 ? d : "";
  }

  // يفتح محادثة العميل في الواتساب والرسالة جاهزة. بدون رقم: يفتح الواتساب وتختار المحادثة
  function sendWhatsapp(b) {
    if (b) openWhatsapp(b, buildMessage(b));
  }

  function openWhatsapp(b, text) {
    const number = waNumber(b.phone);
    const url = `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
    if (!number) toast(b.phone ? "رقم الجوال غير واضح، اختر المحادثة من الواتساب" : "ما فيه رقم جوال، اختر المحادثة من الواتساب");
    const win = window.open(url, "_blank", "noopener");
    if (!win) location.href = url;
  }

  async function copyMessage(b) {
    if (!b) return;
    const ok = await copyText(buildMessage(b));
    toast(ok ? "تم نسخ رسالة الحجز ✓" : "تعذّر النسخ");
  }

  // ---------- المصاريف ----------
  $("expCategory").innerHTML = EXPENSE_CATEGORIES.map((c) => `<option>${c}</option>`).join("");

  function fillExpenseBookingSelect(selected) {
    const prefix = ($("expDate").value || monthPrefix(state.year, state.month)).slice(0, 7);
    const list = state.bookings.filter((b) => b.date.startsWith(prefix) || b.id === selected).sort(sortBookings);
    $("expBooking").innerHTML =
      `<option value="">— مصروف عام (بدون حجز) —</option>` +
      list.map((b) => `<option value="${b.id}">${b.date} — ${esc(b.name)}</option>`).join("");
    $("expBooking").value = selected || "";
  }
  $("expDate").addEventListener("change", () => fillExpenseBookingSelect($("expBooking").value));

  function defaultExpenseDate() {
    const t = new Date();
    if (t.getFullYear() === state.year && t.getMonth() === state.month) return todayStr();
    return ymd(state.year, state.month, 1);
  }

  function resetExpenseForm() {
    $("expenseForm").reset();
    $("expId").value = "";
    $("expDate").value = defaultExpenseDate();
    $("expSubmit").textContent = "إضافة مصروف";
    $("expCancel").classList.add("hidden");
    fillExpenseBookingSelect("");
  }
  $("expCancel").addEventListener("click", resetExpenseForm);

  $("expenseForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const id = $("expId").value;
    const exp = {
      id: id || uid(),
      date: $("expDate").value,
      title: $("expTitle").value.trim(),
      category: $("expCategory").value,
      amount: num($("expAmount").value),
      bookingId: $("expBooking").value,
    };
    const existing = id ? state.expenses.find((x) => x.id === id) : null;
    if (existing) Object.assign(existing, exp);
    else state.expenses.push(exp);
    persistExpenses();
    sync(() => cloud.upsert("expenses", exp));
    toast(existing ? "تم تعديل المصروف" : "تم إضافة المصروف");
    const [y, m] = exp.date.split("-").map(Number);
    state.year = y;
    state.month = m - 1;
    render();
    resetExpenseForm();
  });

  function renderExpenses() {
    if (!$("expId").value) {
      $("expDate").value = defaultExpenseDate();
      fillExpenseBookingSelect($("expBooking").value);
    }
    const prefix = monthPrefix(state.year, state.month);
    const list = state.expenses.filter((x) => x.date.startsWith(prefix)).sort((a, b) => a.date.localeCompare(b.date));
    const total = list.reduce((s, x) => s + num(x.amount), 0);
    $("expTotal").textContent = money(total);
    if (!list.length) {
      $("expList").innerHTML = `<div class="empty">لا توجد مصاريف في ${MONTHS[state.month]}</div>`;
      return;
    }
    $("expList").innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>التاريخ</th><th>البيان</th><th>التصنيف</th><th>الحجز</th><th class="num">المبلغ</th><th></th></tr></thead>
      <tbody>${list
        .map((x) => {
          const b = x.bookingId ? state.bookings.find((bk) => bk.id === x.bookingId) : null;
          return `<tr>
            <td>${x.date}</td>
            <td>${esc(x.title)}</td>
            <td><span class="tag">${esc(x.category)}</span></td>
            <td>${b ? esc(b.name) : '<span class="muted">عام</span>'}</td>
            <td class="num">${money(x.amount)}</td>
            <td><button class="link-btn" data-edit-exp="${x.id}">تعديل</button><button class="link-btn danger" data-del-exp="${x.id}">حذف</button></td>
          </tr>`;
        })
        .join("")}
        <tr class="total-row"><td colspan="4">الإجمالي</td><td class="num">${money(total)}</td><td></td></tr>
      </tbody></table></div>`;
  }

  $("expList").addEventListener("click", async (e) => {
    const editId = e.target.closest("[data-edit-exp]")?.dataset.editExp;
    const delId = e.target.closest("[data-del-exp]")?.dataset.delExp;
    if (editId) {
      const x = state.expenses.find((ex) => ex.id === editId);
      if (!x) return;
      $("expId").value = x.id;
      $("expDate").value = x.date;
      $("expTitle").value = x.title;
      $("expCategory").value = x.category;
      $("expAmount").value = x.amount;
      fillExpenseBookingSelect(x.bookingId);
      $("expSubmit").textContent = "حفظ التعديل";
      $("expCancel").classList.remove("hidden");
      $("expenseForm").scrollIntoView({ behavior: "smooth" });
    }
    if (delId && (await askConfirm("حذف هذا المصروف؟", "حذف"))) {
      state.expenses = state.expenses.filter((ex) => ex.id !== delId);
      persistExpenses();
      sync(() => cloud.remove("expenses", delId));
      if ($("expId").value === delId) resetExpenseForm();
      renderExpenses();
    }
  });

  // ---------- المبالغ الباقية على العملاء ----------
  const DUE_DAYS = 30;
  const daysUntil = (date) => Math.round((parseDate(date) - parseDate(todayStr())) / 86400000);

  function daysLabel(n) {
    const k = Math.abs(n);
    const span = k === 1 ? "يوم" : k === 2 ? "يومين" : k <= 10 ? `${k} أيام` : `${k} يوم`;
    if (n === 0) return "اليوم";
    if (n === 1) return "بكرة";
    return n < 0 ? `متأخر ${span}` : `بعد ${span}`;
  }

  // المؤكدة اللي باقي عليها مبلغ: المتأخرة + خلال 30 يوم، الأقرب أول
  function dueBookings() {
    return state.bookings
      .filter((b) => b.status === "confirmed" && remainingOf(b) > 0 && daysUntil(b.date) <= DUE_DAYS)
      .sort(sortBookings);
  }

  // النقطة الحمراء على "المالية": فيه متأخر أو حجز خلال أسبوع
  function updateDueDot() {
    $("financeDot").classList.toggle("hidden", !dueBookings().some((b) => daysUntil(b.date) <= 7));
  }

  function renderDue() {
    const list = dueBookings();
    $("dueTotal").textContent = money(list.reduce((s, b) => s + remainingOf(b), 0));
    if (!list.length) {
      $("dueList").innerHTML = `<div class="empty">ما فيه مبالغ باقية على العملاء 👌</div>`;
      return;
    }
    $("dueList").innerHTML = list
      .map((b) => {
        const d = daysUntil(b.date);
        const level = d < 0 ? "late" : d <= 7 ? "soon" : "";
        return `<div class="due-row ${level}">
          <div class="due-info">
            <div class="due-name">${esc(b.name)} <span class="due-days">${daysLabel(d)}</span></div>
            <div class="muted due-sub">${formatDateLong(b.date)}${periodNames(b) ? ` · ${esc(periodNames(b))}` : ""}</div>
          </div>
          <div class="due-amount">${money(remainingOf(b))}</div>
          <div class="due-actions">
            <button type="button" class="btn small wa-btn" data-due-remind="${b.id}">تذكير واتساب</button>
            <button type="button" class="btn small" data-due-paid="${b.id}">تسجيل دفعة</button>
          </div>
        </div>`;
      })
      .join("");
  }

  function reminderMessage(b) {
    const s = state.settings;
    return [
      `السلام عليكم ${b.name} 👋`,
      `نذكّركم بحجزكم مع ${s.name}`,
      "",
      `📅 تاريخ الحدث: ${formatDateLong(b.date)}`,
      periodsLines(b) || null,
      `🧾 المبلغ المتبقي: ${withMethod(remainingOf(b), b.remainingMethod)}`,
      "",
      daysUntil(b.date) < 0 ? "نأمل سداد المبلغ المتبقي في أقرب وقت." : "نأمل سداد المبلغ المتبقي قبل موعد المناسبة.",
      s.phone ? `📞 للتواصل: ${ltrPhone(s.phone)}` : null,
      "شاكرين لكم ثقتكم 🎵",
    ]
      .filter((x) => x !== null)
      .join("\n");
  }

  $("dueList").addEventListener("click", async (e) => {
    const remindId = e.target.closest("[data-due-remind]")?.dataset.dueRemind;
    const paidId = e.target.closest("[data-due-paid]")?.dataset.duePaid;
    if (remindId) {
      const b = state.bookings.find((x) => x.id === remindId);
      if (b) openWhatsapp(b, reminderMessage(b));
    }
    if (paidId) openPaymentForm(paidId);
  });

  // ---------- تسجيل دفعة سريعة ----------
  let paymentBookingId = null;

  function openPaymentForm(bookingId) {
    const b = state.bookings.find((x) => x.id === bookingId);
    if (!b) return;
    paymentBookingId = bookingId;
    const n = paymentsOf(b).length;
    $("paymentTitle").textContent = `تسجيل ${paymentLabel(n)} — ${b.name}`;
    $("paymentHint").textContent = `قيمة الحجز ${money(b.total)} · المدفوع ${money(paidOf(b))} · المتبقي ${money(remainingOf(b))}`;
    $("pmAmount").value = remainingOf(b) > 0 ? remainingOf(b) : "";
    fillSelect("pmMethod", state.settings.paymentMethods, b.remainingMethod || "", "— طريقة الدفع —");
    $("pmDate").value = todayStr();
    openModal("paymentModal");
    setTimeout(() => $("pmAmount").select(), 50);
  }

  $("paymentForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const b = state.bookings.find((x) => x.id === paymentBookingId);
    if (!b) return;
    const amount = num($("pmAmount").value);
    if (amount <= 0) {
      toast("اكتب مبلغ الدفعة");
      return;
    }
    if (amount > remainingOf(b)) {
      toast(`المبلغ أكبر من المتبقي (${money(remainingOf(b))})`);
      return;
    }
    const payment = { id: uid(), date: $("pmDate").value || todayStr(), amount, method: $("pmMethod").value };
    b.payments = [...paymentsOf(b).map((p) => ({ ...p, id: ["dep", "rem"].includes(p.id) ? uid() : p.id })), payment];
    b.deposit = b.payments[0].amount;
    b.depositMethod = b.payments[0].method || "";
    delete b.remainingPaid;
    persistBookings();
    sync(() => cloud.upsert("bookings", b));
    closeModal("paymentModal");
    toast(isFullyPaid(b) ? "تم تسجيل الدفعة — الحجز مدفوع بالكامل ✓" : `تم تسجيل الدفعة، المتبقي ${money(remainingOf(b))}`);
    if (!$("infoModal").classList.contains("hidden")) showInfo(b);
    render();
  });

  // ---------- المالية ----------
  function monthSummary(y, m) {
    const prefix = monthPrefix(y, m);
    const bookings = state.bookings.filter((b) => b.date.startsWith(prefix));
    const confirmed = bookings.filter((b) => b.status === "confirmed");
    const pending = bookings.filter((b) => b.status !== "confirmed");
    const expenses = state.expenses.filter((x) => x.date.startsWith(prefix));
    const revenue = confirmed.reduce((s, b) => s + num(b.total), 0);
    const collected = confirmed.reduce((s, b) => s + paidOf(b), 0);
    const expTotal = expenses.reduce((s, x) => s + num(x.amount), 0);
    return {
      bookings,
      confirmed,
      pending,
      expenses,
      revenue,
      collected,
      remaining: revenue - collected,
      pendingValue: pending.reduce((s, b) => s + num(b.total), 0),
      expTotal,
      net: revenue - expTotal,
    };
  }

  // صافي كل حجز: قيمة الحجز - مصاريفه المرتبطة - نصيبه من المصاريف العامة
  function bookingNets(s, year, month) {
    const general = s.expenses.filter((x) => !x.bookingId || !s.confirmed.some((b) => b.id === x.bookingId));
    const generalTotal = general.reduce((acc, x) => acc + num(x.amount), 0);
    const share = s.confirmed.length ? generalTotal / s.confirmed.length : 0;
    const own = (b) =>
      linkedExpenses(b.id).filter((x) => x.date.startsWith(monthPrefix(year, month))).reduce((acc, x) => acc + num(x.amount), 0);
    return { share, generalTotal, own, net: (b) => num(b.total) - own(b) - share };
  }

  function renderFinance() {
    renderDue();
    const { year, month } = state;
    const s = monthSummary(year, month);
    const kpi = (label, value, cls = "") => `<div class="kpi ${cls}"><div class="v">${value}</div><div class="l">${label}</div></div>`;
    $("finKpis").innerHTML = [
      kpi("عدد الحجوزات المؤكدة", s.confirmed.length),
      kpi("إجمالي الإيرادات", money(s.revenue)),
      kpi("المحصّل", money(s.collected)),
      kpi("المتبقي على العملاء", money(s.remaining)),
      kpi("إجمالي المصاريف", money(s.expTotal)),
      kpi("صافي الربح", money(s.net), "net"),
    ].join("");

    const { share, own: ownOf } = bookingNets(s, year, month);

    if (!s.bookings.length) {
      $("finBookings").innerHTML = `<div class="empty">لا توجد حجوزات في ${MONTHS[month]}${
        s.expTotal ? ` — المصاريف: ${money(s.expTotal)}` : ""
      }</div>`;
    } else {
      const rows = s.bookings
        .slice()
        .sort(sortBookings)
        .map((b) => {
          if (b.status !== "confirmed") {
            return `<tr class="muted"><td>${b.date}</td><td>${esc(b.name)}</td><td><span class="tag pending">غير مؤكد</span></td>
              <td class="num">${money(b.total)}</td><td class="num">—</td><td class="num">—</td><td class="num">—</td></tr>`;
          }
          const own = ownOf(b);
          const net = num(b.total) - own - share;
          return `<tr><td>${b.date}</td><td>${esc(b.name)}</td><td><span class="tag confirmed">مؤكد</span></td>
            <td class="num">${money(b.total)}</td><td class="num">${money(own)}</td><td class="num">${money(share)}</td>
            <td class="num ${net >= 0 ? "pos" : "neg"}">${money(net)}</td></tr>`;
        })
        .join("");
      $("finBookings").innerHTML = `<div class="table-wrap"><table>
        <thead><tr><th>التاريخ</th><th>العميل</th><th>الحالة</th><th class="num">قيمة الحجز</th><th class="num">مصاريف الحجز</th><th class="num">حصته من المصاريف العامة</th><th class="num">الصافي</th></tr></thead>
        <tbody>${rows}
          <tr class="total-row"><td colspan="3">الإجمالي (المؤكد)</td><td class="num">${money(s.revenue)}</td>
          <td class="num" colspan="2">${money(s.expTotal)}</td><td class="num ${s.net >= 0 ? "pos" : "neg"}">${money(s.net)}</td></tr>
        </tbody></table></div>
        <p class="muted">المصاريف العامة (غير المرتبطة بحجز) تُوزَّع بالتساوي على الحجوزات المؤكدة في الشهر.${
          s.pending.length ? ` الحجوزات غير المؤكدة (${money(s.pendingValue)}) لا تُحسب ضمن الإيرادات.` : ""
        }</p>`;
    }

    $("finYear").textContent = year;
    let tRev = 0, tExp = 0, tCount = 0;
    const yearRows = MONTHS.map((name, m) => {
      const ms = monthSummary(year, m);
      tRev += ms.revenue;
      tExp += ms.expTotal;
      tCount += ms.confirmed.length;
      return `<tr${m === month ? ' class="total-row"' : ""}><td>${name}</td><td class="num">${ms.confirmed.length}</td>
        <td class="num">${money(ms.revenue)}</td><td class="num">${money(ms.expTotal)}</td>
        <td class="num ${ms.net > 0 ? "pos" : ms.net < 0 ? "neg" : ""}">${money(ms.net)}</td></tr>`;
    }).join("");
    $("finYearTable").innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>الشهر</th><th class="num">الحجوزات</th><th class="num">الإيرادات</th><th class="num">المصاريف</th><th class="num">الصافي</th></tr></thead>
      <tbody>${yearRows}
        <tr class="total-row"><td>المجموع</td><td class="num">${tCount}</td><td class="num">${money(tRev)}</td>
        <td class="num">${money(tExp)}</td><td class="num ${tRev - tExp >= 0 ? "pos" : "neg"}">${money(tRev - tExp)}</td></tr>
      </tbody></table></div>`;
  }

  // ---------- التقرير المالي الشهري (PDF) ----------
  // نبني التقرير في عنصر مخفي ونفتح الطباعة، ومنها "حفظ كـ PDF"
  function buildMonthReport(year, month) {
    const s = monthSummary(year, month);
    const { share, own, net } = bookingNets(s, year, month);
    const set = state.settings;
    const title = `التقرير المالي — ${MONTHS[month]} ${year}`;
    const kpi = (label, value, cls = "") => `<div class="r-kpi ${cls}"><div class="l">${label}</div><div class="v">${value}</div></div>`;
    const bookings = s.bookings.slice().sort(sortBookings);
    const expenses = s.expenses.slice().sort((a, b) => a.date.localeCompare(b.date));

    const byCat = {};
    expenses.forEach((x) => (byCat[x.category || "أخرى"] = (byCat[x.category || "أخرى"] || 0) + num(x.amount)));
    const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);

    const bookingRows = bookings
      .map((b) => {
        const ok = b.status === "confirmed";
        const exp = ok ? own(b) + share : 0;
        return `<tr${ok ? "" : ' class="r-muted"'}>
          <td>${b.date}</td><td>${esc(b.name)}</td><td>${esc(b.eventType) || "—"}</td><td>${esc(periodNames(b)) || "—"}</td>
          <td>${ok ? "مؤكد" : "غير مؤكد"}</td><td class="n">${money(b.total)}</td><td class="n">${money(paidOf(b))}</td>
          <td class="n">${money(remainingOf(b))}</td><td class="n">${ok ? money(exp) : "—"}</td>
          <td class="n">${ok ? money(net(b)) : "—"}</td></tr>`;
      })
      .join("");

    const expenseRows = expenses
      .map((x) => {
        const b = x.bookingId ? state.bookings.find((bk) => bk.id === x.bookingId) : null;
        return `<tr><td>${x.date}</td><td>${esc(x.title)}</td><td>${esc(x.category)}</td><td>${b ? esc(b.name) : "عام"}</td><td class="n">${money(x.amount)}</td></tr>`;
      })
      .join("");

    const now = new Date();
    return {
      title,
      html: `<div class="r-head">
        <div><div class="r-brand">${esc(set.name)}</div><h1>${title}</h1></div>
        <div class="r-meta">${set.phone ? `<div>${ltrPhone(set.phone)}</div>` : ""}${set.location ? `<div>${esc(set.location)}</div>` : ""}
          <div>تاريخ الإصدار: ${ymd(now.getFullYear(), now.getMonth(), now.getDate())}</div></div>
      </div>
      <div class="r-kpis">
        ${kpi("الحجوزات المؤكدة", s.confirmed.length)}
        ${kpi("إجمالي الإيرادات", money(s.revenue))}
        ${kpi("المحصّل", money(s.collected))}
        ${kpi("المتبقي على العملاء", money(s.remaining))}
        ${kpi("إجمالي المصاريف", money(s.expTotal))}
        ${kpi("صافي الربح", money(s.net), "net")}
      </div>
      ${s.pending.length ? `<p class="r-note">حجوزات غير مؤكدة: ${s.pending.length} بقيمة ${money(s.pendingValue)} (غير محسوبة ضمن الإيرادات)</p>` : ""}

      <h2>الحجوزات</h2>
      ${
        bookings.length
          ? `<table><thead><tr><th>التاريخ</th><th>العميل</th><th>المناسبة</th><th>الفترة</th><th>الحالة</th><th class="n">القيمة</th>
              <th class="n">المدفوع</th><th class="n">المتبقي</th><th class="n">المصاريف</th><th class="n">الصافي</th></tr></thead>
              <tbody>${bookingRows}
              <tr class="r-total"><td colspan="5">الإجمالي (المؤكد)</td><td class="n">${money(s.revenue)}</td><td class="n">${money(s.collected)}</td>
              <td class="n">${money(s.remaining)}</td><td class="n">${money(s.expTotal)}</td><td class="n">${money(s.net)}</td></tr></tbody></table>`
          : `<p class="r-empty">لا توجد حجوزات في هذا الشهر</p>`
      }

      <h2>المصاريف</h2>
      ${
        expenses.length
          ? `<table><thead><tr><th>التاريخ</th><th>البيان</th><th>التصنيف</th><th>الحجز</th><th class="n">المبلغ</th></tr></thead>
              <tbody>${expenseRows}<tr class="r-total"><td colspan="4">الإجمالي</td><td class="n">${money(s.expTotal)}</td></tr></tbody></table>
            <h2>المصاريف حسب التصنيف</h2>
            <table class="r-narrow"><thead><tr><th>التصنيف</th><th class="n">المبلغ</th><th class="n">النسبة</th></tr></thead>
              <tbody>${cats
                .map(([c, v]) => `<tr><td>${esc(c)}</td><td class="n">${money(v)}</td><td class="n">${s.expTotal ? Math.round((v / s.expTotal) * 100) : 0}%</td></tr>`)
                .join("")}</tbody></table>`
          : `<p class="r-empty">لا توجد مصاريف في هذا الشهر</p>`
      }
      <p class="r-foot">المصاريف العامة (غير المرتبطة بحجز) تُوزَّع بالتساوي على الحجوزات المؤكدة في الشهر.</p>`,
    };
  }

  // يطبع محتوى (تقرير أو سند) ومنه "حفظ كـ PDF". اسم الملف يُؤخذ من عنوان الصفحة
  function printDoc(fileTitle, html, kind) {
    $("printReport").innerHTML = html;
    $("printReport").dataset.kind = kind;
    const oldTitle = document.title;
    document.title = fileTitle;
    const restore = () => {
      document.title = oldTitle;
      window.removeEventListener("afterprint", restore);
    };
    window.addEventListener("afterprint", restore);
    setTimeout(() => {
      window.print();
      setTimeout(restore, 1000);
    }, 50);
  }

  // ---------- التقرير السنوي (PDF) ----------
  function buildYearReport(year) {
    const set = state.settings;
    const title = `التقرير المالي السنوي — ${year}`;
    const months = MONTHS.map((name, m) => ({ name, ...monthSummary(year, m) }));
    const sum = (k) => months.reduce((s, x) => s + x[k], 0);
    const confirmed = months.flatMap((x) => x.confirmed);
    const expenses = months.flatMap((x) => x.expenses);
    const t = {
      count: confirmed.length,
      revenue: sum("revenue"),
      collected: sum("collected"),
      remaining: sum("remaining"),
      expTotal: sum("expTotal"),
      net: sum("net"),
      pending: sum("pendingValue"),
    };
    const pct = (v, all) => (all ? `${Math.round((v / all) * 100)}%` : "0%");
    const groupBy = (items, key, val) => {
      const g = {};
      items.forEach((x) => {
        const k = key(x) || "غير محدد";
        g[k] = g[k] || { count: 0, value: 0 };
        g[k].count++;
        g[k].value += val(x);
      });
      return Object.entries(g).sort((a, b) => b[1].value - a[1].value);
    };
    const byEvent = groupBy(confirmed, (b) => b.eventType, (b) => num(b.total));
    const byService = groupBy(confirmed, (b) => b.service, (b) => num(b.total));
    const byCat = groupBy(expenses, (x) => x.category, (x) => num(x.amount));
    const byMethod = groupBy(confirmed.flatMap(paymentsOf), (p) => p.method, (p) => num(p.amount));
    const best = months.reduce((a, b) => (b.net > a.net ? b : a), months[0]);
    const kpi = (label, value, cls = "") => `<div class="r-kpi ${cls}"><div class="l">${label}</div><div class="v">${value}</div></div>`;
    const groupTable = (head, rows, total, countLabel) =>
      rows.length
        ? `<table><thead><tr><th>${head}</th><th class="n">${countLabel}</th><th class="n">المبلغ</th><th class="n">النسبة</th></tr></thead>
            <tbody>${rows
              .map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${v.count}</td><td class="n">${money(v.value)}</td><td class="n">${pct(v.value, total)}</td></tr>`)
              .join("")}</tbody></table>`
        : `<p class="r-empty">لا توجد بيانات</p>`;
    const now = new Date();
    return {
      title,
      html: `<div class="r-head">
        <div><div class="r-brand">${esc(set.name)}</div><h1>${title}</h1></div>
        <div class="r-meta">${set.phone ? `<div>${ltrPhone(set.phone)}</div>` : ""}${set.location ? `<div>${esc(set.location)}</div>` : ""}
          <div>تاريخ الإصدار: ${ymd(now.getFullYear(), now.getMonth(), now.getDate())}</div></div>
      </div>
      <div class="r-kpis">
        ${kpi("الحجوزات المؤكدة", t.count)}
        ${kpi("إجمالي الإيرادات", money(t.revenue))}
        ${kpi("المحصّل", money(t.collected))}
        ${kpi("المتبقي على العملاء", money(t.remaining))}
        ${kpi("إجمالي المصاريف", money(t.expTotal))}
        ${kpi("صافي الربح", money(t.net), "net")}
      </div>
      <p class="r-note">متوسط قيمة الحجز: ${money(t.count ? t.revenue / t.count : 0)}${
        best && best.net > 0 ? ` · أفضل شهر: ${best.name} (${money(best.net)})` : ""
      }${t.pending ? ` · حجوزات غير مؤكدة بقيمة ${money(t.pending)} غير محسوبة` : ""}</p>

      <h2>ملخص الأشهر</h2>
      <table><thead><tr><th>الشهر</th><th class="n">الحجوزات</th><th class="n">الإيرادات</th><th class="n">المحصّل</th>
        <th class="n">المتبقي</th><th class="n">المصاريف</th><th class="n">الصافي</th></tr></thead>
        <tbody>${months
          .map(
            (x) => `<tr${x.confirmed.length || x.expTotal ? "" : ' class="r-muted"'}><td>${x.name}</td><td class="n">${x.confirmed.length}</td>
              <td class="n">${money(x.revenue)}</td><td class="n">${money(x.collected)}</td><td class="n">${money(x.remaining)}</td>
              <td class="n">${money(x.expTotal)}</td><td class="n">${money(x.net)}</td></tr>`
          )
          .join("")}
          <tr class="r-total"><td>المجموع</td><td class="n">${t.count}</td><td class="n">${money(t.revenue)}</td><td class="n">${money(t.collected)}</td>
            <td class="n">${money(t.remaining)}</td><td class="n">${money(t.expTotal)}</td><td class="n">${money(t.net)}</td></tr>
        </tbody></table>

      <div class="r-cols">
        <div><h2>الحجوزات حسب نوع المناسبة</h2>${groupTable("نوع المناسبة", byEvent, t.revenue, "العدد")}</div>
        <div><h2>الحجوزات حسب نوع الخدمة</h2>${groupTable("نوع الخدمة", byService, t.revenue, "العدد")}</div>
        <div><h2>المصاريف حسب التصنيف</h2>${groupTable("التصنيف", byCat, t.expTotal, "العدد")}</div>
        <div><h2>المحصّل حسب طريقة الدفع</h2>${groupTable("طريقة الدفع", byMethod, t.collected, "الدفعات")}</div>
      </div>
      <p class="r-foot">الإيرادات = قيمة الحجوزات المؤكدة حسب شهر المناسبة. الحجوزات غير المؤكدة غير محسوبة.</p>`,
    };
  }

  $("yearReportBtn").addEventListener("click", () => {
    const { title, html } = buildYearReport(state.year);
    printDoc(`${title.replace(" — ", " ")} - DJ Remax`, html, "report");
  });

  $("reportBtn").addEventListener("click", () => {
    const { title, html } = buildMonthReport(state.year, state.month);
    printDoc(`${title.replace(" — ", " ")} - DJ Remax`, html, "report");
  });

  // ---------- سند القبض ----------
  // تفقيط: كتابة المبلغ بالحروف العربية
  const AR_ONES = ["", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة", "عشرة",
    "أحد عشر", "اثنا عشر", "ثلاثة عشر", "أربعة عشر", "خمسة عشر", "ستة عشر", "سبعة عشر", "ثمانية عشر", "تسعة عشر"];
  const AR_TENS = ["", "", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];
  const AR_HUNDREDS = ["", "مائة", "مائتان", "ثلاثمائة", "أربعمائة", "خمسمائة", "ستمائة", "سبعمائة", "ثمانمائة", "تسعمائة"];

  function below1000(n) {
    const h = Math.floor(n / 100);
    const r = n % 100;
    const rest = r < 20 ? AR_ONES[r] : [AR_ONES[r % 10], AR_TENS[Math.floor(r / 10)]].filter(Boolean).join(" و");
    return [AR_HUNDREDS[h], rest].filter(Boolean).join(" و");
  }

  function scaleWords(n, one, two, plural, single) {
    if (!n) return "";
    if (n === 1) return one;
    if (n === 2) return two;
    return `${below1000(n)} ${n <= 10 ? plural : single}`;
  }

  function numberToArabicWords(n) {
    n = Math.floor(n);
    if (n === 0) return "صفر";
    const millions = Math.floor(n / 1e6);
    const thousands = Math.floor((n % 1e6) / 1000);
    const rest = n % 1000;
    return [
      scaleWords(millions, "مليون", "مليونان", "ملايين", "مليون"),
      scaleWords(thousands, "ألف", "ألفان", "آلاف", "ألف"),
      rest ? below1000(rest) : "",
    ]
      .filter(Boolean)
      .join(" و");
  }

  function amountInWords(v) {
    const riyals = Math.floor(v);
    const halalas = Math.round((v - riyals) * 100);
    return `فقط ${numberToArabicWords(riyals)} ريال سعودي${halalas ? ` و${numberToArabicWords(halalas)} هللة` : ""} لا غير`;
  }

  function buildReceipt(b) {
    const set = state.settings;
    const paid = paidOf(b);
    const full = isFullyPaid(b);
    const pays = paymentsOf(b);
    const now = new Date();
    const issued = ymd(now.getFullYear(), now.getMonth(), now.getDate());
    const no = `${b.date.replace(/-/g, "")}-${String(b.id).slice(-4).toUpperCase()}`;
    const row = (k, v) => (v ? `<tr><th>${k}</th><td>${v}</td></tr>` : "");
    const html = `<div class="rc">
      <div class="rc-head">
        <div>
          <div class="rc-brand">${esc(set.name)}</div>
          ${set.location ? `<div class="rc-muted">${esc(set.location)}</div>` : ""}
          ${set.phone ? `<div class="rc-muted">${ltrPhone(set.phone)}</div>` : ""}
        </div>
        <div class="rc-title">
          <h1>سند قبض</h1>
          <div class="rc-kind">${full ? "سداد كامل المبلغ" : pays.length > 1 ? "دفعات مستلمة" : "دفعة عربون"}</div>
        </div>
        <div class="rc-meta">
          <div><span>رقم السند</span><b dir="ltr">${no}</b></div>
          <div><span>تاريخ الإصدار</span><b dir="ltr">${issued}</b></div>
        </div>
      </div>

      <div class="rc-amount">
        <div class="rc-amount-label">المبلغ المستلم</div>
        <div class="rc-amount-value">${money(paid)}</div>
        <div class="rc-words">${amountInWords(paid)}</div>
      </div>

      <table class="rc-table">
        ${row("استلمنا من", esc(b.name))}
        ${row("رقم الجوال", b.phone ? ltrPhone(b.phone) : "")}
        ${row("وذلك عن", `حجز خدمة ${esc(b.service || "دي جي")}${b.eventType ? ` لمناسبة ${esc(b.eventType)}` : ""}`)}
        ${row("تاريخ المناسبة", formatDateLong(b.date))}
        ${row("الفترة", periodsOf(b).map((p) => esc(periodText(p))).join("<br>"))}
        ${row("الموقع / القاعة", esc(b.venue))}
      </table>

      <h2>تفاصيل الدفع</h2>
      <table class="rc-table rc-pay">
        <tr><th>البند</th><th>التاريخ</th><th>طريقة الدفع</th><th class="n">المبلغ</th></tr>
        ${pays
          .map((p, i) => `<tr><td>${paymentLabel(i)}</td><td dir="ltr" style="text-align:right">${p.date || "—"}</td><td>${esc(p.method) || "—"}</td><td class="n">${money(p.amount)}</td></tr>`)
          .join("")}
        <tr class="rc-sum"><td colspan="3">إجمالي قيمة الحجز</td><td class="n">${money(b.total)}</td></tr>
        <tr class="rc-sum"><td colspan="3">إجمالي المدفوع</td><td class="n">${money(paid)}</td></tr>
        <tr class="rc-sum ${remainingOf(b) > 0 ? "rc-due" : "rc-done"}"><td colspan="3">المتبقي</td>
          <td class="n">${remainingOf(b) > 0 ? money(remainingOf(b)) : "تم السداد ✓"}</td></tr>
      </table>

      <div class="rc-sign">
        <div><span>المستلم</span><div class="rc-line">${esc(set.name)}</div></div>
        <div><span>التوقيع</span><div class="rc-line"></div></div>
      </div>
      <p class="rc-foot">شاكرين لكم ثقتكم، ونتمنى لكم مناسبة سعيدة 🎵</p>
    </div>`;
    return { html, file: `سند قبض ${no} - ${b.name}` };
  }

  function printReceipt(b) {
    if (!b) return;
    if (paidOf(b) <= 0) {
      toast("ما فيه مبلغ مستلم لهذا الحجز عشان نطلع له سند");
      return;
    }
    const { html, file } = buildReceipt(b);
    printDoc(file, html, "receipt");
  }

  // ---------- الإعدادات ----------
  function renderSettings() {
    const s = state.settings;
    $("setName").value = s.name;
    $("setPhone").value = s.phone;
    $("setLocation").value = s.location;
    $("setPolicy").value = s.policy;
    renderListEditors();
  }

  function listRow(value = "") {
    return `<div class="list-row"><input type="text" value="${esc(value)}" /><button type="button" class="icon-btn" data-remove-item title="حذف">×</button></div>`;
  }

  const listEditor = ({ key, label }, addLabel = "+ إضافة خيار") => `<div class="list-editor" data-list="${key}">
        ${label ? `<h4>${label}</h4>` : ""}
        <div class="list-rows">${state.settings[key].map((v) => listRow(v)).join("")}</div>
        <button type="button" class="add-item" data-add-item>${addLabel}</button>
      </div>`;

  function renderListEditors() {
    $("listEditors").innerHTML = OPTION_LISTS.map((l) => listEditor(l)).join("");
    $("servicesEditor").innerHTML = listEditor({ key: "offeredServices" }, "+ إضافة خدمة");
  }

  $("settingsForm").addEventListener("click", (e) => {
    if (e.target.closest("[data-remove-item]")) e.target.closest(".list-row").remove();
    const add = e.target.closest("[data-add-item]");
    if (add) {
      const rows = add.parentElement.querySelector(".list-rows");
      rows.insertAdjacentHTML("beforeend", listRow());
      rows.lastElementChild.querySelector("input").focus();
    }
  });

  function readListEditors() {
    const out = {};
    ALL_LISTS.forEach(({ key }) => {
      out[key] = [...document.querySelectorAll(`[data-list="${key}"] .list-row input`)]
        .map((i) => i.value.trim())
        .filter(Boolean);
    });
    return out;
  }

  $("settingsForm").addEventListener("submit", (e) => {
    e.preventDefault();
    state.settings = {
      name: $("setName").value.trim(),
      phone: $("setPhone").value.trim(),
      location: $("setLocation").value.trim(),
      policy: $("setPolicy").value,
      ...readListEditors(),
    };
    persistSettings();
    sync(() => cloud.saveSettings(state.settings));
    $("savedMsg").classList.remove("hidden");
    setTimeout(() => $("savedMsg").classList.add("hidden"), 2000);
  });

  const backupJson = () =>
    JSON.stringify({ bookings: state.bookings, expenses: state.expenses, settings: state.settings, exportedAt: new Date().toISOString() }, null, 2);

  // ---------- تذكير النسخة الاحتياطية ----------
  const BACKUP_KEY = "djremax_last_backup";
  const SNOOZE_KEY = "djremax_backup_snooze";
  const DAY_MS = 86400000;
  // بدون مزامنة نذكّر كل أسبوع، ومع المزامنة أونلاين كل شهر (احتياط إضافي)
  const backupEveryDays = () => (cloud ? 30 : 7);

  const readTime = (key) => {
    try {
      return Number(localStorage.getItem(key)) || 0;
    } catch {
      return 0;
    }
  };
  const writeTime = (key, v) => {
    try {
      localStorage.setItem(key, String(v));
    } catch {}
  };

  function sinceLabel(ts) {
    const days = Math.floor((Date.now() - ts) / DAY_MS);
    return days <= 0 ? "اليوم" : days === 1 ? "أمس" : days === 2 ? "قبل يومين" : days <= 10 ? `قبل ${days} أيام` : `قبل ${days} يوم`;
  }

  function markBackedUp() {
    writeTime(BACKUP_KEY, Date.now());
    updateBackupReminder();
  }

  function updateBackupReminder() {
    const last = readTime(BACKUP_KEY);
    const hasData = state.bookings.length > 0 || state.expenses.length > 0;
    $("backupStatus").textContent = last
      ? `آخر نسخة احتياطية: ${sinceLabel(last)} (${new Date(last).toLocaleDateString("en-CA")})`
      : "ما أخذت نسخة احتياطية من هذا الجهاز للحين.";
    $("backupStatus").classList.toggle("warn", hasData && (!last || Date.now() - last > backupEveryDays() * DAY_MS));

    const due = hasData && (!last || Date.now() - last > backupEveryDays() * DAY_MS);
    const snoozed = Date.now() < readTime(SNOOZE_KEY);
    $("backupBanner").classList.toggle("hidden", !due || snoozed);
    $("backupBannerText").textContent = last
      ? `💾 آخر نسخة احتياطية ${sinceLabel(last)}، خذ نسخة جديدة عشان ما تضيع بياناتك`
      : "💾 ما عندك نسخة احتياطية للحين، خذ نسخة عشان ما تضيع بياناتك";
  }

  function downloadBackup() {
    const blob = new Blob([backupJson()], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `djremax-backup-${todayStr()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    markBackedUp();
    toast("تم تنزيل النسخة الاحتياطية ✓ احفظها في الملفات");
  }

  $("copyBackupBtn").addEventListener("click", async () => {
    const ok = await copyText(backupJson());
    if (ok) markBackedUp();
    toast(ok ? "تم نسخ البيانات، احفظها في ملاحظة أو ملف" : "تعذّر النسخ");
  });

  $("exportBtn").addEventListener("click", downloadBackup);
  $("backupNowBtn").addEventListener("click", downloadBackup);
  $("backupLaterBtn").addEventListener("click", () => {
    writeTime(SNOOZE_KEY, Date.now() + DAY_MS); // يرجع التذكير بكرة
    updateBackupReminder();
  });

  $("importFile").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.bookings) || !Array.isArray(data.expenses)) throw new Error("bad file");
      if (!(await askConfirm("سيتم استبدال البيانات الحالية بالنسخة المستوردة. متابعة؟", "استيراد"))) return;
      state.bookings = data.bookings;
      state.expenses = data.expenses;
      state.settings = normalizeSettings(data.settings);
      persistBookings();
      persistExpenses();
      persistSettings();
      sync(() => cloud.replaceAll(state));
      toast("تم استيراد النسخة ✓");
      render();
    } catch {
      toast("الملف غير صالح");
    }
  });

  // ---------- المزامنة أونلاين ----------
  let syncing = 0;

  function setSyncStatus(kind) {
    const el = $("syncStatus");
    if (!cloud) return;
    const labels = { saving: "جاري الحفظ…", ok: "محفوظ أونلاين ✓", error: "غير محفوظ أونلاين", loading: "جاري التحميل…" };
    el.textContent = labels[kind];
    el.className = `sync-pill ${kind}`;
  }

  function isDirty() {
    try {
      return localStorage.getItem(DIRTY_KEY) === "1";
    } catch {
      return false;
    }
  }
  function setDirty(v) {
    try {
      if (v) localStorage.setItem(DIRTY_KEY, "1");
      else localStorage.removeItem(DIRTY_KEY);
    } catch {}
  }

  // كل تعديل يُحفظ على الجهاز أولًا ثم يُرسل أونلاين. لو فشل الإرسال، نرفع النسخة الكاملة في المزامنة القادمة.
  function sync(fn) {
    if (!cloud) return;
    syncing++;
    setSyncStatus("saving");
    fn()
      .then(() => {
        if (!isDirty()) setSyncStatus("ok");
      })
      .catch((err) => {
        console.error(err);
        setDirty(true);
        setSyncStatus("error");
        toast("تعذّر الحفظ أونلاين، بيتم الرفع تلقائيًا لما يرجع الاتصال");
      })
      .finally(() => syncing--);
  }

  function applyData(data) {
    state.bookings = data.bookings;
    state.expenses = data.expenses;
    state.settings = normalizeSettings(data.settings);
    persistBookings();
    persistExpenses();
    persistSettings();
  }

  async function loadFromCloud() {
    if (syncing) return;
    setSyncStatus("loading");
    try {
      if (isDirty()) {
        await cloud.replaceAll(state);
        setDirty(false);
      }
      const data = await cloud.fetchAll();
      const cloudEmpty = !data.bookings.length && !data.expenses.length && !data.settings;
      const localHasData = state.bookings.length || state.expenses.length;
      if (cloudEmpty && localHasData) {
        if (await askConfirm("عندك بيانات محفوظة على هذا الجهاز. تبي ترفعها لحسابك أونلاين؟", "رفع البيانات")) {
          await cloud.replaceAll(state);
          setSyncStatus("ok");
          render();
          return;
        }
      }
      applyData(data);
      setSyncStatus("ok");
      render();
    } catch (err) {
      console.error(err);
      setSyncStatus("error");
      toast("تعذّر تحميل البيانات أونلاين، المعروض هو آخر نسخة على الجهاز");
    }
  }

  function renderAccount(sess) {
    if (!cloud) {
      $("accountInfo").textContent = "البيانات محفوظة على هذا الجهاز فقط. للمزامنة بين الأجهزة، اربط Firebase في ملف config.js.";
      return;
    }
    $("accountInfo").textContent = sess ? `مسجّل دخول بـ ${sess.user.email}. بياناتك تتزامن بين كل أجهزتك.` : "";
    $("signOutBtn").classList.toggle("hidden", !sess);
    $("syncNowBtn").classList.toggle("hidden", !sess);
  }

  function showLogin(show) {
    $("loginScreen").classList.toggle("hidden", !show);
    if (show) setTimeout(() => $("loginEmail").focus(), 50);
  }

  $("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("loginError").classList.add("hidden");
    $("loginBtn").disabled = true;
    try {
      await cloud.signIn($("loginEmail").value.trim(), $("loginPassword").value);
      $("loginPassword").value = "";
      showLogin(false);
      renderAccount(await cloud.session());
      await loadFromCloud();
    } catch (err) {
      $("loginError").textContent = /invalid|wrong-password|user-not-found/i.test(`${err.code} ${err.message}`)
        ? "البريد أو كلمة المرور غير صحيحة"
        : "تعذّر تسجيل الدخول، تأكد من الاتصال بالإنترنت";
      $("loginError").classList.remove("hidden");
    } finally {
      $("loginBtn").disabled = false;
    }
  });

  $("signOutBtn").addEventListener("click", async () => {
    if (!(await askConfirm("تسجيل الخروج من هذا الجهاز؟", "خروج"))) return;
    await cloud.signOut();
    // نمسح النسخة المحلية عشان ما تبقى بيانات العملاء على الجهاز
    applyData({ bookings: [], expenses: [], settings: null });
    setDirty(false);
    render();
    showLogin(true);
  });

  $("syncNowBtn").addEventListener("click", loadFromCloud);

  document.addEventListener("visibilitychange", async () => {
    if (!cloud || document.visibilityState !== "visible") return;
    const anyOpen = [...document.querySelectorAll(".overlay")].some((o) => !o.classList.contains("hidden"));
    if (!anyOpen && (await cloud.session())) loadFromCloud();
  });

  // ---------- التحديثات ----------
  const APP_VERSION = document.querySelector('meta[name="app-version"]')?.content || "";
  const isDeployed = APP_VERSION && !APP_VERSION.startsWith("__");
  const appUrl = location.origin + location.pathname.replace(/index\.html$/, "");
  let latestVersion = null;
  let lastCheck = 0;

  // إعادة تحميل مع تجاوز الكاش، عشان نجيب آخر نسخة من الملفات
  function hardReload() {
    $("refreshBtn").classList.add("spinning");
    location.replace(`${appUrl}?r=${Date.now()}`);
  }
  $("refreshBtn").addEventListener("click", hardReload);
  document.querySelectorAll("[data-apply-update]").forEach((b) => b.addEventListener("click", hardReload));

  function renderUpdateState(checking = false) {
    const hasUpdate = Boolean(latestVersion && latestVersion !== APP_VERSION);
    const ltr = (v) => `<bdi dir="ltr">${esc(v)}</bdi>`;
    $("versionPill").innerHTML = isDeployed ? `الإصدار ${ltr(APP_VERSION)}` : "نسخة تجريبية";
    const st = $("updateStatus");
    st.classList.toggle("new", hasUpdate);
    if (!isDeployed) st.textContent = "البحث عن التحديثات يشتغل في النسخة المنشورة على الموقع.";
    else if (checking) st.textContent = "جاري البحث عن تحديث…";
    else if (hasUpdate) st.innerHTML = `🎉 في تحديث جديد (${ltr(latestVersion)}). اضغط "تحديث التطبيق الآن".`;
    else if (latestVersion) st.textContent = "✓ عندك آخر إصدار.";
    else st.textContent = "";
    document.querySelectorAll("[data-apply-update]").forEach((b) => {
      if (b.closest("#updatesCard")) b.classList.toggle("hidden", !hasUpdate);
    });
    $("updateBanner").classList.toggle("hidden", !hasUpdate);
    $("settingsDot").classList.toggle("hidden", !hasUpdate);
  }

  async function checkForUpdate(manual = false) {
    if (!isDeployed) {
      renderUpdateState();
      return;
    }
    lastCheck = Date.now();
    if (manual) renderUpdateState(true);
    try {
      const res = await fetch(`version.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) throw new Error(res.status);
      latestVersion = (await res.json()).version;
    } catch {
      if (manual) toast("تعذّر البحث عن تحديث، تأكد من الاتصال");
    }
    renderUpdateState();
  }

  $("checkUpdateBtn").addEventListener("click", () => checkForUpdate(true));
  $("appLink").value = appUrl;
  $("copyLinkBtn").addEventListener("click", async () => {
    toast((await copyText(appUrl)) ? "تم نسخ رابط التطبيق ✓" : "تعذّر النسخ");
  });
  const installed = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  $("installedMsg").classList.toggle("hidden", !installed);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && Date.now() - lastCheck > 5 * 60 * 1000) checkForUpdate();
  });

  // نشيل ?r= من الرابط بعد التحديث
  if (location.search.includes("r=")) history.replaceState(null, "", appUrl);
  checkForUpdate();

  // ---------- البداية ----------
  let startPage = "bookings";
  try {
    startPage = localStorage.getItem("djremax_page") || "bookings";
  } catch {}
  setPage(PAGE_TITLES[startPage] ? startPage : "bookings");

  (async () => {
    if (!cloud) {
      renderAccount(null);
      return;
    }
    $("syncStatus").classList.remove("hidden");
    const sess = await cloud.session().catch(() => null);
    renderAccount(sess);
    if (sess) loadFromCloud();
    else showLogin(true);
  })();
})();
