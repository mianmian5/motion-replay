"use strict";
// All examples are generated locally, in metres and seconds, at 40 samples/s.
// Vehicle A is teal. Vehicle B is amber. Both are 4.65 m long and 1.94 m wide.
const Examples = (() => {
  const length = 4.65,
    width = 1.94,
    fps = 40;
  const car = (id, x, y, yaw, speed_mps, accel_mps2, brake) => ({
    id,
    x,
    y,
    yaw,
    speed_mps,
    accel_mps2,
    brake,
    dimensions_m: [length, width, 1.58],
  });
  function motion(t, x0, v0, onset, decel) {
    const b = Math.max(0, Math.min(t - onset, v0 / decel));
    const x = x0 + v0 * (Math.min(t, onset) + b) - (decel * b * b) / 2;
    const speed = Math.max(0, v0 - decel * b);
    return { x, speed, accel: t >= onset && speed > 1e-8 ? -decel : 0, brake: t >= onset ? decel / 8 : 0 };
  }
  const straight = (id, m) => car(id, m.x, 0, 0, m.speed, m.accel, m.brake);
  const event = (t, label, kind = "event") => ({ t, label, kind });
  function follow(early) {
    // Keep the same initial bumper gap, speed and deceleration in the two runs.
    const rear = (t) => motion(t, 0, 18, early ? 2.1 : 2.8, 6);
    const front = (t) => motion(t, length + 16.8, 18, 1.4, 6);
    const hit = 4.1,
      a = rear(hit),
      b = front(hit);
    // A one-dimensional equal-mass impact with restitution 0.2.
    const mean = (a.speed + b.speed) / 2,
      separation = 0.2 * (a.speed - b.speed);
    return {
      duration: 6.4,
      crossing: false,
      events: early
        ? [event(5.1, "Both stopped · 4.2 m gap", "stop")]
        : [event(hit, "First contact", "contact"), event(5.25, "Both stopped", "stop")],
      sample(t) {
        if (early || t < hit) return [straight("Car A", rear(t)), straight("Car B", front(t))];
        return [
          straight("Car A", motion(t - hit, a.x, mean - separation / 2, 0, 6)),
          straight("Car B", motion(t - hit, b.x, mean + separation / 2, 0, 6)),
        ];
      },
    };
  }
  function junction() {
    // End at first geometric contact. No side-impact response is inferred.
    const end = 4,
      ax = -(length + width) / 2 - motion(end, 0, 14, 3.1, 7).x,
      by = 0.45 - motion(end, 0, 12, 3.55, 6.4).x;
    return {
      duration: end,
      crossing: true,
      events: [event(end, "Side contact", "contact")],
      sample(t) {
        const a = motion(t, ax, 14, 3.1, 7),
          b = motion(t, by, 12, 3.55, 6.4);
        return [straight("Car A", a), car("Car B", 0, b.x, Math.PI / 2, b.speed, b.accel, b.brake)];
      },
    };
  }
  function merge() {
    return {
      duration: 6.5,
      crossing: false,
      events: [
        event(0.8, "Car B starts merging"),
        event(3, "Merge complete"),
        event(3.25, "Minimum gap · 1.25 m", "stop"),
      ],
      sample(t) {
        const end = 3.45;
        const a = motion(Math.min(t, end), 0, 18, 2.25, 5);
        if (t >= end) {
          a.x += a.speed * (t - end);
          a.accel = 0;
          a.brake = 0;
        }
        // Smooth lateral movement, with zero lateral velocity and acceleration at both ends.
        const u = Math.max(0, Math.min(1, (t - 0.8) / 2.2)),
          lane = 3.6;
        const y = lane * (1 - u * u * u * (10 - 15 * u + 6 * u * u));
        const vy = (-lane * 30 * (u * u) * (1 - u) ** 2) / 2.2;
        const ay = (-lane * 60 * u * (1 - u) * (1 - 2 * u)) / 2.2 ** 2;
        const speed = Math.hypot(13, vy);
        return [
          straight("Car A", a),
          car("Car B", length + 15 + 13 * t, y, Math.atan2(vy, 13), speed, (vy * ay) / speed, 0),
        ];
      },
    };
  }
  const list = [
    { title: "Late braking", suffix: "Rear-end collision", build: () => follow(false) },
    { title: "Early braking", suffix: "Safe stop", build: () => follow(true) },
    { title: "Cross traffic", suffix: "Side impact", build: junction },
    { title: "Lane change", suffix: "Close pass", build: merge },
  ];
  function make(index) {
    const { duration, crossing, sample, events } = list[index].build();
    return {
      crossing,
      events,
      frames: Array.from({ length: Math.round(duration * fps) + 1 }, (_, i) => ({
        t: i / fps,
        actors: sample(i / fps),
      })),
    };
  }
  return { list, make, fps };
})();
