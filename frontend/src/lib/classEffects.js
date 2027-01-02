// What moves behind the builds and characters of each class. Everything is drawn in the class color, small and
// far apart, so the page in front stays easy to read.

const between = (low, high) => low + Math.random() * (high - low);
/** Fades in over the first part of a life and out over the rest. */
const fade = (age, rise = .15) => (age < rise ? age / rise : (1 - age) / (1 - rise));

function line(context, points, width) {
  context.lineWidth = width;
  context.beginPath();
  points.forEach(([x, y], index) => (index ? context.lineTo(x, y) : context.moveTo(x, y)));
  context.stroke();
}

function dot(context, x, y, size) {
  context.beginPath();
  context.arc(x, y, size, 0, Math.PI * 2);
  context.fill();
}

/** A jagged line between two points: each half is pushed aside, again and again. */
function crack(from, to, times = 6) {
  let points = [from, to];
  for (let push = Math.hypot(to[0] - from[0], to[1] - from[1]) * .16; times > 0; times--, push *= .55) {
    points = points.flatMap(([x, y], index) => {
      if (!index) return [[x, y]];
      const [left, top] = points[index - 1];
      return [[(left + x) / 2 + between(-push, push), (top + y) / 2 + between(-push, push) * .4], [x, y]];
    });
  }
  return points;
}

/** Each effect says how many there are on a 1280 by 800 screen, how one starts, and how it looks at `age` (0 to 1).
 * `soft` draws a round spot without an edge. */
export const EFFECTS = {
  // Embers come off a fire below the screen, and cool as they climb.
  "class-dragonknight": { count: 42,
    start: (w, h) => ({ x: between(0, w), y: h + 10, life: between(4, 9), climb: between(.35, 1) * h, sway: between(8, 34), turn: between(1, 2.4), size: between(.6, 1.7), phase: between(0, 6) }),
    draw(context, { x, y, climb, sway, turn, size, phase, life }, age, { soft }) {
      const [left, top] = [x + Math.sin(phase + age * life * turn) * sway * (.4 + age), y - climb * age];
      const heat = fade(age, .05) * (.75 + .25 * Math.sin(phase + age * life * 11));
      soft(left, top, size * 7, heat * .3);
      context.globalAlpha = heat;
      dot(context, left, top, size * (1 - age * .5));
    } },
  // Leaves turn over as they fall.
  "class-warden": { count: 24,
    start: (w, h) => ({ x: between(-.1, 1) * w, y: between(-.1, .5) * h, life: between(9, 16), fall: between(.45, .8) * h, drift: between(40, 190), size: between(3, 6), turn: between(.5, 1.3), phase: between(0, 6) }),
    draw(context, { x, y, fall, drift, size, turn, phase, life }, age) {
      const angle = phase + age * life * turn;
      context.globalAlpha = fade(age) * .42;
      context.beginPath();
      context.save();
      context.translate(x + drift * age + Math.sin(angle) * 22, y + fall * age);
      context.rotate(Math.sin(angle) * .9 + phase);
      context.scale(1, .25 + .75 * Math.abs(Math.cos(angle * .8)));
      context.moveTo(-size, 0);
      context.quadraticCurveTo(0, -size * .9, size * 1.3, 0);
      context.quadraticCurveTo(0, size * .9, -size, 0);
      context.restore();
      context.fill();
    } },
  // Dust only shows where a slanted shaft of light falls on it.
  "class-templar": { count: 190,
    start: (w, h) => ({ x: between(0, 1.1) * w, y: between(-.05, 1) * h, life: between(9, 18), drift: between(-26, 26), sink: between(6, 34), size: between(.5, 1.5) }),
    draw(context, { x, y, drift, sink, size }, age, { soft, width }) {
      const [left, top] = [x + drift * age, y + sink * age];
      const across = (left + top * .55) / width;
      const light = fade(age, .3) * Math.max(0, 1 - Math.abs(across - .45) / .13, 1 - Math.abs(across - .9) / .09);
      if (!light) return;
      if (size > 1.2) soft(left, top, size * 6, light * .3);
      context.globalAlpha = light * .9;
      dot(context, left, top, size);
    } },
  // Something slips past, and is gone.
  "class-nightblade": { count: 7,
    start: (w, h) => ({ x: between(0, w), y: between(0, h), life: between(1.6, 5), length: between(70, 190) * (Math.random() < .5 ? -1 : 1), slope: between(-.16, .16), size: between(.6, 1.3) }),
    draw(context, { x, y, length, slope, size }, age) {
      // The cut takes the first fifth of its life. Nothing is there for the rest.
      const cut = age / .2;
      if (cut > 1) return;
      const head = 1 - (1 - cut) ** 3, tail = cut ** 2;
      const at = value => [x + length * value, y + length * slope * value];
      context.globalAlpha = (1 - cut) * .6;
      line(context, [at(tail), at(head)], size);
    } },
  // Thin lightning a long way off. It fades slowly, so the screen never flashes.
  "class-sorcerer": { count: 2,
    start(w, h) {
      const [x, y] = [between(.05, .95) * w, between(-.05, .2) * h];
      const points = crack([x, y], [x + between(-140, 140), y + between(.25, .5) * h]);
      const from = points[Math.floor(between(.25, .6) * points.length)];
      return { points, branch: crack(from, [from[0] + between(50, 120) * (Math.random() < .5 ? 1 : -1), from[1] + between(50, 120)], 4), life: between(4, 9) };
    },
    draw(context, { points, branch, life }, age) {
      const seconds = age * life;
      if (seconds > 1.1) return;
      const light = Math.min(1, seconds / .14) * Math.max(0, 1 - seconds / 1.1) ** 1.6;
      for (const [width, strength] of [[7, .05], [3, .1], [1, .6]]) {
        context.globalAlpha = light * strength;
        line(context, points, width);
        if (width < 3) context.globalAlpha *= .5;
        line(context, branch, width * .7);
      }
    } },
  // Thin smoke curls upward and comes apart.
  "class-necromancer": { count: 9,
    start: (w, h) => ({ x: between(0, w), y: between(.3, 1.1) * h, life: between(8, 15), climb: between(90, 260), curl: between(10, 30), turn: between(2, 4) * (Math.random() < .5 ? -1 : 1), phase: between(0, 6) }),
    draw(context, { x, y, climb, curl, turn, phase }, age, { soft }) {
      for (let puff = 0; puff < 26; puff++) {
        const along = puff / 25;
        soft(x + Math.sin(phase + along * turn + age * turn) * curl * (.3 + along * (1 + age)), y - climb * age - along * 190, 5 + along * 17 + age * 12, fade(age, .3) * .09 * Math.sin(along * 3.1));
      }
    } },
  // Loose pages drift up and turn over, as if a book had come apart somewhere below.
  "class-arcanist": { count: 11,
    start: (w, h) => ({ x: between(0, w), y: between(.3, 1.05) * h, life: between(10, 18), climb: between(.35, .7) * h, drift: between(-90, 90), size: between(5, 10), turn: between(.35, .9), phase: between(0, 6) }),
    draw(context, { x, y, climb, drift, size, turn, phase, life }, age) {
      const angle = phase + age * life * turn;
      const [wide, bend] = [size * Math.cos(angle), size * .35 * Math.sin(angle * 1.3)];
      context.save();
      context.translate(x + drift * age + Math.sin(angle * .7) * 18, y - climb * age);
      context.rotate(Math.sin(phase + angle * .5) * .7);
      context.beginPath();
      context.moveTo(-wide, -size * 1.3);
      context.quadraticCurveTo(0, -size * 1.3 - bend, wide, -size * 1.3);
      context.lineTo(wide, size * 1.3);
      context.quadraticCurveTo(0, size * 1.3 - bend, -wide, size * 1.3);
      context.closePath();
      context.restore();
      // The side that faces the light is brighter.
      context.globalAlpha = fade(age, .2) * (.07 + .13 * Math.abs(Math.cos(angle)));
      context.fill();
    } },
};

/** Draws an effect on a canvas until the returned function is called. */
export function playEffect(canvas, name) {
  const effect = EFFECTS[name];
  const context = effect && canvas.getContext?.("2d");
  if (!context) return () => {};
  const color = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
  const spot = Object.assign(document.createElement("canvas"), { width: 64, height: 64 });
  const paint = spot.getContext("2d");
  const shade = paint.createRadialGradient(32, 32, 0, 32, 32, 32);
  [[0, "ff"], [.35, "70"], [.7, "1c"], [1, "00"]].forEach(([stop, strength]) => shade.addColorStop(stop, color + strength));
  paint.fillStyle = shade;
  paint.fillRect(0, 0, 64, 64);
  function soft(x, y, size, strength) {
    context.globalAlpha = Math.max(0, strength);
    context.drawImage(spot, x - size, y - size, size * 2, size * 2);
  }
  let width, height, pieces = [], frame, last = 0, time = 0;
  const begin = early => ({ ...effect.start(width, height), born: time, early });
  function fit() {
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    [width, height] = [window.innerWidth, window.innerHeight];
    [canvas.width, canvas.height] = [width * scale, height * scale];
    context.setTransform(scale, 0, 0, scale, 0, 0);
    Object.assign(context, { strokeStyle: color, fillStyle: color, lineCap: "round", lineJoin: "round" });
    const count = Math.max(Math.min(effect.count, 2), Math.round(effect.count * Math.min(1.6, width * height / 1024000)));
    // The first ones start part of the way through, so they don't all arrive at once.
    pieces = Array.from({ length: count }, () => begin(Math.random()));
  }
  function draw(now) {
    frame = requestAnimationFrame(draw);
    // After a while in another tab, carry on instead of jumping ahead.
    time += Math.min(.05, (now - last) / 1000);
    last = now;
    context.clearRect(0, 0, width, height);
    pieces.forEach((piece, index) => {
      const age = (time - piece.born) / piece.life + piece.early;
      if (age >= 1) pieces[index] = begin(0);
      else effect.draw(context, piece, age, { soft, width });
    });
  }
  fit();
  window.addEventListener("resize", fit);
  frame = requestAnimationFrame(draw);
  return () => { cancelAnimationFrame(frame); window.removeEventListener("resize", fit); };
}
