(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const form = $("incomeForm"), dateInput = $("incomeDate"), amountInput = $("incomeAmount"), noteInput = $("incomeNote"), monthFilter = $("monthFilter");
  const CONFIG_KEY = "income-tracker-worker-config-v1", SESSION_KEY = "income-tracker-worker-session-v1";
  let entries = [], editingId = null, toastTimer, sessionToken = sessionStorage.getItem(SESSION_KEY) || "";
  let config = loadConfig();
  const todayISO = () => { const n=new Date(), l=new Date(n.getTime()-n.getTimezoneOffset()*60000); return l.toISOString().slice(0,10); };
  const monthISO = (d=new Date()) => { const l=new Date(d.getTime()-d.getTimezoneOffset()*60000); return l.toISOString().slice(0,7); };
  const money = v => new Intl.NumberFormat("ru-RU",{style:"currency",currency:"RUB",maximumFractionDigits:2}).format(v);
  const formatDate = iso => { const [y,m,d]=iso.split("-").map(Number); return new Intl.DateTimeFormat("ru-RU",{day:"2-digit",month:"2-digit",year:"numeric"}).format(new Date(y,m-1,d)); };
  const monthName = iso => { if(!iso)return ""; const [y,m]=iso.split("-").map(Number); return new Intl.DateTimeFormat("ru-RU",{month:"long",year:"numeric"}).format(new Date(y,m-1,1)); };
  function loadConfig(){try{return JSON.parse(localStorage.getItem(CONFIG_KEY)||"{}");}catch{return {};}}
  function saveConfig(){ config={workerUrl:$("workerUrl").value.trim().replace(/\\/+$/,"")}; localStorage.setItem(CONFIG_KEY,JSON.stringify(config)); showToast("Адрес Worker сохранён"); }
  function valid(e){return e&&typeof e.id==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(e.date)&&Number.isFinite(Number(e.amount))&&Number(e.amount)>0;}
  function normalizeSheetDate(value){
    if(typeof value==="number"&&Number.isFinite(value)){const d=new Date(Date.UTC(1899,11,30)+Math.round(value)*86400000);return d.toISOString().slice(0,10);}
    const text=String(value||"").trim();
    if(/^\d{4}-\d{2}-\d{2}$/.test(text))return text;
    const match=text.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
    if(match)return `${match[3]}-${match[2].padStart(2,"0")}-${match[1].padStart(2,"0")}`;
    return text;
  }
  function showToast(msg){const t=$("toast");t.textContent=msg;t.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove("show"),2600);}
  function setStatus(msg,kind=""){const el=$("connectionStatus");el.innerHTML="<span></span> "+msg;el.className="local-badge "+kind;}
  function setHint(msg){$("syncHint").textContent=msg;}
  function plural(n,a,b,c){const x=n%10,y=n%100;return x===1&&y!==11?a:x>=2&&x<=4&&(y<12||y>14)?b:c;}
  function sum(a){return a.reduce((s,e)=>s+Number(e.amount),0);}
  function selectedEntries(){const m=monthFilter.value;return entries.filter(e=>!m||e.date.startsWith(m)).sort((a,b)=>b.date.localeCompare(a.date)||Number(b.createdAt||0)-Number(a.createdAt||0));}

  function workerBase(){return (config.workerUrl||"").replace(/\\/+$/,"");}
  async function api(path,options={}){
    if(!workerBase())throw new Error("Сначала укажи URL Cloudflare Worker и сохрани настройки.");
    const headers={"Content-Type":"application/json",...(options.headers||{})};
    if(sessionToken)headers.Authorization="Bearer "+sessionToken;
    const r=await fetch(workerBase()+path,{...options,headers}),d=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(d.error||"Ошибка Worker: "+r.status);
    return d;
  }
  function connectGoogle(){
    if(!workerBase()){$("setupContent").classList.remove("hidden");setHint("Сначала укажи URL Cloudflare Worker.");return;}
    location.href=workerBase()+"/auth/start";
  }
  async function handleLoginReturn(){
    const p=new URLSearchParams(location.search),code=p.get("login_code"),err=p.get("oauth_error");
    if(err){history.replaceState({},"",location.pathname);setStatus("Ошибка входа","error");setHint("Google OAuth: "+err);return;}
    if(!code)return;
    history.replaceState({},"",location.pathname);setStatus("Завершаю подключение…","connected");
    try{const d=await api("/auth/exchange",{method:"POST",body:JSON.stringify({code})});sessionToken=d.sessionToken;sessionStorage.setItem(SESSION_KEY,sessionToken);await syncFromSheet();}
    catch(e){sessionToken="";sessionStorage.removeItem(SESSION_KEY);setStatus("Ошибка подключения","error");setHint(e.message);showToast(e.message);}
  }
  async function syncFromSheet(){
    try{setHint("Загружаю записи из Google Таблицы…");const d=await api("/api/rows");entries=(d.rows||[]).filter(valid);setStatus("Синхронизировано","connected");setHint("Получено записей: "+entries.length+". Обновлено: "+new Date().toLocaleTimeString("ru-RU"));render();}
    catch(e){if(/сессия|session|401/i.test(e.message)){sessionToken="";sessionStorage.removeItem(SESSION_KEY);}setStatus("Ошибка синхронизации","error");setHint(e.message);showToast(e.message);}
  }
  async function appendEntry(entry){return api("/api/append",{method:"POST",body:JSON.stringify(entry)});}
  async function updateEntry(entry){return api("/api/update",{method:"POST",body:JSON.stringify(entry)});}
  async function deleteEntryFromSheet(id){return api("/api/delete",{method:"POST",body:JSON.stringify({id})});}
  function render(){
    const m=monthFilter.value||monthISO(), monthEntries=entries.filter(e=>e.date.startsWith(m)), today=entries.filter(e=>e.date===todayISO());
    $("monthTotal").textContent=money(sum(monthEntries));$("monthLabel").textContent=monthName(m);$("todayTotal").textContent=money(sum(today));$("entryCount").textContent=String(entries.length);
    const filtered=selectedEntries();$("filteredCount").textContent=`${filtered.length} ${plural(filtered.length,"запись","записи","записей")}`;$("filteredTotal").textContent=`Итого: ${money(sum(filtered))}`;
    renderRows(filtered);renderChart(m,monthEntries);renderCalendar(m,monthEntries);
  }
  function renderRows(items){
    const tbody=$("incomeRows");tbody.replaceChildren();if(!items.length){const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=4;td.className="empty-state";td.textContent="За выбранный период записей нет.";tr.append(td);tbody.append(tr);return;}
    for(const e of items){const tr=document.createElement("tr"),d=document.createElement("td"),n=document.createElement("td"),a=document.createElement("td"),act=document.createElement("td"),wrap=document.createElement("div");d.textContent=formatDate(e.date);n.textContent=e.note||"—";a.className="amount";a.textContent=money(e.amount);wrap.className="row-actions";
      const edit=document.createElement("button");edit.className="small-action";edit.textContent="Изменить";edit.type="button";edit.onclick=()=>beginEdit(e.id);
      const del=document.createElement("button");del.className="small-action delete";del.textContent="Удалить";del.type="button";del.onclick=()=>removeEntry(e.id);
      wrap.append(edit,del);act.append(wrap);tr.append(d,n,a,act);tbody.append(tr);}
  }
  function renderChart(month,items){const chart=$("chart");chart.replaceChildren();$("chartPeriod").textContent=monthName(month);const [y,m]=month.split("-").map(Number),days=new Date(y,m,0).getDate(),daily=Array(days).fill(0);items.forEach(e=>daily[Number(e.date.slice(8,10))-1]+=Number(e.amount));const max=Math.max(...daily,1);if(!items.length){const p=document.createElement("p");p.className="empty-chart";p.textContent="Добавьте доходы, чтобы увидеть график.";chart.append(p);return;}daily.forEach((v,i)=>{const item=document.createElement("div"),bar=document.createElement("div"),label=document.createElement("span");item.className="bar-item";item.title=`${i+1} число: ${money(v)}`;bar.className="bar";bar.style.height=`${v?Math.max(3,v/max*100):1}%`;if(!v)bar.style.opacity=".13";label.className="bar-label";label.textContent=String(i+1);item.append(bar,label);chart.append(item);});}
  function compactMoney(v){if(v>=1000000)return `${(v/1000000).toFixed(1).replace(".",",")} млн`;if(v>=10000)return `${Math.round(v/1000)} тыс.`;return new Intl.NumberFormat("ru-RU",{maximumFractionDigits:0}).format(v);}
  function renderCalendar(month,items){const cal=$("calendar");cal.replaceChildren();const [y,m]=month.split("-").map(Number),first=new Date(y,m-1,1),days=new Date(y,m,0).getDate(),offset=(first.getDay()+6)%7,totals=new Map();items.forEach(e=>totals.set(e.date,(totals.get(e.date)||0)+Number(e.amount)));for(let i=0;i<offset;i++){const b=document.createElement("div");b.className="calendar-day empty";cal.append(b);}for(let d=1;d<=days;d++){const iso=`${y}-${String(m).padStart(2,"0")}-${String(d).padStart(2,"0")}`,v=totals.get(iso)||0,c=document.createElement("div"),num=document.createElement("span");c.className="calendar-day";if(v)c.classList.add("has-income");if(iso===todayISO())c.classList.add("today");c.title=v?`${formatDate(iso)} — ${money(v)}`:formatDate(iso);num.className="day-number";num.textContent=String(d);c.append(num);if(v){const s=document.createElement("span");s.className="day-income";s.textContent=compactMoney(v)+" ₽";c.append(s);}cal.append(c);}}
  function resetForm(){editingId=null;form.reset();dateInput.value=todayISO();$("submitButton").textContent="Добавить доход";$("cancelEdit").classList.add("hidden");$("formHint").textContent="Запись будет сохранена в подключённой Google Таблице.";}
  function beginEdit(id){const e=entries.find(x=>x.id===id);if(!e)return;editingId=id;dateInput.value=e.date;amountInput.value=e.amount;noteInput.value=e.note||"";$("submitButton").textContent="Сохранить изменения";$("cancelEdit").classList.remove("hidden");form.scrollIntoView({behavior:"smooth",block:"center"});amountInput.focus();}
  async function removeEntry(id){if(!confirm("Удалить запись из Google Таблицы?"))return;try{await deleteEntryFromSheet(id);await syncFromSheet();showToast("Запись удалена из таблицы");if(editingId===id)resetForm();}catch(e){setHint(e.message);showToast(e.message);}}
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if(!sessionToken){showToast("Сначала подключи Google");return;}
    const date=dateInput.value,amount=Number(amountInput.value),note=noteInput.value.trim(),old=entries.find(e=>e.id===editingId);
    if(!date||!Number.isFinite(amount)||amount<=0){alert("Укажи корректную дату и сумму больше нуля.");return;}
    const button=$("submitButton");button.disabled=true;
    try{
      const entry={id:editingId||crypto.randomUUID(),date,amount,note,createdAt:old?.createdAt||Date.now()};
      if(editingId)await updateEntry(entry);else await appendEntry(entry);
      monthFilter.value=date.slice(0,7);resetForm();await syncFromSheet();showToast(old?"Изменения сохранены":"Доход добавлен");
    }catch(e){setHint(e.message);showToast(e.message);}finally{button.disabled=false;}
  });
  $("cancelEdit").onclick=resetForm;monthFilter.onchange=render;
  $("saveConfig").onclick=saveConfig;$("connectGoogle").onclick=connectGoogle;$("syncNow").onclick=()=>sessionToken?syncFromSheet():connectGoogle();
  $("toggleSetup").onclick=()=>{const c=$("setupContent"),hidden=c.classList.toggle("hidden");$("toggleSetup").textContent=hidden?"Показать настройки":"Скрыть настройки";};
  $("exportCsv").onclick=()=>{const list=selectedEntries();if(!list.length){showToast("Нет записей для экспорта");return;}const rows=[["Дата","Сумма (RUB)","Комментарий"],...list.map(e=>[e.date,String(e.amount),e.note||""])],csv="\uFEFF"+rows.map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(";")).join("\r\n"),blob=new Blob([csv],{type:"text/csv;charset=utf-8;"}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=`dohody-${monthFilter.value||"vse"}.csv`;document.body.append(a);a.click();a.remove();URL.revokeObjectURL(url);};
  $("clearAll").onclick=async()=>{if(!entries.length)return;if(!confirm("Удалить ВСЕ записи из Google Таблицы? Это действие нельзя отменить."))return;try{const meta=await api("");const sh=(meta.sheets||[]).find(s=>s.properties?.title===sheetTitle);if(!sh)throw new Error("Лист не найден");const last=entries.reduce((max,e)=>Math.max(max,e.sheetRow||1),1);if(last>1)await api(":batchUpdate",{method:"POST",body:JSON.stringify({requests:[{deleteDimension:{range:{sheetId:sh.properties.sheetId,dimension:"ROWS",startIndex:1,endIndex:last}}}]})});await syncFromSheet();showToast("Все записи удалены");}catch(e){setHint(e.message);showToast(e.message);}};
  $("workerUrl").value=config.workerUrl||"";dateInput.value=todayISO();monthFilter.value=monthISO();render();setStatus("Не подключено");handleLoginReturn();if(sessionToken)syncFromSheet();
})();
