const paths = {
  workflow: "M3 5h7v5H3z M14 14h7v5h-7z M10 7h5v4 M12 9l3 3 3-3 M6 10v7h5 M9 14l3 3-3 3",
  badges: "M12 3l3 2 4 1 1 4-1 4-3 3-4 2-4-2-3-3-1-4 1-4 4-1z M9 11l2 2 4-4",
  reports: "M5 3h10l4 4v14H5z M15 3v5h4 M8 17v-4 M12 17v-7 M16 17v-3",
  admin: "M12 3l8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6z M9 12l2 2 4-5",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  eyeoff: "M3 3l18 18 M10 5.2A12 12 0 0 1 12 5c6.5 0 10 7 10 7a15 15 0 0 1-3 4 M6 6.5A18 18 0 0 0 2 12s3.5 7 10 7c1.5 0 2.8-.3 4-.8 M10 10a3 3 0 0 0 4 4",
  overview: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  tasks: "M9 6h12 M9 12h12 M9 18h12 M3 6l1 1 3-3 M3 12l1 1 3-3 M3 18l1 1 3-3",
  calendar: "M4 6h16v15H4z M8 3v6 M16 3v6 M4 11h16",
  courses: "M3 5c4-2 7-1 9 1 2-2 5-3 9-1v14c-4-2-7-1-9 1-2-2-5-3-9-1z M12 6v14",
  focus: "M12 3a9 9 0 1 0 9 9 M12 7a5 5 0 1 0 5 5 M12 12l8-8 M17 4h3v3",
  habits: "M4 19V9 M10 19V5 M16 19v-8 M22 19V3",
  notes: "M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h5",
  analytics: "M3 20h18 M6 16v-5 M12 16V5 M18 16V8",
  spark: "M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z",
  settings:
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M9 3l1-1h4l1 3 3 1 3 2-1 3 1 3-2 3-3 1-2 3h-4l-1-3-3-1-3-2 1-3-1-3 2-3 3-1z",
  search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z M15 15l6 6",
  bell: "M5 17h14l-2-3V9a5 5 0 0 0-10 0v5z M10 20h4",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M19 5l-2 2 M7 17l-2 2",
  moon: "M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11z",
  plus: "M12 5v14 M5 12h14",
  check: "M4 12l5 5L20 6",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7v5l4 2",
  target:
    "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z M12 11v2",
  arrow: "M4 12h15 M14 7l5 5-5 5",
  chevron: "M9 6l6 6-6 6",
  file: "M6 3h9l4 4v14H6z M15 3v5h4 M9 12h7 M9 16h7",
  menu: "M3 6h18 M3 12h18 M3 18h18",
  close: "M6 6l12 12 M18 6L6 18",
  edit: "M4 20l4-1 12-12-3-3L5 16z M14 7l3 3",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 14h10l1-14 M10 10v7 M14 10v7",
  user: "M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M4 21a8 8 0 0 1 16 0",
  bolt: "M13 2L4 14h7l-1 8 10-13h-7z",
  play: "M7 4l13 8-13 8z",
  pause: "M8 5v14 M16 5v14",
  sliders: "M4 6h16 M4 12h16 M4 18h16 M8 4v4 M16 10v4 M10 16v4",
};
export const icon = (name) =>
  `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name] || paths.file}"/></svg>`;
export const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export const $ = (s) => document.querySelector(s);
