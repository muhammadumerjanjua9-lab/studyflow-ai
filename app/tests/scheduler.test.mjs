import test from "node:test";
import assert from "node:assert/strict";
import { proposeBlocks } from "../static/scheduler.mjs";
const localDate = (d) => d.toISOString().slice(0, 10);
const toLocal = (d) => d.toISOString().slice(0, 16);
const now = new Date("2027-01-04T09:00:00Z");
const task = (id, extra = {}) => ({
  id,
  title: "Task " + id,
  status: "To do",
  priority: "Medium",
  duration: 45,
  actual: 0,
  due: "2027-01-04T17:00",
  ...extra,
});
const run = (tasks, busy = []) =>
  proposeBlocks({
    tasks,
    busy,
    now,
    from: "09:00",
    until: "17:00",
    toLocal,
    localDate,
  });
test("respects events, breaks, and dependencies", () => {
  const { slots, unscheduled } = run(
    [task(2, { dependency_id: 1 }), task(1)],
    [[+new Date("2027-01-04T09:00Z"), +new Date("2027-01-04T10:00Z")]],
  );
  assert.equal(unscheduled.length, 0);
  assert.equal(slots[0].task_id, 1);
  assert.equal(slots[0].start, "2027-01-04T10:10");
  assert.equal(slots[1].task_id, 2);
  assert.ok(slots[1].start >= slots[0].end);
});
test("reports work that cannot fit before deadline", () => {
  const { slots, unscheduled } = run([task(1, { due: "2027-01-04T09:10" })]);
  assert.equal(slots.length, 0);
  assert.equal(unscheduled[0].minutes, 45);
});
test("does not duplicate already scheduled study time", () => {
  const { slots } = run(
    [task(1)],
    [[+new Date("2027-01-04T10:00Z"), +new Date("2027-01-04T10:45Z"), 1]],
  );
  assert.equal(slots.length, 0);
});
test("does not schedule work whose dependency cannot fit", () => {
  const { slots, unscheduled } = run([
    task(1, { due: "2027-01-04T09:10" }),
    task(2, { dependency_id: 1 }),
  ]);
  assert.equal(slots.length, 0);
  assert.equal(unscheduled.length, 2);
});
