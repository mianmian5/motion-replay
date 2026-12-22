"use strict";
(() => {
  const { clamp, framePair, interpolatedFrame, fitCanvas } = Playback;
  const $ = (id) => document.getElementById(id);
  const modes = [...document.querySelectorAll("[data-mode]")];
  const plots = [...document.querySelectorAll("[data-plot]")];
  const finite = Number.isFinite,
    sec = (t) => t.toFixed(3) + " s";
  const colors = ["#28d3c0", "#ffba58", "#9dbfff"],
    inks = ["#007c75", "#af5a07", "#416fc4"];
  let example = null,
    selected = 0,
    auxRenderer = null,
    has3D = true;
  const layouts = {
    pair: "Tracking camera",
    chase: "Chase camera",
    top: "Overhead",
    driver: "Driver view",
    free: "Free orbit",
    auto: "Auto director",
  };
  const units = { speed: "km/h", brake: "%", accel: "m/s²" };
  let scene = null,
    duration = 0,
    t = 0,
    mode = "space",
    plot = "speed",
    playing = false,
    raf = 0,
    last = 0,
    rev = 0;
  let streams = [],
    session = new AbortController(),
    render3d,
    shots = [],
    orbit = 0,
    zoom = 1,
    drag;
  let chartCache = null,
    readouts = [],
    marks = [];
  const nav = Playback.controls($("map"), render, new AbortController().signal);
  function notice(message = "") {
    $("notice").textContent = message;
    $("notice").hidden = !message;
  }
  function node(tag, text, cls) {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }
  function validate(ok, message) {
    if (!ok) throw new Error(message);
  }
  function word(s) {
    return typeof s === "string" && s.trim() && s.length <= 48;
  }
  // Only copy supported numeric and short text fields. A recording cannot specify a file or a URL.
  function parse(raw) {
    const input = raw?.frames;
    validate(
      Array.isArray(input) && input.length >= 2 && input.length <= 150000,
      "Use 2 to 150,000 samples for each track.",
    );
    let lastTime = -1,
      ids;
    const frames = input.map((f, i) => {
      validate(
        finite(f?.t) && f.t > lastTime && (i !== 0 || f.t === 0),
        "Sample times must start at zero and increase strictly.",
      );
      lastTime = f.t;
      validate(
        Array.isArray(f.actors) && f.actors.length > 0 && f.actors.length <= 12,
        "Include 1 to 12 vehicles in each sample.",
      );
      const entries = new Map(
        f.actors.map((a) => {
          validate(word(a?.id), "Use a short text label for each vehicle ID.");
          validate(
            [a.x, a.y, a.yaw, a.speed_mps].every(finite) &&
              a.speed_mps >= 0 &&
              Math.abs(a.x) <= 1e6 &&
              Math.abs(a.y) <= 1e6,
            "Check coordinates, heading and speed.",
          );
          validate(
            a.brake == null || (finite(a.brake) && a.brake >= 0 && a.brake <= 1),
            "Brake input must be between 0 and 1.",
          );
          validate(a.accel_mps2 == null || finite(a.accel_mps2), "Acceleration must be numeric.");
          const size = a.dimensions_m ?? [4.65, 1.94, 1.58];
          validate(
            Array.isArray(size) && size.length === 3 && size.every((v) => finite(v) && v > 0 && v <= 30),
            "Enter positive vehicle dimensions in metres.",
          );
          return [
            a.id,
            {
              id: a.id,
              x: a.x,
              y: a.y,
              yaw: a.yaw,
              speed_mps: a.speed_mps,
              accel_mps2: a.accel_mps2 ?? null,
              brake: a.brake ?? null,
              l: size[0],
              w: size[1],
              h: size[2],
            },
          ];
        }),
      );
      ids ??= [...entries.keys()];
      validate(
        entries.size === f.actors.length &&
          ids.length === entries.size &&
          ids.every((id) => entries.has(id)),
        "All frames must have the same set of unique vehicle IDs.",
      );
      return { t: f.t, actors: ids.map((id) => entries.get(id)) };
    });
    const annotated = raw.events ?? [];
    validate(Array.isArray(annotated) && annotated.length <= 500, "Use an array of up to 500 events.");
    const events = annotated.map((e) => {
      validate(
        finite(e?.t) && e.t >= 0 && e.t <= lastTime && word(e.label),
        "Check event labels and times.",
      );
      return {
        t: e.t,
        label: e.label,
        contact: e.kind === "contact",
        kind: ["contact", "stop"].includes(e.kind) ? e.kind : "event",
      };
    });
    const starts = ids.map((id, j) => {
      const first = frames.findIndex((f) => f.actors[j].brake > 0);
      if (first < 0) return null;
      const certain = first > 0 && frames[first - 1].actors[j].brake === 0;
      const e = {
        kind: "brake",
        t: frames[first].t,
        label: id + (certain ? " starts braking" : " first brake reading"),
        certain,
      };
      events.push(e);
      return e;
    });
    let maxSpeed = 0,
      maxAccel = 0;
    for (const f of frames)
      for (const a of f.actors) maxAccel = Math.max(maxAccel, Math.abs(a.accel_mps2 || 0));
    for (const f of frames) for (const a of f.actors) maxSpeed = Math.max(maxSpeed, a.speed_mps * 3.6);
    return {
      beamng: raw.source === "BeamNG.tech",
      frames,
      ids,
      starts,
      maxSpeed,
      maxAccel,
      contactTimes: new Set(events.filter((e) => e.contact).map((e) => e.t)),
      events: events.sort((a, b) => a.t - b.t),
    };
  }
  function timeStep(direction) {
    if (!scene) return;
    const { left, right } = framePair(scene, t);
    const j = direction > 0 ? right : scene.frames[left].t < t - 1e-8 ? left : Math.max(0, left - 1);
    seek(scene.frames[j].t);
  }
  function seek(at) {
    pause();
    t = clamp(at, 0, duration);
    render();
  }
  function pause() {
    cancelAnimationFrame(raf);
    playing = false;
    $("play").classList.remove("playing");
    $("play").textContent = t >= duration && duration > 0 ? "Replay" : "Play";
    streams.forEach((s) => s.video.pause());
  }
  function tick(now) {
    if (!playing) return;
    t = Math.min(duration, t + (Math.max(0, now - last) * Number($("rate").value)) / 1000);
    last = now;
    if (t >= duration) pause();
    render();
    if (playing) raf = requestAnimationFrame(tick);
  }
  function play() {
    if (!duration) return;
    if (playing) {
      pause();
      render();
      return;
    }
    if (t >= duration - 1e-8) t = 0;
    playing = true;
    last = performance.now();
    $("play").classList.add("playing");
    $("play").textContent = "Pause";
    render();
    raf = requestAnimationFrame(tick);
  }
  function updateUI() {
    const loaded = Boolean(duration);
    for (const id of ["play", "reset", "timeline", "rate"]) $(id).disabled = !loaded;
    for (const id of ["back", "next", "view"]) $(id).disabled = !scene;
    $("timeline").max = duration || 1;
    $("duration").textContent = loaded ? " / " + sec(duration) : " / — s";
    $("clear").hidden = !!example || (!loaded && !streams.length);

    $("source").textContent = example ? "Synthetic" : "Local files";
    $("info").textContent = example
      ? example.index === 0
        ? "Car A brakes 1.4 s after Car B."
        : example.index === 1
          ? "Same initial gap. Car A brakes 0.7 s earlier."
          : example.index === 2
            ? "The replay ends at first contact."
            : "Car B merges into Car A’s lane."
      : "Local playback only";
    $("chartNote").textContent = scene ? units[plot] : "";
    $("attribution").hidden = !!example || !loaded;
    $("examples").value = example ? String(example.index) : "";
    for (const b of plots) {
      b.disabled = !scene;
      b.setAttribute("aria-pressed", b.dataset.plot === plot);
    }
    for (const b of modes) {
      const key = b.dataset.mode;
      b.hidden = key === "video" && !streams.length;
      b.disabled =
        key === "split"
          ? !(scene && (example ? has3D : streams.length))
          : key === "video"
            ? !streams.length
            : key === "space"
              ? !scene || !has3D
              : !scene;
      b.setAttribute("aria-pressed", key === mode);
    }
    const multi = mode === "split" && !!example;
    $("stage").classList.toggle("multi", multi);
    $("empty").hidden = !!scene || streams.length > 0;
    $("credit").hidden = !loaded || !!example || !$("creditOn").checked;
    $("plane").hidden = !scene || !["map", "split"].includes(mode);
    $("mainCamera").hidden = !scene || !(mode === "space" || multi);
    $("demoTag").hidden = !example;
    $("aux").hidden = !multi;
    $("mapLabel").hidden = !multi;
    $("mainLens").textContent = layouts[$("view").value];
    $("secondLens").textContent = $("view").value === "chase" ? "Tracking camera" : "Chase camera";
    $("wall").hidden = !streams.length || !["video", "split"].includes(mode);
    $("mapView").hidden = $("plane").hidden || multi;
    $("view").hidden = $("mainCamera").hidden;
    $("restore").hidden = $("view").hidden || $("view").value !== "free";
    $("units").textContent = example ? Examples.fps + " Hz" : scene ? "Position in m" : "";
  }
  function setMode(key) {
    mode = key;
    updateUI();
    render();
  }
  function side() {
    const events = $("events"),
      readings = $("readings");
    readings.replaceChildren();
    events.replaceChildren();
    $("marks").replaceChildren();
    readouts = [];
    marks = [];
    $("eventCount").textContent = scene
      ? scene.events.length + (scene.events.length === 1 ? " event" : " events")
      : "";
    $("graph").classList.toggle("live", !!scene);
    if (!scene) {
      readings.append(
        node(
          "p",
          streams.length
            ? "Video only. Select tracks with the videos to see vehicle data."
            : "Choose an example or open a local trajectory.",
          "muted",
        ),
      );
    } else
      for (const [i, id] of scene.ids.entries()) {
        const card = node("dl"),
          head = node("dt"),
          speed = node("b");
        head.append(node("span", id, "row"), speed);
        card.append(head);
        function field(label) {
          const line = node("dd", label),
            value = node("b");
          line.append(value);
          card.append(line);
          return value;
        }
        readouts.push({
          speed,
          xy: field("X / Y (m)"),
          accel: field("Acceleration"),
          brake: field("Brake input"),
          onset: field("Brake onset"),
        });
        readings.append(card);
      }
    if (!scene?.events.length)
      events.append(node("p", scene ? "No events were recorded." : "No event data loaded.", "muted"));
    for (const event of scene?.events || []) {
      const btn = node("button", undefined, "event");
      btn.dataset.kind = event.kind;
      btn.append(node("span", event.label));
      btn.append(node("b", sec(event.t)));
      btn.onclick = () => seek(event.t);
      events.append(btn);
      marks.push([event.t, btn]);
      const mark = node("i");
      mark.dataset.kind = event.kind;
      mark.style.left = (100 * event.t) / duration + "%";
      $("marks").append(mark);
    }
  }
  function read(frame) {
    const { left, mix } = framePair(scene, t);
    $("sample").textContent =
      "Frame " + (left + 1) + " / " + scene.frames.length + (mix > 1e-7 ? "  ∼" : "");
    frame.actors.forEach((a, i) => {
      const r = readouts[i],
        on = scene.starts[i];
      r.speed.textContent = (a.speed_mps * 3.6).toFixed(1) + " km/h";
      r.xy.textContent = a.x.toFixed(2) + " / " + a.y.toFixed(2);
      r.accel.textContent = finite(a.accel_mps2) ? a.accel_mps2.toFixed(2) + " m/s²" : "—";
      r.brake.textContent = finite(a.brake) ? (100 * a.brake).toFixed(1) + "%" : "—";
      r.onset.textContent = !on
        ? "—"
        : t < on.t
          ? "Pending"
          : on.certain
            ? sec(on.t)
            : "First seen at " + sec(on.t);
    });
    for (const [at, button] of marks) button.classList.toggle("active", Math.abs(t - at) < 0.0001);
  }
  function resetView() {
    orbit = 0;
    zoom = 1;
    drag = null;
    nav.reset();
  }
  function clear() {
    rev++;
    pause();
    session.abort();
    session = new AbortController();
    scene = null;
    example = null;
    streams = [];
    t = duration = 0;
    chartCache = null;
    shots = [];
    mode = "space";
    plot = "speed";
    $("wall").replaceChildren();
    $("wall").classList.remove("focus");
    // Erase previous frames even when their views are hidden.
    for (const canvas of [$("map"), $("space"), $("angle")]) canvas.width = 1;
    $("view").value = "auto";
    $("creditOn").checked = false;
    $("mapView").value = "fixed";
    $("rate").value = "1";
    resetView();
    notice();
    side();
    updateUI();
    render();
  }
  function showExample(index) {
    selected = (index + Examples.list.length) % Examples.list.length;
    const generated = Examples.make(selected);
    const next = parse(generated);
    clear();
    scene = next;
    scene.builtin = true;
    example = { index: selected, crossing: generated.crossing };
    duration = scene.frames.at(-1).t;
    shots = Spatial.direct(scene);
    chartCache = null;
    $("view").value = "pair";
    $("mapView").value = "follow";
    side();
    setMode(has3D ? "split" : "map");
    if (!has3D) notice("WebGL 2 is unavailable. The track and signal views are still active.");
  }
  function stream(file, i) {
    const video = node("video"),
      button = node("button"),
      badge = node("span", "Camera " + (i + 1));
    video.playsInline = true;
    video.muted = true;
    video.disablePictureInPicture = true;
    video.disableRemotePlayback = true;
    video.preload = "auto";
    button.append(video, badge);
    $("wall").append(button);
    button.title = "Click to expand or return to all cameras";
    button.onclick = () => {
      if (streams.length < 2) return;
      const focused = $("wall").classList.toggle("focus");
      for (const b of $("wall").children) b.classList.toggle("selected", focused && b === button);
    };
    const follower = Playback.followFilm({
      file,
      video,
      signal: session.signal,
      onFailure: () => {
        badge.textContent = "Camera " + (i + 1) + " unavailable";
        notice("A video could not be decoded. Try a file supported by your browser.");
      },
      ready: () => {
        if (!scene && finite(video.duration) && video.duration > duration) {
          duration = video.duration;
          updateUI();
        }
        if (scene && finite(video.duration) && Math.abs(duration - video.duration) > 0.15)
          notice("The tracks define the replay length. Shorter videos hold their last frame.");
        if (!playing) render();
      },
    });
    streams.push({ video, follower });
  }
  async function load(files) {
    if (!files.length) return;
    const serial = ++rev;
    try {
      const json = files.filter((f) => /\.json$/i.test(f.name)),
        media = files.filter((f) => /\.(mp4|webm|mov|m4v)$/i.test(f.name));
      validate(
        json.length <= 1 && media.length <= 6 && files.length === media.length + json.length,
        "Choose a single JSON file, up to six local videos, or both.",
      );
      validate(!json.length || json[0].size <= 64 * 1024 * 1024, "Use a JSON file under 64 MB.");
      const next = json.length ? parse(JSON.parse((await json[0].text()).replace(/^\uFEFF/, ""))) : null;
      if (serial !== rev) return;
      clear();
      scene = next;
      chartCache = null;
      if (scene) {
        duration = scene.frames.at(-1).t;
        shots = Spatial.direct(scene);
      }
      media.forEach(stream);
      $("creditOn").checked = !!next?.beamng;
      side();
      setMode(scene ? (streams.length ? "split" : has3D ? "space" : "map") : "video");
    } catch (e) {
      if (serial === rev)
        notice(e instanceof SyntaxError ? "Invalid JSON. Check your file format." : e.message);
    }
  }
  function drawMap(frame) {
    const { context: c, width: w, height: h } = fitCanvas($("map"));

    const base = Playback.projection(scene, frame, w, h, $("mapView").value === "fixed");
    const { sx, sy, scale } = nav.apply(base, w, h);
    c.fillStyle = "#102638";
    c.fillRect(0, 0, w, h);
    // Regular grid in metres, anchored in the imported coordinate system.
    const spacing = 5 * 2 ** Math.ceil(Math.log2(35 / (scale * 5))),
      step = spacing * scale;
    c.strokeStyle = "#243f50";
    c.lineWidth = 1;
    c.beginPath();
    for (let x = sx(0) % step; x < w; x += step) {
      c.moveTo(x, 0);
      c.lineTo(x, h);
    }
    for (let y = sy(0) % step; y < h; y += step) {
      c.moveTo(0, y);
      c.lineTo(w, y);
    }
    c.stroke();
    if (example) drawRoad(c, w, h, sx, sy, scale, example.crossing);
    const { left } = framePair(scene, t),
      from = framePair(scene, Math.max(0, t - 3)).left;
    const reserved = $("credit").hidden
      ? [
          { x: 0, y: 0, width: 102, height: 30 },
          { x: w - 104, y: 0, width: 104, height: 32 },
        ]
      : [
          { x: w - 134, y: 0, width: 134, height: 46 },
          { x: w - 275, y: h - 65, width: 275, height: 65 },
        ];
    c.font = '12px "Segoe UI", sans-serif';
    c.fillStyle = "#c7dce8";
    if (!example) c.fillText("Grid " + spacing + " m", 12, h - 12);
    for (const [i, a] of frame.actors.entries()) {
      const color = colors[Math.min(i, 2)];
      const x = sx(a.x),
        y = sy(a.y),
        l = Math.max(8, scale * a.l),
        b = Math.max(5, scale * a.w);
      c.beginPath();
      for (let k = from; k <= left; k++) {
        const p = scene.frames[k].actors[i];
        c.lineTo(
          sx(p.x),
          sy(p.y) + (example && !example.crossing ? (i ? 1 : -1) * Math.min(3, scale * 0.3) : 0),
        );
      }
      c.lineTo(x, y);
      c.strokeStyle = color;
      c.lineWidth = 2;
      c.globalAlpha = 0.76;
      c.stroke();
      c.globalAlpha = 1;
      c.save();
      c.translate(x, y);
      c.rotate(-a.yaw);
      c.fillStyle = color;
      c.beginPath();
      c.roundRect(-l / 2, -b / 2, l, b, Math.min(b / 4, 8));
      c.fill();
      c.fillStyle = "#143647";
      c.fillRect(-l * 0.29, -b * 0.36, l * 0.5, b * 0.72);
      c.fillStyle = "#ecffff";
      c.fillRect(l * 0.32, -b * 0.35, l * 0.07, b * 0.7);
      if (a.brake > 0) {
        c.fillStyle = "#ff4f4f";
        c.fillRect(-l * 0.5, -b * 0.39, Math.max(2, l * 0.08), b * 0.78);
      }
      c.restore();
      const dx = (Math.abs(Math.cos(a.yaw)) * l + Math.abs(Math.sin(a.yaw)) * b) / 2;
      const dy = (Math.abs(Math.sin(a.yaw)) * l + Math.abs(Math.cos(a.yaw)) * b) / 2;
      reserved.push({ x: x - dx, y: y - dy, width: 2 * dx, height: 2 * dy });
    }
    frame.actors.forEach((a, i) => {
      const y = sy(a.y),
        r = Math.max(6, (scale * a.w) / 2);
      Playback.placeLabel(
        c,
        w,
        h,
        (w < 460 ? a.id.slice(-1) : a.id) + "  " + (a.speed_mps * 3.6).toFixed(1) + " km/h",
        colors[Math.min(i, 2)],
        sx(a.x) - Math.min(42, w * 0.1),
        y - r - 2,
        y + r,
        reserved,
      );
    });
  }
  function drawRoad(c, w, h, sx, sy, scale, crossing) {
    c.save();
    c.fillStyle = "#243b4d";
    c.fillRect(0, sy(5.78), w, 7.96 * scale);
    if (crossing) c.fillRect(sx(-5.78), 0, 7.96 * scale, h);
    function path(x1, y1, x2, y2, dash = false) {
      c.setLineDash(dash ? [scale * 2.1, scale * 2.2] : []);
      c.strokeStyle = dash ? "#627789" : "#657e8b";
      c.lineWidth = dash ? 1 : 1.25;
      c.beginPath();
      c.moveTo(x1, y1);
      c.lineTo(x2, y2);
      c.stroke();
    }
    for (const y of [-1.98, 1.8, 5.58]) {
      const dashed = y === 1.8;
      if (crossing) {
        path(sx(-150), sy(y), sx(-5.6), sy(y), dashed);
        path(sx(2), sy(y), sx(130), sy(y), dashed);
        path(sx(-y), sy(-125), sx(-y), sy(-2), dashed);
        path(sx(-y), sy(5.6), sx(-y), sy(125), dashed);
      } else path(sx(-150), sy(y), sx(180), sy(y), dashed);
    }
    c.restore();
  }
  function sizeCanvas(canvas, cap) {
    const dpr = Math.min(cap, window.devicePixelRatio || 1, 1650 / Math.max(1, canvas.clientWidth));
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr)),
      h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }
  function drawSpace(frame) {
    try {
      sizeCanvas($("space"), 1.55);
      render3d ??= Spatial.createRenderer($("space"));
      const view = $("view").value;
      render3d(
        frame,
        view === "auto" ? Spatial.viewAt(shots, t) : view === "free" ? "pair" : view,
        orbit,
        zoom,
        example,
      );
      if (!$("aux").hidden) {
        sizeCanvas($("angle"), 1.3);
        auxRenderer ??= Spatial.createRenderer($("angle"));
        auxRenderer(frame, view === "chase" ? "pair" : "chase", 0, 1, example);
      }
    } catch (e) {
      console.warn("3D rendering unavailable", e);
      has3D = false;
      notice("WebGL 2 is unavailable. The track and signal views are still active.");
      setMode("map");
    }
  }
  const value = (a) =>
    plot === "speed"
      ? a.speed_mps * 3.6
      : plot === "accel"
        ? a.accel_mps2
        : finite(a.brake)
          ? a.brake * 100
          : null;

  function chart(frame) {
    const canvas = $("graph"),
      { context: c, width: w, height: h } = fitCanvas(canvas);
    const x = (s) => 44 + ((w - 62) * s) / (duration || 1);
    const top =
      plot === "accel"
        ? Math.max(4, Math.ceil((scene?.maxAccel || 0) / 2) * 2)
        : plot === "speed" && scene
          ? Math.max(20, Math.ceil(scene.maxSpeed / 20) * 20)
          : 100;
    const bottom = plot === "accel" ? -top : 0;
    const y = (n) => h - 23 - ((h - 36) * (n - bottom)) / (top - bottom);
    if (!chartCache || chartCache.width !== canvas.width || chartCache.height !== canvas.height) {
      c.fillStyle = "white";
      c.fillRect(0, 0, w, h);
      c.font = "11px Consolas,monospace";
      c.textAlign = "right";
      c.fillStyle = "#647887";
      c.strokeStyle = "#e6eef2";
      c.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {
        const v = bottom + ((top - bottom) * i) / 4;
        if (scene) c.fillText(String(v), 36, y(v) + 3);
        c.beginPath();
        c.moveTo(44, y(v));
        c.lineTo(w - 18, y(v));
        c.stroke();
      }
      if (scene) {
        c.textAlign = "left";
        c.fillText("0 s", 44, h - 6);
        c.textAlign = "right";
        c.fillText(sec(duration), w - 18, h - 6);
        c.save();
        for (const e of scene.events) {
          c.strokeStyle = e.contact ? "#d5614b" : "#a9becb";
          c.lineWidth = 1;
          c.setLineDash([3, 4]);
          c.beginPath();
          c.moveTo(x(e.t), 10);
          c.lineTo(x(e.t), h - 21);
          c.stroke();
        }
        c.restore();
        scene.ids.forEach((_, i) => {
          c.strokeStyle = inks[Math.min(i, 2)];
          c.lineWidth = 1.8;
          c.beginPath();
          let prev = null;
          for (const f of scene.frames) {
            const n = value(f.actors[i]);
            if (n !== null) {
              if (prev === null) c.moveTo(x(f.t), y(n));
              else {
                if (plot === "brake" || (scene.builtin && plot === "accel") || scene.contactTimes.has(f.t))
                  c.lineTo(x(f.t), y(prev));
                c.lineTo(x(f.t), y(n));
              }
            }
            prev = n;
          }
          c.stroke();
        });
      }
      chartCache = Object.assign(document.createElement("canvas"), {
        width: canvas.width,
        height: canvas.height,
      });
      chartCache.getContext("2d").drawImage(canvas, 0, 0);
    } else {
      c.save();
      c.resetTransform();
      c.drawImage(chartCache, 0, 0);
      c.restore();
    }
    if (!frame) return;
    c.lineWidth = 1;
    c.strokeStyle = "#637e90";
    c.beginPath();
    c.moveTo(x(t), 8);
    c.lineTo(x(t), h - 20);
    c.stroke();
    frame.actors.forEach((a, i) => {
      const v = value(a);
      if (v === null) return;
      c.fillStyle = inks[Math.min(i, 2)];
      c.beginPath();
      c.arc(x(t), y(v), 3.6, 0, Math.PI * 2);
      c.fill();
    });
  }
  function render() {
    $("timeline").value = t;
    if (!playing) $("play").textContent = duration && t >= duration ? "Replay" : "Play";
    $("timeline").style.setProperty("--progress", (100 * t) / (duration || 1) + "%");
    $("clock").textContent = t.toFixed(3);
    const frame = scene && interpolatedFrame(scene, t);
    if (frame) {
      read(frame);
      if (!$("plane").hidden) drawMap(frame);
      if (!$("mainCamera").hidden) drawSpace(frame);
    } else
      $("sample").textContent = streams.length
        ? streams.length + (streams.length === 1 ? " camera" : " cameras")
        : "No file";
    chart(frame);
    for (const { follower } of streams) follower.sync(t, playing, Number($("rate").value));
  }
  for (const btn of modes) btn.onclick = () => setMode(btn.dataset.mode);
  for (const btn of plots)
    btn.onclick = () => {
      plot = btn.dataset.plot;
      chartCache = null;
      updateUI();
      render();
    };
  $("open").onclick = $("browse").onclick = () => $("files").click();
  $("files").onchange = () => {
    const list = Array.from($("files").files);
    $("files").value = "";
    load(list);
  };
  $("clear").onclick = () => showExample(selected);
  $("creditOn").onchange = () => {
    updateUI();
    render();
  };
  Examples.list.forEach((e, i) => $("examples").add(new Option(e.title + " — " + e.suffix, i)));
  $("examples").onchange = () => {
    showExample(Number($("examples").value));
    $("examples").blur();
  };
  $("prevCase").onclick = () => showExample(selected - 1);
  $("nextCase").onclick = () => showExample(selected + 1);
  $("aux").onclick = () => {
    $("view").value = $("view").value === "chase" ? "pair" : "chase";
    resetView();
    updateUI();
    render();
  };
  $("reset").onclick = () => seek(0);
  $("play").onclick = play;
  $("back").onclick = () => timeStep(-1);
  $("next").onclick = () => timeStep(1);
  $("rate").onchange = () => {
    last = performance.now();
    render();
  };
  $("timeline").oninput = () => seek(Number($("timeline").value));
  $("graph").onclick = (e) => {
    if (scene) seek((duration * (e.offsetX - 44)) / Math.max(1, $("graph").clientWidth - 62));
  };
  $("view").onchange =
    $("mapView").onchange =
    $("restore").onclick =
      () => {
        resetView();
        updateUI();
        render();
      };
  $("space").onpointerdown = (e) => {
    if (e.button !== 0) return;
    drag = { x: e.clientX, orbit, id: e.pointerId };
    $("space").setPointerCapture(e.pointerId);
  };
  $("space").onpointermove = (e) => {
    if (drag?.id !== e.pointerId) return;
    $("view").value = "free";
    orbit = drag.orbit - (e.clientX - drag.x) * 0.008;
    updateUI();
    render();
  };
  $("space").onlostpointercapture = () => {
    drag = null;
  };
  $("space").addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      $("view").value = "free";
      zoom = clamp(zoom * Math.exp(e.deltaY * 0.001), 0.55, 2.3);
      updateUI();
      render();
    },
    { passive: false },
  );
  $("space").onwebglcontextlost = (e) => {
    e.preventDefault();
    render3d = null;
    if (!$("mainCamera").hidden && scene) {
      notice("3D view unavailable.");
      setMode("map");
    }
  };
  document.addEventListener("keydown", (e) => {
    if (!duration || e.metaKey || e.ctrlKey || e.altKey || e.target.matches("select,input")) return;
    if (e.code === "Space" && !e.target.matches("button:focus-visible")) {
      if (!e.repeat) play();
    } else if (e.key === "ArrowRight") timeStep(1);
    else if (e.key === "ArrowLeft") timeStep(-1);
    else return;
    e.preventDefault();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && playing) {
      pause();
      render();
    }
  });
  window.addEventListener("pagehide", (e) => {
    if (!e.persisted) {
      auxRenderer?.dispose();
      session.abort();
      render3d?.dispose();
    }
  });
  const observer = new ResizeObserver(render);
  for (const id of ["stage", "graph"]) observer.observe($(id));
  showExample(0);
})();
