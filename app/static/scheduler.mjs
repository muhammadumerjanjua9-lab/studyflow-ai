// Generate a reviewable plan without modifying stored events.
export function proposeBlocks({
  tasks,
  busy,
  now,
  from,
  until,
  toLocal,
  localDate,
}) {
  const occupied = busy.map((x) => [...x]),
    slots = [],
    unscheduled = [];
  const pending = tasks
    .filter((t) => !t.archived && t.status !== "Done" && t.due)
    .sort(
      (a, b) =>
        a.due.localeCompare(b.due) ||
        ["High", "Medium", "Low"].indexOf(a.priority) -
          ["High", "Medium", "Low"].indexOf(b.priority),
    );
  const ordered = [],
    seen = new Set(),
    visiting = new Set();
  function visit(t) {
    if (seen.has(t.id) || visiting.has(t.id)) return;
    visiting.add(t.id);
    const dependency = pending.find((x) => x.id === t.dependency_id);
    if (dependency) visit(dependency);
    visiting.delete(t.id);
    seen.add(t.id);
    ordered.push(t);
  }
  pending.forEach(visit);
  const finishes = new Map();
  for (const t of ordered) {
    let left = Math.max(0, (t.duration || 30) - (t.actual || 0));
    const dependency = tasks.find((x) => x.id === t.dependency_id);
    const existing = busy.filter((x) => x[2] === t.id && x[1] > now.getTime());
    left = Math.max(
      0,
      left - existing.reduce((n, x) => n + (x[1] - x[0]) / 60000, 0),
    );
    if (
      dependency &&
      dependency.status !== "Done" &&
      !finishes.has(dependency.id)
    ) {
      if (left) unscheduled.push({ title: t.title, minutes: Math.ceil(left) });
      continue;
    }
    let earliest = Math.max(
      Math.ceil(now.getTime() / 900000) * 900000,
      finishes.get(t.dependency_id) || 0,
    );
    let last = earliest;
    for (let day = 0; day < 14 && left > 0 && slots.length < 100; day++) {
      const d = new Date(now);
      d.setDate(d.getDate() + day);
      let start = Math.max(
        new Date(localDate(d) + "T" + from).getTime(),
        earliest,
      );
      const end = Math.min(
        new Date(localDate(d) + "T" + until).getTime(),
        new Date(t.due).getTime(),
      );
      while (start < end && left > 0 && slots.length < 100) {
        const length = Math.min(45, left),
          finish = start + length * 60000;
        const collision = occupied.find(([a, b]) => start < b && finish > a);
        if (finish <= end && !collision) {
          slots.push({
            title: t.title,
            course_id: t.course_id,
            task_id: t.id,
            start: toLocal(new Date(start)),
            end: toLocal(new Date(finish)),
            kind: "Study",
          });
          occupied.push([start, finish + 600000]);
          left -= length;
          last = finish;
          start = finish + 600000;
        } else if (collision) start = collision[1] + 600000;
        else break;
      }
    }
    if (left > 0)
      unscheduled.push({ title: t.title, minutes: Math.ceil(left) });
    else finishes.set(t.id, last);
  }
  return { slots, unscheduled };
}
