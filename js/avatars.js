const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  for (const c of children.flat()) {
    if (c) node.appendChild(c);
  }
  return node;
}

function eye(cx, cy, rx, ry, px, py, pr = 2.9, lid = null) {
  const parts = [
    svgEl('ellipse', { cx, cy, rx, ry, fill: '#fffdf7' }),
    svgEl('circle', { cx: cx + px, cy: cy + py, r: pr, fill: '#150c24' })
  ];
  if (lid) {
    // Half-lidded sleepy/skeptical cover over top of eye
    parts.push(
      svgEl('path', {
        d: `M ${cx - rx - 0.6} ${cy - ry - 0.6} H ${cx + rx + 0.6} V ${cy + lid.y} Q ${cx} ${cy + lid.curve} ${cx - rx - 0.6} ${cy + lid.y} Z`,
        fill: lid.color
      })
    );
  }
  return parts;
}

/**
 * 12 original, chunky, paper-cutout / clay-block goofy characters.
 * Each has a 3D extruded shadow edge, hand-cut polygon silhouette, and quirky face.
 */
const CHARACTERS = [
  // 0: Sprout — spiky tuft chartreuse buddy looking sideways with a dramatic frown
  () => {
    const body = 'M 17 16 L 24 8 L 28 14 L 38 9 L 35 16 L 45 14 L 40 22 L 44 45 L 25 53 L 14 44 L 13 24 Z';
    return [
      svgEl('path', { d: body, fill: '#7f8c22', transform: 'translate(4, 3)' }),
      svgEl('path', { d: body, fill: '#dce858' }),
      ...eye(23, 30, 5.2, 6.2, 1.8, 0.3, 2.8),
      ...eye(35, 29, 5.2, 6.2, 1.8, 0.3, 2.8),
      svgEl('path', { d: 'M 22 44 Q 29 36 37 43', fill: 'none', stroke: '#1c1229', 'stroke-width': 2.7, 'stroke-linecap': 'round' })
    ];
  },

  // 1: Moonbeak — chunky golden crescent with big eyes and a tiny beak
  () => {
    const body = 'M 38 11 C 21 10 11 23 13 38 C 15 51 29 56 44 51 L 51 44 C 39 43 34 32 39 20 L 44 13 Z';
    return [
      svgEl('path', { d: body, fill: '#a6680a', transform: 'translate(4, 3)' }),
      svgEl('path', { d: body, fill: '#ffbd33' }),
      ...eye(23, 31, 4.8, 5.4, 1.2, -0.6, 2.6),
      ...eye(33, 29, 4.8, 5.4, 1.2, -0.6, 2.6),
      svgEl('polygon', { points: '25,36 32,36 28,42', fill: '#d97706', stroke: '#1c1229', 'stroke-width': 2, 'stroke-linejoin': 'round' })
    ];
  },

  // 2: Grumpnut — coral red pentagon slab glaring upward with a stubborn frown
  () => {
    const body = 'M 31 11 L 49 20 L 46 47 L 31 54 L 15 47 L 13 21 Z';
    return [
      svgEl('path', { d: body, fill: '#992431', transform: 'translate(4, 3)' }),
      svgEl('path', { d: body, fill: '#f25c6b' }),
      ...eye(24, 27, 5, 5.2, 0.2, -1.6, 2.7),
      ...eye(37, 27, 5, 5.2, -0.2, -1.6, 2.7),
      svgEl('path', { d: 'M 21 38 Q 31 33 41 39', fill: 'none', stroke: '#1c1229', 'stroke-width': 2.8, 'stroke-linecap': 'round' })
    ];
  },

  // 3: Smugloaf — wide mint-green pillow hex with a huge cheeky grin
  () => {
    const body = 'M 26 14 L 46 16 L 56 30 L 45 48 L 21 50 L 9 35 Z';
    return [
      svgEl('path', { d: body, fill: '#197a45', transform: 'translate(4, 3)' }),
      svgEl('path', { d: body, fill: '#45d483' }),
      ...eye(26, 28, 4.8, 5, 1.2, -0.8, 2.6),
      ...eye(38, 26, 4.8, 5, 1.2, -0.8, 2.6),
      svgEl('path', { d: 'M 19 37 Q 34 45 47 32', fill: 'none', stroke: '#15241b', 'stroke-width': 2.8, 'stroke-linecap': 'round' }),
      svgEl('path', { d: 'M 45 30 L 49 34', fill: 'none', stroke: '#15241b', 'stroke-width': 2.3, 'stroke-linecap': 'round' })
    ];
  },

  // 4: Triclops — wide purple slab with THREE unimpressed half-lidded eyes
  () => {
    const body = 'M 10 24 L 31 15 L 53 23 L 51 48 L 11 49 Z';
    return [
      svgEl('path', { d: body, fill: '#5727ab', transform: 'translate(4, 3)' }),
      svgEl('path', { d: body, fill: '#9f66ff' }),
      ...eye(20, 32, 4.2, 4.4, 0, 0.8, 2.2, { y: -0.5, curve: 0.4, color: '#8246e8' }),
      ...eye(31, 31, 4.2, 4.4, 0, 0.8, 2.2, { y: -0.5, curve: 0.4, color: '#8246e8' }),
      ...eye(42, 32, 4.2, 4.4, 0, 0.8, 2.2, { y: -0.5, curve: 0.4, color: '#8246e8' }),
      svgEl('path', { d: 'M 20 42 Q 31 38 42 42', fill: 'none', stroke: '#1c1229', 'stroke-width': 2.5, 'stroke-linecap': 'round' })
    ];
  },

  // 5: Tealears — skeptical twin-ear teal block rolling its eyes
  () => {
    const body = 'M 15 14 L 31 24 L 47 15 L 50 49 L 13 49 Z';
    return [
      svgEl('path', { d: body, fill: '#1f6e68', transform: 'translate(4, 3)' }),
      svgEl('path', { d: body, fill: '#4ec9c0' }),
      ...eye(25, 32, 4.8, 5, 0.4, -1.6, 2.5),
      ...eye(38, 32, 4.8, 5, 0.4, -1.6, 2.5),
      // Under-eye bags for extra skepticism
      svgEl('path', { d: 'M 21 37 Q 25 39 29 37 M 34 37 Q 38 39 42 37', fill: 'none', stroke: '#298780', 'stroke-width': 1.8, 'stroke-linecap': 'round' }),
      svgEl('path', { d: 'M 27 43 Q 33 40 41 42', fill: 'none', stroke: '#1c1229', 'stroke-width': 2.4, 'stroke-linecap': 'round' })
    ];
  },

  // 6: Cycloblock — cheeky tilted indigo square with one big eye and a sly smirk
  () => {
    const body = 'M 13 17 L 48 14 L 51 47 L 16 50 Z';
    return [
      svgEl('path', { d: body, fill: '#3f26a6', transform: 'translate(4, 3)' }),
      svgEl('path', { d: body, fill: '#8263ff' }),
      ...eye(35, 27, 6.2, 6.4, 1.8, -0.4, 3.3),
      svgEl('path', { d: 'M 18 35 Q 29 44 43 38', fill: 'none', stroke: '#1c1229', 'stroke-width': 2.7, 'stroke-linecap': 'round' }),
      svgEl('path', { d: 'M 16 37 L 20 33', fill: 'none', stroke: '#1c1229', 'stroke-width': 2.3, 'stroke-linecap': 'round' })
    ];
  },

  // 7: Fangstone — cool stone-grey coffin/shield with sleepy lids and two tiny fangs
  () => {
    const body = 'M 24 10 L 40 10 L 48 25 L 41 53 L 23 53 L 16 25 Z';
    return [
      svgEl('path', { d: body, fill: '#4e5566', transform: 'translate(4, 3)' }),
      svgEl('path', { d: body, fill: '#9ca5b8' }),
      ...eye(26, 27, 4.8, 5, 0.8, 0.7, 2.4, { y: -0.8, curve: 0.2, color: '#7b8496' }),
      ...eye(38, 27, 4.8, 5, 0.8, 0.7, 2.4, { y: -0.8, curve: 0.2, color: '#7b8496' }),
      svgEl('path', { d: 'M 23 38 Q 32 37 41 38', fill: 'none', stroke: '#1c1229', 'stroke-width': 2.3, 'stroke-linecap': 'round' }),
      svgEl('polygon', { points: '25,38 28,38 26.5,44', fill: '#fffdf7' }),
      svgEl('polygon', { points: '36,38 39,38 37.5,44', fill: '#fffdf7' })
    ];
  },

  // 8: Dripdrop — sleepy cobalt blue teardrop who has had enough
  () => {
    const body = 'M 32 9 L 47 32 L 45 46 L 32 54 L 19 46 L 17 32 Z';
    return [
      svgEl('path', { d: body, fill: '#194594', transform: 'translate(4, 3)' }),
      svgEl('path', { d: body, fill: '#3d85ff' }),
      ...eye(26, 36, 4.7, 4.5, 0.5, 0.8, 2.3, { y: -0.3, curve: 0.6, color: '#2667d9' }),
      ...eye(38, 36, 4.7, 4.5, 0.5, 0.8, 2.3, { y: -0.3, curve: 0.6, color: '#2667d9' }),
      svgEl('path', { d: 'M 23 45 Q 32 42 41 46', fill: 'none', stroke: '#101d3b', 'stroke-width': 2.4, 'stroke-linecap': 'round' })
    ];
  },

  // 9: Gloop — goofy bubblegum pink gumdrop with lopsided eyes and a cheeky tongue
  () => {
    const body = 'M 25 13 L 39 13 L 49 28 L 51 49 L 32 53 L 13 49 L 15 28 Z';
    return [
      svgEl('path', { d: body, fill: '#a12573', transform: 'translate(4, 3)' }),
      svgEl('path', { d: body, fill: '#ff69c7' }),
      ...eye(25, 28, 5.4, 5.8, 1.4, -0.5, 2.9),
      ...eye(38, 29, 4.3, 4.7, -1.1, 0.4, 2.3),
      svgEl('path', { d: 'M 22 39 Q 32 44 42 38', fill: 'none', stroke: '#1c1229', 'stroke-width': 2.6, 'stroke-linecap': 'round' }),
      svgEl('path', { d: 'M 31 41 C 31 48 38 48 38 40 Z', fill: '#ff3d6e', stroke: '#1c1229', 'stroke-width': 1.8 })
    ];
  },

  // 10: Cactibud — relaxed cactus-thumb buddy with chill side-eye and tiny grin
  () => {
    const body = 'M 20 15 L 32 10 L 42 18 L 42 32 L 49 28 L 53 33 L 49 44 L 41 47 L 40 53 L 17 52 L 16 26 Z';
    return [
      svgEl('path', { d: body, fill: '#356b17', transform: 'translate(4, 3)' }),
      svgEl('path', { d: body, fill: '#6fc73e' }),
      ...eye(24, 34, 4.4, 4.4, -1.1, 0.5, 2.2, { y: -0.7, curve: 0.2, color: '#53a624' }),
      ...eye(35, 34, 4.4, 4.4, -1.1, 0.5, 2.2, { y: -0.7, curve: 0.2, color: '#53a624' }),
      svgEl('path', { d: 'M 26 42 Q 30 45 34 42', fill: 'none', stroke: '#15290d', 'stroke-width': 2.4, 'stroke-linecap': 'round' })
    ];
  },

  // 11: Starble — chubby lopsided star with surprised wide googly eyes
  () => {
    const body = 'M 32 8 L 39 23 L 55 25 L 43 36 L 46 52 L 32 44 L 18 52 L 21 36 L 9 25 L 25 23 Z';
    return [
      svgEl('path', { d: body, fill: '#9e7506', transform: 'translate(4, 3)' }),
      svgEl('path', { d: body, fill: '#ffd93d' }),
      ...eye(26, 30, 4.8, 5.2, -1, 0.6, 2.5),
      ...eye(38, 29, 4.8, 5.2, 1.2, -0.5, 2.5),
      svgEl('circle', { cx: 32, cy: 39, r: 3.1, fill: '#1c1229' })
    ];
  }
];

export function createAvatarSvg(avatarIndex, className = 'avatar-svg') {
  const safeIdx = Number.isInteger(avatarIndex) && avatarIndex >= 0 && avatarIndex < CHARACTERS.length
    ? avatarIndex
    : 0;
  return svgEl(
    'svg',
    {
      viewBox: '0 0 64 64',
      class: className,
      'aria-hidden': 'true',
      focusable: 'false'
    },
    ...CHARACTERS[safeIdx]()
  );
}
