"use strict";
// Each view samples the same clock. A recording is immutable for its lifetime.
const Playback = (() => {
  const clamp = (value, lo, hi) => (value < lo ? lo : value > hi ? hi : value);

  function framePair({ frames }, at) {
    let left = 0;
    // Walk the binary digits of the index, keeping the latest eligible sample.
    for (let jump = 2 ** Math.floor(Math.log2(frames.length)); jump >= 1; jump /= 2) {
      const probe = left + jump;
      if (frames[probe]?.t <= at) left = probe;
    }
    const a = frames[left],
      b = frames[left + 1];
    if (!b) return { left, right: left, mix: 0 };
    return { left, right: left + 1, mix: clamp((at - a.t) / (b.t - a.t), 0, 1) };
  }

  function interpolatedFrame(recording, at) {
    const { left, right, mix } = framePair(recording, at);
    const start = recording.frames[left],
      end = recording.frames[right];
    if (!mix) return start;
    const blend = (a, b) => (1 - mix) * a + mix * b;
    const impact = recording.contactTimes.has(end.t);
    const actors = start.actors.map((a, k) => {
      const b = end.actors[k],
        turn = b.yaw - a.yaw;
      const sampled = {
        ...a,
        x: blend(a.x, b.x),
        y: blend(a.y, b.y),
        yaw: a.yaw + mix * Math.atan2(Math.sin(turn), Math.cos(turn)),
      };
      // Never interpolate a velocity jump backwards across an impact.
      if (!impact) sampled.speed_mps = blend(a.speed_mps, b.speed_mps);
      else if (recording.builtin)
        sampled.speed_mps = Math.max(0, a.speed_mps + (at - start.t) * a.accel_mps2);
      if (!recording.builtin && !impact)
        sampled.accel_mps2 =
          a.accel_mps2 == null || b.accel_mps2 == null ? null : blend(a.accel_mps2, b.accel_mps2);
      return sampled;
    });
    return { t: at, actors };
  }

  function fitCanvas(canvas) {
    const width = canvas.clientWidth || 1,
      height = canvas.clientHeight || 1;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    for (const [dim, px] of [
      ["width", width],
      ["height", height],
    ]) {
      const goal = Math.round(px * ratio);
      if (canvas[dim] !== goal) canvas[dim] = goal;
    }
    const context = canvas.getContext("2d");
    context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    return { context, width, height };
  }

  const extents = new WeakMap();
  function bounds(samples) {
    let west = Infinity,
      south = Infinity,
      east = -Infinity,
      north = -Infinity;
    for (const { actors } of samples)
      for (const a of actors) {
        const r = Math.hypot(a.l, a.w) / 2;
        west = Math.min(west, a.x - r);
        south = Math.min(south, a.y - r);
        east = Math.max(east, a.x + r);
        north = Math.max(north, a.y + r);
      }
    return { cx: (west + east) / 2, cy: (south + north) / 2, dx: east - west, dy: north - south };
  }
  function projection(scene, frame, w, h, fixed) {
    if (fixed && !extents.has(scene)) extents.set(scene, bounds(scene.frames));
    const { cx, cy, dx, dy } = fixed ? extents.get(scene) : bounds([frame]);
    const scale = Math.min(w / Math.max(28, dx + 6), h / Math.max(13, dy + 6));
    return { cx, cy, scale };
  }
  function controls(canvas, redraw, signal) {
    let panX = 0,
      panY = 0,
      magnification = 1,
      drag;
    const bar = document.createElement("div");
    bar.className = "viewport-tools";
    canvas.after(bar);
    const reset = () => {
      panX = panY = 0;
      magnification = 1;
      drag = null;
    };
    function zoom(by, x = 0, y = 0) {
      const next = clamp(magnification * by, 0.2, 32);
      panX = x + ((panX - x) * next) / magnification;
      panY = y + ((panY - y) * next) / magnification;
      magnification = next;
      redraw();
    }
    for (const [name, title, by] of [
      ["−", "Zoom out", 0.8],
      ["+", "Zoom in", 1.25],
      ["Fit", "Reset map", 0],
    ]) {
      const button = document.createElement("button");
      button.type = "button";
      button.title = title;
      button.textContent = name;
      button.addEventListener(
        "click",
        () => {
          if (by) zoom(by);
          else {
            reset();
            redraw();
          }
        },
        { signal },
      );
      bar.append(button);
    }
    signal.addEventListener("abort", () => bar.remove(), { once: true });
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        zoom(
          Math.exp(-0.0018 * e.deltaY),
          e.offsetX - canvas.clientWidth / 2,
          e.offsetY - canvas.clientHeight / 2,
        );
      },
      { signal, passive: false },
    );
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        if (e.button !== 0 || drag) return;
        drag = { id: e.pointerId, x: e.clientX - panX, y: e.clientY - panY };
        canvas.setPointerCapture(e.pointerId);
      },
      { signal },
    );
    canvas.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerId !== drag?.id) return;
        panX = e.clientX - drag.x;
        panY = e.clientY - drag.y;
        redraw();
      },
      { signal },
    );
    canvas.addEventListener(
      "lostpointercapture",
      () => {
        drag = null;
      },
      { signal },
    );
    return {
      reset,
      apply({ cx, cy, scale: unit }, w, h) {
        const scale = unit * magnification;
        return {
          scale,
          sx: (x) => w / 2 + panX + (x - cx) * scale,
          sy: (y) => h / 2 + panY - (y - cy) * scale,
        };
      },
    };
  }

  function placeLabel(ctx, w, h, text, color, anchor, top, bottom, occupied) {
    const width = Math.ceil(ctx.measureText(text).width) + 12,
      height = 20;
    if (width > w || anchor < -width || anchor > w || bottom < 0 || top > h) return;
    for (const dy of [0, 24, 48, 72])
      for (const dx of [0, -width / 2, width / 2]) {
        const x = clamp(anchor + dx, 3, w - width - 3);
        for (const y of [top - height - 4 - dy, bottom + 5 + dy]) {
          if (y < 3 || y + height > h - 3) continue;
          if (
            occupied.some(
              (r) =>
                r.x < x + width + 2 &&
                r.x + r.width > x - 2 &&
                r.y < y + height + 2 &&
                r.y + r.height > y - 2,
            )
          )
            continue;
          occupied.push({ x, y, width, height });
          ctx.fillStyle = "#081c2cee";
          ctx.beginPath();
          ctx.roundRect(x, y, width, height, 4);
          ctx.fill();
          ctx.fillStyle = color;
          ctx.fillText(text, x + 6, y + 14);
          return;
        }
      }
  }

  function followFilm({ file, video, signal, ready, onFailure }) {
    const address = URL.createObjectURL(file);
    let closed = false,
      pending = false;
    function release() {
      if (closed) return;
      closed = true;
      video.pause();
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(address);
    }
    signal.addEventListener("abort", release, { once: true });
    video.addEventListener(
      "error",
      () => {
        if (!closed) {
          release();
          onFailure();
        }
      },
      { signal },
    );
    video.addEventListener(
      "durationchange",
      () => {
        if (!closed && video.duration > 0) ready();
      },
      { signal },
    );
    video.addEventListener(
      "loadedmetadata",
      () => {
        if (!closed) ready();
      },
      { signal },
    );
    video.src = address;
    return {
      sync(time, running, rate) {
        if (closed || !video.readyState || !(video.duration > 0)) return;
        const target = Math.min(time, video.duration);
        const advance = running && target < video.duration;
        if (!advance && (!video.paused || pending)) video.pause();
        if (video.playbackRate !== rate) video.playbackRate = rate;
        const error = Math.abs(target - video.currentTime);
        if (advance ? !video.seeking && error > 0.09 * rate : error > 0.0005) video.currentTime = target;
        if (advance && !pending && video.paused) {
          pending = true;
          video
            .play()
            .catch((err) => {
              if (!closed && err.name !== "AbortError") {
                release();
                onFailure();
              }
            })
            .finally(() => {
              pending = false;
            });
        }
      },
    };
  }
  return { framePair, interpolatedFrame, clamp, fitCanvas, projection, controls, placeLabel, followFilm };
})();
