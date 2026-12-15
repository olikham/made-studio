/* Motion kit: pure functions of time for HyperFrames scenes. No clock, no state, no randomness, so any
   frame can be drawn on its own. Copy to the project's assets/ and load it in index.html before the
   scenes: <script src="assets/motion-kit.js"></script>. Everything is on window.MK. */
(function (g) {
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v))
  const lerp = (a, b, k) => a + (b - a) * k
  /** 0 to 1 between two times. */
  const seg = (t, a, b) => clamp((t - a) / (b - a))
  const ease = {
    in3: (k) => k ** 3, out3: (k) => 1 - (1 - k) ** 3, inOut3: (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2),
    in5: (k) => k ** 5, out5: (k) => 1 - (1 - k) ** 5, inOut5: (k) => (k < 0.5 ? 16 * k ** 5 : 1 - (-2 * k + 2) ** 5 / 2),
    outExpo: (k) => (k >= 1 ? 1 : 1 - 2 ** (-10 * k)), inExpo: (k) => (k <= 0 ? 0 : 2 ** (10 * k - 10))
  }
  /** A spring from 0 to 1, t seconds after it is let go. damp 1 never overshoots, .75 is premium, .5 playful. freq is in swings a second. */
  function spring(t, damp = 0.75, freq = 2.4) {
    if (t <= 0) return 0
    const w = 2 * Math.PI * freq
    if (damp >= 1) return 1 - Math.exp(-w * t) * (1 + w * t)
    const d = w * Math.sqrt(1 - damp * damp)
    return 1 - Math.exp(-damp * w * t) * (Math.cos(d * t) + ((damp * w) / d) * Math.sin(d * t))
  }
  /**
   * A path through keys whose speed never jumps and only stops where you say so: the camera rig.
   * keys: [{ t, x, y, z, ... }], any numeric names, every key with the same names. Between keys the
   * value flows through without stopping; `hold: true` on a key brings it to rest there.
   * Never overshoots a key. Returns t => ({ x, y, z, ... }).
   */
  function path(keys) {
    const names = Object.keys(keys[0]).filter((n) => n !== 't' && n !== 'hold')
    const slopes = {}
    for (const n of names) {
      const d = keys.slice(1).map((k, i) => (k[n] - keys[i][n]) / (k.t - keys[i].t))
      slopes[n] = keys.map((k, i) => {
        if (k.hold || i === 0 || i === keys.length - 1 || d[i - 1] * d[i] <= 0) return 0
        const a = keys[i].t - keys[i - 1].t, b = keys[i + 1].t - keys[i].t
        return (3 * (a + b)) / ((2 * b + a) / d[i - 1] + (b + 2 * a) / d[i])
      })
    }
    return (t) => {
      const last = keys.length - 1
      let i = keys.findIndex((k) => k.t > t) - 1
      if (i === -2) i = last
      const out = {}
      for (const n of names) {
        if (i < 0) { out[n] = keys[0][n]; continue }
        if (i >= last) { out[n] = keys[last][n]; continue }
        const h = keys[i + 1].t - keys[i].t, u = (t - keys[i].t) / h, u2 = u * u, u3 = u2 * u
        out[n] = (2 * u3 - 3 * u2 + 1) * keys[i][n] + (u3 - 2 * u2 + u) * h * slopes[n][i] +
          (3 * u2 - 2 * u3) * keys[i + 1][n] + (u3 - u2) * h * slopes[n][i + 1]
      }
      return out
    }
  }
  /** CSS for a world wrapper so world point (x, y) sits at the frame's centre. Wrapper: position absolute, left 0, top 0, transform-origin 0 0. */
  const camera = ({ x, y, zoom = 1, rot = 0 }, w = 1080, h = 1920) =>
    `translate(${w / 2}px, ${h / 2}px) rotate(${rot}deg) scale(${zoom}) translate(${-x}px, ${-y}px)`
  /** One item on a tilted ring. Returns x, y from the centre, scale, depth -1 (far) to 1 (near), blur and z-index. */
  function orbit(angle, radius, { tilt = 0.28, lens = 1500, blur = 9 } = {}) {
    const a = (angle * Math.PI) / 180, depth = Math.cos(a), scale = lens / (lens - radius * depth)
    return { x: Math.sin(a) * radius * scale, y: depth * radius * tilt * scale, scale, depth, blur: depth < 0 ? -depth * blur : 0, z: Math.round(100 + depth * 90) }
  }
  /** SVG path of a soft uneven blob, for iris wipes and liquid shapes. wobble 0 is a circle, .25 is jagged. */
  function blob(cx, cy, r, wobble = 0.12, t = 0, points = 14) {
    const p = Array.from({ length: points }, (_, i) => {
      const a = (i / points) * Math.PI * 2
      const k = 1 + wobble * (0.55 * Math.sin(a * 3 + t * 5) + 0.3 * Math.sin(a * 5 - t * 7 + 1.3) + 0.15 * Math.sin(a * 7 + t * 11 + 4))
      return [cx + Math.cos(a) * r * k, cy + Math.sin(a) * r * k]
    })
    const at = (i) => p[(i + points) % points]
    let d = `M${at(0)[0].toFixed(1)} ${at(0)[1].toFixed(1)}`
    for (let i = 0; i < points; i++) {
      const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
      d += `C${(b[0] + (c[0] - a[0]) / 6).toFixed(1)} ${(b[1] + (c[1] - a[1]) / 6).toFixed(1)} ${(c[0] - (e[0] - b[0]) / 6).toFixed(1)} ${(c[1] - (e[1] - b[1]) / 6).toFixed(1)} ${c[0].toFixed(1)} ${c[1].toFixed(1)}`
    }
    return d + 'Z'
  }
  /** Squash and stretch that keeps the area: give speed in px a second along the move. */
  function stretch(speed, strength = 0.00018, most = 0.45) {
    const s = 1 + Math.min(Math.abs(speed) * strength, most)
    return { along: s, across: 1 / s }
  }
  /** Speed of one named value of a path() or any t => number, for stretch and blur. */
  const speed = (f, t, name) => { const v = (u) => (name ? f(u)[name] : f(u)); return (v(t + 0.008) - v(t - 0.008)) / 0.016 }
  /** Drives a scene from one clock: MK.drive(tl, length, render). */
  function drive(tl, length, render) {
    const clock = { t: 0 }
    tl.fromTo(clock, { t: 0 }, { t: length, duration: length, ease: 'none', onUpdate: () => render(clock.t) }, 0)
    render(0)
  }
  g.MK = { clamp, lerp, seg, ease, spring, path, camera, orbit, blob, stretch, speed, drive }
})(typeof window === 'undefined' ? globalThis : window)
