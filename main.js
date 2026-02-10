import { FFmpeg } from "@ffmpeg/ffmpeg";

// ─── State ───────────────────────────────────────────────────
let ff = null, ready = false, vFile = null, tIn = null, tOut = null;
let clips = [], clipN = 0;

// ─── DOM ─────────────────────────────────────────────────────
const $ = id => document.getElementById(id);
const $s = $("status"), $l = $("log");

function L(m, t = "info") {
  const d = document.createElement("div");
  d.className = t;
  d.textContent = `[${new Date().toLocaleTimeString()}] ${m}`;
  $l.appendChild(d);
  $l.scrollTop = $l.scrollHeight;
}

function S(t, c) { $s.textContent = t; $s.className = "st " + c; }

function fmt(s) {
  if (s == null) return "--:--";
  const m = Math.floor(s / 60), sc = (s % 60).toFixed(1);
  return `${m}:${sc.padStart(4, "0")}`;
}

function fmtFF(s) {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sc = (s % 60).toFixed(3);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${sc.padStart(6, "0")}`;
}

// ─── Load FFmpeg ─────────────────────────────────────────────
async function loadFF() {
  try {
    L("Creando instancia FFmpeg...");
    S("⏳ Cargando FFmpeg (~32MB primera vez)...", "ld");

    ff = new FFmpeg();

    ff.on("progress", ({ progress }) => {
      const p = Math.round((progress || 0) * 100);
      $("pf1").style.width = p + "%";
      $("pf2").style.width = p + "%";
    });

    ff.on("log", ({ message }) => {
      if (message && (message.includes("frame=") || message.includes("rror")))
        L("ffmpeg: " + message, message.includes("rror") ? "err" : "info");
    });

    // Verify core files exist
    L("Verificando archivos core...");
    const checkCore = await fetch("/ffmpeg-core.js", { method: "HEAD" });
    const checkWasm = await fetch("/ffmpeg-core.wasm", { method: "HEAD" });
    if (!checkCore.ok) throw new Error("ffmpeg-core.js no encontrado en /public/");
    if (!checkWasm.ok) throw new Error("ffmpeg-core.wasm no encontrado en /public/");
    L("✓ Archivos core disponibles", "success");

    L("Inicializando motor FFmpeg...");

    // Use direct same-origin URLs (files served from /public/ by Vite)
    await ff.load({
      coreURL: new URL("/ffmpeg-core.js", location.origin).href,
      wasmURL: new URL("/ffmpeg-core.wasm", location.origin).href,
    });

    ready = true;
    S("✅ FFmpeg listo — Carga un vídeo", "ok");
    L("✅ FFmpeg.wasm operativo", "success");

  } catch (e) {
    const msg = e?.message || String(e) || "Error desconocido";
    L("Error: " + msg, "err");
    L("Tipo: " + typeof e, "err");
    if (e?.stack) L("Stack: " + e.stack.split("\n").slice(0, 3).join(" | "), "err");
    else L("Sin stack trace — posible error en Worker interno", "err");
    S("❌ Error — ver log", "er");
  }
}

// ─── File Upload ─────────────────────────────────────────────
const $fi = $("finput"), $up = $("uparea");

$up.addEventListener("click", () => $fi.click());
$fi.addEventListener("change", onFile);
$up.addEventListener("dragover", e => { e.preventDefault(); $up.style.borderColor = "#00d4aa"; });
$up.addEventListener("dragleave", () => { $up.style.borderColor = "#2a2a4a"; });
$up.addEventListener("drop", e => {
  e.preventDefault(); $up.style.borderColor = "#2a2a4a";
  if (e.dataTransfer.files.length) { $fi.files = e.dataTransfer.files; onFile(); }
});

function onFile() {
  const f = $fi.files[0]; if (!f) return;
  vFile = f;
  const mb = (f.size / 1024 / 1024).toFixed(1);
  $("finfo").textContent = `📁 ${f.name} — ${mb} MB`;
  $up.innerHTML = `<p>✅ ${f.name} (${mb} MB)</p>`;
  $up.classList.add("ok");
  const v = $("vid");
  v.src = URL.createObjectURL(f);
  $("sec-player").style.display = "block";
  v.onloadedmetadata = () => {
    L(`Vídeo: ${f.name} | ${mb}MB | ${Math.floor(v.duration / 60)}m${Math.floor(v.duration % 60)}s | ${v.videoWidth}×${v.videoHeight}`, "success");
  };
  tIn = null; tOut = null; updMk();
}

// ─── IN/OUT ──────────────────────────────────────────────────
const vid = $("vid");
vid.addEventListener("timeupdate", () => { $("curtime").textContent = fmt(vid.currentTime); });

function sk(d) { vid.currentTime = Math.max(0, vid.currentTime + d); }

$("btn-in").addEventListener("click", doIn);
$("btn-out").addEventListener("click", doOut);
document.querySelectorAll("[data-sk]").forEach(b =>
  b.addEventListener("click", () => sk(parseFloat(b.dataset.sk)))
);

document.addEventListener("keydown", e => {
  if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
  if (e.key === "i" || e.key === "I") { e.preventDefault(); doIn(); }
  if (e.key === "o" || e.key === "O") { e.preventDefault(); doOut(); }
  if (e.key === "ArrowLeft") sk(e.shiftKey ? -5 : -1);
  if (e.key === "ArrowRight") sk(e.shiftKey ? 5 : 1);
  if (e.key === " ") { e.preventDefault(); vid.paused ? vid.play() : vid.pause(); }
});

function doIn() { tIn = vid.currentTime; L("IN: " + fmt(tIn), "success"); updMk(); }
function doOut() { tOut = vid.currentTime; L("OUT: " + fmt(tOut), "success"); updMk(); }

function updMk() {
  $("mkin").textContent = fmt(tIn);
  $("mkout").textContent = fmt(tOut);
  if (tIn != null && tOut != null && tOut > tIn) {
    $("mkdur").textContent = (tOut - tIn).toFixed(1) + "s";
    $("btncut").disabled = !ready;
  } else {
    $("mkdur").textContent = "--";
    $("btncut").disabled = true;
  }
}

// ─── Cut ─────────────────────────────────────────────────────
$("btncut").addEventListener("click", doCut);

async function doCut() {
  if (!ready || !vFile || tIn == null || tOut == null) return;
  const btn = $("btncut");
  btn.disabled = true; btn.textContent = "⏳ Cortando...";
  $("pb1").style.display = "block"; $("pf1").style.width = "0%";
  S("⏳ Cortando clip...", "wk");

  try {
    const t0 = performance.now();
    const mb = (vFile.size / 1024 / 1024).toFixed(1);

    // Mount file directly via WORKERFS (no need to load into memory)
    L(`Montando vídeo (${mb} MB) vía WORKERFS...`);
    try { await ff.unmount("/work"); } catch {}
    try { await ff.deleteDir("/work"); } catch {}
    await ff.createDir("/work");
    await ff.mount("WORKERFS", { files: [vFile] }, "/work");
    L("✓ Vídeo montado", "success");

    const inputPath = `/work/${vFile.name}`;
    const ss = fmtFF(tIn), dur = (tOut - tIn).toFixed(3);
    L(`Cortando: ${ss} → ${dur}s (stream copy, sin re-encoding)`);

    await ff.exec([
      "-ss", ss, "-i", inputPath, "-t", dur,
      "-c", "copy", "-movflags", "+faststart",
      "-avoid_negative_ts", "make_zero",
      "-y", "/output.mp4"
    ]);

    const out = await ff.readFile("/output.mp4");
    const blob = new Blob([out], { type: "video/mp4" });
    const clipMb = (blob.size / 1024 / 1024).toFixed(2);
    const sec = ((performance.now() - t0) / 1000).toFixed(1);

    L(`✅ Clip: ${clipMb} MB en ${sec}s`, "success");
    $("sec-res").style.display = "block";
    $("resvid").src = URL.createObjectURL(blob);
    $("resinfo").textContent = `${clipMb} MB — ${dur}s — ${sec}s`;

    clipN++;
    clips.push({ blob, i: tIn, o: tOut, d: parseFloat(dur) });
    updPl();

    await ff.deleteFile("/output.mp4");
    try { await ff.unmount("/work"); } catch {}
    S(`✅ Clip: ${clipMb} MB en ${sec}s`, "ok");
  } catch (e) {
    const msg = e?.message || String(e) || "Error desconocido";
    L("Error cortando: " + msg, "err");
    if (e?.stack) L("Stack: " + e.stack.split("\n").slice(0, 2).join(" | "), "err");
    S("❌ " + msg, "er");
    try { await ff.unmount("/work"); } catch {}
  }

  btn.disabled = false; btn.textContent = "✂️ Cortar Clip MP4";
  $("pb1").style.display = "none";
}

// ─── Download ────────────────────────────────────────────────
$("btn-dl").addEventListener("click", () => {
  if (!clips.length) return;
  const c = clips[clips.length - 1];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(c.blob);
  a.download = `clip_${clipN}.mp4`;
  a.click();
});

// ─── Playlist ────────────────────────────────────────────────
function updPl() {
  if (!clips.length) return;
  $("sec-pl").style.display = "block";
  $("pllist").innerHTML = clips.map((c, i) =>
    `<div style="padding:6px 10px;background:#0a0a1a;margin:3px 0;border-radius:4px;font-size:12px;font-family:monospace">
      <span style="color:#00d4aa;font-weight:700">#${i + 1}</span> 🎬 ${fmt(c.i)}→${fmt(c.o)} (${c.d.toFixed(1)}s) ${(c.blob.size / 1024 / 1024).toFixed(2)}MB
    </div>`
  ).join("");
  $("btnmerge").disabled = clips.length < 2 || !ready;
}

$("btn-clear").addEventListener("click", () => {
  clips = []; clipN = 0;
  $("pllist").innerHTML = "";
  $("sec-pl").style.display = "none";
  $("sec-res").style.display = "none";
});

$("btnmerge").addEventListener("click", doMerge);

async function doMerge() {
  if (clips.length < 2 || !ready) return;
  const btn = $("btnmerge");
  btn.disabled = true; btn.textContent = "⏳ Renderizando...";
  $("pb2").style.display = "block"; $("pf2").style.width = "0%";
  S(`⏳ Uniendo ${clips.length} clips...`, "wk");

  try {
    const t0 = performance.now();
    let lst = "";
    for (let i = 0; i < clips.length; i++) {
      await ff.writeFile(`c${i}.mp4`, new Uint8Array(await clips[i].blob.arrayBuffer()));
      lst += `file 'c${i}.mp4'\n`;
    }
    await ff.writeFile("list.txt", new TextEncoder().encode(lst));

    L("Uniendo clips...");
    await ff.exec(["-f", "concat", "-safe", "0", "-i", "list.txt", "-c", "copy", "-movflags", "+faststart", "-y", "merged.mp4"]);

    const out = await ff.readFile("merged.mp4");
    const blob = new Blob([out], { type: "video/mp4" });
    const mb = (blob.size / 1024 / 1024).toFixed(2);
    const sec = ((performance.now() - t0) / 1000).toFixed(1);

    L(`✅ Playlist: ${mb} MB en ${sec}s`, "success");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `playlist_${clips.length}clips.mp4`;
    a.click();

    for (let j = 0; j < clips.length; j++) await ff.deleteFile(`c${j}.mp4`);
    await ff.deleteFile("list.txt");
    await ff.deleteFile("merged.mp4");
    S(`✅ Playlist: ${mb} MB`, "ok");
  } catch (e) {
    L("Error: " + e.message, "err");
    S("❌ " + e.message, "er");
  }

  btn.disabled = false; btn.textContent = "🎞️ Renderizar playlist";
  $("pb2").style.display = "none";
}

// ─── Init ────────────────────────────────────────────────────
L("SharedArrayBuffer: " + (typeof SharedArrayBuffer !== "undefined" ? "✓" : "✗"),
  typeof SharedArrayBuffer !== "undefined" ? "success" : "err");
L("crossOriginIsolated: " + (crossOriginIsolated ? "✓" : "✗"),
  crossOriginIsolated ? "success" : "err");

loadFF();
