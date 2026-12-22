"use strict";
// Geometry lives in metres, with Z pointing up and the car nose pointing along X.
const Spatial = (() => {
  const { sin, cos, PI } = Math;
  const bodyPaint = -1;
  const rgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((c) => c / 255);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  class Surface {
    data = [];
    face(p, q, r, s, material, light = 1) {
      const shade = material === bodyPaint ? [-light, 0, 0] : rgb(material).map((c) => c * light);
      for (const vertex of [p, q, r, p, r, s]) this.data.push(...vertex, ...shade);
    }
    // Extrude an ordered outline through a second contour.
    belt(a, b, paint) {
      a.forEach((p, i) => {
        const j = (i + 1) % a.length,
          q = a[j];
        const norm = Math.atan2(q[1] - p[1], q[0] - p[0]);
        this.face(p, q, b[j], b[i], Array.isArray(paint) ? paint[i] : paint, 0.83 + 0.12 * cos(norm - 0.6));
      });
    }
    tile(x, y, z, l, w, c) {
      this.face([x, y, z], [x + l, y, z], [x + l, y + w, z], [x, y + w, z], c);
    }
    block(x, y, z, l, w, h, c) {
      const corners = (t) => [
        [x, y, t],
        [x + l, y, t],
        [x + l, y + w, t],
        [x, y + w, t],
      ];
      this.belt(corners(z), corners(z + h), c);
      this.tile(x, y, z + h, l, w, c);
    }
    ring(x, y, z, r, n = 10) {
      return Array.from({ length: n }, (_, i) => [
        x + r * cos((i * 2 * PI) / n),
        y + r * sin((i * 2 * PI) / n),
        z,
      ]);
    }
    disc(x, y, z, rx, ry, c) {
      const edge = this.ring(x, y, z, rx, 20).map(([u, v]) => [u, y + ((v - y) * ry) / rx, z]);
      edge.forEach((p, i) => this.face([x, y, z], p, edge[(i + 1) % edge.length], [x, y, z], c));
    }
  }

  function coach(braking) {
    const m = new Surface(),
      glass = 0x244052,
      rubber = 0x142332;
    m.disc(0.06, 0.035, 0.023, 2.56, 1.12, 0x36414a);
    m.disc(0, 0, 0.026, 2.42, 1.02, 0x242f39);
    const rim = (rear, nose, w, z, d) => [
      [rear, -w + d, z],
      [rear + d, -w, z],
      [nose - d, -w, z],
      [nose, -w + d, z],
      [nose, w - d, z],
      [nose - d, w, z],
      [rear + d, w, z],
      [rear, w - d, z],
    ];
    const lower = rim(-2.23, 2.24, 0.9, 0.18, 0.19),
      sill = rim(-2.325, 2.325, 0.97, 0.37, 0.2),
      shoulder = rim(-2.31, 2.3, 0.966, 0.78, 0.16),
      deck = rim(-2.16, 2.11, 0.92, 0.91, 0.21);
    m.belt(lower, sill, rubber);
    m.belt(sill, shoulder, bodyPaint);
    m.belt(shoulder, deck, bodyPaint);
    m.belt(deck, rim(-1.8, 1.48, 0.88, 1, 0.14), bodyPaint);
    const waist = rim(-1.92, 1.39, 0.89, 0.95, 0.13),
      top = rim(-1.12, 0.59, 0.735, 1.51, 0.11);
    m.belt(waist, top, [bodyPaint, glass, bodyPaint, 0x466579, bodyPaint, glass, bodyPaint, 0x385469]);
    const roof = rim(-1.0, 0.5, 0.68, 1.58, 0.12);
    m.belt(top, roof, bodyPaint);
    m.belt(roof, rim(-0.8, 0.28, 0.51, 1.58, 0.08), bodyPaint);
    m.tile(-0.81, -0.55, 1.58, 1.12, 1.1, bodyPaint);
    m.block(-2.327, -0.73, 0.44, 0.04, 1.46, 0.13, rubber);
    m.block(-2.334, -0.25, 0.45, 0.025, 0.5, 0.115, 0xe0e9ed);
    m.block(2.301, -0.58, 0.435, 0.024, 1.16, 0.2, rubber);
    const tail = braking ? 0xff3524 : 0x8c2030;
    if (braking) m.block(-1.29, -0.26, 1.407, 0.055, 0.52, 0.043, tail);
    for (const sign of [-1, 1]) {
      const side = sign * 0.97;
      m.face(
        [-0.46, sign * 0.9, 0.947],
        [-0.36, sign * 0.9, 0.947],
        [-0.3, sign * 0.744, 1.52],
        [-0.41, sign * 0.744, 1.52],
        rubber,
      );
      m.block(-0.438, side - 0.006, 0.34, 0.012, 0.012, 0.46, 0x384b55);
      for (const x of [-0.78, 0.18]) m.block(x, side - 0.015, 0.782, 0.19, 0.032, 0.03, 0xc6d6da);
      m.block(0.69, sign * 1.005 - 0.087, 0.975, 0.215, 0.174, 0.103, bodyPaint);
      m.block(-2.328, sign * 0.56 - 0.205, 0.667, 0.069, 0.41, 0.132, tail);
      m.block(2.267, sign * 0.57 - 0.2, 0.672, 0.056, 0.4, 0.099, 0xf9ffed);
      for (const axle of [-1.47, 1.44]) {
        const circle = (radius, offset) =>
          Array.from({ length: 24 }, (_, i) => {
            const a = (i * PI) / 12;
            return [axle + radius * cos(a), sign * offset, 0.365 + radius * sin(a)];
          });
        const tread = circle(0.36, 1.004),
          inner = circle(0.245, 1.012),
          hub = circle(0.075, 1.021);
        m.belt(circle(0.36, 0.82), tread, 0x151c23);
        m.belt(tread, inner, 0x202832);
        m.belt(
          inner,
          hub,
          inner.map((_, j) => (j % 3 ? 0x425362 : 0xdce4e5)),
        );
        m.belt(hub, circle(0, 1.022), 0xb7c6cd);
      }
    }
    return m;
  }

  function streets(crossing) {
    const m = new Surface();
    m.tile(-350, -350, -0.08, 700, 700, 0x94b68a);
    // The intersection is centred between the two lanes of each street.
    function paving(vertical, lo, hi) {
      const strip = (x, y, z, l, w, c) =>
        vertical ? m.tile(-y - w, x, z, w, l, c) : m.tile(x, y, z, l, w, c);
      const length = hi - lo;
      strip(lo, -2.2, 0, length, 8, 0x515e69);
      for (const y of [-1.98, 5.53]) strip(lo, y, 0.009, length, 0.094, 0xe8e9df);
      for (let x = lo + 1; x < hi - 2.6; x += 5.6) strip(x, 1.74, 0.009, 2.55, 0.12, 0xf6f2e6);
      for (const y of [-3.84, 5.8]) {
        strip(lo, y, 0.003, length, 1.64, 0xbcc6c8);
        for (let x = lo; x < hi; x += 2) strip(x, y, 0.01, 0.019, 1.64, 0x99a8ab);
        strip(lo, y < 0 ? -2.32 : 5.8, 0.012, length, 0.12, 0xe0ded1);
      }
      if (crossing) {
        const x = lo < -100 ? hi - 2.7 : lo + 0.65;
        for (let j = 0; j < 11; j++) strip(x, -1.76 + 0.67 * j, 0.015, 1.94, 0.33, 0xe7e6de);
      }
    }
    if (crossing) {
      m.tile(-5.8, -2.2, 0, 8, 8, 0x515e69);
      paving(false, -196, -5.8);
      paving(false, 2.2, 224);
      paving(true, -196, -2.2);
      paving(true, 5.8, 224);
    } else paving(false, -196, 224);
    for (let i = -13; i <= 24; i++) {
      const x = i * 9 + 3;
      if (crossing && x < 8 && x > -12) continue;
      const y = 9 + (i % 2) * 0.6;
      const foliage = [0x579670, 0x8fb153, 0x46866c][Math.abs(i) % 3];
      m.disc(x + 0.48, y, 0.003, 1.86, 1.17, 0x719768);
      m.block(x - 0.1, y - 0.1, -0.08, 0.2, 0.2, 2.3, 0x86684c);
      const canopy = m.ring(x, y, 3.05, 1.48, 8);
      m.belt(m.ring(x, y, 1.52, 0.78, 8), canopy, foliage);
      m.belt(canopy, m.ring(x, y, 4.4, 0.68, 8), foliage);
      m.belt(m.ring(x, y, 4.4, 0.68, 8), m.ring(x, y, 4.82, 0, 8), foliage);
      if (i % 2) continue;
      m.block(x - 2, 7.1, 0, 0.086, 0.086, 4.9, 0x4c6372);
      m.block(x - 2.045, 6.05, 4.82, 0.18, 1.1, 0.13, 0x425461);
      m.block(x - 2.04, 6.06, 4.79, 0.17, 0.5, 0.03, 0xfffae2);
      if (crossing && Math.abs(x) < 16) continue;
      const floors = 2 + (Math.abs(i / 2) % 4);
      const front = 14 + (Math.abs(i) % 5);
      m.block(x - 7, front, -0.1, 14, 12, 3 * floors + 0.6, i % 4 ? 0xd6dcd9 : 0xc3d3db);
      m.block(x - 7.1, front - 0.1, 3 * floors + 0.42, 14.2, 12.2, 0.24, 0x889da7);
      for (let k = 0; k < floors; k++)
        for (let b = 0; b < 6; b++) {
          const px = x - 6.28 + 2.13 * b,
            pz = k * 3 + 0.65;
          m.face(
            [px, front - 0.02, pz],
            [px + 1.82, front - 0.02, pz],
            [px + 1.82, front - 0.02, pz + 1.88],
            [px, front - 0.02, pz + 1.88],
            (k + b) % 3 ? 0x7897a7 : 0x658597,
          );
        }
    }
    return m;
  }
  function grid() {
    const m = new Surface();
    m.tile(-300, -300, 0, 600, 600, 0x1b3547);
    for (let i = -150; i <= 150; i += 5) {
      const c = i % 25 ? 0x335469 : 0x4b7184;
      m.tile(i, -160, 0.007, 0.05, 320, c);
      m.tile(-160, i, 0.007, 320, 0.05, c);
    }
    return m;
  }
  function camera(actors, mode, orbit, zoom, aspect) {
    const lead = actors[0];
    let az = lead.yaw + 1.04 + orbit,
      pitch = 0.61;
    const vertical = Math.max(0.405, 0.61 / aspect),
      horizontal = vertical * aspect;
    if (mode === "top") {
      pitch = PI / 2;
      az = PI / 2;
    }
    if (mode === "chase" || mode === "driver") {
      az = lead.yaw;
      pitch = mode === "driver" ? 0.08 : 0.258;
    }
    const across = [sin(az), -cos(az), 0],
      up = [cos(az) * sin(pitch), sin(az) * sin(pitch), cos(pitch)];
    const ahead = [cos(az) * cos(pitch), sin(az) * cos(pitch), -sin(pitch)];
    const options = { across, up, ahead, aperture: [horizontal, vertical] };
    if (mode === "driver" || mode === "chase") {
      const d = mode === "chase" ? -1.68 * lead.l : 0.025 * lead.l;
      options.eye = [
        lead.x + d * cos(az),
        lead.y + d * sin(az),
        mode === "chase" ? lead.h + 1.9 : 0.8 * lead.h,
      ];
      return options;
    }
    const middle = (key) => {
      const values = actors.map((a) => a[key]);
      return (Math.min(...values) + Math.max(...values)) * 0.5;
    };
    const center = [middle("x"), middle("y"), lead.h * 0.4];
    // Fit all eight corners of each vehicle to the perspective frustum.
    let distance = 8.5;
    for (const a of actors)
      for (const x of [-a.l / 2, a.l / 2])
        for (const y of [-a.w / 2, a.w / 2])
          for (const z of [0, a.h]) {
            const v = [
              a.x + x * cos(a.yaw) - y * sin(a.yaw) - center[0],
              a.y + x * sin(a.yaw) + y * cos(a.yaw) - center[1],
              z - center[2],
            ];
            const radius = Math.max(Math.abs(dot(v, across)) / horizontal, Math.abs(dot(v, up)) / vertical);
            distance = Math.max(distance, 1.3 * radius - dot(v, ahead));
          }
    options.eye = center.map((v, i) => v - ahead[i] * distance * zoom);
    return options;
  }
  const vertex = `#version 300 es
layout(location=0) in vec3 point;
layout(location=1) in vec3 color;
uniform vec3 eye, across, up, ahead, offset, size, paint;
uniform vec2 aperture, rotation;
out vec3 tint;
out vec2 ground;
void main(){
  vec3 v=point*size;
  v.xy=mat2(rotation.x,rotation.y,-rotation.y,rotation.x)*v.xy;
  vec3 delta=(offset-eye)+v;
  float depth=dot(ahead,delta);
  vec2 screen=vec2(dot(delta,across),dot(delta,up))/aperture;
  gl_Position=vec4(screen,depth*1.00032-0.14,depth);
  vec3 pigment=color.r<0.0 ? paint*(-color.r) : color;
  tint=mix(pigment,vec3(.80,.88,.91),smoothstep(28.,145.,depth));
  ground=v.z<.015?v.xy:vec2(0.);
}`;
  const fragment = `#version 300 es
precision highp float;
in vec3 tint;
in vec2 ground;
out vec4 outColor;
void main(){
  vec2 cell=floor(ground*23.);
  float grain=fract(52.982*fract(dot(cell,vec2(.06711,.00584))));
  outColor=vec4(tint+(grain-.5)*.024,1.);
}`;

  function createRenderer(canvas) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: true });
    if (!gl) throw new Error("WebGL 2 unavailable");
    const program = gl.createProgram();
    for (const [kind, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ]) {
      const shader = gl.createShader(kind);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0.8, 0.88, 0.91, 1);
    const uniforms = new Map(),
      meshes = new Map();
    function set(values) {
      for (const [key, value] of Object.entries(values)) {
        if (!uniforms.has(key)) uniforms.set(key, gl.getUniformLocation(program, key));
        const addr = uniforms.get(key);
        if (value.length === 3) gl.uniform3fv(addr, value);
        else gl.uniform2fv(addr, value);
      }
    }
    function draw(name, build, transform) {
      if (!meshes.has(name)) {
        const { data } = build(),
          buffer = gl.createBuffer(),
          vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
        for (const index of [0, 1]) {
          gl.enableVertexAttribArray(index);
          gl.vertexAttribPointer(index, 3, gl.FLOAT, false, 24, index * 12);
        }
        meshes.set(name, { buffer, vao, count: data.length / 6 });
      }
      const { vao, count } = meshes.get(name);
      gl.bindVertexArray(vao);
      set(transform);
      gl.drawArrays(gl.TRIANGLES, 0, count);
    }
    function render({ actors }, mode, orbit, zoom, example) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const pose = camera(actors, mode, orbit, zoom, canvas.width / canvas.height);
      set(pose);
      const origin = example ? [0, 0, 0] : [...pose.eye.slice(0, 2).map((n) => Math.round(n / 25) * 25), 0];
      draw(
        example ? (example.crossing ? "junction" : "avenue") : "grid",
        example ? () => streets(example.crossing) : grid,
        { offset: origin, size: [1, 1, 1], rotation: [1, 0], paint: [1, 1, 1] },
      );
      actors.forEach((a, i) => {
        if (mode === "driver" && i === 0) return;
        const lit = a.brake > 0;
        draw(lit ? "braking" : "coasting", () => coach(lit), {
          offset: [a.x, a.y, 0],
          size: [a.l / 4.65, a.w / 1.94, a.h / 1.58],
          rotation: [cos(a.yaw), sin(a.yaw)],
          paint: rgb([0x22d4c6, 0xffb447, 0x95b8ff][Math.min(i, 2)]),
        });
      });
    }
    render.dispose = () => {
      for (const { vao, buffer } of meshes.values()) {
        gl.deleteVertexArray(vao);
        gl.deleteBuffer(buffer);
      }
      meshes.clear();
      gl.deleteProgram(program);
    };
    return render;
  }
  function direct(scene) {
    const end = scene.frames.at(-1).t;
    const focus = scene.events.find((e) => e.contact)?.t ?? end * 0.72;
    return [
      [0, "pair"],
      [focus * 0.32, "chase"],
      [focus * 0.75, "pair"],
      [focus + 0.6, "top"],
    ];
  }
  function viewAt(shots, time) {
    return shots.findLast(([begin]) => begin <= time)?.[1] ?? "pair";
  }
  return { direct, viewAt, createRenderer };
})();
