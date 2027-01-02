"use strict";
import { icon, esc, $ } from "./ui.js";
import { proposeBlocks } from "./scheduler.mjs";
function wallNow() {
  const now = new Date(),
    zone = S?.profile?.preferences?.timezone;
  if (!zone) return now;
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", {
        timeZone: zone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      })
        .formatToParts(now)
        .map((x) => [x.type, x.value]),
    );
    return new Date(
      +parts.year,
      +parts.month - 1,
      +parts.day,
      +parts.hour,
      +parts.minute,
      +parts.second,
    );
  } catch {
    return now;
  }
}
const localDate = (d = wallNow()) =>
  new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
const dateFmt = (v, opt = { month: "short", day: "numeric" }) =>
  v
    ? new Date(v.length === 10 ? v + "T12:00" : v).toLocaleDateString(
        undefined,
        opt,
      )
    : "No date";
const timeFmt = (v) =>
  new Date(v).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const mins = (m) =>
  m >= 60
    ? `${Math.floor(m / 60)}h${m % 60 ? " " + Math.round(m % 60) + "m" : ""}`
    : `${Math.round(m)}m`;
const nav = [
  ["overview", "Overview"],
  ["tasks", "Tasks"],
  ["calendar", "Calendar"],
  ["courses", "Courses"],
  ["focus", "Focus timer"],
  ["habits", "Habits"],
  ["notes", "Notes"],
  ["analytics", "Analytics"],
  ["workflow", "Workflow AI"],
  ["reports", "Weekly report"],
  ["badges", "Achievements"],
  ["admin", "Admin dashboard"],
  ["spark", "AI assistant"],
];
const names = Object.fromEntries(nav);
let reportData = null, adminData = null, installPrompt = null;
let workflowDraft = null, workflowPlan = null, workflowKey = null;
let workflowRuns = null, workflowRun = null, workflowReplan = null, workflowReplanKey = null, workflowDeadline = "";
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
  if (page === "settings") render();
});
window.addEventListener("appinstalled", () => { installPrompt = null; });
if ("serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
names.settings = "Settings";
names.notifications = "Notifications";
let previousFocus = null,
  selectedTasks = new Set(),
  priorityFilter = "All priorities",
  courseFilter = "All courses",
  courseChart = null,
  metric = "Focus";
let S = null,
  page = "overview",
  taskView = "List",
  taskFilter = "Active",
  query = "",
  chartRange = "Week",
  chart = null,
  calendar = null,
  courseId = null,
  chat = [],
  timer = null,
  remaining = 25 * 60,
  timerMode = "Focus",
  timerStart = null,
  timerTask = null;
let theme = localStorage.getItem("sf-theme") || "light";
let googleConfigured = false;
let authNotice = "";
document.documentElement.dataset.theme = theme;
function passwordField(label, name, autocomplete, minimum = false) {
  return `<div class="formfield"><label>${label}<span class="password-wrap"><input type="password" name="${name}" required ${minimum ? 'minlength="10" maxlength="128"' : 'maxlength="128"'} autocomplete="${autocomplete}"></span></label><button type="button" class="password-toggle" data-password-toggle aria-label="Show ${label.toLowerCase()}" aria-pressed="false">${icon("eye")}</button>${minimum ? '<small class="password-hint">Use at least 10 characters.</small>' : ""}</div>`;
}
const googleButton = () => googleConfigured
  ? `<a class="google-button" href="/auth/google/start"><span class="google-g" aria-hidden="true">G</span> Continue with Google</a>`
  : `<button type="button" class="google-button" data-act="google-unavailable"><span class="google-g" aria-hidden="true">G</span> Continue with Google</button><p class="sub google-status">Google sign-in is being configured. Email sign-in is available.</p>`;
const tones = {
  purple: ["#6955d9", "#efedff"],
  teal: ["#248d80", "#e5f5f1"],
  orange: ["#ae701d", "#fff1d9"],
  pink: ["#b34d74", "#fceaf2"],
  blue: ["#3978b8", "#e8f2ff"],
};
const toneStyle = (k = "purple") =>
  `--tone:${tones[k][0]};--tint:${tones[k][1]}`;
const courseFor = (id) => S?.courses.find((c) => c.id == id);
const courseName = (id) => courseFor(id)?.title || "Personal";
const toneFor = (id) =>
  ({ "#8065e8": "purple", "#36a99a": "teal", "#e49b48": "orange" })[
    courseFor(id)?.color
  ] ||
  ["purple", "teal", "orange", "pink", "blue"][
    Math.max(
      0,
      S.courses.findIndex((c) => c.id == id),
    ) % 5
  ];
const button = (label, act, ic = "plus", cls = "btn-primary-sf", extra = "") =>
  `<button class="btn ${cls}" data-act="${act}" ${extra}>${ic ? icon(ic) : ""}${label}</button>`;
const empty = (msg, ic = "file") =>
  `<div class="empty">${icon(ic)}<div>${esc(msg)}</div></div>`;
function toast(msg, error = false) {
  const el = document.createElement("div");
  el.className = "toast" + (error ? " error" : "");
  el.textContent = msg;
  $("#toasts").append(el);
  setTimeout(() => el.remove(), 3800);
}
async function api(path, data) {
  const r = await fetch(
    "/api/" + path,
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        },
  );
  let j;
  try {
    j = await r.json();
  } catch {
    throw Error("Network response was invalid");
  }
  if (!r.ok) {
    const error = Error(j.error || "Request failed");
    error.status = r.status;
    throw error;
  }
  return j;
}
async function mutate(path, data, msg = "Saved") {
  const result = await api(path, data);
  if (result.profile) {
    S = result;
    render();
  }
  if (msg) toast(msg);
  return result;
}
function brand() {
  return `<div class="brand"><div class="brandmark"><svg viewBox="0 0 32 32" fill="none"><path d="M4 11l12-7 12 7-12 7z" fill="#fff"/><path d="M4 15l12 7 12-7v4l-12 7L4 19z" fill="#d5c9ff"/><path d="M4 21l12 7 12-7v3l-12 7L4 24z" fill="#b6a5ff"/></svg></div><div><div class="brandname">StudyFlow <small>AI</small></div><div class="brandcaption">Student workspace</div></div></div>`;
}
function chrome() {
  const n = names[page] || "Overview",
    p = S?.profile;
  $("#sidebar").innerHTML =
    brand() +
    `<div class="side-label">WORKSPACE</div><nav>${nav.filter(([key]) => key !== "admin" || S?.profile.is_admin).map(([key, label]) => `<button class="navitem ${page === key ? "active" : ""}" data-nav="${key}" ${page === key ? 'aria-current="page"' : ""}>${icon(key)}${label}${key === "tasks" && S ? '<span class="navcount">' + S.tasks.filter((t) => t.status !== "Done" && !t.archived).length + "</span>" : ""}</button>`).join("")}</nav><div class="sidebottom"><button class="navitem ${page === "settings" ? "active" : ""}" data-nav="settings">${icon("settings")}Settings</button><button class="sideprofile" data-act="account"><span class="avatar">${esc(
      (p?.name || "U")
        .split(" ")
        .map((x) => x[0])
        .slice(0, 2)
        .join("")
        .toUpperCase(),
    )}</span><span><strong>${esc(p?.name || "Your account")}</strong><small>${esc(p?.university || "Student account")}</small></span>${icon("chevron")}</button></div>`;
  $("#topbar").innerHTML =
    `<button class="iconbtn menu-toggle" data-act="menu" aria-label="Open navigation">${icon("menu")}</button><div class="crumb"><span>Workspace</span>${icon("chevron")}<b>${esc(n)}</b></div><div class="topactions"><button class="searchbtn" data-act="palette" aria-label="Search workspace">${icon("search")}<span>Search anything</span><kbd class="key">⌘ K</kbd></button><button class="iconbtn" data-act="theme" aria-label="Toggle theme">${icon(theme === "light" ? "moon" : "sun")}</button><button class="iconbtn" data-nav="notifications" aria-label="Notifications">${icon("bell")}${S?.notifications.some((x) => !x.read) ? '<i class="dot"></i>' : ""}</button></div>`;
}
function go(p) {
  if (p === "admin" && !S?.profile.is_admin) return;
  document.body.classList.remove("focus-immersive");
  page = p;
  courseId = null;
  query = "";
  document.body.classList.remove("nav-open");
  closeModal();
  if (p === "workflow") { workflowRun = workflowReplan = workflowReplanKey = null; workflowRuns = null; }
  render();
  if (p === "workflow") loadWorkflowRuns();
  if (p === "reports" || p === "admin") loadPhasePage(p);
  window.scrollTo(0, 0);
}
function heading(title, sub, action = "") {
  return `<div class="pagehead"><div><h1>${esc(title)}</h1><p class="sub">${esc(sub)}</p></div>${action}</div>`;
}
function orbit() {
  return `<svg class="orbit" viewBox="0 0 340 220" aria-hidden="true"><defs><linearGradient id="plate" x2="1" y2="1"><stop stop-color="#c3b5ff"/><stop offset="1" stop-color="#8065ef"/></linearGradient><linearGradient id="face" x2="1" y2="1"><stop stop-color="#eee8ff"/><stop offset="1" stop-color="#ae97ff"/></linearGradient><radialGradient id="glow"><stop stop-color="#c7b3ff" stop-opacity=".5"/><stop offset="1" stop-color="#c7b3ff" stop-opacity="0"/></radialGradient></defs><ellipse cx="173" cy="120" rx="150" ry="100" fill="url(#glow)"/><g fill="none" stroke="#d5c6ff" opacity=".35"><ellipse cx="170" cy="117" rx="140" ry="52" transform="rotate(-18 170 117)"/><ellipse cx="170" cy="117" rx="120" ry="44" transform="rotate(-18 170 117)"/><ellipse cx="170" cy="117" rx="100" ry="36" transform="rotate(-18 170 117)"/></g><g stroke="#dbceff" stroke-linejoin="round"><path d="M87 140l82-35 82 34-82 36z" fill="#6951d2"/><path d="M87 140v8l82 36 82-36v-9l-82 36z" fill="#5039b4"/><path d="M87 121l82-35 82 34-82 36z" fill="url(#plate)"/><path d="M87 121v8l82 36 82-36v-9l-82 36z" fill="#7054d6"/><path d="M87 101l82-35 82 34-82 36z" fill="url(#face)"/><path d="M87 101v8l82 36 82-36v-9l-82 36z" fill="#8a6ee8"/></g><g fill="none" stroke="#7355cf" stroke-width="2" opacity=".8"><path d="M129 102l39-17 40 17-39 17z"/><path d="M145 102l23-10 24 10-23 10z"/></g><g fill="#e7ddff"><circle cx="52" cy="119" r="3"/><circle cx="285" cy="74" r="3"/><path d="M265 34l2 7 7 2-7 2-2 7-2-7-7-2 7-2z M64 62l1.5 5 5 1.5-5 1.5-1.5 5-1.5-5-5-1.5 5-1.5z"/></g></svg>`;
}
function stat(ic, value, label, tone, hint) {
  return `<div class="stat" style="${toneStyle(tone)}"><div class="stat-top"><span class="stat-icon">${icon(ic)}</span><span class="stat-hint">${esc(hint)}</span></div><div class="stat-value">${esc(value)}</div><div class="stat-label">${esc(label)}</div></div>`;
}
function dashboard() {
  const now = wallNow(),
    today = localDate(),
    tasks = S.tasks.filter((t) => !t.archived),
    done = tasks.filter((t) => t.status === "Done").length;
  const events = eventOccurrences(today, today).sort((a, b) =>
    a.start.localeCompare(b.start),
  );
  const upcoming = tasks
    .filter((t) => t.status !== "Done" && t.due)
    .sort((a, b) => a.due.localeCompare(b.due));
  const focus = S.focus_sessions
    .filter((f) => f.started.slice(0, 10) === today)
    .reduce((a, b) => a + b.minutes, 0);
  const daily = tasks.filter(
      (t) =>
        t.due?.slice(0, 10) === today || t.completed?.slice(0, 10) === today,
    ),
    dailyDone = daily.filter((t) => t.status === "Done").length;
  const percent = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  const greeting =
    now.getHours() < 12
      ? "Good morning"
      : now.getHours() < 18
        ? "Good afternoon"
        : "Good evening";
  return `<div class="pagehead"><div><div class="eyebrow">${esc(now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }))}</div><h1>${greeting}, ${esc(S.profile.name.split(" ")[0])} <span style="color:var(--purple)">✦</span></h1><p class="sub">Here’s your academic overview for today.</p></div>${button("New task", "new-task")}</div>
 <section class="brief"><div class="brief-copy"><span class="brief-label">${icon("spark")} Study brief</span><h2>Your day, in focus.</h2><p>${upcoming.length ? `You have ${upcoming.length} open deadline${upcoming.length === 1 ? "" : "s"}. Next up is ${esc(upcoming[0].title)}.` : "Your deadlines are clear. Add a task to start planning your day."}</p><button class="brief-link" data-nav="calendar">Open planner ${icon("arrow")}</button> <button class="brief-ai" data-act="daily-brief">${icon("spark")} AI brief</button></div>${orbit()}</section>
 <section class="stats row">${stat("target", (daily.length ? Math.round((dailyDone / daily.length) * 100) : 0) + "%", "Daily productivity", "purple", dailyDone + "/" + daily.length + " tasks")}${stat("calendar", events.length, "Events today", "teal", "Schedule")}${stat("clock", mins(focus), "Focus today", "orange", "Tracked")}${stat("file", upcoming.length, "Open deadlines", "pink", "Upcoming")}</section>
 ${momentumPanel(tasks)}
 <div class="dashgrid"><section class="panel"><div class="panel-head"><div><h2>Today’s schedule</h2><p class="sub">Your agenda for ${dateFmt(today, { weekday: "long" })}</p></div>${button("Calendar", "go-calendar", "arrow", "btn-quiet")}</div>
 ${events.length ? events.map((e) => `<div class="schedule-row" style="${toneStyle(toneFor(e.course_id))}"><div class="time">${esc(timeFmt(e.start).split(" ")[0])}<small>${esc(timeFmt(e.start).split(" ").slice(1).join(" "))}</small></div><div class="event-line"></div><div><div class="row-title">${esc(e.title)}</div><div class="row-meta">${esc(courseName(e.course_id))}</div></div><span class="pill">${esc(e.kind)}</span></div>`).join("") : empty("No events scheduled today.", "calendar")}</section>
 <section class="panel"><div class="panel-head"><div><h2>Upcoming deadlines</h2><p class="sub">Keep an eye on what’s due</p></div>${button("View all", "go-tasks", "arrow", "btn-quiet")}</div>
 ${
   upcoming.length
     ? upcoming
         .slice(0, 3)
         .map(
           (t) =>
             `<div class="deadline" style="${toneStyle(t.priority === "High" ? "pink" : toneFor(t.course_id))}"><span class="tile-icon">${icon(t.kind === "Exam" ? "target" : "file")}</span><div class="deadline-body"><div class="row-title">${esc(t.title)}</div><div class="row-meta">${esc(courseName(t.course_id))}</div><div class="due">${esc(dateFmt(t.due))} · ${esc(t.priority)} priority</div></div></div>`,
         )
         .join("")
     : empty("No upcoming deadlines.", "check")
 }</section></div>
 <section class="panel chartpanel"><div class="panel-head"><div><h2>Study activity</h2><p class="sub">Focus minutes over the last 7 days</p></div>${button("Analytics", "go-analytics", "arrow", "btn-quiet")}</div><div class="chart-wrap"><canvas id="activityChart"></canvas></div></section>
 <div class="dashgrid" style="margin-top:17px"><section class="panel"><div class="panel-head"><h2>Active goals</h2>${button("Add goal", "new-goal", "plus", "btn-quiet")}</div>${S.goals.map((g) => `<div class="record"><div class="grow"><div class="row-title">${esc(g.title)}</div><div class="row-meta">${g.progress} of ${g.target}</div><div style="height:6px;background:var(--line);border-radius:8px;margin-top:7px"><div style="height:100%;background:var(--purple);border-radius:8px;width:${Math.min(100, (g.progress / g.target) * 100)}%"></div></div></div>${recordActions("goals", g.id)}</div>`).join("") || empty("Set a goal to track your progress.", "target")}</section>
 <section class="panel"><div class="panel-head"><h2>Study progress</h2></div><p class="sub">${done} of ${tasks.length} tasks complete · ${percent}%</p><div style="height:8px;background:var(--line);border-radius:8px;margin:10px 0 16px"><div style="height:100%;background:var(--purple);border-radius:8px;width:${percent}%"></div></div><p class="sub">Focus goal: ${mins(focus)} / ${mins(S.profile.preferences.focusGoal || 60)} today</p><button class="btn-quiet" data-nav="spark" style="margin-top:10px">${icon("spark")} Open study assistant</button></section></div>`;
}
function momentumPanel(tasks) {
  const priorities = tasks.filter(t => t.status !== "Done").sort((a, b) => {
    const rank = { High: 0, Medium: 1, Low: 2 };
    const overdue = t => t.due && t.due.slice(0, 10) <= localDate() ? 0 : 1;
    return overdue(a) - overdue(b) || rank[a.priority] - rank[b.priority] ||
      (a.due || "9999").localeCompare(b.due || "9999");
  }).slice(0, 3);
  const days = Array.from({length: 7}, (_, i) => {
    const d = wallNow();
    d.setDate(d.getDate() - (6 - i));
    const date = localDate(d);
    const focus = S.focus_sessions.filter(f => f.started.slice(0, 10) === date)
      .reduce((sum, f) => sum + f.minutes, 0);
    return {date, focus, label: d.toLocaleDateString(undefined, {weekday: "short"})};
  });
  let streak = 0;
  for (let i = days.length - 1; i >= 0 && days[i].focus > 0; i--) streak++;
  const goal = Number(S.profile.preferences.focusGoal) || 60;
  return `<div class="dashgrid momentum-grid">
    <section class="panel"><div class="panel-head"><div><div class="eyebrow">Next actions</div><h2>Priority shortlist</h2><p class="sub">Your most pressing open tasks</p></div>${icon("target")}</div>
    ${priorities.map((t, i) => `<button class="priority-item" data-edit="tasks" data-id="${t.id}"><span class="priority-number">0${i + 1}</span><span class="grow"><strong>${esc(t.title)}</strong><small>${esc(courseName(t.course_id))} · ${esc(t.priority)} priority</small></span>${icon("chevron")}</button>`).join("") || empty("No open tasks. You’re all caught up.", "check")}</section>
    <section class="panel"><div class="panel-head"><div><div class="eyebrow">Study rhythm</div><h2>Weekly consistency</h2><p class="sub">Focus minutes against your daily goal</p></div>${icon("analytics")}</div>
    <div class="rhythm-bars">${days.map(d => `<div class="rhythm-day" title="${d.date}: ${mins(d.focus)}"><div class="rhythm-track"><span style="height:${Math.min(100, d.focus / goal * 100)}%"></span></div><small>${esc(d.label)}</small></div>`).join("")}</div>
    <p class="sub">${streak ? streak + " consecutive day" + (streak === 1 ? "" : "s") + " with focus this week" : "Start a focus session to build your rhythm."}</p><button class="btn-quiet" data-nav="focus">${icon("play")} Open focus timer</button></section>
  </div>`;
}
function chartDraw(range = "Week", measure = "Focus") {
  if (chart) {
    chart.destroy();
    chart = null;
  }
  const el = $("#activityChart");
  if (!el || typeof Chart === "undefined") return;
  let labels = [],
    vals = [];
  const records =
    measure === "Focus"
      ? S.focus_sessions
      : (S.task_activity || [])
          .filter((a) => a.status === "Done")
          .map((a) => ({ started: a.changed, minutes: 1 }));
  if (range === "Day") {
    labels = Array.from(
      { length: 24 },
      (_, i) => String(i).padStart(2, "0") + ":00",
    );
    vals = labels.map((_, i) =>
      records
        .filter(
          (f) =>
            f.started.slice(0, 10) === localDate() &&
            Number(f.started.slice(11, 13)) === i,
        )
        .reduce((a, f) => a + f.minutes, 0),
    );
  } else {
    const count = range === "Month" ? 30 : 7,
      days = Array.from({ length: count }, (_, i) => {
        const d = wallNow();
        d.setDate(d.getDate() - (count - 1 - i));
        return localDate(d);
      });
    labels = days.map((d) =>
      dateFmt(d, count === 7 ? { weekday: "short" } : { day: "numeric" }),
    );
    vals = days.map((d) =>
      records
        .filter((f) => f.started.slice(0, 10) === d)
        .reduce((a, f) => a + f.minutes, 0),
    );
  }
  chart = new Chart(el, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: measure === "Focus" ? "Focus minutes" : "Completed tasks",
          data: vals,
          backgroundColor: "#8571e8",
          hoverBackgroundColor: "#614bce",
          borderRadius: 7,
          maxBarThickness: 38,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (c) =>
              c.raw + (measure === "Focus" ? " minutes" : " completions"),
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: {
            color: getComputedStyle(document.documentElement).getPropertyValue(
              "--muted",
            ),
          },
        },
        y: {
          beginAtZero: true,
          grid: {
            color: getComputedStyle(document.documentElement).getPropertyValue(
              "--line",
            ),
          },
          ticks: {
            color: getComputedStyle(document.documentElement).getPropertyValue(
              "--muted",
            ),
          },
        },
      },
    },
  });
}
function drawCourseChart() {
  if (courseChart) {
    courseChart.destroy();
    courseChart = null;
  }
  const el = $("#courseChart");
  if (!el || typeof Chart === "undefined") return;
  const labels = [],
    values = [],
    colors = [];
  for (const c of S.courses) {
    const minutes = S.focus_sessions
      .filter(
        (f) => S.tasks.find((t) => t.id === f.task_id)?.course_id === c.id,
      )
      .reduce((a, f) => a + f.minutes, 0);
    if (minutes) {
      labels.push(c.title);
      values.push(minutes);
      colors.push(c.color);
    }
  }
  const personal = S.focus_sessions
    .filter((f) => !S.tasks.find((t) => t.id === f.task_id)?.course_id)
    .reduce((a, f) => a + f.minutes, 0);
  if (personal) {
    labels.push("Unlinked");
    values.push(personal);
    colors.push("#a5a3bb");
  }
  if (!values.length) {
    el.parentElement.innerHTML = empty(
      "Link focus sessions to tasks to see course distribution.",
      "analytics",
    );
    return;
  }
  courseChart = new Chart(el, {
    type: "doughnut",
    data: {
      labels,
      datasets: [{ data: values, backgroundColor: colors, borderWidth: 0 }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "68%",
      plugins: {
        legend: {
          position: "bottom",
          labels: {
            color: getComputedStyle(document.documentElement).getPropertyValue(
              "--ink",
            ),
            boxWidth: 12,
          },
        },
      },
    },
  });
}
const config = {
  tasks: {
    singular: "task",
    fields: [
      ["title", "Title", "text", 1],
      ["kind", "Type", "select", ["Task", "Assignment", "Exam", "Personal"]],
      ["course_id", "Course", "course"],
      ["priority", "Priority", "select", ["Medium", "High", "Low"]],
      ["due", "Due date", "datetime-local"],
      ["duration", "Estimated minutes", "number"],
      ["actual", "Actual minutes", "number"],
      ["status", "Status", "select", ["To do", "In progress", "Done"]],
      [
        "submission",
        "Assignment submission",
        "select",
        ["Not submitted", "Submitted", "Returned"],
      ],
      ["tags", "Tags", "text"],
      ["recurrence", "Repeat", "select", ["", "Daily", "Weekly"]],
      ["parent_id", "Parent task", "task"],
      ["dependency_id", "Depends on", "task"],
    ],
  },
  semesters: {
    singular: "semester",
    fields: [
      ["title", "Semester name", "text", 1],
      ["start", "Start date", "date"],
      ["end", "End date", "date"],
    ],
  },
  courses: {
    singular: "course",
    fields: [
      ["title", "Course name", "text", 1],
      ["teacher", "Instructor", "text"],
      ["credits", "Credit hours", "number"],
      ["semester_id", "Semester", "semester"],
      ["color", "Color", "color"],
    ],
  },
  events: {
    singular: "event",
    fields: [
      ["title", "Event title", "text", 1],
      ["kind", "Type", "select", ["Study", "Class", "Exam", "Personal"]],
      ["course_id", "Course", "course"],
      ["task_id", "Linked task", "task"],
      ["start", "Start", "datetime-local", 1],
      ["end", "End", "datetime-local", 1],
      ["recurrence", "Repeat", "select", ["", "Daily", "Weekly"]],
    ],
  },
  habits: {
    singular: "habit",
    fields: [
      ["title", "Habit name", "text", 1],
      ["target", "Target count", "number"],
      ["cadence", "Frequency", "select", ["Daily", "Weekly"]],
    ],
  },
  notes: {
    singular: "note",
    fields: [
      ["title", "Note title", "text", 1],
      ["course_id", "Course", "course"],
      ["task_id", "Assignment or task", "task"],
      ["tags", "Tags", "text"],
      ["body", "Note", "rich"],
      ["pinned", "Pinned", "checkbox"],
    ],
  },
  focus_sessions: {
    singular: "focus session",
    fields: [
      ["minutes", "Minutes", "number"],
      ["started", "Started", "datetime-local", 1],
      ["task_id", "Task", "task"],
    ],
  },
  goals: {
    singular: "goal",
    fields: [
      ["title", "Goal name", "text", 1],
      ["target", "Target", "number"],
      ["progress", "Progress", "number"],
    ],
  },
};
function fieldHTML(f, record = {}) {
  const [key, label, type, required] = f;
  let v = record[key] ?? "";
  if (type === "number" && v === "")
    v =
      key === "duration"
        ? 30
        : key === "actual" || key === "progress" || key === "credits"
          ? 0
          : 1;
  if (type === "color" && !v) v = "#8065e8";
  if (type === "datetime-local" && v) v = v.slice(0, 16);
  let control = "";
  if (
    type === "select" ||
    type === "course" ||
    type === "task" ||
    type === "semester"
  ) {
    let options =
      type === "select"
        ? required.map((x) => [x, x || "Does not repeat"])
        : [
            ["", "None"],
            ...(type === "course"
              ? S.courses
              : type === "semester"
                ? S.semesters
                : S.tasks
            )
              .filter(
                (x) =>
                  type !== "task" ||
                  x.id !== record.id ||
                  !["parent_id", "dependency_id"].includes(key),
              )
              .map((x) => [x.id, x.title]),
          ];
    control = `<select class="form-select" name="${key}">${options.map(([id, n]) => `<option value="${esc(id)}" ${String(v) === String(id) ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>`;
  } else if (type === "rich") {
    control = `<div class="toolbar" style="margin-bottom:5px"><button type="button" class="btn-secondary-sf" data-format="bold"><b>B</b></button><button type="button" class="btn-secondary-sf" data-format="italic"><i>I</i></button><button type="button" class="btn-secondary-sf" data-format="insertUnorderedList">• List</button></div><div class="field rich-editor" contenteditable="true" role="textbox" aria-label="Note body" style="min-height:130px">${sanitize(v)}</div>`;
  } else if (type === "checkbox")
    control = `<input type="checkbox" name="${key}" ${v ? "checked" : ""}>`;
  else
    control = `<input class="form-control" name="${key}" type="${type}" value="${esc(v)}" ${required ? "required" : ""} ${type === "number" ? 'min="' + (["target"].includes(key) ? 1 : 0) + '" step="any"' : ""}>`;
  return `<div class="formfield"><label>${esc(label)}${required === 1 ? " *" : ""}${control}</label></div>`;
}
function sanitize(html) {
  const doc = new DOMParser().parseFromString(String(html), "text/html");
  const allowed = new Set([
    "B",
    "STRONG",
    "I",
    "EM",
    "U",
    "P",
    "DIV",
    "BR",
    "UL",
    "OL",
    "LI",
    "H2",
    "H3",
  ]);
  function clean(n) {
    if (n.nodeType === 3) return esc(n.textContent);
    if (n.nodeType !== 1) return "";
    let inner = [...n.childNodes].map(clean).join("");
    return allowed.has(n.tagName)
      ? `<${n.tagName.toLowerCase()}>${inner}</${n.tagName.toLowerCase()}>`
      : inner;
  }
  return [...doc.body.childNodes].map(clean).join("");
}
function modal(title, body, wide = false) {
  if (!$("#overlay .modal-sf")) previousFocus = document.activeElement;
  $("#overlay").innerHTML =
    `<div class="overlayback"><section class="modal-sf ${wide ? "wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="modal-head"><h2>${esc(title)}</h2><button class="iconbtn" data-act="close" aria-label="Close">${icon("close")}</button></div>${body}</section></div>`;
  document.body.style.overflow = "hidden";
  setTimeout(() => {
    const target =
      $(
        "#overlay input:not([type=checkbox]), #overlay textarea, #overlay select",
      ) || $("#overlay .modal-sf button");
    target?.focus();
  }, 20);
}
function closeModal() {
  $("#overlay").innerHTML = "";
  document.body.style.overflow = "";
  if (previousFocus?.isConnected) previousFocus.focus();
  previousFocus = null;
}
function editRecord(table, id = null, preset = {}) {
  const rec = id ? S[table].find((x) => x.id === Number(id)) : { ...preset };
  if (id && !rec) return;
  const cfg = config[table];
  modal(
    (id ? "Edit " : "New ") + cfg.singular,
    `${rec.recurrence && table === "events" ? '<p class="notice">Changes apply to the entire recurring series.</p>' : ""}<form id="record-form" data-table="${table}"  data-id="${id || ""}">${cfg.fields.map((f) => fieldHTML(f, rec)).join("")}<div class="modal-actions">${button("Cancel", "close", "", "btn-secondary-sf")}<button class="btn-primary-sf" type="submit">Save ${cfg.singular}</button></div></form>`,
    true,
  );
}
function readFields(form, table) {
  const fd = new FormData(form),
    out = {};
  for (const [key, label, type, required] of config[table].fields) {
    if (type === "rich")
      out[key] = sanitize(form.querySelector(".rich-editor").innerHTML);
    else if (type === "checkbox") out[key] = fd.has(key) ? 1 : 0;
    else if (type === "course" || type === "task" || type === "semester")
      out[key] = fd.get(key) ? Number(fd.get(key)) : null;
    else if (type === "number") out[key] = Number(fd.get(key));
    else out[key] = fd.get(key) || "";
  }
  return out;
}
function recordActions(table, id) {
  return `<button class="iconbtn" data-edit="${table}" data-id="${id}" aria-label="Edit">${icon("edit")}</button><button class="iconbtn" data-delete="${table}" data-id="${id}" aria-label="Delete">${icon("trash")}</button>`;
}
function taskRow(t) {
  return `<div class="record">${page === "tasks" ? '<input type="checkbox" class="task-select" aria-label="Select task" data-select="' + t.id + '" ' + (selectedTasks.has(t.id) ? "checked" : "") + ">" : ""}<button class="check ${t.status === "Done" ? "done" : ""}" data-complete="${t.id}" aria-label="Toggle completion">${t.status === "Done" ? icon("check") : ""}</button><div class="grow"><div class="row-title" style="${t.status === "Done" ? "text-decoration:line-through;opacity:.7" : ""}">${esc(t.title)}</div><div class="row-meta">${esc(courseName(t.course_id))} · ${esc(t.kind)} · ${esc(dateFmt(t.due))} · ${mins(t.duration)}${t.kind === "Assignment" ? " · " + esc(t.submission) : ""}${S.tasks.some((x) => x.parent_id === t.id) ? " · " + S.tasks.filter((x) => x.parent_id === t.id && x.status === "Done").length + "/" + S.tasks.filter((x) => x.parent_id === t.id).length + " subtasks" : ""}</div></div><span class="pill" style="${toneStyle(t.priority === "High" ? "pink" : t.priority === "Low" ? "teal" : "orange")}">${esc(t.priority)}</span>${recordActions("tasks", t.id)}<button class="iconbtn" data-archive="${t.id}" aria-label="Archive task">${icon("file")}</button></div>`;
}
function taskPage() {
  let rows = S.tasks.filter((t) =>
    taskFilter === "Archived" ? t.archived : !t.archived,
  );
  if (taskFilter === "Open") rows = rows.filter((t) => t.status !== "Done");
  if (taskFilter === "Done") rows = rows.filter((t) => t.status === "Done");
  if (priorityFilter !== "All priorities")
    rows = rows.filter((t) => t.priority === priorityFilter);
  if (courseFilter !== "All courses")
    rows = rows.filter((t) => String(t.course_id) === courseFilter);
  if (query)
    rows = rows.filter((t) =>
      (t.title + " " + t.tags + " " + courseName(t.course_id))
        .toLowerCase()
        .includes(query.toLowerCase()),
    );
  const sort = localStorage.getItem("sf-sort") || "Due";
  rows.sort((a, b) =>
    sort === "Priority"
      ? ["High", "Medium", "Low"].indexOf(a.priority) -
        ["High", "Medium", "Low"].indexOf(b.priority)
      : sort === "Title"
        ? a.title.localeCompare(b.title)
        : (a.due || "9999").localeCompare(b.due || "9999"),
  );
  return (
    heading(
      "Tasks",
      "Manage assignments, deadlines and everyday work.",
      button("New task", "new-task"),
    ) +
    `<div class="toolbar"><div class="seg">${["List", "Board", "Calendar"].map((v) => `<button class="${taskView === v ? "active" : ""}" data-view="${v}">${v}</button>`).join("")}</div><input id="task-search" placeholder="Search tasks" value="${esc(query)}"><select id="task-filter" aria-label="Filter tasks">${["Active", "Open", "Done", "Archived"].map((v) => `<option ${v === taskFilter ? "selected" : ""}>${v}</option>`).join("")}</select><select id="priority-filter" aria-label="Filter by priority">${["All priorities", "High", "Medium", "Low"].map((x) => `<option ${x === priorityFilter ? "selected" : ""}>${x}</option>`).join("")}</select><select id="course-filter" aria-label="Filter by course"><option>All courses</option>${S.courses.map((c) => `<option value="${c.id}" ${String(c.id) === courseFilter ? "selected" : ""}>${esc(c.title)}</option>`).join("")}</select>${button("Bulk actions", "bulk", "sliders", "btn-secondary-sf")}<select id="task-sort" aria-label="Sort tasks">${["Due", "Priority", "Title"].map((v) => `<option ${v === sort ? "selected" : ""}>${v}</option>`).join("")}</select></div>` +
    (taskView === "Board"
      ? `<div class="board">${["To do", "In progress", "Done"]
          .map(
            (s) =>
              `<section class="boardcol" data-drop-status="${s}"><h3>${s} · ${rows.filter((t) => t.status === s).length}</h3>${rows
                .filter((t) => t.status === s)
                .map(
                  (t) =>
                    `<div class="boardcard" draggable="true" data-drag-task="${t.id}"><div class="row-title">${esc(t.title)}</div><div class="row-meta">${esc(courseName(t.course_id))}</div>${recordActions("tasks", t.id)}</div>`,
                )
                .join("")}</section>`,
          )
          .join("")}</div>`
      : taskView === "Calendar"
        ? '<section class="panel"><div id="calendar-view"></div></section>'
        : `<section class="panel">${rows.length ? rows.map(taskRow).join("") : empty("No matching tasks. Create one to get started.", "tasks")}</section>`)
  );
}
function coursePage() {
  if (courseId) {
    const c = courseFor(courseId);
    if (!c) {
      courseId = null;
      return coursePage();
    }
    return (
      `<button class="btn-quiet" data-act="courses-back">← All courses</button>` +
      heading(
        c.title,
        `${c.teacher || "No instructor"} · ${c.credits} credits · ${c.semester || S.profile.semester || "Current semester"}`,
        button("Edit course", "edit-course", "edit"),
      ) +
      `<div class="dashgrid"><section class="panel"><div class="panel-head"><h2>Course work</h2><div>${button("Add assignment", "course-task", "plus", "btn-quiet")}${button("Add exam", "course-exam", "plus", "btn-quiet")}</div></div>${
        S.tasks
          .filter((t) => t.course_id === c.id)
          .map(taskRow)
          .join("") || empty("No course work yet.", "tasks")
      }</section><section class="panel"><div class="panel-head"><h2>Course notes</h2>${button("Add note", "course-note", "plus", "btn-quiet")}</div>${
        S.notes
          .filter((n) => n.course_id === c.id)
          .map(
            (n) =>
              `<div class="record"><div class="grow">${esc(n.title)}</div>${recordActions("notes", n.id)}</div>`,
          )
          .join("") || empty("No notes yet.", "notes")
      }</section></div>`
    );
  }
  return (
    heading(
      "Courses",
      "Your semester, organized by subject.",
      button("New course", "new-course"),
    ) +
    `<section class="panel" style="margin-bottom:16px"><div class="panel-head"><h2>Semesters</h2>${button("Add semester", "new-semester", "plus", "btn-quiet")}</div>${S.semesters.map((s) => `<div class="record"><div class="grow"><div class="row-title">${esc(s.title)}</div><div class="row-meta">${esc(dateFmt(s.start))} – ${esc(dateFmt(s.end))}</div></div>${recordActions("semesters", s.id)}</div>`).join("") || '<p class="sub">Create a semester to group your courses.</p>'}</section>` +
    `<div class="gridcards">${S.courses
      .map((c) => {
        const count = S.tasks.filter((t) => t.course_id === c.id),
          done = count.filter((t) => t.status === "Done").length;
        return `<section class="panel coursecard" style="--tone:${esc(c.color)}"><div class="coursebar"></div><span class="stat-icon" style="${toneStyle(toneFor(c.id))}">${icon("courses")}</span><h2 style="margin-top:12px">${esc(c.title)}</h2><p class="sub">${esc(c.teacher || "No instructor")} · ${c.credits} credits</p><div class="row-meta" style="margin:15px 0 5px">${done} of ${count.length} tasks complete</div><div style="height:6px;border-radius:8px;background:var(--line)"><div style="height:100%;border-radius:8px;background:var(--tone);width:${count.length ? (done / count.length) * 100 : 0}%"></div></div><button class="btn-quiet" data-course="${c.id}" style="margin-top:12px">Open workspace ${icon("arrow")}</button></section>`;
      })
      .join(
        "",
      )}</div>${S.courses.length ? "" : empty("Add your first course to build your academic workspace.", "courses")}`
  );
}
function eventOccurrences(from, to) {
  const out = [];
  for (const e of S.events) {
    const a = new Date(e.start),
      b = new Date(e.end),
      step = e.recurrence === "Daily" ? 1 : e.recurrence === "Weekly" ? 7 : 0;
    if (!step) {
      if (e.start.slice(0, 10) <= to && e.end.slice(0, 10) >= from) out.push(e);
      continue;
    }
    const first = Math.max(
      0,
      Math.floor((new Date(from + "T00:00") - b) / (step * 86400000)) - 1,
    );
    for (let i = first; i < first + 400; i++) {
      const start = new Date(a),
        end = new Date(b);
      start.setDate(start.getDate() + i * step);
      end.setDate(end.getDate() + i * step);
      if (localDate(start) > to) break;
      if (localDate(end) >= from)
        out.push({ ...e, start: toLocal(start), end: toLocal(end) });
    }
  }
  return out;
}
function calendarPage() {
  return (
    heading(
      "Calendar",
      "Plan classes, study blocks and personal events.",
      button("New event", "new-event"),
    ) +
    `<div class="toolbar">${button("Suggest study blocks", "schedule", "spark", "btn-secondary-sf")}</div><section class="panel"><div id="calendar-view"></div></section>`
  );
}
function initCalendar() {
  const el = $("#calendar-view");
  if (!el || typeof FullCalendar === "undefined") return;
  if (calendar) {
    calendar.destroy();
    calendar = null;
  }
  const isTask = page === "tasks";
  const taskEntries = S.tasks
    .filter((t) => t.due && !t.archived)
    .map((t) => ({
      id: "task:" + t.id,
      title: t.title + " · due",
      start: t.due,
      durationEditable: false,
      backgroundColor: "#b34d74",
    }));
  calendar = new FullCalendar.Calendar(el, {
    initialView:
      innerWidth < 600
        ? "timeGridDay"
        : isTask
          ? "dayGridMonth"
          : S.profile.preferences.calendarView || "timeGridWeek",
    firstDay: Number(S.profile.preferences.weekStart || 0),
    headerToolbar: {
      left: "prev,next today",
      center: "title",
      right: "dayGridMonth,timeGridWeek,timeGridDay,listWeek",
    },
    buttonText: {
      today: "Today",
      month: "Month",
      week: "Week",
      day: "Day",
      list: "Agenda",
    },
    height: 720,
    slotMinTime: "07:00:00",
    slotMaxTime: "22:00:00",
    scrollTime: "08:00:00",
    editable: !isTask,
    events(info, success) {
      const entries = isTask
        ? taskEntries
        : [
            ...eventOccurrences(
              info.startStr.slice(0, 10),
              info.endStr.slice(0, 10),
            ).map((e) => ({
              id: "event:" + e.id,
              title: e.title,
              start: e.start,
              end: e.end,
              backgroundColor: courseFor(e.course_id)?.color || "#6955d9",
            })),
            ...taskEntries,
          ];
      success(entries);
    },
    eventResize: async (info) => {
      try {
        const [type, id] = info.event.id.split(":");
        if (type !== "event" || !info.event.end) {
          info.revert();
          return;
        }
        const base = S.events.find((e) => e.id === Number(id));
        if (base.recurrence) {
          info.revert();
          editRecord("events", id);
          return;
        }
        await mutate("events/" + id, { end: toLocal(info.event.end) });
      } catch (e) {
        info.revert();
        toast(e.message, true);
      }
    },
    eventClick(info) {
      const [type, id] = info.event.id.split(":");
      editRecord(type === "task" ? "tasks" : "events", id);
    },
    dateClick(info) {
      const start =
        info.dateStr.length === 10
          ? info.dateStr + "T09:00"
          : info.dateStr.slice(0, 16);
      editRecord("events", null, {
        start,
        end: toLocal(new Date(new Date(start).getTime() + 3600000)),
      });
    },
    eventDrop: async (info) => {
      try {
        const [type, id] = info.event.id.split(":");
        if (type === "task")
          await mutate("tasks/" + id, { due: toLocal(info.event.start) });
        else {
          const base = S.events.find((e) => e.id === Number(id)),
            shift = info.delta.days * 86400000 + info.delta.milliseconds;
          if (
            base.recurrence &&
            !confirm("Move the entire recurring series?")
          ) {
            info.revert();
            return;
          }
          await mutate("events/" + id, {
            start: toLocal(new Date(new Date(base.start).getTime() + shift)),
            end: toLocal(new Date(new Date(base.end).getTime() + shift)),
          });
        }
      } catch (e) {
        info.revert();
        toast(e.message, true);
      }
    },
  });
  calendar.render();
}
function toLocal(d) {
  return (
    localDate(d) +
    "T" +
    String(d.getHours()).padStart(2, "0") +
    ":" +
    String(d.getMinutes()).padStart(2, "0")
  );
}
function habitPage() {
  const today = localDate();
  return (
    heading(
      "Habits",
      "Build consistency with daily and weekly targets.",
      button("New habit", "new-habit"),
    ) +
    `<div class="gridcards">${S.habits
      .map((h) => {
        const logs = S.habit_logs.filter((l) => l.habit_id === h.id),
          todayCount = logs.find((l) => l.day === today)?.count || 0;
        let streak = 0,
          d = wallNow();
        while (
          logs.some((l) => l.day === localDate(d) && l.count >= h.target)
        ) {
          streak++;
          d.setDate(d.getDate() - 1);
        }
        const days = Array.from({ length: 7 }, (_, i) => {
          let x = wallNow();
          x.setDate(x.getDate() - 6 + i);
          return localDate(x);
        });
        const monday = wallNow();
        monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
        const weekCount = logs
          .filter((l) => l.day >= localDate(monday) && l.day <= today)
          .reduce((n, l) => n + l.count, 0);
        return `<section class="panel"><div class="panel-head"><h2>${esc(h.title)}</h2>${recordActions("habits", h.id)}</div><p class="sub">${esc(h.cadence)} target · ${h.target} check-ins</p><div class="toolbar" style="margin:14px 0">${days.map((day) => `<span title="${day}" style="width:26px;height:26px;border-radius:7px;background:${logs.some((l) => l.day === day) ? "#8170e8" : "var(--line)"}"></span>`).join("")}</div><p class="sub">${h.cadence === "Daily" ? streak + " day streak" : weekCount + "/" + h.target + " this week"} · ${todayCount} today</p><button class="btn-secondary-sf" data-habit="${h.id}" style="margin-top:12px">${icon("check")} Check in</button> <button class="btn-quiet" data-habit-calendar="${h.id}">Calendar</button></section>`;
      })
      .join(
        "",
      )}</div>${S.habits.length ? "" : empty("Create a habit to begin tracking consistency.", "habits")}`
  );
}
function habitCalendar(id, day = localDate()) {
  const h = S.habits.find((x) => x.id === id),
    logs = S.habit_logs.filter((l) => l.habit_id === id);
  const d = new Date(day + "T12:00"),
    first = new Date(d.getFullYear(), d.getMonth(), 1),
    length = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const current = logs.find((l) => l.day === day);
  modal(
    h.title + " · " + dateFmt(day, { month: "long", year: "numeric" }),
    `<div class="habit-grid">${["S", "M", "T", "W", "T", "F", "S"].map((x) => `<span class="muted">${x}</span>`).join("")}${"<span></span>".repeat(first.getDay())}${Array.from(
      { length },
      (_, i) => {
        const date = localDate(
          new Date(first.getFullYear(), first.getMonth(), i + 1),
        );
        return `<button class="${logs.some((l) => l.day === date) ? "logged" : ""} ${date === day ? "chosen" : ""}" data-habit-day="${date}" data-habit-id="${id}">${i + 1}</button>`;
      },
    ).join("")}</div>
 <form id="habit-log-form" data-habit="${id}"><div class="twofield" style="margin-top:16px"><div><label>Date<input type="date" name="day" value="${day}" required></label></div><div><label>Check-ins<input type="number" min="0" name="count" value="${current?.count || 0}" required></label></div></div><div class="modal-actions"><button class="btn-primary-sf">Save check-in</button></div></form>`,
  );
}
function notesPage() {
  const rows = S.notes
    .filter((n) =>
      (n.title + " " + n.body + " " + n.tags)
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
    .sort((a, b) => b.pinned - a.pinned || b.id - a.id);
  return (
    heading(
      "Notes",
      "Capture and organize your course knowledge.",
      button("New note", "new-note"),
    ) +
    `<div class="toolbar"><input id="note-search" placeholder="Search notes" value="${esc(query)}"></div><div class="gridcards">${rows.map((n) => `<section class="panel"><div class="panel-head"><h2>${n.pinned ? "◆ " : ""}${esc(n.title)}</h2>${recordActions("notes", n.id)}</div><p class="sub">${esc(courseName(n.course_id))} · ${esc(n.tags)}</p><div class="note-body" style="margin-top:10px">${sanitize(n.body)}</div><button class="btn-quiet" data-history="${n.id}">Version history</button></section>`).join("")}</div>${rows.length ? "" : empty("No notes found.", "notes")}`
  );
}
function focusPage() {
  return (
    heading(
      "Focus timer",
      "A distraction-free space for deep work.",
      button(
        document.body.classList.contains("focus-immersive")
          ? "Exit focus mode"
          : "Enter focus mode",
        "immersive",
        "focus",
        "btn-secondary-sf",
      ),
    ) +
    `<section class="panel focuspanel"><div class="seg">${["Focus", "Short break", "Long break"].map((m) => `<button data-timer-mode="${m}" class="${timerMode === m ? "active" : ""}">${m}</button>`).join("")}</div><div class="focus-ring" id="focus-ring" style="--progress:${(remaining / Math.max(timerTotal, 1)) * 100}%"><div class="focus-ring-inner"><div class="focusclock" id="clock-display">${clockText()}</div><span class="eyebrow">${esc(timerMode)}</span></div></div><div class="toolbar" style="justify-content:center"><select id="focus-task" ${timerStart ? "disabled" : ""}><option value="">No linked task</option>${S.tasks
      .filter((t) => t.status !== "Done")
      .map(
        (t) =>
          `<option value="${t.id}" ${timerTask == t.id ? "selected" : ""}>${esc(t.title)}</option>`,
      )
      .join(
        "",
      )}</select><input id="focus-minutes" ${timer ? "disabled" : ""} type="number" min="1" max="180" value="${Math.ceil(remaining / 60)}" aria-label="Duration in minutes" style="width:85px"></div><div class="toolbar" style="justify-content:center">${button(timer ? "Pause" : "Start session", "timer-toggle", timer ? "pause" : "play")}${button("Reset", "timer-reset", "", "btn-secondary-sf")}${button("Log elapsed", "timer-log", "check", "btn-secondary-sf")}</div></section>
 <section class="panel chartpanel"><div class="panel-head"><h2>Focus history</h2></div>${
   S.focus_sessions
     .slice(0, 10)
     .map(
       (f) =>
         `<div class="record">${icon("clock")}<div class="grow">${esc(dateFmt(f.started))} · ${mins(f.minutes)}</div>${recordActions("focus_sessions", f.id)}</div>`,
     )
     .join("") || empty("Completed sessions will appear here.", "focus")
 }</section>`
  );
}
function clockText() {
  return (
    String(Math.floor(remaining / 60)).padStart(2, "0") +
    ":" +
    String(remaining % 60).padStart(2, "0")
  );
}
function analyticsPage() {
  const tasks = S.tasks.filter((t) => !t.archived),
    done = tasks.filter((t) => t.status === "Done").length,
    focus = S.focus_sessions.reduce((a, f) => a + f.minutes, 0);
  const missed = tasks.filter(
    (t) =>
      t.due &&
      (t.status === "Done"
        ? t.completed && t.completed > t.due
        : t.due < toLocal(wallNow())),
  ).length;
  const logs = S.habit_logs.length,
    days = new Set(logs ? S.habit_logs.map((l) => l.day) : []).size;
  return (
    heading("Analytics", "Insights calculated from your recorded activity.") +
    `<div class="stats row">${stat("target", tasks.length ? Math.round((done / tasks.length) * 100) + "%" : "0%", "Task completion", "purple", done + "/" + tasks.length)}${stat("clock", mins(focus), "Total focus", "orange", "All time")}${stat("calendar", missed, "Missed deadlines", "pink", "Open")}${stat("habits", days, "Habit active days", "teal", logs + " logs")}</div>
 <section class="panel"><div class="panel-head"><div><h2>Activity trends</h2><p class="sub">${metric === "Focus" ? "Recorded focus minutes" : "Completed tasks"}</p></div><div class="toolbar" style="margin:0"><select id="metric-select" aria-label="Activity metric">${["Focus", "Tasks"].map((m) => `<option ${metric === m ? "selected" : ""}>${m}</option>`).join("")}</select><div class="seg">${["Day", "Week", "Month"].map((r) => `<button data-range="${r}" class="${chartRange === r ? "active" : ""}">${r}</button>`).join("")}</div></div></div><div class="chart-wrap"><canvas id="activityChart"></canvas></div></section>
 <div class="dashgrid" style="margin-top:17px"><section class="panel"><div class="panel-head"><div><h2>Study distribution</h2><p class="sub">Focus minutes by course</p></div></div><div class="chart-wrap"><canvas id="courseChart"></canvas></div></section><section class="panel"><div class="panel-head"><h2>Habit consistency</h2></div>${
   S.habits
     .map((h) => {
       const days = new Set(
         S.habit_logs.filter((l) => l.habit_id === h.id).map((l) => l.day),
       );
       const count = Array.from({ length: 7 }, (_, i) => {
         const d = wallNow();
         d.setDate(d.getDate() - i);
         return localDate(d);
       }).filter((d) => days.has(d)).length;
       return `<div class="record"><div class="grow"><div class="row-title">${esc(h.title)}</div><div class="row-meta">${count} of 7 days checked in</div></div></div>`;
     })
     .join("") || empty("No habits tracked yet.", "habits")
 }</section></div>
 <section class="panel chartpanel"><h2>Course workload</h2>${
   S.courses
     .map((c) => {
       let ts = tasks.filter((t) => t.course_id === c.id),
         planned = ts.reduce((a, t) => a + t.duration, 0),
         actual = ts.reduce((a, t) => a + t.actual, 0);
       return `<div class="record"><div class="grow"><div class="row-title">${esc(c.title)}</div><div class="row-meta">Planned ${mins(planned)} · Actual ${mins(actual)}</div></div></div>`;
     })
     .join("") || empty("Add courses and tasks to see workload.", "courses")
 }</section>`
  );
}
function applyTheme() {
  theme =
    S?.profile?.preferences?.theme ||
    localStorage.getItem("sf-theme") ||
    "light";
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("sf-theme", theme);
}
function restoreChat() {
  chat = [];
  for (const item of [...(S.ai_interactions || [])].reverse()) {
    try {
      const r = JSON.parse(item.response);
      chat.push(
        { role: "user", text: item.prompt },
        { role: "assistant", text: r.answer, tasks: r.tasks },
      );
    } catch {}
  }
}
function aiPage() {
  return (
    heading(
      "AI study assistant",
      "Plan, review and prioritize with your academic context.",
    ) +
    `<div class="notice"><b>StudyFlow Local Assistant</b><br>A trained intent classifier answers supported workspace questions on your server. It can summarize your data and suggest starter tasks. It does not generate open-ended answers.</div>` +
    `<section class="panel"><div class="panel-head"><div><h2>Study conversation</h2><p class="sub">Your tasks and calendar provide context for each request.</p></div></div>
 <div class="chat" id="chat">${chat.map((m, i) => `<div class="bubble ${m.role === "user" ? "user" : ""}">${esc(m.text)}${m.tasks?.length ? `<div style="margin-top:9px">${m.tasks.map((t) => `<div>• ${esc(t.title)} · ${t.duration}m</div>`).join("")}<button class="btn-secondary-sf" data-ai-save="${i}" ${m.saved ? "disabled" : ""}>${m.saved ? "Saved" : "Review tasks"}</button></div>` : ""}</div>`).join("") || empty("Ask for a study plan or a summary of your workload.", "spark")}</div>
 <form id="ai-form"><textarea name="prompt" required maxlength="3000" placeholder="Ask about your tasks, calendar or focus time…"></textarea>${S.ai_configured ? '<label>Assistant engine<select name="engine"><option value="local">StudyFlow Local</option><option value="hosted">Hosted AI provider</option></select></label><p class="sub">Hosted AI sends workspace context to your configured provider and may incur charges.</p>' : ""}<div class="modal-actions"><button class="btn-primary-sf">Send request ${icon("arrow")}</button></div></form></section>`
  );
}
let phaseRequest = 0, phaseError = "";
async function loadPhasePage(p) {
  const request = ++phaseRequest, uid = S?.profile.user_id;
  phaseError = "";
  if (p === "reports") reportData = null;
  if (p === "admin") adminData = null;
  try {
    const data = await api(p === "reports" ? "weekly-report" : "admin");
    if (request !== phaseRequest || page !== p || S?.profile.user_id !== uid) return;
    if (p === "reports") reportData = data;
    else adminData = data;
  } catch (error) {
    if (request !== phaseRequest || page !== p || S?.profile.user_id !== uid) return;
    phaseError = error.message;
  }
  render();
}
function phasePlaceholder() {
  return `<section class="panel"><p class="sub">${esc(phaseError || "Loading…")}</p></section>`;
}
function reportPage() {
  const h = heading("Weekly report", "Review your study activity for the current Monday–Sunday week.");
  if (!reportData) return h + phasePlaceholder();
  const r = reportData, m = r.metrics;
  return h + `<section class="panel"><div class="panel-head"><h2>${esc(r.week_start)} – ${esc(r.week_end)}</h2></div>
  <div class="phase-grid">${[[m.focus_minutes,"Focus minutes"],[m.focus_sessions,"Focus sessions"],[m.completed_tasks,"Tasks completed"],[m.habit_checkins,"Habit check-ins"]].map(([v,l]) => `<div class="phase-tile"><strong>${esc(v)}</strong><span>${esc(l)}</span></div>`).join("")}</div></section>
  <section class="panel chartpanel"><h2>AI reflection</h2>${r.report ? `<p class="note-body">${esc(r.report)}</p>` :
    `<p class="sub">Generate suggestions using only the totals above. This sends those totals to the configured AI provider.</p>
    ${S.ai_configured ? button("Generate reflection","generate-weekly","spark","btn-primary-sf") : '<p class="sub">Hosted AI is not configured on this server.</p>'}</`}</section>`;
}
function badgesPage() {
  return heading("Achievements", "Earn badges as you study and complete goals.") +
    `<div class="phase-grid">${(S.achievements || []).map(b => `<section class="panel badge-card"><span class="badge-symbol ${b.earned ? "earned" : ""}">${icon("badges")}</span>
    <h2>${esc(b.name)}</h2><p class="sub">${esc(b.description)}</p>
    <progress max="${b.target}" value="${b.progress}"></progress><p class="sub">${b.earned ? "Earned" : `${b.progress} / ${b.target}`}</p></section>`).join("")}</div>`;
}
function adminPage() {
  const h = heading("Admin dashboard", "Aggregate site activity and database status.");
  if (!adminData) return h + phasePlaceholder();
  const a = adminData, max = Math.max(1, ...a.days.map(d => d.active_users));
  return h + `<section class="panel"><div class="phase-grid">${[[a.users,"Accounts"],[a.registrations_today,"New today (UTC)"],[a.page_views_today,"Page views today"],[a.tasks,"Tasks"],[a.focus_sessions,"Focus sessions"]].map(([v,l]) => `<div class="phase-tile"><strong>${esc(v)}</strong><span>${esc(l)}</span></div>`).join("")}</div></section>
  <section class="panel chartpanel"><h2>Daily active accounts</h2><p class="sub">Signed-in workspace activity, UTC, last seven days.</p>
  ${a.days.map(d => `<div class="activity-row"><span>${esc(d.day)}</span><progress max="${max}" value="${d.active_users}"></progress><b>${d.active_users}</b></div><p class="sub">Page views · ${d.page_views}</p>`).join("")}</section>
  <section class="panel chartpanel"><h2>Database</h2><p class="sub">${esc(a.database)}</p></section>`;
}
function workflowDashboard() {
  if (!workflowRuns) return '<section class="panel workflow-panel"><p class="sub">Loading workflows…</p></section>';
  const { templates, runs } = workflowRuns;
  return `<section class="panel workflow-panel"><h2>Reusable templates</h2>
    <div class="phase-grid">${templates.map(t => `<div class="phase-tile"><strong>${esc(t.name)}</strong><p class="sub">${esc(t.description)}</p>
      <button class="btn-secondary-sf" data-wtemplate="${esc(t.key)}">Use template</button></div>`).join("")}</div></section>
    <section class="panel workflow-panel"><h2>Workflow history</h2>
    ${runs.length ? runs.map(r => `<div class="workflow-task"><strong>${esc(r.goal)}</strong>
      <p class="sub">${esc(r.kind)} · ${esc(r.deadline.replace("T"," "))} ${r.archived ? " · Archived" : ""}</p>
      <progress max="${Math.max(1,r.progress.total)}" value="${r.progress.done}"></progress>
      <p class="sub">${r.progress.done}/${r.progress.total} tasks done</p>
      <button class="btn-secondary-sf" data-wrun="${r.id}">View workflow</button></div>`).join("") :
      '<p class="sub">Saved plans will appear here.</p>'}</section>`;
}
async function loadWorkflowRuns() {
  const uid = S?.profile.user_id;
  try {
    const data = await api("workflow/runs");
    if (S?.profile.user_id === uid && page === "workflow") {
      workflowRuns = data;
      if (!workflowRun && !workflowPlan) render();
    }
  } catch (e) { if (page === "workflow" && S?.profile.user_id === uid) toast(e.message); }
}
async function openWorkflowRun(id) {
  const uid = S?.profile.user_id;
  const data = await api("workflow/runs/" + id);
  if (page !== "workflow" || S?.profile.user_id !== uid) return;
  workflowRun = data;
  workflowReplan = workflowReplanKey = null;
  const deadline = new Date(data.deadline);
  if (!Number.isFinite(deadline.getTime()) || deadline <= wallNow()) {
    deadline.setTime(wallNow().getTime());
    deadline.setDate(deadline.getDate()+7);
    deadline.setHours(18,0,0,0);
  }
  workflowDeadline = toLocal(deadline);
  render();
}
function workflowDetailPage() {
  const r = workflowRun, p = r.progress;
  return heading("Workflow details", "Review progress and adjust your study schedule.") +
    `<section class="panel workflow-panel"><button class="btn-secondary-sf" data-act="workflow-back">Back to workflows</button>
    <h2>${esc(r.goal)}</h2><p class="sub">${esc(r.kind)} · Deadline ${esc(r.deadline.replace("T"," "))}</p>
    <progress max="${Math.max(1,p.total)}" value="${p.done}"></progress>
    <p class="sub">${p.done}/${p.total} tasks done · ${p.upcoming_blocks} upcoming blocks · ${p.past_uncompleted_blocks} past blocks on unfinished tasks</p>
    ${r.tasks.map(t => `<div class="workflow-task"><strong>${esc(t.title)}</strong><p class="sub">${esc(t.status)} · ${t.actual}/${t.duration} minutes logged</p></div>`).join("")}
    <button class="btn-secondary-sf" data-warchive="${r.archived ? "restore" : "archive"}">${r.archived ? "Restore workflow" : "Archive workflow"}</button>
    </section>
    ${r.archived ? "" : `<section class="panel workflow-panel"><h2>Adapt your schedule</h2>
      <p class="sub">Keep existing future blocks and propose time for unfinished work. Saving updates unfinished task deadlines.</p>
      ${workflowReplan ? `<form id="workflow-replan-save">
        ${workflowReplan.slots.map((s,i) => `<div class="workflow-slot">
          <label class="workflow-check"><input type="checkbox" data-rslot="${i}" data-field="selected" ${s.selected ? "checked" : ""}> ${esc(workflowReplan.tasks.find(t => t.task_id === s.task_id)?.title || "Study block")}</label>
          <div class="twofield"><div class="formfield"><label>Start<input type="datetime-local" required data-rslot="${i}" data-field="start" value="${esc(s.start)}"></label></div>
          <div class="formfield"><label>End<input type="datetime-local" required data-rslot="${i}" data-field="end" value="${esc(s.end)}"></label></div></div></div>`).join("")}
        ${workflowReplan.remaining.some(n => n > 0) ? '<p class="sub">Some work could not be scheduled within the deadline.</p>' : ""}
        <button class="btn-primary-sf" type="submit">Save reviewed changes</button>
        <button class="btn-secondary-sf" type="button" data-act="workflow-replan-edit">Edit deadline</button>
      </form>` : `<form id="workflow-replan-preview"><div class="formfield"><label>Deadline<input type="datetime-local" name="deadline" required value="${esc(workflowDeadline)}"></label></div>
      <button class="btn-primary-sf" type="submit">Preview adjustments</button></form>`}</section>`}
    <section class="panel workflow-panel"><h2>History</h2>${r.updates.map(u => `<p class="sub">${esc(u.action)} · ${esc(u.created)} UTC · ${u.blocks_added} blocks added</p>`).join("")}</section>`;
}

function workflowPage() {
  if (workflowRun) return workflowDetailPage();
  if (!workflowDraft) {
    const deadline = wallNow();
    deadline.setDate(deadline.getDate() + 7);
    deadline.setHours(18, 0, 0, 0);
    workflowDraft = { goal: "", kind: "Exam", deadline: toLocal(deadline),
      daily_minutes: 60, course_id: "", use_ai: false };
  }
  const d = workflowDraft;
  const h = heading("Workflow AI", "Turn a study goal into tasks and calendar blocks you can review.");
  if (!workflowPlan) return h + `<section class="panel workflow-panel">
    <div class="panel-head"><h2>Plan a study goal</h2></div>
    <form id="workflow-generate">
      <div class="formfield"><label>Study goal<input name="goal" maxlength="300" required placeholder="Prepare for my database exam" value="${esc(d.goal)}"></label></div>
      <div class="twofield">
        <div class="formfield"><label>Plan type<select name="kind">${["Exam","Assignment","General"].map(k => `<option ${d.kind === k ? "selected" : ""}>${k}</option>`).join("")}</select></label></div>
        <div class="formfield"><label>Course<select name="course_id"><option value="">No course</option>${S.courses.map(c => `<option value="${c.id}" ${String(d.course_id) === String(c.id) ? "selected" : ""}>${esc(c.title)}</option>`).join("")}</select></label></div>
      </div>
      <div class="twofield">
        <div class="formfield"><label>Deadline<input type="datetime-local" name="deadline" required value="${esc(d.deadline)}"></label></div>
        <div class="formfield"><label>Daily study minutes<input type="number" name="daily_minutes" min="30" max="240" required value="${d.daily_minutes}"></label></div>
      </div>
      <label class="workflow-check"><input type="checkbox" name="use_ai" ${d.use_ai ? "checked" : ""} ${S.ai_configured ? "" : "disabled"}> Use hosted AI to suggest tasks</label>
      <p class="sub">${S.ai_configured ? "Optional. Sends your goal, plan type, deadline and daily minutes to the configured AI provider. Usage may incur charges." : "Hosted AI is not configured. A built-in study template is available."} Your study hours and calendar are checked on the server.</p>
      <button type="submit" class="btn-primary-sf">Generate plan</button>
    </form></section>` + workflowDashboard();
  const p = workflowPlan;
  return h + `<section class="panel workflow-panel">
    <div class="panel-head"><h2>Review your plan</h2></div>
    <p class="sub">${p.source === "ai" ? "AI suggestions" : "Study template"} · ${esc(p.request.goal)} · Deadline ${esc(p.request.deadline.replace("T", " "))}</p>
    ${p.notice ? `<p class="notice">${esc(p.notice)}</p>` : ""}
    <p class="sub">Edit tasks and block times. Uncheck any blocks you do not want to schedule. Saving creates all listed tasks and the selected blocks.</p>
    <form id="workflow-save">
      ${p.tasks.map((t,i) => `<section class="workflow-task">
        <h3>Task ${i+1}</h3>
        <div class="formfield"><label>Title<input required maxlength="200" data-wtask="${i}" data-field="title" value="${esc(t.title)}"></label></div>
        <div class="twofield">
          <div class="formfield"><label>Minutes<input type="number" min="5" max="240" required data-wtask="${i}" data-field="duration" value="${t.duration}"></label></div>
          <div class="formfield"><label>Priority<select data-wtask="${i}" data-field="priority">${["Low","Medium","High"].map(v => `<option ${t.priority === v ? "selected" : ""}>${v}</option>`).join("")}</select></label></div>
        </div>
        ${p.slots.map((s,j) => s.task_index !== i ? "" : `<div class="workflow-slot">
          <label class="workflow-check"><input type="checkbox" data-wslot="${j}" data-field="selected" ${s.selected ? "checked" : ""}> Include study block</label>
          <div class="twofield">
            <div class="formfield"><label>Start<input type="datetime-local" required data-wslot="${j}" data-field="start" value="${esc(s.start)}"></label></div>
            <div class="formfield"><label>End<input type="datetime-local" required data-wslot="${j}" data-field="end" value="${esc(s.end)}"></label></div>
          </div></div>`).join("")}
        ${p.remaining[i] ? `<p class="sub">Initially unscheduled: ${p.remaining[i]} minutes.</p>` : ""}
      </section>`).join("")}
      <div class="toolbar"><button type="submit" class="btn-primary-sf">Save approved plan</button>
      <button type="button" class="btn-secondary-sf" data-act="workflow-edit">Edit goal</button></div>
    </form></section>`;
}
function settingsPage() {
  const p = S.profile,
    pref = p.preferences || {};
  return (
    heading("Settings", "Manage your profile, preferences and account.") +
    `<section class="panel" style="max-width:760px"><div class="panel-head"><h2>Student profile</h2></div><form id="profile-form">
 <div class="twofield"><div class="formfield"><label>Name<input name="name" required value="${esc(p.name)}"></label></div><div class="formfield"><label>University<input name="university" value="${esc(p.university)}"></label></div></div>
 <div class="twofield"><div class="formfield"><label>Semester<input name="semester" value="${esc(p.semester)}"></label></div><div class="formfield"><label>Timezone<input name="timezone" value="${esc(pref.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone)}"></label></div></div>
 <h3 style="margin:12px 0">Study preferences</h3><div class="twofield"><div class="formfield"><label>Available from<input type="time" name="from" value="${esc(pref.from || "09:00")}"></label></div><div class="formfield"><label>Available until<input type="time" name="until" value="${esc(pref.until || "21:00")}"></label></div></div>
 <div class="twofield"><div class="formfield"><label>Daily focus goal (minutes)<input type="number" min="1" max="1440" name="focusGoal" value="${esc(pref.focusGoal || 60)}"></label></div><div class="formfield"><label>Theme<select name="theme"><option value="light" ${theme === "light" ? "selected" : ""}>Light</option><option value="dark" ${theme === "dark" ? "selected" : ""}>Dark</option></select></label></div></div>
 <h3 style="margin:12px 0">Calendar preferences</h3><div class="twofield"><div class="formfield"><label>Week starts on<select name="weekStart"><option value="0" ${Number(pref.weekStart || 0) === 0 ? "selected" : ""}>Sunday</option><option value="1" ${Number(pref.weekStart) === 1 ? "selected" : ""}>Monday</option></select></label></div><div class="formfield"><label>Default view<select name="calendarView">${[
   ["timeGridWeek", "Week"],
   ["dayGridMonth", "Month"],
   ["timeGridDay", "Day"],
   ["listWeek", "Agenda"],
 ]
   .map(
     ([v, l]) =>
       `<option value="${v}" ${(pref.calendarView || "timeGridWeek") === v ? "selected" : ""}>${l}</option>`,
   )
   .join("")}</select></label></div></div>
 <label style="margin:8px 0"><input type="checkbox" name="reminders" ${pref.reminders !== false ? "checked" : ""}> Enable deadline reminders</label>
 <label style="margin:8px 0"><input type="checkbox" name="habitReminders" ${pref.habitReminders ? "checked" : ""}> Enable daily habit reminders</label>
 <label style="margin:8px 0"><input type="checkbox" name="sound" ${pref.sound ? "checked" : ""}> Play focus completion sound</label>
 <button class="btn-primary-sf" type="submit">Save preferences</button> <button class="btn-secondary-sf" type="button" data-act="onboarding">Run setup wizard</button></form></section>
 <section class="panel chartpanel" style="max-width:760px"><h2>Install StudyFlow</h2><p class="sub">Add StudyFlow to your home screen for quick access.</p>${button("Install app", "install-app", "plus", "btn-secondary-sf")}</section>
 <section class="panel chartpanel" style="max-width:760px"><h2>Account and data</h2><p class="sub" style="margin:5px 0 14px">${esc(p.email)}</p><div class="toolbar">${button("Export data", "export", "file", "btn-secondary-sf")}${button("Sign out", "account", "user", "btn-secondary-sf")}${p.password_enabled ? button("Change password", "change-password", "settings", "btn-quiet") : ""}${googleConfigured && !p.google_linked ? button("Link Google account", "link-google", "user", "btn-quiet") : ""}</div>${p.google_linked ? '<p class="sub" style="margin-top:12px">Google account connected.</p>' : ""}</section>`
  );
}
function notificationPage() {
  return (
    heading(
      "Notifications",
      "Deadline reminders and workspace activity.",
      button("Mark all read", "read-all", "check", "btn-secondary-sf"),
    ) +
    `<section class="panel">${S.notifications.map((n) => `<div class="record"><span class="tile-icon">${icon("bell")}</span><div class="grow"><div class="row-title">${esc(n.title)}</div><div class="row-meta">${esc(dateFmt(n.created))} · ${n.read ? "Read" : "Unread"}</div></div>${n.read ? "" : `<button class="btn-quiet" data-read="${n.id}">Mark read</button>`}</div>`).join("") || empty("You’re all caught up.", "bell")}</section>`
  );
}
function authPage(mode = "login") {
  document.body.classList.add("auth-mode");
  page = "auth";
  S = null;
  reportData = adminData = null;
  workflowDraft = workflowPlan = workflowKey = null;
  workflowRuns = workflowRun = workflowReplan = workflowReplanKey = null;
  phaseRequest++;
  chrome();
  const register = mode === "register",
    recover = mode === "recover",
    reset = mode === "reset";
  $("#main").innerHTML =
    `<div class="authwrap"><section class="panel authcard">${brand()}<div class="eyebrow">Student workspace</div><h1>${register ? "Create your account" : recover ? "Recover password" : reset ? "Set a new password" : "Welcome back"}</h1><p class="sub" style="margin-bottom:18px">${register ? "Start your personalized student workspace." : recover ? "Enter your account email to request a reset link." : "Access your student workspace."}</p>
 ${authNotice ? `<p class="notice" role="alert">${esc(authNotice)}</p>` : ""}
 ${register || mode === "login" ? googleButton() + '<div class="auth-divider"><span>or use email</span></div>' : ""}
 <form id="auth-form" data-mode="${mode}">${register ? '<div class="formfield"><label>Your name<input name="name" required maxlength="80"></label></div>' : ""}
 ${reset ? "" : '<div class="formfield"><label>Email<input type="email" name="email" required autocomplete="email"></label></div>'}
 ${recover ? "" : passwordField("Password", "password", register || reset ? "new-password" : "current-password", register || reset)}
 <button class="btn-primary-sf" type="submit">${register ? "Create account" : recover ? "Send reset link" : reset ? "Update password" : "Sign in"}</button></form>
 
 <div class="toolbar" style="margin:16px 0 0"><button class="btn-quiet" data-auth="${register ? "login" : "register"}">${register ? "Sign in" : "Create account"}</button><button class="btn-quiet" data-auth="recover">Forgot password?</button></div></section></div>`;
}
function palette() {
  modal(
    "Search workspace",
    `<input id="palette-search" placeholder="Search pages, tasks, courses and notes…" style="width:100%;margin-bottom:10px"><div id="palette-results"></div>`,
  );
  paletteResults("");
}
function paletteResults(q) {
  let items = nav
    .concat([
      ["settings", "Settings"],
      ["notifications", "Notifications"],
    ])
    .map(([id, title]) => ({ title, nav: id, ic: id }));
  items.push(
    ...S.tasks.map((t) => ({
      title: t.title,
      table: "tasks",
      id: t.id,
      ic: "tasks",
    })),
    ...S.courses.map((t) => ({ title: t.title, course: t.id, ic: "courses" })),
    ...S.notes.map((t) => ({
      title: t.title,
      table: "notes",
      id: t.id,
      ic: "notes",
    })),
  );
  $("#palette-results").innerHTML =
    items
      .filter((x) => x.title.toLowerCase().includes(q.toLowerCase()))
      .slice(0, 20)
      .map(
        (x) =>
          `<button class="palette-item" ${x.nav ? `data-nav="${x.nav}"` : x.course ? `data-course="${x.course}"` : `data-edit="${x.table}" data-id="${x.id}"`}>${icon(x.ic)}${esc(x.title)}</button>`,
      )
      .join("") || empty("No matches.", "search");
}
function scheduleProposal() {
  const pref = S.profile.preferences || {},
    from = pref.from || "09:00",
    until = pref.until || "21:00";
  const horizon = wallNow();
  horizon.setDate(horizon.getDate() + 15);
  const busy = eventOccurrences(localDate(), localDate(horizon)).map((e) => [
    new Date(e.start).getTime(),
    new Date(e.end).getTime(),
    e.task_id,
  ]);
  const { slots, unscheduled } = proposeBlocks({
    tasks: S.tasks,
    busy,
    now: wallNow(),
    from,
    until,
    toLocal,
    localDate,
  });
  modal(
    "Review study blocks",
    `<p class="sub" style="margin-bottom:12px">Based on deadlines, dependencies, available hours and existing events. Edit proposed times before saving.</p>
 ${unscheduled.length ? `<div class="notice">${unscheduled.map((x) => esc(x.title) + " · " + x.minutes + "m unscheduled").join("<br>")}</div>` : ""}
 <form id="schedule-form">${slots.map((s, i) => `<div class="panel" style="margin-bottom:8px"><label><input type="checkbox" name="pick" value="${i}" checked> ${esc(s.title)}</label><div class="twofield"><input aria-label="Start" type="datetime-local" name="start${i}" value="${s.start}" required><input aria-label="End" type="datetime-local" name="end${i}" value="${s.end}" required></div></div>`).join("") || empty("No available blocks before your deadlines.", "calendar")}
 <div class="modal-actions"><button type="submit" class="btn-primary-sf" ${slots.length ? "" : "disabled"}>Add selected blocks</button></div></form>`,
    true,
  );
  window.proposedSlots = slots;
}
function render() {
  if (page === "auth") return;
  if (!S) return;
  document.body.classList.remove("auth-mode");
  if (calendar) {
    calendar.destroy();
    calendar = null;
  }
  if (chart) {
    chart.destroy();
    chart = null;
  }
  if (courseChart) {
    courseChart.destroy();
    courseChart = null;
  }
  chrome();
  const views = {
    overview: dashboard,
    tasks: taskPage,
    calendar: calendarPage,
    courses: coursePage,
    focus: focusPage,
    habits: habitPage,
    notes: notesPage,
    analytics: analyticsPage,
    workflow: workflowPage,
    reports: reportPage,
    badges: badgesPage,
    admin: adminPage,
    spark: aiPage,
    settings: settingsPage,
    notifications: notificationPage,
  };
  $("#main").innerHTML = (views[page] || dashboard)();
  if (page === "overview") chartDraw();
  if (page === "analytics") {
    chartDraw(chartRange, metric);
    drawCourseChart();
  }
  if (page === "calendar" || (page === "tasks" && taskView === "Calendar"))
    initCalendar();
}
let timerAccum = 0,
  timerRun = null,
  timerTotal = 1500,
  timerWallStart = null;
function resetTimer() {
  if (timer) clearInterval(timer);
  timer = null;
  timerStart = null;
  timerRun = null;
  timerAccum = 0;
  remaining = timerTotal;
  render();
}
function updateClock() {
  const el = $("#clock-display");
  if (el) el.textContent = clockText();
  $("#focus-ring")?.style.setProperty(
    "--progress",
    (remaining / Math.max(timerTotal, 1)) * 100 + "%",
  );
}
function pauseClock() {
  if (timer) clearInterval(timer);
  timer = null;
  if (timerRun !== null) {
    timerAccum += Date.now() - timerRun;
    timerRun = null;
  }
}
async function logTimer() {
  pauseClock();
  if (timerMode === "Focus" && timerStart && timerAccum > 0) {
    const duration = Math.max(1, Math.round(timerAccum / 60000));
    await mutate(
      "focus_sessions",
      {
        minutes: duration,
        started: timerWallStart || toLocal(new Date(timerStart)),
        task_id: timerTask || null,
      },
      "Focus session logged",
    );
  }
  timerStart = null;
  timerAccum = 0;
}
function toggleTimer() {
  if (timer) {
    pauseClock();
    return render();
  }
  if (!timerStart) {
    timerStart = Date.now();
    timerWallStart = toLocal(wallNow());
    timerTask = Number($("#focus-task")?.value) || null;
  }
  timerRun = Date.now();
  let last = Date.now();
  timer = setInterval(async () => {
    const now = Date.now(),
      elapsed = Math.floor((now - last) / 1000);
    if (elapsed < 1) return;
    remaining = Math.max(0, remaining - elapsed);
    last += elapsed * 1000;
    updateClock();
    if (!remaining) {
      try {
        await logTimer();
        toast("Session complete");
        if (S.profile.preferences.sound) {
          const a = new AudioContext(),
            o = a.createOscillator();
          o.connect(a.destination);
          o.start();
          o.stop(a.currentTime + 0.2);
        }
      } catch (e) {
        toast(e.message, true);
      }
      remaining =
        { Focus: 25, "Short break": 5, "Long break": 15 }[timerMode] * 60;
      timerTotal = remaining;
      render();
    }
  }, 250);
  render();
}
async function completeTask(id) {
  const t = S.tasks.find((x) => x.id === Number(id)),
    previous = structuredClone(S),
    status = t.status === "Done" ? "To do" : "Done";
  t.status = status;
  render();
  try {
    await mutate("tasks/" + id, { status }, "Task updated");
  } catch (e) {
    S = previous;
    render();
    throw e;
  }
}
const acts = {
  "workflow-back": () => { workflowRun = workflowReplan = workflowReplanKey = null; render(); loadWorkflowRuns(); },
  "workflow-replan-edit": () => { workflowReplan = workflowReplanKey = null; render(); },
  "workflow-edit": () => {
    workflowPlan = workflowKey = null;
    render();
  },
  "generate-weekly": async () => {
    const uid = S?.profile.user_id;
    toast("Generating reflection…");
    const data = await api("weekly-report", {});
    if (page === "reports" && S?.profile.user_id === uid) {
      reportData = data;
      render();
      toast("Reflection ready");
    }
  },
  "install-app": async () => {
    if (installPrompt) {
      const prompt = installPrompt;
      installPrompt = null;
      await prompt.prompt();
    } else {
      modal("Install StudyFlow", '<p class="sub">On Android or desktop, open your browser menu and choose Install app or Add to Home screen. On iPhone or iPad, use Safari’s Share menu and choose Add to Home Screen.</p><p class="sub">Installation requires HTTPS or localhost.</p>');
    }
  },
  "new-task": () => editRecord("tasks"),
  "new-course": () => editRecord("courses"),
  "new-event": () => editRecord("events"),
  "new-semester": () => editRecord("semesters"),
  "new-habit": () => editRecord("habits"),
  "new-note": () => editRecord("notes"),
  "new-goal": () => editRecord("goals"),
  "go-calendar": () => go("calendar"),
  "go-tasks": () => go("tasks"),
  "go-analytics": () => go("analytics"),
  "courses-back": () => {
    courseId = null;
    render();
  },
  "edit-course": () => editRecord("courses", courseId),
  "course-task": () =>
    editRecord("tasks", null, { course_id: courseId, kind: "Assignment" }),
  "course-note": () => editRecord("notes", null, { course_id: courseId }),
  "course-exam": () =>
    editRecord("tasks", null, { course_id: courseId, kind: "Exam" }),
  close: closeModal,
  menu: () => document.body.classList.toggle("nav-open"),
  palette,
  theme: async () => {
    theme = theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("sf-theme", theme);
    render();
    if (S)
      await mutate(
        "profile",
        { ...profileData(), preferences: { ...S.profile.preferences, theme } },
        null,
      );
  },
  account: () => {
    if (!S) return authPage();
    modal(
      "Your account",
      `<p class="sub">${esc(S.profile.email)}</p><div class="modal-actions"><button class="btn-secondary-sf" data-act="signout">Sign out</button></div>`,
    );
  },
  signout: async () => {
    await api("logout", {});
    closeModal();
    authPage();
    toast("Signed out");
  },
  "google-unavailable": () => toast("Google sign-in is not configured on this server yet.", true),
  recover: () => authPage("recover"),
  export: async () => {
    const r = await api("export");
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(r, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "studyflow-export.json";
    a.click();
    URL.revokeObjectURL(url);
    toast("Export downloaded");
  },
  "read-all": async () => {
    for (const n of S.notifications.filter((n) => !n.read))
      await mutate("notifications/" + n.id, { read: 1 }, null);
    toast("Notifications marked read");
  },
  schedule: scheduleProposal,
  "daily-brief": async () => {
    const prompt =
      "Give me a daily study brief";
    modal(
      "Daily AI brief",
      '<div class="loading"><span class="spinner"></span> Preparing your brief</div>',
    );
    try {
      const r = await api("ai", { prompt });
      S = await api("state");
      chat.push(
        { role: "user", text: prompt },
        { role: "assistant", text: r.answer, tasks: r.tasks },
      );
      modal(
        "Daily AI brief",
        `<p class="note-body">${esc(r.answer)}</p><div class="modal-actions"><button class="btn-secondary-sf" data-nav="spark">Open assistant</button></div>`,
      );
    } catch (e) {
      closeModal();
      throw e;
    }
  },
  immersive: () => {
    document.body.classList.toggle("focus-immersive");
    render();
  },
  bulk: () => {
    if (!selectedTasks.size) {
      toast("Select tasks in List view first.");
      return;
    }
    modal(
      "Bulk task actions",
      `<p class="sub">${selectedTasks.size} tasks selected</p><div class="modal-actions"><button class="btn-secondary-sf" data-bulk="archive">Archive</button><button class="btn-primary-sf" data-bulk="done">Mark done</button></div>`,
    );
  },
  "change-password": () =>
    modal(
      "Change password",
      `<form id="password-form">${passwordField("Current password", "current", "current-password")}${passwordField("New password", "password", "new-password", true)}<div class="modal-actions"><button class="btn-primary-sf">Change password</button></div></form>`,
    ),
  "link-google": async () => {
    const result = await api("google/link", {});
    location.assign(result.url);
  },
  "timer-toggle": toggleTimer,
  "timer-reset": resetTimer,
  "timer-log": async () => {
    await logTimer();
    remaining = 25 * 60;
    render();
  },
  onboarding: () => onboard(1),
};
function profileData() {
  const p = S.profile;
  return { name: p.name, university: p.university, semester: p.semester };
}
function onboard(step, data = {}) {
  if (step === 1)
    window.onboardData = {
      ...S.profile,
      preferences: {
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        ...S.profile.preferences,
      },
    };
  const p = (window.onboardData = { ...window.onboardData, ...data }),
    pref = p.preferences || {};
  let body;
  if (step === 1)
    body = `<div class="formfield"><label>Your name<input name="name" required value="${esc(p.name)}"></label></div><div class="formfield"><label>University<input name="university" required value="${esc(p.university)}"></label></div><div class="formfield"><label>Semester<input name="semester" required value="${esc(p.semester)}"></label></div>`;
  if (step === 2)
    body = `<div class="twofield"><div class="formfield"><label>Available from<input name="from" type="time" required value="${esc(pref.from || "09:00")}"></label></div><div class="formfield"><label>Until<input name="until" type="time" required value="${esc(pref.until || "21:00")}"></label></div></div><div class="formfield"><label>Daily focus goal in minutes<input type="number" name="focusGoal" min="1" max="1440" value="${esc(pref.focusGoal || 60)}"></label></div>`;
  if (step === 3)
    body = `<p class="sub" style="margin-bottom:14px">Add your first course, or leave it blank to do this later.</p><div class="formfield"><label>Course name<input name="course"></label></div><div class="formfield"><label>Instructor<input name="teacher"></label></div>`;
  modal(
    "Set up your workspace · " + step + "/3",
    `<form id="onboard-form" data-step="${step}">${body}<div class="modal-actions"><button class="btn-primary-sf" type="submit">${step === 3 ? "Finish setup" : "Continue"}</button></div></form>`,
  );
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button,[data-course]");
  if (!b) {
    if (e.target.classList.contains("overlayback")) closeModal();
    return;
  }
  try {
    const d = b.dataset;
    if (b.hasAttribute("data-password-toggle")) {
      const input = b.closest(".formfield").querySelector("input");
      const visible = input.type === "password";
      input.type = visible ? "text" : "password";
      b.setAttribute("aria-pressed", String(visible));
      b.setAttribute("aria-label", (visible ? "Hide " : "Show ") + input.name.replace("current", "current password"));
      b.innerHTML = icon(visible ? "eyeoff" : "eye");
      return;
    }
    if (d.wtemplate) {
      const t = workflowRuns?.templates.find(x => x.key === d.wtemplate);
      if (!t) return;
      const end = wallNow(); end.setDate(end.getDate()+t.days); end.setHours(18,0,0,0);
      workflowDraft = {goal:t.goal, kind:t.kind, deadline:toLocal(end), daily_minutes:t.daily_minutes, course_id:"", use_ai:false};
      workflowPlan = workflowKey = null; render(); window.scrollTo(0,0); return;
    }
    if (d.wrun) { await openWorkflowRun(Number(d.wrun)); return; }
    if (d.warchive && workflowRun) {
      const id = workflowRun.id;
      await api("workflow/archive", {run_id:id, archived:d.warchive === "archive"});
      await openWorkflowRun(id); toast("Workflow updated"); return;
    }
    if (d.nav) {
      go(d.nav);
      return;
    }
    if (d.auth) {
      closeModal();
      authPage(d.auth);
      return;
    }
    if (d.act) {
      await acts[d.act]?.();
      return;
    }
    if (d.format) {
      document.execCommand(d.format);
      return;
    }
    if (d.edit) {
      editRecord(d.edit, Number(d.id));
      return;
    }
    if (d.delete) {
      if (
        confirm(
          "Delete this " +
            (config[d.delete]?.singular || "record") +
            "? This cannot be undone.",
        )
      )
        await mutate(d.delete + "/" + d.id, { _delete: true }, "Deleted");
      return;
    }
    if (d.child) {
      const parent = S.tasks.find((t) => t.id === Number(d.child));
      editRecord("tasks", null, {
        parent_id: parent.id,
        course_id: parent.course_id,
      });
      return;
    }
    if (d.complete) {
      await completeTask(d.complete);
      return;
    }
    if (d.archive) {
      const t = S.tasks.find((x) => x.id === Number(d.archive));
      await mutate(
        "tasks/" + d.archive,
        { archived: t.archived ? 0 : 1 },
        t.archived ? "Restored" : "Archived",
      );
      return;
    }
    if (d.bulk) {
      if (d.bulk === "archive" && !confirm("Archive selected tasks?")) return;
      await api("bulk", { ids: [...selectedTasks], action: d.bulk });
      S = await api("state");
      selectedTasks.clear();
      closeModal();
      render();
      toast("Tasks updated");
      return;
    }
    if (d.view) {
      taskView = d.view;
      render();
      return;
    }
    if (d.course) {
      page = "courses";
      courseId = Number(d.course);
      closeModal();
      render();
      return;
    }
    if (d.habitCalendar) {
      habitCalendar(Number(d.habitCalendar));
      return;
    }
    if (d.habitDay) {
      habitCalendar(Number(d.habitId), d.habitDay);
      return;
    }
    if (d.habit) {
      const h = S.habits.find((x) => x.id === Number(d.habit)),
        day = localDate(),
        l = S.habit_logs.find((x) => x.habit_id === h.id && x.day === day);
      await mutate(
        "habit_logs" + (l ? "/" + l.id : ""),
        l ? { count: l.count + 1 } : { habit_id: h.id, day, count: 1 },
        "Habit checked in",
      );
      return;
    }
    if (d.read) {
      await mutate("notifications/" + d.read, { read: 1 }, "Marked read");
      return;
    }
    if (d.range) {
      chartRange = d.range;
      render();
      return;
    }
    if (d.timerMode) {
      if (timer) clearInterval(timer);
      timer = null;
      timerStart = null;
      timerRun = null;
      timerAccum = 0;
      timerMode = d.timerMode;
      remaining =
        { Focus: 25, "Short break": 5, "Long break": 15 }[timerMode] * 60;
      timerTotal = remaining;
      render();
      return;
    }
    if (d.history) {
      const versions = S.note_history.filter(
        (h) => h.note_id === Number(d.history),
      );
      modal(
        "Note history",
        versions
          .map(
            (v) =>
              `<div class="panel" style="margin-bottom:8px"><p class="sub">${esc(v.created)}</p>${sanitize(v.body)}<button class="btn-quiet" data-restore="${v.id}">Restore version</button></div>`,
          )
          .join("") || empty("No earlier versions.", "notes"),
      );
      return;
    }
    if (d.restore) {
      const h = S.note_history.find((x) => x.id === Number(d.restore));
      await mutate("notes/" + h.note_id, { body: h.body }, "Version restored");
      closeModal();
      return;
    }
    if (d["ai-save"] !== undefined) {
      const i = Number(d["ai-save"]),
        m = chat[i];
      modal(
        "Review suggested tasks",
        `<form id="ai-review" data-index="${i}">${m.tasks.map((t, j) => `<div class="formfield"><label><input type="checkbox" name="pick" value="${j}" checked> ${esc(t.title)} · ${t.duration}m · ${esc(t.priority)}</label></div>`).join("")}<div class="modal-actions"><button class="btn-primary-sf">Save selected tasks</button></div></form>`,
      );
      return;
    }
  } catch (err) {
    toast(err.message, true);
  }
});
$("#shade").addEventListener("click", () =>
  document.body.classList.remove("nav-open"),
);
document.addEventListener("submit", async (e) => {
  const f = e.target;
  if (!(f instanceof HTMLFormElement)) return;
  e.preventDefault();
  const submit = f.querySelector("[type=submit],button:not([type])");
  if (submit) submit.disabled = true;
  try {
    const fd = new FormData(f),
      obj = Object.fromEntries(fd);
    if (f.id === "record-form") {
      const table = f.dataset.table,
        id = f.dataset.id;
      await mutate(
        table + (id ? "/" + id : ""),
        readFields(f, table),
        config[table].singular + " saved",
      );
      closeModal();
    } else if (f.id === "habit-log-form") {
      const id = Number(f.dataset.habit),
        existing = S.habit_logs.find(
          (l) => l.habit_id === id && l.day === obj.day,
        ),
        count = Number(obj.count);
      if (count > 0)
        await mutate(
          "habit_logs" + (existing ? "/" + existing.id : ""),
          existing ? { count } : { habit_id: id, day: obj.day, count },
          "Check-in saved",
        );
      else if (existing)
        await mutate(
          "habit_logs/" + existing.id,
          { _delete: true },
          "Check-in removed",
        );
      closeModal();
    } else if (f.id === "password-form") {
      const r = await api("password", obj);
      closeModal();
      toast(r.message);
    } else if (f.id === "profile-form") {
      const prefs = {
        ...S.profile.preferences,
        timezone: obj.timezone,
        from: obj.from,
        until: obj.until,
        focusGoal: Number(obj.focusGoal),
        theme: obj.theme,
        weekStart: Number(obj.weekStart),
        calendarView: obj.calendarView,
        reminders: fd.has("reminders"),
        habitReminders: fd.has("habitReminders"),
        sound: fd.has("sound"),
      };
      if (prefs.until <= prefs.from)
        throw Error("Available hours must end after they start");
      theme = obj.theme;
      document.documentElement.dataset.theme = theme;
      localStorage.setItem("sf-theme", theme);
      await mutate(
        "profile",
        {
          name: obj.name,
          university: obj.university,
          semester: obj.semester,
          preferences: prefs,
        },
        "Preferences saved",
      );
    } else if (f.id === "auth-form") {
      const mode = f.dataset.mode;
      if (mode === "reset")
        obj.token = new URLSearchParams(location.search).get("reset");
      const r = await api(mode === "reset" ? "reset" : mode, obj);
      if (mode === "recover" || mode === "reset") {
        toast(r.message);
        history.replaceState({}, "", location.pathname);
        authPage("login");
      } else {
        S = r;
        restoreChat();
        applyTheme();
        page = "overview";
        render();
        if (mode === "register") onboard(1);
        else toast("Signed in");
      }
    } else if (f.id === "onboard-form") {
      const step = Number(f.dataset.step);
      if (step === 1) onboard(2, obj);
      else if (step === 2) {
        if (obj.until <= obj.from)
          throw Error("Available hours must end after they start");
        window.onboardData.preferences = {
          ...window.onboardData.preferences,
          ...obj,
          focusGoal: Number(obj.focusGoal),
        };
        onboard(3);
      } else {
        const p = window.onboardData;
        S = await api("onboard", {
          name: p.name,
          university: p.university,
          semester: p.semester,
          preferences: p.preferences,
          ...obj,
        });
        closeModal();
        render();
        toast("Workspace ready");
      }
    } else if (f.id === "workflow-generate") {
      const uid = S.profile.user_id;
      workflowDraft = { goal: obj.goal, kind: obj.kind, deadline: obj.deadline,
        daily_minutes: Number(obj.daily_minutes), course_id: obj.course_id || "",
        use_ai: fd.has("use_ai") };
      const request = { ...workflowDraft, course_id: workflowDraft.course_id ? Number(workflowDraft.course_id) : null };
      const plan = await api("workflow/preview", request);
      if (S?.profile.user_id !== uid) return;
      workflowPlan = { ...plan, slots: plan.slots.map(s => ({ ...s, selected: true })) };
      workflowKey = crypto.randomUUID();
      if (page === "workflow") render();
    } else if (f.id === "workflow-save") {
      if (!workflowPlan || !workflowKey) throw Error("Generate a plan first.");
      const uid = S.profile.user_id;
      const tasks = workflowPlan.tasks.map(t => ({ ...t }));
      const slots = workflowPlan.slots.filter(s => s.selected).map(s => ({
        task_index: s.task_index, start: s.start, end: s.end,
      }));
      const r = await api("workflow/apply", { request_key: workflowKey,
        request: workflowPlan.request, source: workflowPlan.source, tasks, slots });
      if (S?.profile.user_id !== uid) return;
      S = r;
      workflowDraft = workflowPlan = workflowKey = null;
      go("workflow");
      toast("Study plan saved");
    } else if (f.id === "workflow-replan-preview") {
      const id = workflowRun.id, uid = S.profile.user_id;
      workflowDeadline = obj.deadline;
      const r = await api("workflow/replan/preview", {run_id:id, deadline:workflowDeadline});
      if (S?.profile.user_id !== uid || page !== "workflow" || workflowRun?.id !== id) return;
      workflowReplan = {...r, slots:r.slots.map(s => ({...s, task_id:r.tasks[s.task_index].task_id, selected:true}))};
      workflowReplanKey = crypto.randomUUID(); render();
    } else if (f.id === "workflow-replan-save") {
      if (!workflowRun || !workflowReplan || !workflowReplanKey) throw Error("Preview adjustments first.");
      const id = workflowRun.id, uid = S.profile.user_id;
      const slots = workflowReplan.slots.filter(s => s.selected).map(({task_id,start,end}) => ({task_id,start,end}));
      const r = await api("workflow/replan/apply", {run_id:id, deadline:workflowDeadline, slots, request_key:workflowReplanKey});
      if (S?.profile.user_id !== uid) return;
      S = r; await openWorkflowRun(id); toast("Schedule updated");
    } else if (f.id === "ai-form") {
      chat.push({ role: "user", text: obj.prompt });
      const p = obj.prompt;
      f.reset();
      render();
      const r = await api("ai", { prompt: p, engine: obj.engine || "local" });
      chat.push({ role: "assistant", text: r.answer, tasks: r.tasks });
      render();
      $("#chat")?.scrollTo(0, 999999);
    } else if (f.id === "ai-review") {
      const m = chat[Number(f.dataset.index)];
      for (const i of fd.getAll("pick")) {
        const t = m.tasks[Number(i)];
        await mutate(
          "tasks",
          { title: t.title, duration: t.duration, priority: t.priority },
          null,
        );
      }
      m.saved = true;
      closeModal();
      render();
      toast("Selected tasks saved");
    } else if (f.id === "schedule-form") {
      const picks = fd.getAll("pick");
      let count = 0;
      const slots = picks.map((i) => ({
        ...window.proposedSlots[Number(i)],
        start: obj["start" + i],
        end: obj["end" + i],
      }));
      if (!slots.length) throw Error("Select at least one block");
      const r = await api("schedule", { slots });
      S = r;
      render();
      closeModal();
      toast(slots.length + " study blocks added");
    }
  } catch (err) {
    toast(err.message, true);
  } finally {
    if (submit) submit.disabled = false;
  }
});
let debounce;
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.closest("#workflow-generate") && workflowDraft && t.name) {
    workflowDraft[t.name] = t.type === "checkbox" ? t.checked : t.value;
  }
  if (t.dataset.rslot !== undefined && workflowReplan) {
    const item = workflowReplan.slots[Number(t.dataset.rslot)];
    if (item) item[t.dataset.field] = t.type === "checkbox" ? t.checked : t.value;
  }
  if (t.dataset.wtask !== undefined && workflowPlan) {
    const item = workflowPlan.tasks[Number(t.dataset.wtask)];
    if (item) item[t.dataset.field] = t.dataset.field === "duration" ? Number(t.value) : t.value;
  }
  if (t.dataset.wslot !== undefined && workflowPlan) {
    const item = workflowPlan.slots[Number(t.dataset.wslot)];
    if (item) item[t.dataset.field] = t.type === "checkbox" ? t.checked : t.value;
  }
  if (t.id === "palette-search") {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      if ($("#palette-results")) paletteResults(t.value);
    }, 130);
  }
  if (t.id === "task-search" || t.id === "note-search") {
    clearTimeout(debounce);
    const id = t.id;
    query = t.value;
    debounce = setTimeout(() => {
      render();
      const el = $("#" + id);
      el?.focus();
      el?.setSelectionRange(el.value.length, el.value.length);
    }, 180);
  }
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset.select) {
    const id = Number(t.dataset.select);
    if (t.checked) selectedTasks.add(id);
    else selectedTasks.delete(id);
  }
  if (t.id === "task-filter") {
    taskFilter = t.value;
    render();
  }
  if (t.id === "metric-select") {
    metric = t.value;
    render();
  }
  if (t.id === "priority-filter") {
    priorityFilter = t.value;
    render();
  }
  if (t.id === "course-filter") {
    courseFilter = t.value;
    render();
  }
  if (t.id === "task-sort") {
    localStorage.setItem("sf-sort", t.value);
    render();
  }
  if (t.id === "focus-minutes" && !timer) {
    remaining = Math.min(180, Math.max(1, Number(t.value) || 25)) * 60;
    timerTotal = remaining;
    timerStart = null;
    timerRun = null;
    timerAccum = 0;
    updateClock();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Tab" && $("#overlay .modal-sf")) {
    const nodes = [
      ...document.querySelectorAll(
        "#overlay button:not([disabled]),#overlay input:not([disabled]),#overlay select:not([disabled]),#overlay textarea:not([disabled]),#overlay [contenteditable=true]",
      ),
    ];
    const first = nodes[0],
      last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && S) {
    e.preventDefault();
    palette();
  } else if (e.key === "Escape") {
    closeModal();
    document.body.classList.remove("nav-open", "focus-immersive");
    if (S) render();
  } else if (
    !["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName) &&
    !e.target.isContentEditable &&
    S &&
    e.key.toLowerCase() === "n" &&
    !e.ctrlKey &&
    !e.metaKey
  ) {
    e.preventDefault();
    editRecord("tasks");
  }
});
document.addEventListener("contextmenu", (e) => {
  const card = e.target.closest("[data-drag-task]");
  if (card) {
    e.preventDefault();
    const id = card.dataset.dragTask;
    modal(
      "Task actions",
      `<button class="palette-item" data-edit="tasks" data-id="${id}">${icon("edit")} Edit task</button><button class="palette-item" data-child="${id}">${icon("plus")} Add subtask</button><button class="palette-item" data-archive="${id}">${icon("file")} Archive task</button><button class="palette-item" data-delete="tasks" data-id="${id}">${icon("trash")} Delete task</button>`,
    );
  }
});
document.addEventListener("dragstart", (e) => {
  const c = e.target.closest("[data-drag-task]");
  if (c) e.dataTransfer.setData("text/plain", c.dataset.dragTask);
});
document.addEventListener("dragover", (e) => {
  if (e.target.closest("[data-drop-status]")) e.preventDefault();
});
document.addEventListener("drop", async (e) => {
  const c = e.target.closest("[data-drop-status]");
  if (c) {
    e.preventDefault();
    try {
      await mutate(
        "tasks/" + e.dataTransfer.getData("text/plain"),
        { status: c.dataset.dropStatus },
        "Task moved",
      );
    } catch (err) {
      toast(err.message, true);
    }
  }
});
(async () => {
  try {
    try {
      googleConfigured = (await api("auth-config")).google_configured;
    } catch { /* Password sign-in remains available. */ }
    const params = new URLSearchParams(location.search);
    if (params.has("google_error")) {
      const reason = params.get("google_error");
      const messages = {
        link_required: "This email already has a password account. Sign in with your password, then link Google in Settings.",
        link_mismatch: "Use the Google account matching your StudyFlow email.",
        cancelled: "Google sign-in was cancelled. You can try again.",
        state: "Your Google sign-in session expired or its cookie was missing. Please try again in the same browser.",
        provider: "Google sign-in could not be completed. Please try again or contact the site administrator.",
        unavailable: "Google sign-in has not been configured yet.",
      };
      authNotice = messages[reason] || "Google sign-in could not be completed. Please try again.";
      history.replaceState({}, "", "/");
      authPage("login");
      return;
    }
    const googleResult = params.get("google");
    if (googleResult) history.replaceState({}, "", "/");
    if (params.has("google_linked")) {
      history.replaceState({}, "", "/");
      toast("Google account connected");
    }
    if (new URLSearchParams(location.search).has("reset")) {
      authPage("reset");
      return;
    }
    try {
      S = await api("state");
    } catch (e) {
      if (e.status !== 401) throw e;
      if (googleResult) authNotice = "Your browser did not retain the sign-in session. Allow cookies for StudyFlow and try again.";
      authPage("login");
      return;
    }
    restoreChat();
    if (S.profile.preferences.theme) {
      theme = S.profile.preferences.theme;
      document.documentElement.dataset.theme = theme;
    }
    render();
    if (googleResult) toast(googleResult === "linked" ? "Google account connected and signed in" : "Signed in with Google");
  } catch (err) {
    $("#main").innerHTML = empty(err.message, "bell");
    toast(err.message, true);
  }
})();
