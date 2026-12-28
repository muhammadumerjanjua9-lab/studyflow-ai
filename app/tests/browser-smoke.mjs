// Run against a disposable local instance with Chrome remote debugging enabled.
import fs from "node:fs";
const BASE = process.env.STUDYFLOW_URL || "http://127.0.0.1:8000";
const targets = await (await fetch("http://127.0.0.1:9222/json/list")).json();
const target = targets.find((t) => t.type === "page");
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});
let id = 0;
const pending = new Map(),
  errors = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id) {
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    m.error ? p.reject(m.error) : p.resolve(m.result);
  } else if (m.method === "Runtime.exceptionThrown")
    errors.push(
      m.params.exceptionDetails.text +
        ": " +
        (m.params.exceptionDetails.exception?.description || ""),
    );
};
function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const n = ++id;
    pending.set(n, { resolve, reject });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
}
async function evaluate(expression) {
  const r = await call("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (r.exceptionDetails)
    throw Error(
      r.exceptionDetails.exception?.description || r.exceptionDetails.text,
    );
  return r.result.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await call("Runtime.enable");
await call("Page.enable");
await call("Emulation.setDeviceMetricsOverride", {
  width: 1440,
  height: 1000,
  deviceScaleFactor: 1,
  mobile: false,
});
await call("Page.navigate", { url: BASE + "/" });
async function until(expr) {
  for (let i = 0; i < 80; i++) {
    try {
      if (await evaluate(expr)) return;
    } catch {}
    await sleep(150);
  }
  throw Error("Timed out: " + expr);
}
async function submit(selector, values) {
  await evaluate(
    `(()=>{const f=document.querySelector(${JSON.stringify(selector)});for(const [k,v] of Object.entries(${JSON.stringify(values)}))f.elements[k].value=v;f.requestSubmit()})()`,
  );
}
await until('!!document.querySelector(".brief")');
await evaluate(`document.querySelector('[data-auth="register"]').click()`);
const email = "qa-" + Date.now() + "@example.edu";
await submit("#auth-form", {
  name: "Taylor Student",
  email,
  password: "a secure test password",
});
await until('document.querySelector("#onboard-form")?.dataset.step==="1"');
await submit("#onboard-form", {
  name: "Taylor Student",
  university: "Test University",
  semester: "Spring 2027",
});
await until('document.querySelector("#onboard-form")?.dataset.step==="2"');
await submit("#onboard-form", {
  from: "09:00",
  until: "18:00",
  focusGoal: "45",
});
await until('document.querySelector("#onboard-form")?.dataset.step==="3"');
await submit("#onboard-form", {
  course: "Database Design",
  teacher: "Dr. Lee",
});
await until('!!document.querySelector(".brief")');
const state = await evaluate('fetch("/api/state").then(r=>r.json())');
if (
  state.profile.university !== "Test University" ||
  state.courses[0]?.title !== "Database Design" ||
  state.semesters[0]?.title !== "Spring 2027"
)
  throw Error("Onboarding data mismatch");
console.log("Registration and three-step onboarding passed");
await evaluate(`document.querySelector('[data-act="new-task"]').click()`);
await submit("#record-form", {
  title: "Database exam",
  kind: "Exam",
  due: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16),
  duration: "60",
});
await until('!document.querySelector("#record-form")');
await evaluate(
  `document.querySelector('[data-nav="calendar"]').click();document.querySelector('[data-act="schedule"]').click()`,
);
await until('!!document.querySelector("#schedule-form")');
const picks = await evaluate(
  'document.querySelectorAll("#schedule-form [name=pick]").length',
);
if (!picks) throw Error("No study blocks proposed");
await evaluate('document.querySelector("#schedule-form").requestSubmit()');
await until('!document.querySelector("#schedule-form")');
console.log("Task creation and reviewed scheduling passed");
await evaluate(
  `document.querySelector('[data-nav="habits"]').click();document.querySelector('[data-act="new-habit"]').click()`,
);
await submit("#record-form", { title: "Read daily", target: "1" });
await until('!document.querySelector("#record-form")');
await evaluate('document.querySelector("[data-habit]").click()');
await sleep(400);
await evaluate('document.querySelector("[data-habit-calendar]").click()');
await until('!!document.querySelector(".habit-grid")');
await evaluate('document.querySelector("[data-act=close]").click()');
await evaluate('document.querySelector("[data-act=theme]").click()');
await until('document.documentElement.dataset.theme==="dark"');
await evaluate(
  `document.querySelector('[data-nav="analytics"]').click();document.querySelector('#metric-select').value='Tasks';document.querySelector('#metric-select').dispatchEvent(new Event('change'))`,
);
console.log("Habits, theme and analytics passed");
await evaluate(
  `document.querySelector('.sideprofile').click();document.querySelector('[data-act="signout"]').click()`,
);
await until('!!document.querySelector("#auth-form")');
await submit("#auth-form", { email, password: "a secure test password" });
await until('!!document.querySelector(".brief")');
console.log("Logout and login passed");
console.log("Runtime errors", JSON.stringify(errors));
ws.close();
