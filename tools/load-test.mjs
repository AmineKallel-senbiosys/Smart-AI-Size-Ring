#!/usr/bin/env node
// Velia Size Finder: load test. Answers three questions:
//   browse = how many people can open the site and move through the screens at once
//   sizer  = how many people can sit on the sizer tool at once (a session that is polled every 3 s)
//   scan   = how many people can use the camera at the same time (live checks + the final measurement)
//
// Run it from YOUR computer, not from the server, so the network is part of the test:
//   node tools/load-test.mjs --url https://167-86-72-18.sslip.io --photo ./test-hand.jpg --scenario all
// Options:
//   --scenario browse|sizer|scan|all   (default all)
//   --users 5,10,20,40                 steps of simultaneous people (browse/sizer default 10,25,50,100; scan default 1,2,3,4,6,8)
//   --seconds 30                       how long each step lasts
//   --photo a.jpg,b.jpg                JPEGs of a hand with a card (needed for scan), used in turn.
//   --photo-dir <folder> --photos 8    or: take N raw left-back.jpg / right-back.jpg photos from a folder of participant folders.
//                                      The photos are only read from your PC and sent to the server you name (kept in memory there,
//                                      not saved). Names are never printed or written to the report. They are biometric data
//                                      (GDPR / nFADP): prefer your own, consenting or stock photos when you can.
//   --report file.md                   also write the results as a Markdown report (default tools/load-test-report.md)
// Run it when nobody else is using the server, and watch the server meanwhile:  htop   and   journalctl -u ring-size-onehand -f
import { readFileSync, readdirSync, statSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > -1 ? process.argv[i + 1] : fallback; };
const BASE = (arg("url", "http://localhost:3456")).replace(/\/$/, "");
const SCENARIO = arg("scenario", "all");
const SECONDS = Number(arg("seconds", "30"));
const PHOTO = arg("photo", null);
const PHOTO_DIR = arg("photo-dir", null);
const PHOTO_COUNT = Number(arg("photos", "8"));
const REPORT = arg("report", "tools/load-test-report.md");
function loadPhotos() {
  if (PHOTO) return PHOTO.split(",").map((f) => readFileSync(f.trim()));
  if (!PHOTO_DIR) return [];
  const found = [];
  for (const d of readdirSync(PHOTO_DIR)) {
    const dir = join(PHOTO_DIR, d);
    try { if (!statSync(dir).isDirectory() || d.startsWith(".")) continue; } catch { continue; }
    for (const f of ["left-back.jpg", "right-back.jpg"]) { const p = join(dir, f); if (existsSync(p)) found.push(p); }
  }
  const step = Math.max(1, Math.floor(found.length / PHOTO_COUNT));
  const picked = []; for (let i = 0; i < found.length && picked.length < PHOTO_COUNT; i += step) picked.push(found[i]);
  console.log(`photo set: ${picked.length} of ${found.length} raw back-of-hand photos found (names not shown)`);
  return picked.map((p) => readFileSync(p));
}
const REPORT_ROWS = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (arr, p) => { if (!arr.length) return 0; const a = [...arr].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))]; };

function newStats() { return { ok: 0, fail: 0, busy: 0, lat: {} , errs: {} }; }
async function call(stats, label, url, init = {}) {
  const t0 = performance.now();
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(init.timeout ?? 60000) });
    const body = await res.arrayBuffer();
    const ms = performance.now() - t0;
    (stats.lat[label] ||= []).push(ms);
    if (res.ok) stats.ok++;
    else {
      stats.fail++;
      const text = Buffer.from(body).toString("utf8").slice(0, 120);
      if (/busy/i.test(text)) stats.busy++;
      stats.errs[`${res.status} ${label}`] = (stats.errs[`${res.status} ${label}`] || 0) + 1;
    }
    return { res, body, ms };
  } catch (e) {
    stats.fail++;
    (stats.lat[label] ||= []).push(performance.now() - t0);
    stats.errs[`${e.name} ${label}`] = (stats.errs[`${e.name} ${label}`] || 0) + 1;
    return null;
  }
}
const json = (r) => { try { return JSON.parse(Buffer.from(r.body).toString("utf8")); } catch { return {}; } };
const newSession = async (stats) => { const r = await call(stats, "create session", `${BASE}/api/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: "onehand", hand: "left", gender: "female" }) }); return r?.res.ok ? json(r).id : null; };

// ---- one virtual person per scenario -------------------------------------------------------
async function browseUser(stats, until) {
  while (Date.now() < until) {
    await call(stats, "open page", `${BASE}/`);
    await sleep(3000 + Math.random() * 5000); // reads the screen, picks a method
    if (Math.random() < 0.3) await call(stats, "guide gif", `${BASE}/velia/guide/calibrate-screen.gif`);
    await sleep(2000 + Math.random() * 4000);
  }
}
async function sizerUser(stats, until) {
  const id = await newSession(stats);
  if (!id) return;
  await call(stats, "open page", `${BASE}/`);
  while (Date.now() < until) { await call(stats, "poll session", `${BASE}/api/session/${id}`); await sleep(3000); }
  await call(stats, "end session", `${BASE}/api/session/${id}`, { method: "DELETE" });
}
let photoTurn = 0;
async function scanUser(stats, until, photos) {
  const photo = photos[photoTurn++ % photos.length];
  const id = await newSession(stats);
  if (!id) return;
  const liveUntil = Math.min(until, Date.now() + 15000);
  while (Date.now() < liveUntil) { // the camera is open: one live check every 1.5 s
    const t0 = Date.now();
    await call(stats, "live check", `${BASE}/api/inspect`, { method: "POST", headers: { "content-type": "image/jpeg" }, body: photo, timeout: 20000 });
    await sleep(Math.max(0, 1500 - (Date.now() - t0)));
  }
  const b64 = photo.toString("base64"); // then the real photo (3 frames, like the app)
  await call(stats, "final measurement", `${BASE}/api/session/${id}/measure`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ frames: [b64, b64, b64] }), timeout: 120000 });
  await call(stats, "end session", `${BASE}/api/session/${id}`, { method: "DELETE" });
}

// ---- steps ---------------------------------------------------------------------------------
const LIMITS = { // a step "passes" when no more than 1% of requests fail and these 95th-percentile times hold (ms)
  browse: { "open page": 1500 },
  sizer: { "poll session": 500, "create session": 1000 },
  scan: { "live check": 3000, "final measurement": 30000 },
};
async function step(name, users, fn, photo) {
  const stats = newStats(); const until = Date.now() + SECONDS * 1000;
  await Promise.all(Array.from({ length: users }, async (_, i) => { await sleep((i / users) * 2000); await fn(stats, until, photo); }));
  const total = stats.ok + stats.fail;
  const rate = total ? (stats.fail / total) * 100 : 100;
  const rows = Object.entries(stats.lat).map(([k, v]) => `${k}: p50 ${pct(v, 50).toFixed(0)} ms, p95 ${pct(v, 95).toFixed(0)} ms (${v.length})`);
  let pass = rate <= 1;
  for (const [k, lim] of Object.entries(LIMITS[name])) { const v = stats.lat[k]; if (!v || pct(v, 95) > lim) pass = false; }
  REPORT_ROWS.push({ name, users, pass, rate, busy: stats.busy, total, lat: Object.fromEntries(Object.entries(stats.lat).map(([k, v]) => [k, { p50: pct(v, 50), p95: pct(v, 95), n: v.length }])), errs: stats.errs });
  console.log(`\n${String(users).padStart(4)} people  ${pass ? "PASS" : "FAIL"}  errors ${rate.toFixed(1)}%  busy answers ${stats.busy}`);
  rows.forEach((r) => console.log("      " + r));
  Object.entries(stats.errs).forEach(([k, v]) => console.log(`      error ${k} x${v}`));
  return pass;
}
async function run(name, steps, fn, photo) {
  console.log(`\n===== ${name.toUpperCase()}  (${SECONDS} s per step, ${BASE}) =====`);
  let best = 0;
  for (const n of steps) { const ok = await step(name, n, fn, photo); if (ok) best = n; else { console.log(`  -> first failing step: ${n} people`); break; } await sleep(3000); }
  console.log(`  => ${name}: comfortable up to about ${best} people at the same time`);
  return best;
}
const list = (key, def) => arg(key, def).split(",").map(Number);
const results = {};
const photos = loadPhotos();
const started = new Date();
if (SCENARIO === "browse" || SCENARIO === "all") results.browse = await run("browse", list("users", "10,25,50,100"), browseUser);
if (SCENARIO === "sizer" || SCENARIO === "all") results.sizer = await run("sizer", list("users", "10,25,50,100"), sizerUser);
if (SCENARIO === "scan" || SCENARIO === "all") {
  if (!photos.length) console.log("\nscan skipped: add --photo a.jpg or --photo-dir <folder>");
  else results.scan = await run("scan", list("users", "1,2,3,4,6,8"), scanUser, photos);
}
console.log("\nSummary:", JSON.stringify(results));
const TITLE = { browse: "Browse the site and choose a method", sizer: "Sit on the sizer tool (session polled every 3 s)", scan: "Scan with the camera (live checks + final measurement)" };
let md = `# Velia Size Finder: load test\n\n- Server: ${BASE}\n- Date: ${started.toISOString()}\n- Each step lasted ${SECONDS} s\n- Photos used for scans: ${photos.length}\n- A step passes when at most 1% of requests fail and the 95th-percentile times stay within the limits\n\n## Summary\n\n| Test | Comfortable up to (people at the same time) |\n| --- | --- |\n`;
for (const k of Object.keys(results)) md += `| ${TITLE[k]} | ${results[k]} |\n`;
for (const k of Object.keys(results)) {
  const rows = REPORT_ROWS.filter((r) => r.name === k);
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r.lat)))];
  md += `\n## ${TITLE[k]}\n\n| People | Result | Errors | Busy answers | ${cols.map((c) => `${c} p50 / p95 (ms)`).join(" | ")} |\n| --- | --- | --- | --- | ${cols.map(() => "---").join(" | ")} |\n`;
  for (const r of rows) md += `| ${r.users} | ${r.pass ? "PASS" : "FAIL"} | ${r.rate.toFixed(1)}% (${r.total} requests) | ${r.busy} | ${cols.map((c) => (r.lat[c] ? `${r.lat[c].p50.toFixed(0)} / ${r.lat[c].p95.toFixed(0)}` : "-")).join(" | ")} |\n`;
  const errs = rows.flatMap((r) => Object.entries(r.errs).map(([e, n]) => `${r.users} people: ${e} x${n}`));
  if (errs.length) md += `\nErrors seen:\n${errs.map((e) => `- ${e}`).join("\n")}\n`;
}
try { writeFileSync(REPORT, md); console.log(`\nReport written to ${REPORT}`); } catch (e) { console.log("Could not write the report:", e.message); }
