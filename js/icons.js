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

function sparkleStar(cx, cy, r, fill) {
  const inner = r * 0.34;
  const d = [
    `M ${cx} ${cy - r}`,
    `L ${cx + inner} ${cy - inner}`,
    `L ${cx + r} ${cy}`,
    `L ${cx + inner} ${cy + inner}`,
    `L ${cx} ${cy + r}`,
    `L ${cx - inner} ${cy + inner}`,
    `L ${cx - r} ${cy}`,
    `L ${cx - inner} ${cy - inner}`,
    'Z'
  ].join(' ');
  return svgEl('path', {
    d,
    fill,
    stroke: '#120829',
    'stroke-width': 2.6,
    'stroke-linejoin': 'round'
  });
}

/**
 * Chunky cartoon sticker SVG for the "Submitted!" waiting screen:
 * a warm-cream secret envelope sealed with a pink & gold "?" wax stamp.
 */
export function createSubmittedIcon(className = 'waiting-card__icon') {
  const envelope = svgEl(
    'g',
    { transform: 'rotate(-5 60 62)' },
    // Offset ink drop shadow
    svgEl('rect', {
      x: 18,
      y: 35,
      width: 84,
      height: 58,
      rx: 12,
      fill: '#120829',
      transform: 'translate(5, 6)'
    }),
    // Main cream envelope body
    svgEl('rect', {
      x: 18,
      y: 35,
      width: 84,
      height: 58,
      rx: 12,
      fill: '#fff5e1',
      stroke: '#120829',
      'stroke-width': 4.5,
      'stroke-linejoin': 'round'
    }),
    // Warm peach lower fold shading
    svgEl('path', {
      d: 'M 22 89 L 52 63 L 68 63 L 98 89 Q 96 91 90 91 L 30 91 Q 24 91 22 89 Z',
      fill: '#f3c9a0'
    }),
    // Inner envelope diagonal creases
    svgEl('path', {
      d: 'M 23 88 L 49 65 M 97 88 L 71 65',
      fill: 'none',
      stroke: '#d6a47a',
      'stroke-width': 3,
      'stroke-linecap': 'round'
    }),
    // Subtle shadow directly beneath top flap
    svgEl('path', {
      d: 'M 22 42 L 60 73 L 98 42',
      fill: 'none',
      stroke: 'rgba(18, 8, 41, 0.14)',
      'stroke-width': 5,
      'stroke-linejoin': 'round'
    }),
    // Top triangular flap
    svgEl('path', {
      d: 'M 20 40 Q 22 35 30 35 L 90 35 Q 98 35 100 40 L 65 68 Q 60 72 55 68 Z',
      fill: '#fffdf7',
      stroke: '#120829',
      'stroke-width': 4.5,
      'stroke-linejoin': 'round'
    }),
    // Specular highlight along top flap edge
    svgEl('path', {
      d: 'M 30 41 L 84 41',
      fill: 'none',
      stroke: '#ffffff',
      'stroke-width': 3,
      'stroke-linecap': 'round',
      opacity: 0.9
    }),
    // Wax seal shadow
    svgEl('circle', {
      cx: 62.5,
      cy: 69.5,
      r: 18.5,
      fill: '#120829'
    }),
    // Chunky scalloped pink wax seal
    svgEl('path', {
      d: [
        'M 60 47.5',
        'C 64 47.5 66 50.2 69.5 51.2',
        'C 73 52.2 76.5 51.5 78.2 54.8',
        'C 80 58 78.2 61 78.8 64.5',
        'C 79.4 68 81.2 71 79 74.2',
        'C 76.8 77.4 73.2 76.6 70 78.5',
        'C 66.8 80.4 64.2 83.2 60 83.2',
        'C 55.8 83.2 53.2 80.4 50 78.5',
        'C 46.8 76.6 43.2 77.4 41 74.2',
        'C 38.8 71 40.6 68 41.2 64.5',
        'C 41.8 61 40 58 41.8 54.8',
        'C 43.5 51.5 47 52.2 50.5 51.2',
        'C 54 50.2 56 47.5 60 47.5 Z'
      ].join(' '),
      fill: '#ff3d9a',
      stroke: '#120829',
      'stroke-width': 4,
      'stroke-linejoin': 'round'
    }),
    // Inner golden wax ring
    svgEl('circle', {
      cx: 60,
      cy: 65.5,
      r: 12.5,
      fill: '#ff5eb0',
      stroke: '#ffe640',
      'stroke-width': 2.5
    }),
    // Bold "?" emblem stamped into wax seal
    svgEl('path', {
      d: 'M 55.8 61.2 C 55.8 57.4 64.4 57.2 64.4 61.4 C 64.4 64.2 60.2 64.4 60 67.4',
      fill: 'none',
      stroke: '#fff9eb',
      'stroke-width': 3.8,
      'stroke-linecap': 'round'
    }),
    svgEl('circle', {
      cx: 60,
      cy: 72.6,
      r: 2.2,
      fill: '#fff9eb'
    })
  );

  return svgEl(
    'svg',
    {
      viewBox: '0 0 120 120',
      class: className,
      'aria-hidden': 'true',
      focusable: 'false'
    },
    envelope,
    sparkleStar(102, 23, 10, '#ffe640'),
    sparkleStar(16, 95, 7.5, '#34e5ff'),
    svgEl('circle', {
      cx: 18,
      cy: 24,
      r: 4.5,
      fill: '#95f94c',
      stroke: '#120829',
      'stroke-width': 2.5
    })
  );
}

/**
 * Chunky cartoon sticker SVG for the "Guesses Locked In!" waiting screen:
 * a cyan-lensed detective magnifying glass over a mystery "?" card with a lime check badge.
 */
export function createLockedGuessesIcon(className = 'waiting-card__icon') {
  const card = svgEl(
    'g',
    { transform: 'rotate(-7 48 56)' },
    // Card ink shadow
    svgEl('rect', {
      x: 20,
      y: 20,
      width: 56,
      height: 74,
      rx: 11,
      fill: '#120829',
      transform: 'translate(5, 6)'
    }),
    // Warm cream mystery card
    svgEl('rect', {
      x: 20,
      y: 20,
      width: 56,
      height: 74,
      rx: 11,
      fill: '#fff5e1',
      stroke: '#120829',
      'stroke-width': 4.5,
      'stroke-linejoin': 'round'
    }),
    // Soft peach card bottom shade
    svgEl('path', {
      d: 'M 22 83 L 74 83 L 74 85 Q 74 92 67 92 L 29 92 Q 22 92 22 85 Z',
      fill: '#f3c9a0'
    }),
    // Card header bar
    svgEl('rect', {
      x: 30,
      y: 29,
      width: 36,
      height: 8,
      rx: 4,
      fill: '#ffd01a',
      stroke: '#120829',
      'stroke-width': 2.4
    }),
    // Subtle card text lines
    svgEl('line', {
      x1: 31,
      y1: 75,
      x2: 65,
      y2: 75,
      stroke: '#c8b6e6',
      'stroke-width': 4.5,
      'stroke-linecap': 'round'
    }),
    svgEl('line', {
      x1: 35,
      y1: 84,
      x2: 59,
      y2: 84,
      stroke: '#d9ccf0',
      'stroke-width': 4.5,
      'stroke-linecap': 'round'
    })
  );

  const magnifier = svgEl(
    'g',
    {},
    // Handle + rim drop shadow
    svgEl('path', {
      d: 'M 73 74 L 96 97',
      fill: 'none',
      stroke: '#120829',
      'stroke-width': 18,
      'stroke-linecap': 'round',
      transform: 'translate(3, 4)'
    }),
    svgEl('circle', {
      cx: 60,
      cy: 61,
      r: 25,
      fill: '#120829'
    }),
    // Handle dark ink outline
    svgEl('path', {
      d: 'M 73 74 L 96 97',
      fill: 'none',
      stroke: '#120829',
      'stroke-width': 18,
      'stroke-linecap': 'round'
    }),
    // Handle vibrant pink fill
    svgEl('path', {
      d: 'M 73 74 L 96 97',
      fill: 'none',
      stroke: '#ff3d9a',
      'stroke-width': 9.5,
      'stroke-linecap': 'round'
    }),
    // Handle collar band
    svgEl('path', {
      d: 'M 74 75 L 80 81',
      fill: 'none',
      stroke: '#ffd01a',
      'stroke-width': 9.5,
      'stroke-linecap': 'butt'
    }),
    // Golden outer magnifying rim
    svgEl('circle', {
      cx: 56,
      cy: 57,
      r: 24.5,
      fill: '#ffd01a',
      stroke: '#120829',
      'stroke-width': 4.5
    }),
    // Bright cyan lens
    svgEl('circle', {
      cx: 56,
      cy: 57,
      r: 17.5,
      fill: '#34e5ff',
      stroke: '#120829',
      'stroke-width': 3.5
    }),
    // Lighter lens inner tint
    svgEl('circle', {
      cx: 54,
      cy: 55,
      r: 13.5,
      fill: '#7ef0ff',
      opacity: 0.45
    }),
    // Magnified mystery "?" seen through the lens
    svgEl('path', {
      d: 'M 50.8 52.2 C 50.8 47.4 61.2 47.2 61.2 52.2 C 61.2 55.6 56.2 56 56 59.6',
      fill: 'none',
      stroke: '#120829',
      'stroke-width': 4.4,
      'stroke-linecap': 'round'
    }),
    svgEl('circle', {
      cx: 56,
      cy: 66,
      r: 2.6,
      fill: '#120829'
    }),
    // Crisp white curved glass glare
    svgEl('path', {
      d: 'M 44 50 A 13 13 0 0 1 54 43',
      fill: 'none',
      stroke: '#ffffff',
      'stroke-width': 3.2,
      'stroke-linecap': 'round',
      opacity: 0.9
    })
  );

  const checkBadge = svgEl(
    'g',
    {},
    // Badge offset shadow
    svgEl('circle', {
      cx: 93,
      cy: 34,
      r: 16.5,
      fill: '#120829'
    }),
    // Lime green badge
    svgEl('circle', {
      cx: 90,
      cy: 30.5,
      r: 16.5,
      fill: '#95f94c',
      stroke: '#120829',
      'stroke-width': 4
    }),
    // Bold checkmark
    svgEl('path', {
      d: 'M 82.5 30.8 L 87.8 36.2 L 98 25.2',
      fill: 'none',
      stroke: '#120829',
      'stroke-width': 4.6,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round'
    })
  );

  return svgEl(
    'svg',
    {
      viewBox: '0 0 120 120',
      class: className,
      'aria-hidden': 'true',
      focusable: 'false'
    },
    card,
    magnifier,
    checkBadge,
    sparkleStar(18, 97, 8.5, '#ffe640'),
    svgEl('circle', {
      cx: 15,
      cy: 23,
      r: 4.2,
      fill: '#34e5ff',
      stroke: '#120829',
      'stroke-width': 2.5
    })
  );
}
