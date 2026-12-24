import { createGarden, themeFor, themes } from "./garden.js";

const WORK_SECONDS = 52 * 60;
const BREAK_SECONDS = 12 * 60;
const STORAGE_PREFIX = "weekly-focus-planet";
const SUPABASE_URL = "https://xwcnlqwmpvgfudfmwqxl.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_1CtooXN6qJpTCE6aQR3Dwg_mKntYHhj";
const CLOUD_TABLE = "planet_states";

const $ = id => document.getElementById(id);
const garden = createGarden($("planetViewport"));
let preview, audioContext, currentUser, supabase;
let soundEnabled = localStorage.getItem("planet-sound") !== "off";
let selected = getWeekKey();
let month = dateOf(selected);
let state;
let lastDay;
let loadingAccount = false;
const weeks = new Map();
const legacy = {
  "moon-jelly":"daisy", "coral-lantern":"poppy", "glass-orchid":"sakura",
  "foam-pom":"aster", "sea-fan":"lily", blossom:"sakura", sunny:"poppy", wild:"lily"
};

function getTodayKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getWeekStart(date = new Date()) {
  const weekStart = new Date(date);
  weekStart.setHours(0, 0, 0, 0);
  const day = weekStart.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  weekStart.setDate(weekStart.getDate() + diff);
  return weekStart;
}

function getWeekKey(date = new Date()) {
  return getTodayKey(getWeekStart(date));
}


function dateOf(key) {
  return new Date(key + "T12:00:00");
}

function shift(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function storagePrefix() {
  return STORAGE_PREFIX + ":" + (currentUser ? currentUser.id + ":" : "");
}

function fresh(weekKey) {
  return {
    weekKey, phase:"work", remaining:WORK_SECONDS, running:false, startedAt:null,
    duration:WORK_SECONDS, remainingWhenPaused:WORK_SECONDS, flowers:[], dailySlots:{}
  };
}

function hydrate(saved, key) {
  const phase = saved.phase === "break" ? "break" : "work";
  const duration = phase === "work" ? WORK_SECONDS : BREAK_SECONDS;
  const oldDuration = saved.duration || (phase === "break" ? 17 * 60 : WORK_SECONDS);
  const oldRemaining = saved.remainingWhenPaused ?? saved.remaining ?? oldDuration;
  const remaining = Math.max(0, Math.min(duration, duration - oldDuration + oldRemaining));
  const wasRunning = saved.running === true || saved.isRunning === true;
  // Settle a legacy break that already exceeded 12 minutes before it was paused.
  const expiredPause = !wasRunning && phase === "break" && remaining === 0;
  const running = wasRunning || expiredPause;
  const start = saved.startedAt ?? (saved.endsAt ? saved.endsAt-oldDuration*1000 :
    (expiredPause ? saved.modified || Date.now() : Date.now()) - (oldDuration-oldRemaining)*1000);
  return {
    weekKey:key, phase, remaining, running, duration, startedAt:running ? start : null,
    remainingWhenPaused:remaining, flowers:Array.isArray(saved.flowers) ? saved.flowers : [],
    dailySlots:saved.dailySlots || {}, modified:saved.modified || 0
  };
}

function loadLocal() {
  weeks.clear();
  const prefix = storagePrefix();
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(prefix)) continue;
    const week = key.slice(prefix.length);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) continue;
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (saved?.weekKey === week) weeks.set(week,hydrate(saved,week));
    } catch { /* Ignore only the damaged week. */ }
  }
}

let writes = Promise.resolve();
function save(record=state) {
  record.modified = Date.now();
  weeks.set(record.weekKey,record);
  localStorage.setItem(storagePrefix()+record.weekKey,JSON.stringify(record));
  if (!currentUser) return;
  const payload = {
    user_id: currentUser.id, week_key: record.weekKey,
    state: structuredClone(record), updated_at: new Date().toISOString()
  };
  writes = writes.then(async()=>{
    if (payload.user_id !== currentUser?.id) return;
    const {error} = await supabase.from(CLOUD_TABLE).upsert(payload,{onConflict:"user_id,week_key"});
    if (error) $("authMessage").textContent = "Saved locally. Cloud sync unavailable.";
  });
}

function clearTimer(record) {
  Object.assign(record, {phase:"work", remaining:WORK_SECONDS, running:false,
    startedAt:null, duration:WORK_SECONDS, remainingWhenPaused:WORK_SECONDS});
}

function addFlower(date) {
  const key = getWeekKey(date);
  const record = key === state.weekKey ? state : weeks.get(key) || fresh(key);
  const theme = themeFor(key);
  record.flowers.push({
    type:theme.id, color:theme.petal, scale:.092+Math.random()*.05,
    spin:Math.random()*Math.PI*2, createdAt:date.toISOString()
  });
  const day = getTodayKey(date);
  record.dailySlots[day] = (record.dailySlots[day]||0)+1;
  if (record !== state) save(record);
}

function getAudioContext() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;

  if (!AudioContextClass) {
    return null;
  }

  if (!audioContext) {
    audioContext = new AudioContextClass();
  }

  if (audioContext.state === "suspended") {
    audioContext.resume();
  }

  return audioContext;
}

function playCompletionChime() {
  if (!soundEnabled) return;
  const context = getAudioContext();

  if (!context) {
    return;
  }

  const now = context.currentTime;
  const chimeLength = 10;
  const pattern = [659.25, 830.61, 987.77, 830.61];

  for (let step = 0; step < 20; step += 1) {
    const start = step * 0.48;
    const frequency = pattern[step % pattern.length];
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency, now + start);
    gain.gain.setValueAtTime(0.0001, now + start);
    gain.gain.exponentialRampToValueAtTime(0.95, now + start + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + start + 0.42);

    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(now + start);
    oscillator.stop(now + start + 0.46);
  }

  const pad = context.createOscillator();
  const padGain = context.createGain();
  pad.type = "triangle";
  pad.frequency.setValueAtTime(329.63, now);
  padGain.gain.setValueAtTime(0.0001, now);
  padGain.gain.exponentialRampToValueAtTime(0.28, now + 0.4);
  padGain.gain.setValueAtTime(0.28, now + chimeLength - 0.8);
  padGain.gain.exponentialRampToValueAtTime(0.0001, now + chimeLength);
  pad.connect(padGain);
  padGain.connect(context.destination);
  pad.start(now);
  pad.stop(now + chimeLength);
}


function syncClock(notify=false) {
  if (loadingAccount) return;
  const now = Date.now();
  const today = getTodayKey();
  if (!state.running && lastDay===today) return;
  const newDay = today!==lastDay;
  lastDay=today;
  let changed = false;
  if (state.running) {
    const end = state.startedAt + state.duration*1000;
    if (now >= end) {
      if (notify) playCompletionChime();
      const finish = end + (state.phase === "work" ? BREAK_SECONDS*1000 : 0);
      if (now >= finish) {
        addFlower(new Date(finish));
        clearTimer(state);
      } else {
        state.phase = "break";
        state.startedAt = end;
        state.duration = BREAK_SECONDS;
      }
      changed = true;
    }
    if (state.running) {
      state.remaining = Math.ceil((state.startedAt+state.duration*1000-now)/1000);
    }
  }

  const key = getWeekKey();
  if (key !== state.weekKey) {
    const old = state;
    state = weeks.get(key) || fresh(key);
    if (old.running || old.phase === "break" || old.remaining < WORK_SECONDS) {
      const {phase,remaining,running,duration,startedAt,remainingWhenPaused} = old;
      Object.assign(state,{phase,remaining,running,duration,startedAt,remainingWhenPaused});
    }
    clearTimer(old);
    save(old);
    if (selected === old.weekKey) {
      selected = key;
      month = new Date();
    }
    changed = true;
  }
  if (changed) save();
  render(changed);
  if (newDay && !changed && !$("calendarPanel").hidden) renderCalendar();
}

function start() {
  syncClock();
  if (state.running) return;
  if (soundEnabled) getAudioContext();
  state.running = true;
  state.startedAt = Date.now()-(state.duration-state.remaining)*1000;
  save();
  render();
}

function pause() {
  syncClock();
  state.remainingWhenPaused = state.remaining;
  state.startedAt = null;
  state.running = false;
  save();
  render();
}

function reset(manual=false) {
  syncClock();
  if (manual) addFlower(new Date());
  clearTimer(state);
  save();
  render(manual);
}

function render(refresh=false) {
  const rest = state.phase === "break";
  const s = state.remaining;
  const pad = n => String(n).padStart(2,"0");
  $("timeDisplay").textContent = pad(Math.floor(s/60))+":"+pad(s%60);
  $("phaseBadge").classList.toggle("active",!rest);
  $("rest").classList.toggle("active",rest);
  $("progressFill").style.width = (1-s/state.duration)*100+"%";
  $("startButton").hidden = state.running;
  $("pauseButton").hidden = !state.running;
  $("startButton").querySelector("span").textContent = rest || s<state.duration ? "Resume" : "Start focus";
  const counts = {todaySlots:state.dailySlots[getTodayKey()]||0,weekSlots:state.flowers.length};
  for (const [id,n] of Object.entries(counts)) {
    $(id).textContent = n;
    $(id).nextElementSibling.textContent = n===1 ? "slot" : "slots";
  }
  if (refresh) {
    showWeek();
    if ($("collection").open) renderCodex();
  }
}

function selectWeek(key) {
  selected = key;
  month = dateOf(key);
  showWeek();
}

function showWeek() {
  const theme = themeFor(selected);
  const begin = dateOf(selected);
  const end = shift(begin,6);
  const label = date => date.toLocaleDateString("en-US",{month:"short",day:"numeric"});
  $("planetName").textContent = theme.name;
  const flowers = weeks.get(selected)?.flowers || [];
  const status = selected === getWeekKey() ? "This week" : selected > getWeekKey() ?
    "Upcoming" : flowers.length + (flowers.length===1 ? " flower" : " flowers");
  $("weekRange").textContent = status + " · " + label(begin) + " – " +
    (end.getMonth() === begin.getMonth() ? end.getDate() : label(end));
  garden.show(theme,flowers);
  if (!$("calendarPanel").hidden) renderCalendar();
}

function renderCalendar() {
  $("month").textContent = month.toLocaleDateString("en-US",{month:"long",year:"numeric"});
  $("weeks").replaceChildren();
  const first = new Date(month.getFullYear(),month.getMonth(),1);
  const last = new Date(month.getFullYear(),month.getMonth()+1,0);
  for (let monday=getWeekStart(first); monday<=last; monday=shift(monday,7)) {
    const key = getTodayKey(monday);
    const record = weeks.get(key);
    const row = document.createElement("button");
    row.className = "week";
    row.setAttribute("aria-pressed",key===selected);
    row.title = themeFor(key).name+" · "+(record?.flowers.length||0)+" flowers";
    row.onclick = ()=>{
      selected=key;
      showWeek();
      $("weeks").querySelector('[aria-pressed="true"]').focus({preventScroll:true});
    };
    for (let i=0;i<7;i++) {
      const date = shift(monday,i);
      const day = getTodayKey(date);
      const cell = document.createElement("span");
      cell.textContent = date.getDate();
      if (day===getTodayKey()) cell.setAttribute("aria-current","date");
      if (date.getMonth()!==month.getMonth()) cell.classList.add("outside");
      const count = record?.dailySlots[day]||0;
      if (count) {
        cell.classList.add("earned");
        cell.title = day+" · "+count+" completed";
      }
      row.append(cell);
    }
    $("weeks").append(row);
  }
  const n = weeks.get(selected)?.flowers.length||0;
  $("weekSummary").textContent = flowerName(themeFor(selected)) + " · " +
    (selected>getWeekKey() ? "Upcoming" : n + (n===1?" flower grown":" flowers grown"));
}

function changeMonth(delta) {
  month = new Date(month.getFullYear(),month.getMonth()+delta,1);
  selected = getWeekKey(month);
  showWeek();
}

function showCalendar(open) {
  $("calendarPanel").hidden = !open;
  $("timerPanel").hidden = open;
  $(open?"calendarTab":"focusTab").setAttribute("aria-current","page");
  $(open?"focusTab":"calendarTab").removeAttribute("aria-current");
  selectWeek(getWeekKey());
  month = new Date();
  if (open) renderCalendar();
}

function flowerName(theme) {
  return theme.id[0].toUpperCase()+theme.id.slice(1);
}

function renderCodex() {
  const counts = {};
  for (const record of weeks.values()) {
    for (const flower of record.flowers) {
      const id = legacy[flower.type] || flower.type;
      counts[id] = (counts[id]||0)+1;
    }
  }
  $("codexCount").textContent = themes.filter(t=>counts[t.id]).length+" / "+themes.length+" collected";
  $("flowerCodex").replaceChildren();
  for (const theme of themes) {
    const button = document.createElement("button");
    const image = document.createElement("img");
    image.src = "assets/botanical/"+theme.id+".png";
    image.alt = "";
    const count = document.createElement("small");
    count.textContent = counts[theme.id] ? counts[theme.id]+" grown" : "Preview";
    button.append(image,flowerName(theme),count);
    button.onclick = ()=>{
      $("flowerCodex").hidden = true;
      $("codexPreview").hidden = false;
      $("codexPreviewName").textContent = flowerName(theme);
      $("codexPreviewCount").textContent = theme.name+" · "+count.textContent;
      preview ??= createGarden($("codexPreviewViewport"),true);
      preview.show(theme);
    };
    $("flowerCodex").append(button);
  }
}

function showList() {
  $("codexPreview").hidden = true;
  $("flowerCodex").hidden = false;
}

function restore() {
  lastDay = null;
  const latest = [...weeks.keys()].filter(key=>key<=getWeekKey()).sort().pop();
  state = weeks.get(latest) || fresh(getWeekKey());
  if (!state.running && state.phase==="work" && state.remaining===WORK_SECONDS && latest!==getWeekKey()) {
    state = fresh(getWeekKey());
  }
  syncClock();
  selectWeek(getWeekKey());
  if ($("collection").open) {
    showList();
    renderCodex();
  }
}

async function switchAccount(user) {
  if ((user?.id||null)===(currentUser?.id||null)) return;
  currentUser = user;
  $("authForm").hidden = !!user;
  $("accountEmail").textContent = user?.email || "Sign in on each device to sync your garden.";
  $("account").title = user?.email || "Account";
  $("signOutButton").hidden = !user;
  $("authMessage").textContent = "";
  $("authView").close();
  loadingAccount = !!user;
  $("timerPanel").inert = loadingAccount;
  loadLocal();
  if (!user) return restore();
  const {data,error} = await supabase.from(CLOUD_TABLE).select("week_key,state").eq("user_id",user.id);
  if (currentUser !== user) return;
  loadingAccount = false;
  $("timerPanel").inert = false;
  if (error) {
    $("authMessage").textContent = "Cloud sync unavailable. Using local records.";
    return restore();
  }
  for (const row of data) {
    const key = row.week_key;
    const local = weeks.get(key);
    if (local && local.modified>(row.state.modified||0)) continue;
    weeks.set(key,hydrate(row.state,key));
    localStorage.setItem(storagePrefix()+key,JSON.stringify(row.state));
  }
  restore();
}

async function initializeAuth() {
  try {
    const {createClient} = await import("@supabase/supabase-js");
    supabase = createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY);
    supabase.auth.onAuthStateChange((event,session)=>{
      if (event==="SIGNED_OUT" || session?.user) {
        setTimeout(()=>switchAccount(session?.user||null),0);
      }
    });
  } catch {
    $("authMessage").textContent = "Sign-in unavailable. Your garden is saved on this device.";
  }
}

$("authForm").onsubmit = async event=>{
  event.preventDefault();
  if (!supabase) {
    $("authMessage").textContent = "Sign-in unavailable. Check your connection and retry.";
    return;
  }
  $("authMessage").textContent = "Sending login link...";
  const {error} = await supabase.auth.signInWithOtp({
    email:$("authEmail").value.trim(),
    options:{emailRedirectTo:location.href.split("#")[0]}
  });
  $("authMessage").textContent = error ? error.message : "Check your email for the login link.";
};
$("signOutButton").onclick = async()=>{
  await writes;
  await supabase.auth.signOut();
};
$("account").onclick = ()=>$("authView").showModal();
$("collectionTab").onclick = ()=>{
  showList();
  renderCodex();
  $("collection").showModal();
};
$("codexPreviewClose").onclick = showList;
document.querySelectorAll(".close").forEach(button=>button.onclick=()=>button.closest("dialog").close());
$("expandPlanetButton").onclick = ()=>{
  $("planetExpandedView").showModal();
  garden.move($("expandedPlanetViewport"));
};
$("backButton").onclick = ()=>$("planetExpandedView").close();
$("planetExpandedView").onclose = ()=>garden.move($("planetViewport"));
$("calendarTab").onclick = ()=>showCalendar(true);
$("focusTab").onclick = ()=>showCalendar(false);
$("prevMonth").onclick = ()=>changeMonth(-1);
$("nextMonth").onclick = ()=>changeMonth(1);
$("today").onclick = ()=>showCalendar(true);
$("prevWeek").onclick = ()=>selectWeek(getWeekKey(shift(dateOf(selected),-7)));
$("nextWeek").onclick = ()=>selectWeek(getWeekKey(shift(dateOf(selected),7)));
$("startButton").onclick = start;
$("pauseButton").onclick = pause;
$("resetButton").onclick = ()=>reset();
$("manualCompleteButton").onclick = ()=>reset(true);

function renderSound() {
  const button = $("sound");
  button.title = soundEnabled ? "Mute reminders" : "Enable reminders";
  button.setAttribute("aria-label",button.title);
  button.firstElementChild.className = soundEnabled ? "volume" : "mute";
}
$("sound").onclick = ()=>{
  soundEnabled = !soundEnabled;
  localStorage.setItem("planet-sound",soundEnabled?"on":"off");
  if (soundEnabled) getAudioContext();
  else audioContext?.suspend();
  renderSound();
};
renderSound();
loadLocal();
restore();
initializeAuth();
setInterval(()=>syncClock(true),1000);
window.addEventListener("pageshow",()=>syncClock());
window.addEventListener("focus",()=>syncClock());
document.addEventListener("visibilitychange",()=>{ if (!document.hidden) syncClock(); });
