(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const form = $("incomeForm"), dateInput = $("incomeDate"), amountInput = $("incomeAmount"), noteInput = $("incomeNote"), monthFilter = $("monthFilter");
  const CONFIG_KEY = "income-tracker-google-config-v1";
  let entries = [], editingId = null, toastTimer, tokenClient = null, accessToken = null, tokenExpiry = 0, sheetTitle = "Доходы";
  let config = loadConfig();
  const todayISO = () => { const n=new Date(), l=new Date(n.getTime()-n.getTimezoneOffset()*60000); return l.toISOString().slice(0,10); };
  const monthISO = (d=new Date()) => { const l=new Date(d.getTime()-d.getTimezoneOffset()*60000); return l.toISOString().slice(0,7); };
  const money = v => new Intl.NumberFormat("ru-RU",{style:"currency",currency:"RUB",maximumFractionDigits:2}).format(v);
  const formatDate = iso => { const [y,m,d]=iso.split("-").map(Number); return new Intl.DateTimeFormat("ru-RU",{day:"2-digit",month:"2-digit",year:"numeric"}).format(new Date(y,m-1,d)); };
  const monthName = iso => { if(!iso)return ""; const [y,m]=iso.split("-").map(Number); return new Intl.DateTimeFormat("ru-RU",{month:"long",year:"numeric"}).format(new Date(y,m-1,1)); };
  function loadConfig(){try{return JSON.parse(localStorage.getItem(CONFIG_KEY)||"{}");}catch{return {};}}
  function saveConfig(){ config={clientId:$("clientId").value.trim(),spreadsheetId:$("spreadsheetId").value.trim()}; localStorage.setItem(CONFIG_KEY,JSON.stringify(config)); showToast("Настройки сохранены"); }
  function valid(e){return e&&typeof e.id==="string"&&e.id.trim().length>0&&/^\d{4}-\d{2}-\d{2}$/.test(e.date)&&Number.isFinite(Number(e.amount))&&Number(e.amount)>0;}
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

  function initGoogle(){
    if(!window.google?.accounts?.oauth2){setStatus("Google API не загрузился","error");setHint("Не загружена библиотека Google Identity Services. Открой сайт в Safari/Chrome и проверь блокировку сторонних скриптов.");return;}
    try {
      tokenClient=google.accounts.oauth2.initTokenClient({
        client_id:config.clientId,
        scope:"https://www.googleapis.com/auth/spreadsheets",
        callback:async response=>{
          if(response.error){
            accessToken=null;
            setStatus("Ошибка авторизации","error");
            setHint("Google вернул ошибку OAuth: "+response.error+". Проверь Test users и OAuth Client ID.");
            return;
          }
          if(!response.access_token){
            accessToken=null;
            setStatus("Токен не получен","error");
            setHint("Google завершил окно авторизации, но не вернул access_token. Попробуй Safari или Chrome.");
            return;
          }
          accessToken=response.access_token;
          tokenExpiry=Date.now()+Number(response.expires_in||3600)*1000;
          setStatus("Токен получен — проверяю таблицу…","connected");
          setHint("Авторизация Google успешна. Проверяю доступ к указанной таблице…");
          await syncFromSheet();
        },
        error_callback:error=>{
          accessToken=null;
          const type=error?.type||"unknown";
          setStatus("Окно Google не завершено","error");
          setHint("Google OAuth: "+type+". Если окно закрылось или браузер блокирует popup, открой сайт в Safari/Chrome и повтори подключение.");
        }
      });
    } catch(error) {
      tokenClient=null;
      setStatus("Не удалось запустить Google","error");
      setHint("Ошибка инициализации Google OAuth: "+(error?.message||String(error)));
    }
  }
  function connectGoogle(){
    if(!config.clientId||!config.spreadsheetId){setHint("Сначала заполни OAuth Client ID и Spreadsheet ID и нажми «Сохранить настройки».");$("setupContent").classList.remove("hidden");return;}
    initGoogle();
    if(!tokenClient){setHint("Не удалось загрузить или запустить Google Identity Services. Открой сайт в Safari/Chrome.");return;}
    setStatus("Ожидаю ответ Google…");
    setHint("Заверши вход в Google. Не закрывай вкладку сайта, пока не вернёшься из окна авторизации.");
    try {
      tokenClient.requestAccessToken({prompt:"consent"});
    } catch(error) {
      setStatus("Не удалось открыть Google","error");
      setHint("Браузер не открыл окно авторизации: "+(error?.message||String(error)));
    }
  }
  async function api(path, options={}){
    if(!accessToken||Date.now()>tokenExpiry-30000)throw new Error("Сеанс Google истёк. Нажми «Подключить Google» ещё раз.");
    const response=await fetch("https://sheets.googleapis.com/v4/spreadsheets/"+encodeURIComponent(config.spreadsheetId)+path,{...options,headers:{Authorization:"Bearer "+accessToken,"Content-Type":"application/json",...(options.headers||{})}});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.error?.message||`Ошибка Google Sheets API: ${response.status}`);
    return data;
  }
  async function ensureSheetIds(rows){
    if(!rows.length){
      await api(\`/values/\${encodeURIComponent(sheetTitle+"!A1:E1")}?valueInputOption=RAW\`,{method:"PUT",body:JSON.stringify({values:[["id","date","amount","note","createdAt"]]})});
      return [["id","date","amount","note","createdAt"]];
    }
    let headers=rows[0].map(v=>String(v).trim());
    if(!headers.includes("id")){
      const meta=await api("");
      const sheet=(meta.sheets||[]).find(x=>x.properties?.title===sheetTitle);
      if(!sheet)throw new Error(\`В таблице нет листа «\${sheetTitle}».\`);
      await api(":batchUpdate",{method:"POST",body:JSON.stringify({requests:[{insertDimension:{range:{sheetId:sheet.properties.sheetId,dimension:"COLUMNS",startIndex:0,endIndex:1},inheritFromBefore:false}}]})});
      await api(\`/values/\${encodeURIComponent(sheetTitle+"!A1:A1")}?valueInputOption=RAW\`,{method:"PUT",body:JSON.stringify({values:[["id"]]})});
      const refreshed=await api(\`/values/\${encodeURIComponent(sheetTitle+"!A:E")}?valueRenderOption=UNFORMATTED_VALUE\`);
      rows=refreshed.values||[];
      headers=(rows[0]||[]).map(v=>String(v).trim());
    }
    const required=["id","date","amount","note","createdAt"];
    if(required.some(h=>!headers.includes(h)))throw new Error("Структура листа не распознана. Нужны колонки id, date, amount, note, createdAt. Данные не удалены.");
    if(required.some((h,i)=>headers[i]!==h))throw new Error("Колонки должны идти в порядке: id, date, amount, note, createdAt. Данные не изменены.");
    const seen=new Set(),updates=[];
    rows.slice(1).forEach((r,i)=>{
      const id=String(r[0]||"").trim();
      if(!id||seen.has(id)){
        const fresh=crypto.randomUUID();
        updates.push({range:\`\${sheetTitle}!A\${i+2}:A\${i+2}\`,values:[[fresh]]});
        r[0]=fresh;
        seen.add(fresh);
      }else seen.add(id);
    });
    if(updates.length){
      await api("/values:batchUpdate",{method:"POST",body:JSON.stringify({valueInputOption:"RAW",data:updates})});
      showToast(\`ID присвоены: \${updates.length} записей\`);
    }
    return rows;
  }
  async function syncFromSheet(){
    try{
      setHint("Загружаю записи из Google Таблицы…");
      const data=await api(\`/values/\${encodeURIComponent(sheetTitle+"!A:E")}?valueRenderOption=UNFORMATTED_VALUE\`);
      const rows=await ensureSheetIds(data.values||[]);
      const headers=rows[0].map(v=>String(v).trim());
      const ix=Object.fromEntries(["id","date","amount","note","createdAt"].map(h=>[h,headers.indexOf(h)]));
      entries=rows.slice(1).map((r,i)=>({id:String(r[ix.id]||"").trim(),date:normalizeSheetDate(r[ix.date]),amount:Number(String(r[ix.amount]||"").replace(",",".")),note:String(r[ix.note]||""),createdAt:Number(r[ix.createdAt]||0),sheetRow:i+2})).filter(valid);
      setStatus("Синхронизировано","connected");setHint(\`Получено записей: \${entries.length}. Последняя синхронизация: \${new Date().toLocaleTimeString("ru-RU")}.\`);render();
    }catch(e){setStatus("Ошибка синхронизации","error");setHint(e.message);showToast(e.message);}
  }
  async function appendEntry(entry){
    await api(`/values/${encodeURIComponent(sheetTitle+"!A:E")}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,{method:"POST",body:JSON.stringify({values:[[entry.id,entry.date,entry.amount,entry.note,entry.createdAt]]})});
  }
  async function updateEntry(entry){
    await syncRowsForMutation();
    const current=entries.find(e=>e.id===entry.id);if(!current)throw new Error("Запись уже отсутствует в таблице. Обнови данные.");
    const range=`${sheetTitle}!A${current.sheetRow}:E${current.sheetRow}`;
    await api(`/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,{method:"PUT",body:JSON.stringify({values:[[entry.id,entry.date,entry.amount,entry.note,entry.createdAt]]})});
  }
  async function syncRowsForMutation(){
    const data=await api(\`/values/\${encodeURIComponent(sheetTitle+"!A:E")}?valueRenderOption=UNFORMATTED_VALUE\`);
    const rows=await ensureSheetIds(data.values||[]);
    const h=(rows[0]||[]).map(v=>String(v).trim());
    const ix=Object.fromEntries(["id","date","amount","note","createdAt"].map(k=>[k,h.indexOf(k)]));
    entries=rows.slice(1).map((r,i)=>({id:String(r[ix.id]||"").trim(),date:normalizeSheetDate(r[ix.date]),amount:Number(String(r[ix.amount]||"").replace(",",".")),note:String(r[ix.note]||""),createdAt:Number(r[ix.createdAt]||0),sheetRow:i+2})).filter(valid);
  }
  async function deleteEntryFromSheet(id){
    await syncRowsForMutation();const e=entries.find(x=>x.id===id);if(!e)throw new Error("Запись уже удалена из таблицы.");
    const meta=await api("");const sheet=(meta.sheets||[]).find(s=>s.properties?.title===sheetTitle);if(!sheet)throw new Error(`В таблице нет листа «${sheetTitle}».`);
    await api(":batchUpdate",{method:"POST",body:JSON.stringify({requests:[{deleteDimension:{range:{sheetId:sheet.properties.sheetId,dimension:"ROWS",startIndex:e.sheetRow-1,endIndex:e.sheetRow}}}]})});
  }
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
  form.addEventListener("submit",async ev=>{ev.preventDefault();const wasEditing=Boolean(editingId);if(!accessToken){showToast("Сначала подключи Google");return;}const date=dateInput.value,amount=Number(amountInput.value),note=noteInput.value.trim();if(!date||!Number.isFinite(amount)||amount<=0){alert("Укажи корректную дату и сумму больше нуля.");return;}const button=$("submitButton");button.disabled=true;try{if(editingId){const old=entries.find(e=>e.id===editingId);if(!old)throw new Error("Запись не найдена. Синхронизируй таблицу.");await updateEntry({...old,date,amount,note});}else{await appendEntry({id:crypto.randomUUID(),date,amount,note,createdAt:Date.now()});}monthFilter.value=date.slice(0,7);resetForm();await syncFromSheet();showToast(wasEditing?"Изменения сохранены":"Доход добавлен");}catch(e){setHint(e.message);showToast(e.message);}finally{button.disabled=false;}});
  $("cancelEdit").onclick=resetForm;monthFilter.onchange=render;
  $("saveConfig").onclick=()=>{saveConfig();};$("connectGoogle").onclick=connectGoogle;$("syncNow").onclick=()=>{if(!accessToken){connectGoogle();return;}syncFromSheet();};
  $("toggleSetup").onclick=()=>{const c=$("setupContent"),hidden=c.classList.toggle("hidden");$("toggleSetup").textContent=hidden?"Показать настройки":"Скрыть настройки";};
  $("exportCsv").onclick=()=>{const list=[...entries].sort((a,b)=>a.date.localeCompare(b.date)||Number(a.createdAt||0)-Number(b.createdAt||0));if(!list.length){showToast("Нет записей для экспорта");return;}const rows=[["id","date","amount","note","createdAt"],...list.map(e=>[e.id,e.date,String(e.amount),e.note||"",String(e.createdAt||0)])],csv="\uFEFF"+rows.map(r=>r.map(v=>\`"\${String(v).replace(/"/g,'""')}"\`).join(";")).join("\r\n"),blob=new Blob([csv],{type:"text/csv;charset=utf-8;"}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=\`income-backup-\${todayISO()}.csv\`;document.body.append(a);a.click();a.remove();URL.revokeObjectURL(url);};
  $("clearAll").onclick=async()=>{if(!entries.length)return;if(!confirm("Удалить ВСЕ записи из Google Таблицы? Это действие нельзя отменить."))return;try{const meta=await api("");const sh=(meta.sheets||[]).find(s=>s.properties?.title===sheetTitle);if(!sh)throw new Error("Лист не найден");const last=entries.reduce((max,e)=>Math.max(max,e.sheetRow||1),1);if(last>1)await api(":batchUpdate",{method:"POST",body:JSON.stringify({requests:[{deleteDimension:{range:{sheetId:sh.properties.sheetId,dimension:"ROWS",startIndex:1,endIndex:last}}}]})});await syncFromSheet();showToast("Все записи удалены");}catch(e){setHint(e.message);showToast(e.message);}};
  $("clientId").value=config.clientId||"";$("spreadsheetId").value=config.spreadsheetId||"";dateInput.value=todayISO();monthFilter.value=monthISO();render();setStatus("Не подключено");
})();
