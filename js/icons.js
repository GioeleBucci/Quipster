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

/**
 * Tutorial Tab 1 visual: tilted prompt card with continuous blank bar + sealed secret envelope.
 */
export function createTutorialWriteSvg(className = 'help-svg') {
  const promptCard = svgEl(
    'g',
    { transform: 'rotate(-5 95 66)' },
    svgEl('rect', {
      x: 20,
      y: 20,
      width: 148,
      height: 92,
      rx: 14,
      fill: '#120829',
      transform: 'translate(5, 6)'
    }),
    svgEl('rect', {
      x: 20,
      y: 20,
      width: 148,
      height: 92,
      rx: 14,
      fill: '#fff9eb',
      stroke: '#120829',
      'stroke-width': 4
    }),
    // Yellow prompt pill
    svgEl('rect', {
      x: 34,
      y: 32,
      width: 56,
      height: 16,
      rx: 8,
      fill: '#ffe640',
      stroke: '#120829',
      'stroke-width': 2.5
    }),
    svgEl('line', { x1: 44, y1: 40, x2: 80, y2: 40, stroke: '#120829', 'stroke-width': 3.5, 'stroke-linecap': 'round' }),
    // Prompt text lines + chunky blank line
    svgEl('line', { x1: 35, y1: 66, x2: 144, y2: 66, stroke: '#160a33', 'stroke-width': 6, 'stroke-linecap': 'round' }),
    svgEl('line', { x1: 35, y1: 84, x2: 84, y2: 84, stroke: '#160a33', 'stroke-width': 6, 'stroke-linecap': 'round' }),
    svgEl('line', { x1: 94, y1: 86, x2: 146, y2: 86, stroke: '#ff3d9a', 'stroke-width': 5.5, 'stroke-linecap': 'round' })
  );

  const secretEnvelope = svgEl(
    'g',
    { transform: 'translate(132, 34) rotate(7 52 38)' },
    svgEl('rect', {
      x: 10,
      y: 14,
      width: 92,
      height: 62,
      rx: 12,
      fill: '#120829',
      transform: 'translate(4, 5)'
    }),
    svgEl('rect', {
      x: 10,
      y: 14,
      width: 92,
      height: 62,
      rx: 12,
      fill: '#fff5e1',
      stroke: '#120829',
      'stroke-width': 4
    }),
    svgEl('path', {
      d: 'M 14 72 L 48 45 L 64 45 L 98 72 Q 95 75 90 75 L 22 75 Q 16 75 14 72 Z',
      fill: '#f3c9a0'
    }),
    svgEl('path', {
      d: 'M 12 18 Q 14 14 22 14 L 90 14 Q 98 14 100 18 L 60 49 Q 56 52 52 49 Z',
      fill: '#fffdf7',
      stroke: '#120829',
      'stroke-width': 4,
      'stroke-linejoin': 'round'
    }),
    svgEl('circle', { cx: 56, cy: 48, r: 15, fill: '#ff3d9a', stroke: '#120829', 'stroke-width': 3.5 }),
    svgEl('circle', { cx: 56, cy: 48, r: 10, fill: '#ff5eb0', stroke: '#ffe640', 'stroke-width': 2 }),
    svgEl('path', {
      d: 'M 52.8 44.5 C 52.8 41.2 59.5 41.2 59.5 44.6 C 59.5 46.8 56.2 47 56 49.4',
      fill: 'none',
      stroke: '#fff9eb',
      'stroke-width': 3.2,
      'stroke-linecap': 'round'
    }),
    svgEl('circle', { cx: 56, cy: 53.6, r: 1.9, fill: '#fff9eb' })
  );

  return svgEl(
    'svg',
    { viewBox: '0 0 260 132', class: className, 'aria-hidden': 'true', focusable: 'false' },
    promptCard,
    secretEnvelope,
    sparkleStar(242, 26, 9, '#ffe640'),
    sparkleStar(24, 114, 7.5, '#34e5ff'),
    svgEl('circle', { cx: 180, cy: 20, r: 4.5, fill: '#95f94c', stroke: '#120829', 'stroke-width': 2.5 })
  );
}

/**
 * Tutorial Tab 4 visual: royal golden crown floating over a 3-tier winner podium + award badges.
 */
export function createTutorialPodiumSvg(className = 'help-svg') {
  const crown = svgEl(
    'g',
    { transform: 'translate(76, 4) scale(0.56)' },
    svgEl('path', {
      d: 'M 40 76 L 28 30 L 64 48 L 94 14 L 124 48 L 160 30 L 148 76 Z',
      fill: '#120829',
      transform: 'translate(5, 6)'
    }),
    svgEl('path', {
      d: 'M 40 76 L 28 30 L 64 48 L 94 14 L 124 48 L 160 30 L 148 76 Z',
      fill: '#ffd01a',
      stroke: '#120829',
      'stroke-width': 6,
      'stroke-linejoin': 'round'
    }),
    svgEl('path', {
      d: 'M 94 17 L 124 50 L 157 34 L 146 74 L 94 74 Z',
      fill: '#ffad0a'
    }),
    svgEl('rect', {
      x: 38,
      y: 66,
      width: 112,
      height: 18,
      rx: 8,
      fill: '#ff8400',
      stroke: '#120829',
      'stroke-width': 5.5
    }),
    svgEl('circle', { cx: 94, cy: 75, r: 6.5, fill: '#ff3d9a', stroke: '#120829', 'stroke-width': 3 }),
    svgEl('circle', { cx: 63, cy: 75, r: 5.5, fill: '#34e5ff', stroke: '#120829', 'stroke-width': 2.8 }),
    svgEl('circle', { cx: 125, cy: 75, r: 5.5, fill: '#34e5ff', stroke: '#120829', 'stroke-width': 2.8 }),
    svgEl('circle', { cx: 27, cy: 27, r: 8.5, fill: '#ffe640', stroke: '#120829', 'stroke-width': 4.5 }),
    svgEl('circle', { cx: 94, cy: 11, r: 10, fill: '#ffe640', stroke: '#120829', 'stroke-width': 4.5 }),
    svgEl('circle', { cx: 161, cy: 27, r: 8.5, fill: '#ffe640', stroke: '#120829', 'stroke-width': 4.5 })
  );

  const podium = svgEl(
    'g',
    {},
    svgEl('ellipse', { cx: 130, cy: 117, rx: 86, ry: 8, fill: 'rgba(12, 5, 31, 0.55)' }),
    // 2nd place
    svgEl('rect', { x: 56, y: 78, width: 46, height: 37, rx: 8, fill: '#572ca8', stroke: '#120829', 'stroke-width': 4 }),
    svgEl('rect', { x: 61, y: 83, width: 36, height: 6, rx: 3, fill: '#d3e0f7' }),
    // 3rd place
    svgEl('rect', { x: 158, y: 86, width: 46, height: 29, rx: 8, fill: '#45208a', stroke: '#120829', 'stroke-width': 4 }),
    svgEl('rect', { x: 163, y: 91, width: 36, height: 6, rx: 3, fill: '#f3a45b' }),
    // 1st place
    svgEl('rect', { x: 100, y: 62, width: 60, height: 53, rx: 10, fill: '#ffd01a', stroke: '#120829', 'stroke-width': 4 }),
    svgEl('path', { d: 'M 130 64 L 156 64 Q 158 64 158 70 L 158 113 L 130 113 Z', fill: '#ffad0a' }),
    // Star on #1 stand
    svgEl('polygon', {
      points: '130,72 134,82 145,83 136,90 139,101 130,95 121,101 124,90 115,83 126,82',
      fill: '#ff3d9a',
      stroke: '#120829',
      'stroke-width': 3,
      'stroke-linejoin': 'round'
    })
  );

  // Left & right floating mini award medallions
  const leftMedal = svgEl(
    'g',
    { transform: 'translate(22, 34) rotate(-10 20 20)' },
    svgEl('circle', { cx: 22, cy: 23, r: 18, fill: '#120829' }),
    svgEl('circle', { cx: 20, cy: 20, r: 18, fill: '#34e5ff', stroke: '#120829', 'stroke-width': 3.5 }),
    svgEl('polygon', {
      points: '22,8 12,22 20,22 17,32 29,18 21,18',
      fill: '#ffe640',
      stroke: '#120829',
      'stroke-width': 2.3,
      'stroke-linejoin': 'round'
    })
  );

  const rightMedal = svgEl(
    'g',
    { transform: 'translate(198, 34) rotate(10 20 20)' },
    svgEl('circle', { cx: 22, cy: 23, r: 18, fill: '#120829' }),
    svgEl('circle', { cx: 20, cy: 20, r: 18, fill: '#ff3d9a', stroke: '#120829', 'stroke-width': 3.5 }),
    svgEl('polygon', {
      points: '20,9 23,16 31,17 25,22 27,30 20,26 13,30 15,22 9,17 17,16',
      fill: '#ffe640',
      stroke: '#120829',
      'stroke-width': 2.3,
      'stroke-linejoin': 'round'
    })
  );

  return svgEl(
    'svg',
    { viewBox: '0 0 260 132', class: className, 'aria-hidden': 'true', focusable: 'false' },
    svgEl('circle', { cx: 130, cy: 56, r: 52, fill: 'rgba(255, 230, 64, 0.16)' }),
    leftMedal,
    rightMedal,
    podium,
    crown,
    sparkleStar(76, 22, 7.5, '#ffe640'),
    sparkleStar(184, 20, 8, '#95f94c')
  );
}

/**
 * Chunky white cartoon sticker arrow & checkmark SVGs with bold dark-ink outlines
 * for the How to Play modal pill buttons.
 */
function createOutlinedGlyphSvg(viewBox, pathD, className = 'help-nav-svg') {
  return svgEl(
    'svg',
    { viewBox, class: className, 'aria-hidden': 'true', focusable: 'false' },
    // Offset drop shadow
    svgEl('path', {
      d: pathD,
      fill: 'none',
      stroke: '#120829',
      'stroke-width': 10.5,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      transform: 'translate(0, 2)'
    }),
    // Crisp dark ink border
    svgEl('path', {
      d: pathD,
      fill: 'none',
      stroke: '#120829',
      'stroke-width': 10.5,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round'
    }),
    // Bright white chunky core
    svgEl('path', {
      d: pathD,
      fill: 'none',
      stroke: '#ffffff',
      'stroke-width': 5.2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round'
    })
  );
}

export function createArrowLeftIcon(className = 'help-nav-svg') {
  return createOutlinedGlyphSvg('0 0 38 28', 'M 30 13 H 9 M 16 5.5 L 8 13 L 16 20.5', className);
}

export function createArrowRightIcon(className = 'help-nav-svg') {
  return createOutlinedGlyphSvg('0 0 38 28', 'M 8 13 H 29 M 22 5.5 L 30 13 L 22 20.5', className);
}

export function createCheckmarkIcon(className = 'help-nav-svg help-nav-svg--check') {
  return createOutlinedGlyphSvg('0 0 34 28', 'M 6.5 14 L 13.5 21 L 27.5 6.5', className);
}
