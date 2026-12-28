// 《盖红圈》小站版共享核心：玩法规则、物理、判定、结算文案与全部 Canvas 绘制。
// Feed 与详情页共用同一份对局状态（Feed 进入详情接着玩，详情冷启动从新局开始）。
// 所有界面元素（标题、计数、蓄力条、结算、成就、按钮）都在画布上绘制并用几何矩形做命中判定；
// 静态渐变只烘焙到离屏贴图里复用，绘制阶段不做裁剪、不使用阴影模糊，也不做运行时音频合成。
import { playSfx, primeSfx } from './gai-audio.js';
import { drawFittedText as layoutDrawFitted } from './safe-layout.js';

export function primeAudio() {
  primeSfx();
}

export const TWO_PI = Math.PI * 2;

const SWEEP_TIME = 0.82; // 蓄力指针走完一整条蓄力条所需秒数
const MAX_ANGLE = Math.PI * 0.30; // 瞄准扇形：左右各约 54°
const FRICTION_K = 1.9; // 滑动减速度（× 画面高度 / 秒²）
const FLIGHT_FRAC = 0.42; // 总行程中腾空段占比，其余为落地后惯性滑行
const TARGET_Y = 0.392; // 红圈圆心在视口中的纵向位置
const TARGET_R_K = 0.152; // 红圈半径相对视口宽度的比例
const GREEN_R_K = 1.0; // 绿圆盘半径 = 红圈半径（1.0 倍）

const COL = {
  bg: '#f7e6cd',
  ink: '#4a2c1c',
  inkSoft: '#5b3a24',
  inkMute: '#a17e5c',
  paper: '#fffaf0',
  cream: '#fff6e8',
  red: '#e7372a',
  redHi: '#f2543c',
  redLo: '#d92f25',
  green: '#4dba3f',
  greenHi: '#74d363',
  greenLo: '#3ba430',
};

export const TIERS = [
  { max: 1, tag: '一盖封神', cond: '用 1 个' },
  { max: 2, tag: '稳准狠', cond: '用 2 个' },
  { max: 3, tag: '老练', cond: '用 3 个' },
  { max: 5, tag: '在线', cond: '用 4–5 个' },
  { max: 9, tag: '耐心', cond: '用 6–9 个' },
  { max: Infinity, tag: '不服输', cond: '用 10 个及以上' },
];

const QUOTES = [
  { max: 1, text: '一个就够了？你开挂了吧！' },
  { max: 2, text: '差一点就封神了！' },
  { max: 3, text: '有点东西啊！' },
  { max: 5, text: '拿捏了，问题不大！' },
  { max: 9, text: '过程曲折，结果完美！' },
  { max: 15, text: '盖是盖住了，就是有点费盘。' },
];

const CHALLENGES = [
  { max: 1, text: '手感正热，再来一局守住？' },
  { max: 2, text: '下一局，试试 1 个以内？' },
  { max: 3, text: '下一局，试试 2 个以内？' },
  { max: 5, text: '下一局，试试 3 个以内？' },
  { max: 9, text: '下一局，试试 5 个以内？' },
  { max: 15, text: '下一局，试试 10 个以内？' },
];

export function getTier(n) {
  for (let i = 0; i < TIERS.length; i++) {
    if (n <= TIERS[i].max) return TIERS[i];
  }
  return TIERS[TIERS.length - 1];
}

export function getFunQuote(n) {
  for (let i = 0; i < QUOTES.length; i++) {
    if (n <= QUOTES[i].max) return QUOTES[i].text;
  }
  return '你是在盖红圈，还是铺草坪？';
}

export function getChallenge(n) {
  for (let i = 0; i < CHALLENGES.length; i++) {
    if (n <= CHALLENGES[i].max) return CHALLENGES[i].text;
  }
  return '下一局，试试 12 个以内？';
}

// 排名百分比曲线：按用球数 n 的 logistic 分布（1 个≈99.83%，3 个≈97.66%，5 个≈74.40%，8 个≈5.05%，保底 0.01%）
export function rankPercent(n) {
  let v = 100 / (1 + Math.exp((n - 5.8) / 0.75));
  v = Math.round(v * 100) / 100;
  if (v < 0.01) v = 0.01;
  if (v > 99.99) v = 99.99;
  return v;
}

export function rankText(n) {
  return rankPercent(n).toFixed(2) + '%';
}

/* ------------------------------------------------------------------ *
 *  对局状态（Feed / 详情共享）
 * ------------------------------------------------------------------ */
export const game = {
  phase: 'playing', // 'playing' | 'win' | 'result'
  discs: [],
  trails: [],
  streaks: [],
  ripples: [],
  particles: [],
  throws: 0,
  charge: 0,
  chargeDir: 1,
  winTimer: 0,
  resultAnim: 0,
  counterPop: 0,
};

export function resetGame() {
  game.phase = 'playing';
  game.discs.length = 0;
  game.trails.length = 0;
  game.streaks.length = 0;
  game.ripples.length = 0;
  game.particles.length = 0;
  game.throws = 0;
  game.charge = 0;
  game.chargeDir = 1;
  game.winTimer = 0;
  game.resultAnim = 0;
  game.counterPop = 0;
}

// 视口尺寸真正变化（世界几何改变）时重开一局；Feed 与详情共享同一视口，切页不会重置
let activeWorldKey = null;
export function syncWorld(layout) {
  if (!layout) return;
  if (activeWorldKey !== null && activeWorldKey !== layout.worldKey) resetGame();
  activeWorldKey = layout.worldKey;
}

function clamp(v, a, b) {
  return v < a ? a : (v > b ? b : v);
}

function hitRect(p, r) {
  return !!r && p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
}

function roundRectPath(c, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rr, y);
  c.arcTo(x + w, y, x + w, y + h, rr);
  c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr);
  c.arcTo(x, y, x + w, y, rr);
  c.closePath();
}

/* ------------------------------------------------------------------ *
 *  布局：世界几何跟随视口，UI 落在安全区/居中避让后的盒子里
 * ------------------------------------------------------------------ */
export function computeLayout(app, scene) {
  const box = app.box;
  if (!box) return null;
  const safe = app.safe || box;
  const view = app.viewport;
  const viewW = Math.max(1, view.right - view.left);
  const viewH = Math.max(1, view.bottom - view.top);
  const u = viewW / 100;
  const rG = viewW * TARGET_R_K * GREEN_R_K;
  const cx = (view.left + view.right) / 2;
  const boxW = box.right - box.left;
  const boxH = box.bottom - box.top;
  const compact = boxW < 430 || boxH < 820;
  const target = { x: cx, y: view.top + viewH * TARGET_Y, r: rG };

  // 顶部标题与已扔计数：非交互 UI，按自身纵向区间居中，宽度受安全区约束
  const titleH = compact ? 58 : 72;
  const titleBand = app.centeredBand(box.top, box.top + titleH + 18);
  const titleSize = Math.max(46, Math.min(84, titleH, titleBand.width * 0.24));
  const title = {
    cx: titleBand.cx,
    size: titleSize,
    y: box.top + titleH * 0.5,
    underlineY: box.top + titleH + 4,
    underlineW: Math.min(titleBand.width * 0.6, titleSize * 1.7),
  };
  const counterH = compact ? 44 : 52;
  const counterTop = title.underlineY + 16;
  const counterCy = counterTop + counterH / 2;
  const counterBand = app.centeredBand(counterTop, counterTop + counterH);
  const counter = { h: counterH, cy: counterCy, cx: counterBand.cx, bandW: counterBand.width };
  const headerBottom = counterTop + counterH;

  // 底部主按钮：Feed 为自绘详情入口，详情页为成就条件/返回游戏
  const isFeed = scene === 'feed';
  const bottomGap = isFeed ? 36 : 28;
  const bottomW = Math.min(isFeed ? 340 : 300, Math.max(160, boxW - 60));
  const bottomBtn = app.placeCenteredHitbox({
    width: bottomW,
    height: 88,
    preferredY: safe.bottom - bottomGap - 44,
    hardMinWidth: 96,
    minHeight: 88,
    bottomGap: bottomGap,
  });

  const hintH = compact ? 32 : 34;
  const hintCy = bottomBtn.y - 12 - hintH / 2;
  const hintBand = app.centeredBand(hintCy - hintH / 2, hintCy + hintH / 2);
  const hint = { cx: hintBand.cx, cy: hintCy, w: Math.min(hintBand.width, boxW), h: hintH };

  const barH = compact ? 48 : 56;
  const barBottom = hintCy - hintH / 2 - 10;
  const barTop = barBottom - barH;
  const barBand = app.centeredBand(barTop, barBottom);
  const barW = Math.min(barBand.width, boxW, 620);
  const bar = { x: barBand.cx - barW / 2, y: barTop, w: barW, h: barH };

  // 结算页「再来一局」主按钮：紧邻底部按钮上方
  const againGap = 12;
  const againH = 96;
  const againW = Math.min(420, Math.max(160, boxW - 40));
  const againBtn = app.placeCenteredHitbox({
    width: againW,
    height: againH,
    preferredY: bottomBtn.y - againGap - againH / 2,
    hardMinWidth: 96,
    minHeight: againH,
    bottomGap: safe.bottom - bottomBtn.y + againGap,
  });

  // 可移动场地：横向用安全区全宽（世界铺满内容区），纵向夹在顶部信息与蓄力条之间
  const safeL = Math.max(view.left, safe.left);
  const safeR = Math.min(view.right, safe.right);
  let minX = safeL + rG + u * 0.8;
  let maxX = safeR - rG - u * 0.8;
  if (maxX - minX < rG * 0.5) {
    minX = cx - rG * 0.35;
    maxX = cx + rG * 0.35;
  }
  const minY = headerBottom + rG * 0.35;
  let maxY = bar.y - rG - u * 1.4;
  if (maxY < minY + rG) {
    maxY = Math.max(minY + rG, headerBottom + rG * 1.5);
  }
  const bounds = { minX, maxX, minY, maxY };
  const launch = { x: cx, y: maxY };
  const Dmin = viewH * 0.10;
  const Dmax = Math.max(launch.y - bounds.minY, Dmin + viewH * 0.15);
  const accel = FRICTION_K * viewH;

  const worldKey = [view.left, view.top, view.right, view.bottom, target.x, target.y, rG]
    .map(function (v) { return Math.round(v * 100); }).join(',');

  return {
    scene: scene,
    box: box,
    safe: safe,
    view: view,
    cx: cx,
    u: u,
    rG: rG,
    target: target,
    bounds: bounds,
    launch: launch,
    Dmin: Dmin,
    Dmax: Dmax,
    accel: accel,
    compact: compact,
    title: title,
    counter: counter,
    headerBottom: headerBottom,
    bottomBtn: bottomBtn,
    hint: hint,
    bar: bar,
    barH: barH,
    hintH: hintH,
    againBtn: againBtn,
    worldKey: worldKey,
  };
}

/* ------------------------------------------------------------------ *
 *  物理与玩法
 * ------------------------------------------------------------------ */
export function throwAt(tx, ty, layout) {
  if (!layout || game.phase !== 'playing') return false;
  const u = layout.u;
  let dx = tx - layout.launch.x;
  let dy = ty - layout.launch.y;
  if (dy > -u * 1.5) {
    // 点到出手线及以下：自动折算成向上的方向
    dy = -Math.max(u * 8, Math.abs(dx) * 0.85);
  }
  let ang = Math.atan2(dx, -dy);
  if (ang > MAX_ANGLE) ang = MAX_ANGLE;
  if (ang < -MAX_ANGLE) ang = -MAX_ANGLE;
  const dir = { x: Math.sin(ang), y: -Math.cos(ang) };

  const power = clamp(game.charge, 0, 1);
  const D = layout.Dmin + power * (layout.Dmax - layout.Dmin);
  const flightDist = D * FLIGHT_FRAC;
  const slideDist = Math.max(1, D - flightDist);
  const flightTime = 0.15 + 0.11 * (D / layout.Dmax);
  const vFly = flightDist / flightTime;
  const vLand = Math.sqrt(2 * layout.accel * slideDist);

  game.discs.push({
    sx: layout.launch.x,
    sy: layout.launch.y,
    x: layout.launch.x,
    y: layout.launch.y,
    dir: dir,
    totalD: D,
    flightDist: flightDist,
    slideDist: slideDist,
    phase: 'fly',
    flown: 0,
    slid: 0,
    vFly: vFly,
    vLand: vLand,
    vRef: Math.max(1, vLand),
    v: 0,
    a: layout.accel,
    trailAcc: 0,
    streakT: 0,
  });
  game.throws++;
  game.counterPop = 1;
  playSfx('throw');
  return true;
}

function finishDisc(d) {
  d.phase = 'rest';
  d.v = 0;
}

function spawnTrailDash(x, y, dir, strength, rG) {
  if (game.trails.length > 95) game.trails.shift();
  game.trails.push({
    x: x,
    y: y,
    ang: Math.atan2(dir.y, dir.x),
    len: rG * 0.42,
    wid: rG * 0.235,
    life: 1,
    ttl: 1.6,
    alpha: 0.62 * (0.5 + 0.5 * strength),
  });
}

function spawnStreaks(d, dt, rG) {
  if (d.v / d.vRef < 0.42) return;
  d.streakT -= dt;
  if (d.streakT > 0) return;
  d.streakT = 0.045 + Math.random() * 0.045;
  if (game.streaks.length > 36) return;
  const ratio = d.v / d.vRef;
  const side = Math.random() < 0.5 ? -1 : 1;
  const px = -d.dir.y * side;
  const py = d.dir.x * side;
  const off = rG * (1.1 + Math.random() * 0.22);
  game.streaks.push({
    x: d.x + px * off - d.dir.x * rG * (0.25 + Math.random() * 0.5),
    y: d.y + py * off - d.dir.y * rG * (0.25 + Math.random() * 0.5),
    ang: Math.atan2(d.dir.y, d.dir.x),
    len: rG * (0.3 + Math.random() * 0.34),
    wid: Math.max(1.2, rG * 0.048),
    life: 1,
    ttl: 0.34,
    alpha: 0.34 * ratio,
  });
}

function spawnRipple(x, y) {
  game.ripples.push({ x: x, y: y, life: 1, ttl: 0.4 });
  if (game.ripples.length > 12) game.ripples.shift();
}

function spawnConfetti(layout) {
  const colors = ['#e7372a', '#4dba3f', '#f2b632', '#fff3df', '#f27a35', '#7ed36b'];
  const H = layout.view.bottom - layout.view.top;
  const t = layout.target;
  const u = layout.u;
  for (let i = 0; i < 46; i++) {
    const a = Math.random() * TWO_PI;
    const sp = H * (0.13 + Math.random() * 0.44);
    game.particles.push({
      x: t.x + (Math.random() - 0.5) * t.r * 0.8,
      y: t.y + (Math.random() - 0.5) * t.r * 0.8,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - H * 0.2,
      g: H * (1.15 + Math.random() * 0.65),
      rot: Math.random() * TWO_PI,
      vr: (Math.random() - 0.5) * 13,
      size: u * (1.1 + Math.random() * 1.8),
      color: colors[(Math.random() * colors.length) | 0],
      shape: Math.random() < 0.35 ? 'circle' : 'rect',
      life: 1,
      ttl: 1.45 + Math.random() * 0.75,
    });
  }
}

function updatePhysics(dt, layout) {
  if (!game.discs.length) return;
  const bounds = layout.bounds;
  const rG = layout.rG;
  for (let i = 0; i < game.discs.length; i++) {
    const d = game.discs[i];
    if (d.phase === 'rest') continue;

    if (d.phase === 'fly') {
      d.flown += d.vFly * dt;
      const dist = Math.min(d.flown, d.flightDist);
      const nx = d.sx + d.dir.x * dist;
      const ny = d.sy + d.dir.y * dist;
      const cx = clamp(nx, bounds.minX, bounds.maxX);
      const cy = clamp(ny, bounds.minY, bounds.maxY);
      const hit = (cx !== nx || cy !== ny);
      d.x = cx;
      d.y = cy;

      // 飞行段虚线轨迹
      d.trailAcc += d.vFly * dt;
      const spacing = rG * 0.46;
      while (d.trailAcc >= spacing) {
        d.trailAcc -= spacing;
        spawnTrailDash(d.x, d.y, d.dir, 0.9, rG);
      }

      if (hit) {
        finishDisc(d);
        spawnRipple(d.x, d.y);
        playSfx('land');
      } else if (d.flown >= d.flightDist) {
        d.x = d.sx + d.dir.x * d.flightDist;
        d.y = d.sy + d.dir.y * d.flightDist;
        d.phase = 'slide';
        d.v = d.vLand;
        d.slid = 0;
        spawnRipple(d.x, d.y);
        spawnTrailDash(d.x, d.y, d.dir, 0.8, rG);
        playSfx('land');
      }
    } else if (d.phase === 'slide') {
      const remaining = d.slideDist - d.slid;
      if (remaining <= 0.3 || d.v <= 2) {
        finishDisc(d);
        continue;
      }
      let step = d.v * dt;
      if (step > remaining) step = remaining;
      const sx = d.x + d.dir.x * step;
      const sy = d.y + d.dir.y * step;
      const bx = clamp(sx, bounds.minX, bounds.maxX);
      const by = clamp(sy, bounds.minY, bounds.maxY);
      const wall = (bx !== sx || by !== sy);
      d.x = bx;
      d.y = by;
      d.slid += step;

      // 用剩余滑行距离反推速度：停点精确、稳定
      const rem = Math.max(0, d.slideDist - d.slid);
      d.v = Math.sqrt(2 * d.a * rem);

      d.trailAcc += step;
      const sp2 = rG * 0.46;
      while (d.trailAcc >= sp2) {
        d.trailAcc -= sp2;
        spawnTrailDash(d.x, d.y, d.dir, clamp(d.v / d.vRef, 0.35, 1), rG);
      }
      spawnStreaks(d, dt, rG);

      if (wall || rem <= 0.5) finishDisc(d);
    }
  }

  if (game.phase === 'playing' && game.discs.length) {
    let allRest = true;
    for (let j = 0; j < game.discs.length; j++) {
      if (game.discs[j].phase !== 'rest') {
        allRest = false;
        break;
      }
    }
    if (allRest && isRedCovered(layout)) triggerWin(layout);
  }
}

// 严格全覆盖判定：红圈外缘 720 点 + 内圈 180 点 + 内部网格，每一点都必须落在某个已停稳绿圆盘内
function isRedCovered(layout) {
  if (!game.discs.length) return false;
  const target = layout.target;
  const r = target.r;
  const tx = target.x;
  const ty = target.y;
  const rr = layout.rG + 0.01;
  const rr2 = rr * rr;
  const discs = game.discs;

  function inside(px, py) {
    for (let i = 0; i < discs.length; i++) {
      const g = discs[i];
      const dx = px - g.x;
      const dy = py - g.y;
      if (dx * dx + dy * dy <= rr2) return true;
    }
    return false;
  }

  const perim = 720;
  for (let k = 0; k < perim; k++) {
    const a = (k / perim) * TWO_PI;
    if (!inside(tx + Math.cos(a) * r, ty + Math.sin(a) * r)) return false;
  }
  for (let k2 = 0; k2 < 180; k2++) {
    const a2 = (k2 / 180) * TWO_PI;
    if (!inside(tx + Math.cos(a2) * r * 0.93, ty + Math.sin(a2) * r * 0.93)) return false;
  }
  const step = r / 34;
  for (let gy = -r + step * 0.5; gy < r; gy += step) {
    for (let gx = -r + step * 0.5; gx < r; gx += step) {
      if (gx * gx + gy * gy > r * r) continue;
      if (!inside(tx + gx, ty + gy)) return false;
    }
  }
  return true;
}

function triggerWin(layout) {
  if (game.phase !== 'playing') return;
  game.phase = 'win';
  spawnConfetti(layout);
  playSfx('win');
  game.winTimer = 0.76;
}

function updateEffects(dt) {
  let i;
  for (i = game.trails.length - 1; i >= 0; i--) {
    game.trails[i].life -= dt / game.trails[i].ttl;
    if (game.trails[i].life <= 0) game.trails.splice(i, 1);
  }
  for (i = game.streaks.length - 1; i >= 0; i--) {
    game.streaks[i].life -= dt / game.streaks[i].ttl;
    if (game.streaks[i].life <= 0) game.streaks.splice(i, 1);
  }
  for (i = game.ripples.length - 1; i >= 0; i--) {
    game.ripples[i].life -= dt / game.ripples[i].ttl;
    if (game.ripples[i].life <= 0) game.ripples.splice(i, 1);
  }
  for (i = game.particles.length - 1; i >= 0; i--) {
    const p = game.particles[i];
    p.vy += p.g * dt;
    p.vx *= (1 - 1.1 * dt);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += p.vr * dt;
    p.life -= dt / p.ttl;
    if (p.life <= 0) game.particles.splice(i, 1);
  }
}

// 返回 true 表示还需要继续出帧；false 时主循环停止 RAF，等待下一次点按或状态变化
export function updateGame(dt, layout, app) {
  if (game.counterPop > 0) game.counterPop = Math.max(0, game.counterPop - dt / 0.3);
  if (game.phase === 'playing') {
    game.charge += game.chargeDir * dt / SWEEP_TIME;
    if (game.charge >= 1) {
      game.charge = 1;
      game.chargeDir = -1;
    } else if (game.charge <= 0) {
      game.charge = 0;
      game.chargeDir = 1;
    }
    if (layout) updatePhysics(dt, layout);
    updateEffects(dt);
    return true;
  }
  if (game.phase === 'win') {
    updateEffects(dt);
    game.winTimer -= dt;
    if (game.winTimer <= 0) {
      game.phase = 'result';
      game.resultAnim = 0;
      game.particles.length = 0;
      if (app && app.store && typeof app.store.recordWin === 'function') app.store.recordWin(game.throws);
    }
    return true;
  }
  // result：卡片入场动画结束后停帧
  if (game.resultAnim < 1) {
    game.resultAnim = Math.min(1, game.resultAnim + dt / 0.24);
    return true;
  }
  return false;
}

/* ------------------------------------------------------------------ *
 *  离屏贴图（渐变只在烘焙时创建一次，逐帧只 drawImage）
 * ------------------------------------------------------------------ */
const sprites = {
  key: '',
  green: null,
  red: null,
  shadow: null,
  barKey: '',
  bar: null,
  glow: null,
};

function bakeDiscSprite(size, kind) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  const cx = size / 2;
  const R = size / 2 - 1;
  const grad = kind === 'red'
    ? g.createRadialGradient(cx - R * 0.35, cx - R * 0.42, R * 0.1, cx, cx, R)
    : g.createRadialGradient(cx - R * 0.32, cx - R * 0.36, R * 0.12, cx, cx, R * 1.02);
  if (kind === 'red') {
    grad.addColorStop(0, COL.redHi);
    grad.addColorStop(0.55, COL.red);
    grad.addColorStop(1, COL.redLo);
  } else {
    grad.addColorStop(0, COL.greenHi);
    grad.addColorStop(0.52, COL.green);
    grad.addColorStop(1, COL.greenLo);
  }
  g.beginPath();
  g.arc(cx, cx, R, 0, TWO_PI);
  g.fillStyle = grad;
  g.fill();
  g.beginPath();
  g.arc(cx, cx, R * 0.978, 0, TWO_PI);
  g.strokeStyle = kind === 'red' ? 'rgba(168, 28, 18, 0.2)' : 'rgba(26, 92, 20, 0.22)';
  g.lineWidth = R * 0.03;
  g.stroke();
  return c;
}

function bakeShadowSprite(size) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  const cx = size / 2;
  const R = size / 2 - 1;
  const grad = g.createRadialGradient(cx, cx, R * 0.18, cx, cx, R);
  grad.addColorStop(0, 'rgba(98, 62, 26, 1)');
  grad.addColorStop(0.62, 'rgba(98, 62, 26, 0.55)');
  grad.addColorStop(1, 'rgba(98, 62, 26, 0)');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(cx, cx, R, 0, TWO_PI);
  g.fill();
  return c;
}

function bakeGlowSprite() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 249, 234, 0.62)');
  grad.addColorStop(0.55, 'rgba(255, 249, 234, 0.14)');
  grad.addColorStop(1, 'rgba(220, 194, 154, 0.16)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

function ensureWorldSprites(app, layout) {
  const canvas = app.canvas;
  const viewW = Math.max(1, layout.view.right - layout.view.left);
  const pxScale = canvas.width / viewW;
  const px = Math.round(layout.rG * 2 * pxScale);
  const key = px + '|' + layout.rG.toFixed(2);
  if (sprites.key === key && sprites.green && sprites.red && sprites.shadow) return;
  const size = Math.max(32, Math.min(1024, px + 8));
  sprites.green = bakeDiscSprite(size, 'green');
  sprites.red = bakeDiscSprite(size, 'red');
  sprites.shadow = bakeShadowSprite(Math.max(24, Math.min(512, Math.round(px * 0.9))));
  sprites.key = key;
}

function ensureBarSprite(app, layout) {
  const viewW = Math.max(1, layout.view.right - layout.view.left);
  const pxScale = app.canvas.width / viewW;
  const w = Math.max(32, Math.min(1600, Math.round(layout.bar.w * pxScale)));
  const h = Math.max(14, Math.min(400, Math.round(layout.bar.h * pxScale)));
  const uPx = layout.u * pxScale;
  const key = w + 'x' + h + '|' + uPx.toFixed(1);
  if (sprites.barKey === key && sprites.bar) return;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, '#4fc046');
  grad.addColorStop(0.18, '#7bcb47');
  grad.addColorStop(0.4, '#cdd53d');
  grad.addColorStop(0.52, '#f0d63b');
  grad.addColorStop(0.7, '#f5a33a');
  grad.addColorStop(0.86, '#f36a2f');
  grad.addColorStop(1, '#e7372a');
  roundRectPath(g, 0, 0, w, h, h / 2);
  g.fillStyle = grad;
  g.fill();
  // 刻度条
  const inset = 2.2 * uPx;
  const spacing = 4.55 * uPx;
  const tickW = Math.max(1.5, 0.45 * uPx);
  g.fillStyle = 'rgba(255, 253, 246, 0.46)';
  for (let x = inset + spacing * 0.75; x < w - inset - tickW; x += spacing) {
    roundRectPath(g, x, h * 0.27, tickW, h * 0.46, tickW / 2);
    g.fill();
  }
  // 顶部高光
  g.strokeStyle = 'rgba(255, 253, 246, 0.34)';
  g.lineWidth = Math.max(1, 0.28 * uPx);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(h * 0.5, h * 0.2);
  g.lineTo(w - h * 0.5, h * 0.2);
  g.stroke();
  // 外圈描边
  const border = Math.max(1.5, 0.45 * uPx);
  roundRectPath(g, border / 2, border / 2, w - border, h - border, (h - border) / 2);
  g.strokeStyle = 'rgba(255, 252, 242, 0.62)';
  g.lineWidth = border;
  g.stroke();
  sprites.bar = c;
  sprites.barKey = key;
}

/* ------------------------------------------------------------------ *
 *  背景（静态层缓存）
 * ------------------------------------------------------------------ */
const DECOS = [
  { t: 'dot', x: 0.128, y: 0.272, s: 0.55, c: 'rgba(231,55,42,0.9)' },
  { t: 'plus', x: 0.175, y: 0.318, s: 1.0, c: 'rgba(236,183,110,0.95)' },
  { t: 'dash', x: 0.146, y: 0.372, a: -0.85, s: 5.0, c: 'rgba(216,69,42,0.85)' },
  { t: 'dot', x: 0.882, y: 0.318, s: 0.32, c: 'rgba(231,55,42,0.8)' },
  { t: 'dash', x: 0.884, y: 0.332, a: 0.65, s: 4.2, c: 'rgba(216,69,42,0.85)' },
  { t: 'dot', x: 0.862, y: 0.325, s: 0.28, c: 'rgba(231,55,42,0.55)' },
  { t: 'dot', x: 0.744, y: 0.632, s: 0.52, c: 'rgba(227,165,100,0.8)' },
  { t: 'plus', x: 0.672, y: 0.7, s: 0.78, c: 'rgba(231,188,140,0.9)' },
  { t: 'dot', x: 0.636, y: 0.728, s: 0.32, c: 'rgba(227,165,100,0.7)' },
  { t: 'dot', x: 0.875, y: 0.6, s: 0.26, c: 'rgba(236,183,110,0.65)' },
  { t: 'dash', x: 0.186, y: 0.575, a: -0.7, s: 3.6, c: 'rgba(231,196,154,0.9)' },
  { t: 'plus', x: 0.3, y: 0.215, s: 0.65, c: 'rgba(236,203,165,0.95)' },
  { t: 'plus', x: 0.71, y: 0.5, s: 0.5, c: 'rgba(236,203,165,0.8)' },
  { t: 'dot', x: 0.245, y: 0.46, s: 0.3, c: 'rgba(231,55,42,0.45)' },
];

function drawDecoItem(c, d, uSize) {
  c.save();
  if (d.t === 'dot') {
    c.beginPath();
    c.arc(d.x, d.y, d.s * uSize * 0.6, 0, TWO_PI);
    c.fillStyle = d.c;
    c.fill();
  } else if (d.t === 'plus') {
    const arm = d.s * uSize * 1.15;
    const lw = Math.max(1.4, uSize * 0.42);
    c.strokeStyle = d.c;
    c.lineWidth = lw;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(d.x - arm, d.y);
    c.lineTo(d.x + arm, d.y);
    c.moveTo(d.x, d.y - arm);
    c.lineTo(d.x, d.y + arm);
    c.stroke();
  } else if (d.t === 'dash') {
    c.translate(d.x, d.y);
    c.rotate(d.a);
    c.strokeStyle = d.c;
    c.lineWidth = Math.max(1.6, uSize * 0.55);
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-d.s * uSize * 0.5, 0);
    c.lineTo(d.s * uSize * 0.5, 0);
    c.stroke();
  }
  c.restore();
}

function paintBackgroundLayer(bctx, app, layout) {
  const bw = bctx.canvas.width;
  const bh = bctx.canvas.height;
  bctx.setTransform(1, 0, 0, 1, 0, 0);
  bctx.globalAlpha = 1;
  bctx.fillStyle = COL.bg;
  bctx.fillRect(0, 0, bw, bh);
  app.applyDesignTransform(bctx);
  const view = layout.view;
  const vw = view.right - view.left;
  const vh = view.bottom - view.top;
  if (!sprites.glow) sprites.glow = bakeGlowSprite();
  const R = Math.max(vw, vh) * 0.64;
  bctx.drawImage(sprites.glow, layout.cx - R, view.top + vh * 0.36 - R, R * 2, R * 2);
  for (let i = 0; i < DECOS.length; i++) {
    const d = DECOS[i];
    drawDecoItem(bctx, {
      t: d.t,
      x: view.left + d.x * vw,
      y: view.top + d.y * vh,
      a: d.a || 0,
      s: d.s,
      c: d.c,
    }, layout.u);
  }
}

export function paintBackground(ctx, app, layout, cache) {
  const cw = app.canvas.width;
  const ch = app.canvas.height;
  if (cache && layout) {
    const logicalW = Math.max(1, window.innerWidth || Math.round(cw / app.dpr));
    const logicalH = Math.max(1, window.innerHeight || Math.round(ch / app.dpr));
    cache.resize(logicalW, logicalH, app.dpr);
    if (cache.dirty) {
      cache.render(ctx, function (bctx) {
        paintBackgroundLayer(bctx, app, layout);
      }, null, null);
    } else {
      cache.restore(ctx, null);
    }
    return;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = COL.bg;
  ctx.fillRect(0, 0, cw, ch);
}

/* ------------------------------------------------------------------ *
 *  世界绘制
 * ------------------------------------------------------------------ */
function drawWorld(ctx, app, layout) {
  const t = layout.target;
  const rG = layout.rG;
  const u = layout.u;
  const discs = game.discs;

  // 红圈
  ctx.globalAlpha = 0.3;
  ctx.drawImage(sprites.shadow, t.x + u * 0.5 - t.r * 1.2, t.y + u * 1.35 - t.r * 1.2, t.r * 2.4, t.r * 2.4);
  ctx.globalAlpha = 1;
  ctx.drawImage(sprites.red, t.x - t.r, t.y - t.r, t.r * 2, t.r * 2);

  // 轨迹虚线
  for (let i = 0; i < game.trails.length; i++) {
    const tr = game.trails[i];
    const a = tr.alpha * Math.min(1, tr.life * 1.25);
    if (a <= 0.01) continue;
    ctx.save();
    ctx.translate(tr.x, tr.y);
    ctx.rotate(tr.ang);
    ctx.lineCap = 'round';
    ctx.lineWidth = tr.wid;
    ctx.strokeStyle = 'rgba(123, 156, 92, ' + a.toFixed(3) + ')';
    ctx.beginPath();
    ctx.moveTo(-tr.len * 0.5, 0);
    ctx.lineTo(tr.len * 0.5, 0);
    ctx.stroke();
    ctx.restore();
  }

  // 滑行速度线
  for (let i = 0; i < game.streaks.length; i++) {
    const s = game.streaks[i];
    const a = s.alpha * s.life;
    if (a <= 0.01) continue;
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.ang);
    ctx.lineCap = 'round';
    ctx.lineWidth = s.wid;
    ctx.strokeStyle = 'rgba(123, 156, 92, ' + a.toFixed(3) + ')';
    ctx.beginPath();
    ctx.moveTo(-s.len * 0.5, 0);
    ctx.lineTo(s.len * 0.5, 0);
    ctx.stroke();
    ctx.restore();
  }

  // 落地波纹
  for (let i = 0; i < game.ripples.length; i++) {
    const r = game.ripples[i];
    const p = 1 - r.life;
    ctx.beginPath();
    ctx.arc(r.x, r.y, rG * (0.72 + p * 0.62), 0, TWO_PI);
    ctx.strokeStyle = 'rgba(150, 104, 58, ' + (r.life * 0.42).toFixed(3) + ')';
    ctx.lineWidth = u * (0.25 + r.life * 0.35);
    ctx.stroke();
  }

  // 绿圆盘（已扔出的全部留在场上）
  for (let i = 0; i < discs.length; i++) {
    const d = discs[i];
    let lift = 0;
    let ratio = 0;
    if (d.phase === 'fly') {
      const p = Math.min(1, d.flown / d.flightDist);
      lift = Math.sin(p * Math.PI);
    } else if (d.phase === 'slide') {
      ratio = clamp(d.v / d.vRef, 0, 1);
    }
    const r = rG * (1 + 0.05 * lift);
    let shX = d.x + u * 0.55;
    let shY = d.y + u * 1.3;
    if (d.phase === 'slide') {
      shX -= d.dir.x * ratio * u * 1.6;
      shY -= d.dir.y * ratio * u * 1.6;
    }
    shY += lift * u * 2.5;
    const shR = rG * (1.14 - 0.04 * lift);
    ctx.globalAlpha = 0.34 - 0.07 * lift;
    ctx.drawImage(sprites.shadow, shX - shR, shY - shR, shR * 2, shR * 2);
    ctx.globalAlpha = 1;
    ctx.drawImage(sprites.green, d.x - r, d.y - r, r * 2, r * 2);
  }

  // 彩带
  for (let i = 0; i < game.particles.length; i++) {
    const p = game.particles[i];
    const a = Math.min(1, p.life * 2.2);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    if (p.shape === 'circle') {
      ctx.beginPath();
      ctx.arc(0, 0, p.size * 0.52, 0, TWO_PI);
      ctx.fill();
    } else {
      const w = p.size * 1.5;
      const h = p.size * 0.82;
      roundRectPath(ctx, -w / 2, -h / 2, w, h, p.size * 0.22);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

/* ------------------------------------------------------------------ *
 *  HUD 绘制
 * ------------------------------------------------------------------ */
function drawTitle(ctx, app, layout) {
  const t = layout.title;
  const chars = [
    { ch: '盖', color: COL.ink, rot: -0.07, dy: -0.012 },
    { ch: '红', color: COL.red, rot: 0.02, dy: 0 },
    { ch: '圈', color: COL.ink, rot: 0.05, dy: 0.008 },
  ];
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = t.size + 'px ' + app.font;
  const gap = t.size * 0.04;
  const widths = [];
  let total = 0;
  for (let i = 0; i < chars.length; i++) {
    const w = ctx.measureText(chars[i].ch).width;
    widths.push(w);
    total += w;
  }
  total += gap * 2;
  let x = t.cx - total / 2;
  for (let i = 0; i < chars.length; i++) {
    ctx.save();
    ctx.translate(x + widths[i] / 2, t.y + chars[i].dy * t.size);
    ctx.rotate(chars[i].rot);
    ctx.fillStyle = chars[i].color;
    ctx.fillText(chars[i].ch, 0, 0);
    ctx.restore();
    x += widths[i] + gap;
  }
  ctx.restore();
  // 标题下方红色笔刷线
  ctx.save();
  ctx.translate(t.cx - t.underlineW / 2, t.underlineY);
  ctx.rotate(-0.022);
  roundRectPath(ctx, 0, 0, t.underlineW, 6.5, 3.2);
  ctx.fillStyle = COL.red;
  ctx.fill();
  ctx.restore();
}

function drawCounter(ctx, app, layout) {
  const c = layout.counter;
  const font = app.font;
  const labelSize = layout.compact ? 28 : 30;
  const numSize = layout.compact ? 34 : 38;
  const numText = String(game.throws);
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = labelSize + 'px ' + font;
  const labelW = ctx.measureText('已扔').width;
  ctx.font = numSize + 'px ' + font;
  const numW = ctx.measureText(numText).width;
  const dotR = numSize * 0.25;
  const padX = 16;
  const gap = 8;
  const innerW = dotR * 2 + gap + labelW + gap + numW;
  const pillW = Math.max(126, innerW + padX * 2);
  const x = c.cx - pillW / 2;
  const y = c.cy - c.h / 2;
  // 柔和的下沿厚度
  roundRectPath(ctx, x, y + 4, pillW, c.h, c.h / 2);
  ctx.fillStyle = 'rgba(130, 85, 40, 0.16)';
  ctx.fill();
  roundRectPath(ctx, x, y, pillW, c.h, c.h / 2);
  ctx.fillStyle = COL.paper;
  ctx.fill();
  ctx.strokeStyle = 'rgba(120, 80, 40, 0.14)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  let ix = c.cx - innerW / 2;
  ctx.drawImage(sprites.green, ix, c.cy - dotR + 0.5, dotR * 2, dotR * 2);
  ix += dotR * 2 + gap;
  ctx.font = labelSize + 'px ' + font;
  ctx.fillStyle = COL.inkSoft;
  ctx.fillText('已扔', ix, c.cy + 1);
  ix += labelW + gap;
  const pop = game.counterPop > 0 ? 1 + 0.16 * Math.sin((1 - game.counterPop) * Math.PI) : 1;
  ctx.save();
  ctx.translate(ix + numW / 2, c.cy + 1);
  ctx.scale(pop, pop);
  ctx.font = numSize + 'px ' + font;
  ctx.fillStyle = COL.red;
  ctx.textAlign = 'center';
  ctx.fillText(numText, 0, 0);
  ctx.restore();
  ctx.restore();
}

function drawCharge(ctx, app, layout) {
  const bar = layout.bar;
  ensureBarSprite(app, layout);
  ctx.drawImage(sprites.bar, bar.x, bar.y, bar.w, bar.h);
  const cy = bar.y + bar.h / 2;
  const inset = Math.min(28, bar.w * 0.05) + 8;
  const px = bar.x + inset + clamp(game.charge, 0, 1) * (bar.w - inset * 2);

  // 指针小影子（扁平椭圆）
  ctx.save();
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = '#5f3a1c';
  ctx.translate(px + 2, bar.y + bar.h + 2);
  ctx.scale(1, 0.34);
  ctx.beginPath();
  ctx.arc(0, 0, 22, 0, TWO_PI);
  ctx.fill();
  ctx.restore();

  // 水滴形指针
  const pinCy = cy - 8;
  ctx.beginPath();
  ctx.moveTo(px, pinCy + 34);
  ctx.bezierCurveTo(px - 9, pinCy + 20, px - 22, pinCy + 8, px - 22, pinCy - 4);
  ctx.arc(px, pinCy - 4, 22, Math.PI, 0, false);
  ctx.bezierCurveTo(px + 22, pinCy + 8, px + 9, pinCy + 20, px, pinCy + 34);
  ctx.closePath();
  ctx.fillStyle = '#fffdf7';
  ctx.fill();
  ctx.strokeStyle = '#5a3a26';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.stroke();
}

function drawHint(ctx, app, layout, text) {
  const h = layout.hint;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = (layout.compact ? 30 : 32) + 'px ' + app.font;
  const tw = ctx.measureText(text).width;
  const sideW = 18;
  const sideH = 3.2;
  for (let s = -1; s <= 1; s += 2) {
    const bx = h.cx + s * Math.min(h.w / 2 - 22, tw / 2 + 24);
    ctx.fillStyle = '#d9603a';
    roundRectPath(ctx, s < 0 ? bx - sideW : bx, h.cy - 7, sideW, sideH, 1.6);
    ctx.fill();
    roundRectPath(ctx, s < 0 ? bx - sideW * 0.86 : bx + sideW * 0.14, h.cy + 2, sideW * 0.86, sideH, 1.6);
    ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = COL.ink;
  drawFittedTextSafe(ctx, text, h.cx, h.cy, Math.max(40, h.w - 88), h.h, {
    fontSize: layout.compact ? 30 : 32,
    minFontSize: 28,
    fontFamily: app.font,
    lineHeight: 1.05,
    maxLines: 1,
  });
}

// 统一的文字绘制入口：复用模板 safe-layout.js 的无变形排字，并保留调用方的填充色与对齐设置
function drawFittedTextSafe(ctx, text, cx, cy, maxWidth, maxHeight, options) {
  const prevFill = ctx.fillStyle;
  const prevAlign = ctx.textAlign;
  const prevBaseline = ctx.textBaseline;
  const result = layoutDrawFitted(ctx, text, cx, cy, maxWidth, maxHeight, options);
  ctx.fillStyle = prevFill;
  ctx.textAlign = prevAlign;
  ctx.textBaseline = prevBaseline;
  return result;
}

/* ------------------------------------------------------------------ *
 *  按钮
 * ------------------------------------------------------------------ */
function drawButton(ctx, app, r, label, pressed, kind, fontSize) {
  const dy = pressed ? 4 : 0;
  const x = r.x;
  const y = r.y + dy;
  const w = r.width;
  const h = r.height;
  const tone = kind === 'primary'
    ? { fill: '#e63a2e', edge: '#b6241e', stroke: null, text: '#fff8ec' }
    : { fill: COL.cream, edge: '#d8bd99', stroke: '#d8bd99', text: '#6b4528' };
  // 下沿厚度
  roundRectPath(ctx, x, y + (pressed ? 1 : 5), w, h, h / 2);
  ctx.fillStyle = tone.edge;
  ctx.fill();
  roundRectPath(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = pressed ? shade(tone.fill, 0.94) : tone.fill;
  ctx.fill();
  if (tone.stroke) {
    roundRectPath(ctx, x + 1.5, y + 1.5, w - 3, h - 3, (h - 3) / 2);
    ctx.strokeStyle = tone.stroke;
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  ctx.fillStyle = tone.text;
  drawFittedTextSafe(ctx, label, x + w / 2, y + h / 2, w - 36, h - 18, {
    fontSize: fontSize,
    minFontSize: 32,
    fontFamily: app.font,
    lineHeight: 1.05,
    maxLines: 1,
  });
}

// 轻量压暗（仅用于按压态纯色，避免引入颜色解析工具）
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * k);
  const g = Math.round(((n >> 8) & 255) * k);
  const b = Math.round((n & 255) * k);
  return 'rgb(' + r + ',' + g + ',' + b + ')';
}

function drawSecondaryButton(ctx, app, r, label, pressed) {
  drawButton(ctx, app, r, label, pressed, 'secondary', 38);
}

function drawPrimaryButton(ctx, app, r, label, pressed) {
  drawButton(ctx, app, r, label, pressed, 'primary', 42);
}

/* ------------------------------------------------------------------ *
 *  屏幕上屏绘制入口：游玩态
 * ------------------------------------------------------------------ */
export function renderPlay(ctx, app, layout, opts) {
  ensureWorldSprites(app, layout);
  ctx.save();
  app.applyDesignTransform(ctx);
  drawWorld(ctx, app, layout);
  drawTitle(ctx, app, layout);
  drawCounter(ctx, app, layout);
  if (opts.showCharge !== false) drawCharge(ctx, app, layout);
  drawHint(ctx, app, layout, opts.hintText || '瞧准时机点屏幕扔出');
  if (opts.pressPoint) {
    const p = opts.pressPoint;
    ctx.save();
    ctx.strokeStyle = 'rgba(74, 44, 28, 0.42)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 20, 0, TWO_PI);
    ctx.stroke();
    ctx.fillStyle = 'rgba(74, 44, 28, 0.42)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4.5, 0, TWO_PI);
    ctx.fill();
    ctx.restore();
  }
  drawSecondaryButton(ctx, app, layout.bottomBtn, opts.bottomLabel, opts.pressed === 'bottom' || opts.pressed === 'entry');
  ctx.restore();
}

/* ------------------------------------------------------------------ *
 *  结算与成就
 * ------------------------------------------------------------------ */
function drawSparkle(ctx, x, y, r, color, rot) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot || 0);
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rad = i % 2 === 0 ? r : r * 0.32;
    const a = i * Math.PI / 4 - Math.PI / 2;
    const px = Math.cos(a) * rad;
    const py = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function drawDiamond(ctx, x, y, r, color, rot) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot || 0);
  roundRectPath(ctx, -r, -r, r * 2, r * 2, r * 0.3);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function drawBarDeco(ctx, x, y, w, h, color, rot) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot || 0);
  roundRectPath(ctx, -w / 2, -h / 2, w, h, h / 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function drawMixedLine(ctx, app, parts, cx, cy, maxWidth) {
  let total = 0;
  let maxSize = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    ctx.font = p.size + 'px ' + app.font;
    p.w = ctx.measureText(p.text).width;
    total += p.w;
    if (p.size > maxSize) maxSize = p.size;
  }
  let k = 1;
  if (total > maxWidth && total > 0) {
    const minSize = 999;
    let smallest = minSize;
    for (let i = 0; i < parts.length; i++) smallest = Math.min(smallest, parts[i].size);
    const floor = Math.min(1, 26 / smallest);
    k = Math.max(floor, maxWidth / total);
  }
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  let x = cx - (total * k) / 2;
  const baseY = cy + maxSize * k * 0.34;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    ctx.font = (p.size * k).toFixed(1) + 'px ' + app.font;
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, x, baseY);
    x += p.w * k;
  }
  ctx.restore();
}

function drawResultTitle(ctx, app, layout, cx, y, innerW, titleH) {
  const compact = layout.compact;
  const r = compact ? 10 : 13;
  drawSparkle(ctx, cx - innerW * 0.34, y + titleH * 0.3, r, '#f5bd35', -0.16);
  drawSparkle(ctx, cx + innerW * 0.35, y + titleH * 0.44, r * 0.8, '#f5bd35', 0.24);
  drawDiamond(ctx, cx - innerW * 0.27, y + titleH * 0.8, compact ? 4 : 5, '#43ad38', 0.55);
  drawDiamond(ctx, cx + innerW * 0.28, y + titleH * 0.14, compact ? 4 : 5, '#5cc24f', 0.62);
  drawBarDeco(ctx, cx - innerW * 0.41, y + titleH * 0.62, compact ? 14 : 17, 5, COL.red, -0.62);
  drawBarDeco(ctx, cx + innerW * 0.41, y + titleH * 0.8, compact ? 12 : 15, 5, COL.red, 0.68);
  ctx.fillStyle = COL.ink;
  drawFittedTextSafe(ctx, '盖住红圈啦！', cx, y + titleH / 2, innerW - 96, titleH - 6, {
    fontSize: compact ? 52 : 64,
    minFontSize: 44,
    fontFamily: app.font,
    lineHeight: 1.05,
    maxLines: 1,
  });
}

function drawInfoPill(ctx, app, text, cx, cy, maxW, h, fill, stroke, color) {
  ctx.save();
  ctx.font = '30px ' + app.font;
  const tw = ctx.measureText(text).width;
  ctx.restore();
  const pillW = Math.min(maxW, Math.max(120, tw + 52));
  roundRectPath(ctx, cx - pillW / 2, cy - h / 2, pillW, h, h / 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = color;
  drawFittedTextSafe(ctx, text, cx, cy, pillW - 28, h - 10, {
    fontSize: 30,
    minFontSize: 26,
    fontFamily: app.font,
    lineHeight: 1.05,
    maxLines: 1,
  });
}

function drawResultSub(ctx, app, n, cx, cy, maxWidth, maxH) {
  drawMixedLine(ctx, app, [
    { text: '本次用了', size: 36, color: COL.ink },
    { text: String(n), size: 68, color: COL.red },
    { text: '个绿圆盘', size: 36, color: COL.ink },
  ], cx, cy, maxWidth);
}

function drawScenePanel(ctx, app, layout, x, y, w, h) {
  const t = layout.target;
  const rG = layout.rG;
  const u = layout.u;
  const corner = Math.min(26, h * 0.14);
  roundRectPath(ctx, x, y, w, h, corner);
  ctx.fillStyle = '#fbf2e4';
  ctx.fill();
  ctx.strokeStyle = 'rgba(190, 150, 105, 0.42)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // 点状底纹：只画在内缩矩形里，不依赖裁剪也能避开圆角
  const inset = corner + 10;
  const sp = Math.max(20, w * 0.052);
  const dotR = Math.max(1.2, w * 0.005);
  ctx.fillStyle = 'rgba(193, 154, 108, 0.3)';
  for (let yy = y + inset + sp * 0.5; yy < y + h - inset; yy += sp) {
    for (let xx = x + inset + sp * 0.5; xx < x + w - inset; xx += sp) {
      ctx.beginPath();
      ctx.arc(xx, yy, dotR, 0, TWO_PI);
      ctx.fill();
    }
  }

  // 本局画面：红圈 + 绿圆盘 + 虚线标记（内容整体收在圆角内，无需 clip）
  const discs = game.discs;
  let minX = t.x - t.r;
  let maxX = t.x + t.r;
  let minY = t.y - t.r;
  let maxY = t.y + t.r;
  for (let i = 0; i < discs.length; i++) {
    const d = discs[i];
    minX = Math.min(minX, d.x - rG);
    maxX = Math.max(maxX, d.x + rG);
    minY = Math.min(minY, d.y - rG);
    maxY = Math.max(maxY, d.y + rG);
  }
  const bw = Math.max(1, maxX - minX);
  const bh = Math.max(1, maxY - minY);
  const safePad = corner + 16;
  let scale = Math.min((w - safePad * 2) / bw, (h - safePad * 2) / bh);
  const maxR = Math.min(w, h) * 0.3;
  scale = Math.min(scale, maxR / rG);
  if (!(scale > 0.0001)) scale = 0.0001;
  const ccx = (minX + maxX) / 2;
  const ccy = (minY + maxY) / 2;

  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.scale(scale, scale);
  ctx.translate(-ccx, -ccy);

  ctx.globalAlpha = 0.3;
  ctx.drawImage(sprites.shadow, t.x + u * 0.5 - t.r * 1.2, t.y + u * 1.35 - t.r * 1.2, t.r * 2.4, t.r * 2.4);
  ctx.globalAlpha = 1;
  ctx.drawImage(sprites.red, t.x - t.r, t.y - t.r, t.r * 2, t.r * 2);
  for (let i = 0; i < discs.length; i++) {
    const d = discs[i];
    ctx.globalAlpha = 0.32;
    ctx.drawImage(sprites.shadow, d.x + u * 0.55 - rG * 1.14, d.y + u * 1.3 - rG * 1.14, rG * 2.28, rG * 2.28);
    ctx.globalAlpha = 1;
    ctx.drawImage(sprites.green, d.x - rG, d.y - rG, rG * 2, rG * 2);
  }

  // 手绘虚线红圈（分段圆弧，不用 setLineDash）
  const rw = Math.max(4.5, w * 0.016);
  ctx.strokeStyle = 'rgba(231, 55, 42, 0.74)';
  ctx.lineWidth = rw / scale;
  const segs = 18;
  const dashFrac = 0.58;
  for (let k = 0; k < segs; k++) {
    const a0 = (k / segs) * TWO_PI;
    const a1 = a0 + (TWO_PI / segs) * dashFrac;
    ctx.beginPath();
    ctx.arc(t.x, t.y, t.r, a0, a1);
    ctx.stroke();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

export function renderResult(ctx, app, layout, opts) {
  ensureWorldSprites(app, layout);
  const s = game;
  const n = s.throws;
  const pct = rankPercent(n);
  const showRank = pct >= 1;
  const compact = layout.compact;
  const isDetail = opts.scene === 'detail';
  const cx = layout.cx;
  const box = layout.box;
  const innerW = Math.min(box.right - box.left, 580);
  const contentTop = box.top + 2;
  const contentBottom = layout.againBtn.y - 12;
  const anim = opts.resultAnim == null ? 1 : opts.resultAnim;
  const ease = 1 - (1 - anim) * (1 - anim);

  ctx.save();
  app.applyDesignTransform(ctx);

  ctx.save();
  ctx.translate(0, (1 - ease) * 16);

  let y = contentTop;
  const titleH = compact ? 58 : 72;
  drawResultTitle(ctx, app, layout, cx, y, innerW, titleH);
  y += titleH + 4;

  if (isDetail) {
    const tier = getTier(n);
    const pillH = compact ? 42 : 48;
    drawInfoPill(ctx, app, '「' + tier.tag + '」 ' + tier.cond + '盖住', cx, y + pillH / 2, innerW - 24, pillH,
      '#ffe3d1', 'rgba(216, 69, 42, 0.3)', '#d8452a');
    y += pillH + 8;
  }

  const subH = compact ? 52 : 64;
  drawResultSub(ctx, app, n, cx, y + subH / 2, innerW - 12, subH);
  y += subH + 8;

  const quoteH = compact ? 66 : 82;
  const hintH = compact ? 50 : 60;
  const rankH = showRank ? 30 : 0;
  const bestH = isDetail ? 30 : 0;
  const gap = compact ? 6 : 8;
  let fixedBelow = gap + quoteH + gap + hintH;
  if (showRank) fixedBelow += gap + rankH;
  if (bestH) fixedBelow += gap + bestH;

  const panelMaxW = Math.min(innerW - 16, 500);
  let panelH = panelMaxW * 5 / 6;
  const availH = contentBottom - y - fixedBelow;
  if (panelH > availH) panelH = availH;
  if (panelH < 88) panelH = Math.max(56, availH);
  const panelW = Math.min(panelMaxW, Math.max(120, panelH * 6 / 5), innerW - 8);
  if (panelH >= 40) {
    drawScenePanel(ctx, app, layout, cx - panelW / 2, y, panelW, panelH);
  }
  y += panelH + gap;

  ctx.fillStyle = '#472a1c';
  drawFittedTextSafe(ctx, getFunQuote(n), cx, y + quoteH / 2, innerW - 24, quoteH, {
    fontSize: compact ? 30 : 34,
    minFontSize: 28,
    fontFamily: app.font,
    lineHeight: 1.22,
    maxLines: 2,
  });
  y += quoteH + gap;

  const lowRank = pct < 1;
  ctx.fillStyle = lowRank ? '#8f5a30' : '#a17e5c';
  drawFittedTextSafe(ctx, getChallenge(n), cx, y + hintH / 2, innerW - 24, hintH, {
    fontSize: compact ? 28 : 29,
    minFontSize: 26,
    fontFamily: app.font,
    lineHeight: 1.25,
    maxLines: 2,
  });
  y += hintH;

  if (showRank) {
    y += gap;
    drawMixedLine(ctx, app, [
      { text: '超越了 ', size: 29, color: '#a88664' },
      { text: pct.toFixed(2) + '%', size: 33, color: '#c5663a' },
      { text: ' 的玩家', size: 29, color: '#a88664' },
    ], cx, y + rankH / 2, innerW - 24);
    y += rankH;
  }

  if (isDetail) {
    y += gap;
    const best = app.store && app.store.bestThrows ? app.store.bestThrows : 0;
    if (best > 0) {
      const isNew = best === n;
      drawMixedLine(ctx, app, [
        { text: '最佳纪录：用 ', size: 29, color: '#a88664' },
        { text: String(best), size: 33, color: '#c5663a' },
        { text: ' 个盖住' + (isNew ? '（本局）' : ''), size: 29, color: '#a88664' },
      ], cx, y + bestH / 2, innerW - 24);
    } else {
      ctx.fillStyle = '#a88664';
      drawFittedTextSafe(ctx, '最佳纪录：等你来创造', cx, y + bestH / 2, innerW - 24, bestH, {
        fontSize: 29,
        minFontSize: 26,
        fontFamily: app.font,
        lineHeight: 1.05,
        maxLines: 1,
      });
    }
  }
  ctx.restore();

  drawPrimaryButton(ctx, app, layout.againBtn, '再来一局', opts.pressed === 'again');
  drawSecondaryButton(ctx, app, layout.bottomBtn, opts.bottomLabel, opts.pressed === 'bottom' || opts.pressed === 'entry');
  ctx.restore();
}

export function renderAchievements(ctx, app, layout, opts) {
  const box = layout.box;
  const cx = layout.cx;
  const innerW = Math.min(box.right - box.left, 580);
  const best = opts.bestThrows || 0;
  ctx.save();
  app.applyDesignTransform(ctx);

  let y = box.top + 2;
  const titleH = 64;
  ctx.fillStyle = COL.ink;
  drawFittedTextSafe(ctx, '成就条件', cx, y + titleH / 2, innerW - 40, titleH - 6, {
    fontSize: 56,
    minFontSize: 44,
    fontFamily: app.font,
    lineHeight: 1.05,
    maxLines: 1,
  });
  y += titleH;
  ctx.fillStyle = '#9a7657';
  drawFittedTextSafe(ctx, '用越少的绿圆盘盖住红圈，成就越高', cx, y + 16, innerW - 20, 34, {
    fontSize: 28,
    minFontSize: 26,
    fontFamily: app.font,
    lineHeight: 1.1,
    maxLines: 1,
  });
  y += 38;

  const areaBottom = layout.bottomBtn.y - 14;
  const n = TIERS.length;
  const gap = 9;
  let rowH = (areaBottom - y - gap * (n - 1)) / n;
  rowH = Math.max(58, Math.min(84, rowH));
  const totalH = rowH * n + gap * (n - 1);
  if (totalH < areaBottom - y) y += Math.min(28, (areaBottom - y - totalH) / 2);

  for (let i = 0; i < n; i++) {
    const t = TIERS[i];
    const achieved = best > 0 && best <= t.max;
    const rx = cx - innerW / 2;
    const ry = y + i * (rowH + gap);
    roundRectPath(ctx, rx, ry, innerW, rowH, 22);
    ctx.fillStyle = achieved ? '#fff1df' : '#fff6e8';
    ctx.fill();
    ctx.strokeStyle = achieved ? 'rgba(216, 69, 42, 0.5)' : 'rgba(200, 160, 115, 0.3)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const pillW = Math.min(136, Math.max(112, innerW * 0.23));
    const pillH = Math.min(46, rowH - 20);
    const px = rx + 16;
    const py = ry + (rowH - pillH) / 2;
    roundRectPath(ctx, px, py, pillW, pillH, pillH / 2);
    ctx.fillStyle = achieved ? '#e6472e' : '#ffe5d3';
    ctx.fill();
    ctx.fillStyle = achieved ? '#fff8ec' : '#d8452a';
    drawFittedTextSafe(ctx, t.tag, px + pillW / 2, py + pillH / 2, pillW - 16, pillH - 8, {
      fontSize: 30,
      minFontSize: 26,
      fontFamily: app.font,
      lineHeight: 1.05,
      maxLines: 1,
    });

    const tx = px + pillW + 12;
    const tw = rx + innerW - 14 - tx;
    ctx.fillStyle = achieved ? '#5a3418' : '#6b4a30';
    drawFittedTextSafe(ctx, t.cond + '绿圆盘盖住红圈', tx + tw / 2, ry + rowH / 2, tw, rowH - 14, {
      fontSize: 28,
      minFontSize: 26,
      fontFamily: app.font,
      lineHeight: 1.16,
      maxLines: 1,
    });
  }

  drawSecondaryButton(ctx, app, layout.bottomBtn, '返回游戏', opts.pressed === 'bottom');
  ctx.restore();
}

export { COL, hitRect, clamp };
