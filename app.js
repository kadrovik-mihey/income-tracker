(() => {
  "use strict";

  const STORAGE_KEY = "personal-income-tracker-v1";
  const $ = (id) => document.getElementById(id);
  const form = $("incomeForm");
  const dateInput = $("incomeDate");
  const amountInput = $("incomeAmount");
  const noteInput = $("incomeNote");
  const monthFilter = $("monthFilter");
  let entries = loadEntries();
  let editingId = null;
  let toastTimer;

  const todayISO = () => {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  };
  const monthISO = (date = new Date()) => {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 7);
  };
  const money = (value) => new Intl.NumberFormat("ru-RU", {
    style: "currency", currency: "RUB", maximumFractionDigits: 2
  }).format(value);
  const formatDate = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" })
      .format(new Date(y, m - 1, d));
  };
  const monthName = (iso) => {
    if (!iso) return "";
    const [y, m] = iso.split("-").map(Number);
    return new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric" }).format(new Date(y, m - 1, 1));
  };

  function loadEntries() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed.filter(isValidEntry) : [];
    } catch (error) {
      console.error("Не удалось прочитать данные:", error);
      return [];
    }
  }
  function isValidEntry(item) {
    return item && typeof item.id === "string" &&
      typeof item.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.date) &&
      Number.isFinite(Number(item.amount)) && Number(item.amount) > 0;
  }
  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
      return true;
    } catch (error) {
      alert("Не удалось сохранить данные. Возможно, в браузере закончилось место или отключено локальное хранилище.");
      console.error(error);
      return false;
    }
  }
  function showToast(message) {
    const toast = $("toast");
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2200);
  }
  function selectedEntries() {
    const month = monthFilter.value;
    return entries.filter((entry) => !month || entry.date.startsWith(month))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  }
  function sum(items) {
    return items.reduce((total, item) => total + Number(item.amount), 0);
  }

  function render() {
    const month = monthFilter.value || monthISO();
    const monthEntries = entries.filter((entry) => entry.date.startsWith(month));
    const todayEntries = entries.filter((entry) => entry.date === todayISO());
    $("monthTotal").textContent = money(sum(monthEntries));
    $("monthLabel").textContent = monthName(month);
    $("todayTotal").textContent = money(sum(todayEntries));
    $("entryCount").textContent = String(entries.length);

    const filtered = selectedEntries();
    $("filteredCount").textContent = `${filtered.length} ${plural(filtered.length, "запись", "записи", "записей")}`;
    $("filteredTotal").textContent = `Итого: ${money(sum(filtered))}`;
    renderRows(filtered);
    renderChart(month, monthEntries);
    renderCalendar(month, monthEntries);
  }

  function plural(n, one, few, many) {
    const mod10 = n % 10, mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }

  function renderRows(items) {
    const tbody = $("incomeRows");
    tbody.replaceChildren();
    if (!items.length) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 4;
      td.className = "empty-state";
      td.textContent = "За выбранный период записей нет.";
      tr.append(td); tbody.append(tr); return;
    }
    for (const entry of items) {
      const tr = document.createElement("tr");
      const date = document.createElement("td"); date.textContent = formatDate(entry.date);
      const note = document.createElement("td"); note.textContent = entry.note || "—";
      const amount = document.createElement("td"); amount.className = "amount"; amount.textContent = money(Number(entry.amount));
      const actions = document.createElement("td");
      const actionWrap = document.createElement("div"); actionWrap.className = "row-actions";
      const edit = document.createElement("button"); edit.className = "small-action"; edit.type = "button"; edit.textContent = "Изменить";
      edit.addEventListener("click", () => beginEdit(entry.id));
      const remove = document.createElement("button"); remove.className = "small-action delete"; remove.type = "button"; remove.textContent = "Удалить";
      remove.addEventListener("click", () => removeEntry(entry.id));
      actionWrap.append(edit, remove); actions.append(actionWrap);
      tr.append(date, note, amount, actions); tbody.append(tr);
    }
  }


  function compactMoney(value) {
    if (value >= 1000000) return `${(value / 1000000).toFixed(1).replace(".", ",")} млн`;
    if (value >= 10000) return `${Math.round(value / 1000)} тыс.`;
    return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(value);
  }

  function renderCalendar(month, items) {
    const calendar = $("calendar");
    calendar.replaceChildren();
    const [year, monthNum] = month.split("-").map(Number);
    const firstDay = new Date(year, monthNum - 1, 1);
    const daysInMonth = new Date(year, monthNum, 0).getDate();
    const mondayOffset = (firstDay.getDay() + 6) % 7;
    const dailyTotals = new Map();
    items.forEach((entry) => {
      dailyTotals.set(entry.date, (dailyTotals.get(entry.date) || 0) + Number(entry.amount));
    });

    for (let i = 0; i < mondayOffset; i++) {
      const blank = document.createElement("div");
      blank.className = "calendar-day empty";
      blank.setAttribute("aria-hidden", "true");
      calendar.append(blank);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${year}-${String(monthNum).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const total = dailyTotals.get(iso) || 0;
      const cell = document.createElement("div");
      cell.className = "calendar-day";
      if (total > 0) cell.classList.add("has-income");
      if (iso === todayISO()) cell.classList.add("today");
      cell.title = total > 0 ? `${formatDate(iso)} — ${money(total)}` : formatDate(iso);

      const number = document.createElement("span");
      number.className = "day-number";
      number.textContent = String(day);
      cell.append(number);

      if (total > 0) {
        const income = document.createElement("span");
        income.className = "day-income";
        income.textContent = `${compactMoney(total)} ₽`;
        cell.append(income);
      }
      calendar.append(cell);
    }
  }

  function renderChart(month, items) {
    const chart = $("chart");
    chart.replaceChildren();
    $("chartPeriod").textContent = monthName(month);
    const [year, monthNum] = month.split("-").map(Number);
    const days = new Date(year, monthNum, 0).getDate();
    const daily = Array(days).fill(0);
    items.forEach((entry) => { daily[Number(entry.date.slice(8, 10)) - 1] += Number(entry.amount); });
    const max = Math.max(...daily, 1);
    if (!items.length) {
      const empty = document.createElement("p"); empty.className = "empty-chart";
      empty.textContent = "Добавьте доходы, чтобы увидеть график."; chart.append(empty); return;
    }
    daily.forEach((value, index) => {
      const item = document.createElement("div"); item.className = "bar-item";
      item.title = `${index + 1} число: ${money(value)}`;
      const bar = document.createElement("div"); bar.className = "bar";
      bar.style.height = `${value ? Math.max(3, value / max * 100) : 1}%`;
      if (!value) bar.style.opacity = ".13";
      const label = document.createElement("span"); label.className = "bar-label"; label.textContent = String(index + 1);
      item.append(bar, label); chart.append(item);
    });
  }

  function resetForm() {
    editingId = null;
    form.reset();
    dateInput.value = todayISO();
    $("submitButton").textContent = "Добавить доход";
    $("cancelEdit").classList.add("hidden");
    $("formHint").textContent = "Запись сохранится в памяти этого браузера на этом устройстве.";
  }
  function beginEdit(id) {
    const entry = entries.find((item) => item.id === id);
    if (!entry) return;
    editingId = id;
    dateInput.value = entry.date;
    amountInput.value = entry.amount;
    noteInput.value = entry.note || "";
    $("submitButton").textContent = "Сохранить изменения";
    $("cancelEdit").classList.remove("hidden");
    $("formHint").textContent = "Режим редактирования: измените поля и сохраните запись.";
    form.scrollIntoView({ behavior: "smooth", block: "center" });
    amountInput.focus();
  }
  function removeEntry(id) {
    if (!confirm("Удалить эту запись о доходе?")) return;
    entries = entries.filter((item) => item.id !== id);
    if (save()) { render(); showToast("Запись удалена"); }
    if (editingId === id) resetForm();
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const date = dateInput.value;
    const amount = Number(amountInput.value);
    const note = noteInput.value.trim();
    if (!date || !Number.isFinite(amount) || amount <= 0) {
      alert("Укажите корректную дату и сумму больше нуля.");
      return;
    }
    const wasEditing = Boolean(editingId);
    if (editingId) {
      const index = entries.findIndex((item) => item.id === editingId);
      if (index >= 0) entries[index] = { ...entries[index], date, amount, note };
    } else {
      entries.push({ id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`, date, amount, note, createdAt: Date.now() });
    }
    if (save()) {
      monthFilter.value = date.slice(0, 7);
      resetForm(); render(); showToast(wasEditing ? "Изменения сохранены" : "Доход добавлен");
    }
  });

  $("cancelEdit").addEventListener("click", resetForm);
  monthFilter.addEventListener("change", render);
  $("exportCsv").addEventListener("click", () => {
    const items = selectedEntries();
    if (!items.length) { showToast("Нет записей для экспорта"); return; }
    const rows = [["Дата", "Сумма (RUB)", "Комментарий"], ...items.map((e) => [e.date, String(e.amount), e.note || ""])];
    const csv = "\uFEFF" + rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `dohody-${monthFilter.value || "vse"}.csv`;
    document.body.append(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    showToast("CSV-файл подготовлен");
  });
  $("clearAll").addEventListener("click", () => {
    if (!entries.length) { showToast("Данных пока нет"); return; }
    if (!confirm("Удалить ВСЕ записи? Это действие нельзя отменить. Рекомендуем сначала экспортировать CSV.")) return;
    entries = [];
    if (save()) { resetForm(); render(); showToast("Все записи удалены"); }
  });

  dateInput.value = todayISO();
  monthFilter.value = monthISO();
  render();
})();
