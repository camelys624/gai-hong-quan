// Feed 沉浸流场景：按容器规范只用独立单击
//   - 按下只做即时高亮（落点圈 / 按钮按压态），手指移动超过 TAP_SLOP 或按住超过 TAP_TIME 即作废，不抢宿主上下滑翻页
//   - 抬起且仍在有效落点内才真正出手、再来一局或请求进入详情
//   - 不弹窗、不出 Toast、不展开面板；结果直接作为画布内的状态呈现
//   - 标题、计数、蓄力条、提示与按钮都居中放在安全区内；背景和可延展场地铺满内容视口
import {
  computeLayout,
  syncWorld,
  game,
  resetGame,
  throwAt,
  updateGame,
  primeAudio,
  paintBackground,
  renderPlay,
  renderResult,
  hitRect,
} from '../gai-core.js';

const TAP_SLOP = 22; // 手指移动超过这么多（设计坐标）就不算单击，避免误触上下滑翻页
const TAP_TIME = 750; // 按住超过这么久（毫秒）就不算单击

export function createScene() {
  let app = null;
  let layout = null;
  let bgCache = null;
  let press = null; // { id, x, y, time, moved, hit, px, py }

  function ensureLayout() {
    if (!app) return null;
    if (!app.box) {
      layout = null;
      return null;
    }
    if (!layout) {
      const next = computeLayout(app, 'feed');
      if (next) {
        syncWorld(next);
        layout = next;
      }
    }
    return layout;
  }

  function resolveHit(p, l) {
    if (game.phase === 'result') {
      if (hitRect(p, l.againBtn)) return 'again';
      if (hitRect(p, l.bottomBtn)) return 'entry';
      return null;
    }
    if (game.phase !== 'playing') return null;
    if (hitRect(p, l.bottomBtn)) return 'entry';
    if (app.isPointInteractive(p)) return 'throw';
    return null;
  }

  function pressedKey() {
    if (!press || press.moved) return null;
    return press.hit === 'entry' ? 'bottom' : press.hit;
  }

  function bottomLabel() {
    if (app && app.enteringDetail) return '正在进入…';
    return '进详情 · 看成就';
  }

  return {
    mount(hostApp) {
      app = hostApp;
      bgCache = app.createLayerCache();
      press = null;
      layout = null;
      ensureLayout();
    },

    unmount() {
      press = null;
      bgCache?.dispose();
      bgCache = null;
      layout = null;
      app = null;
    },

    onLayout(sizeChanged) {
      if (sizeChanged) press = null;
      layout = null;
      bgCache?.invalidate();
    },

    cancelPress() {
      press = null;
    },

    update(dt) {
      if (!app) return false;
      const l = ensureLayout();
      if (!l) return false;
      return updateGame(dt, l, app);
    },

    onPointer(type, p, e) {
      if (!app) return;
      const l = ensureLayout();
      if (!l) return;
      if (type === 'pointerdown') {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (press && e.timeStamp - press.time <= TAP_TIME) return;
        const hit = resolveHit(p, l);
        if (!hit) return;
        if (hit === 'entry' && app.enteringDetail) return;
        press = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          time: e.timeStamp,
          moved: false,
          hit: hit,
          px: p.x,
          py: p.y,
        };
        primeAudio();
        app.invalidate();
        return;
      }
      if (!press || e.pointerId !== press.id) return;
      if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_SLOP) {
        press.moved = true;
        app.invalidate();
      }
      let action;
      // 安全区可在按下与抬手之间更新，抬手仍按按下时的命中类型确认
      if (type === 'pointerup' && !press.moved && e.timeStamp - press.time <= TAP_TIME) {
        if (press.hit === 'entry') {
          if (hitRect(p, l.bottomBtn) && !app.enteringDetail) action = 'enter-detail';
        } else if (press.hit === 'again') {
          if (hitRect(p, l.againBtn) && game.phase === 'result') {
            resetGame();
            app.vibrate();
            app.invalidate();
          }
        } else if (press.hit === 'throw') {
          if (game.phase === 'playing' && app.isPointInteractive(p)) {
            if (throwAt(p.x, p.y, l)) {
              app.vibrate();
              app.invalidate();
            }
          }
        }
      }
      if (type === 'pointerup' || type === 'pointercancel') {
        press = null;
        app.invalidate();
      }
      return action;
    },

    render(ctx) {
      if (!app) return;
      const l = ensureLayout();
      if (!l) {
        paintBackground(ctx, app, null, null);
        return;
      }
      paintBackground(ctx, app, l, bgCache);
      const pressed = pressedKey();
      const label = bottomLabel();
      if (game.phase === 'result') {
        renderResult(ctx, app, l, {
          scene: 'feed',
          pressed: pressed,
          bottomLabel: label,
          resultAnim: game.resultAnim,
        });
      } else {
        let pressPoint = null;
        if (press && !press.moved && press.hit === 'throw' && game.phase === 'playing') {
          pressPoint = { x: press.px, y: press.py };
        }
        renderPlay(ctx, app, l, {
          scene: 'feed',
          pressed: pressed,
          bottomLabel: label,
          showCharge: game.phase === 'playing',
          pressPoint: pressPoint,
        });
      }
    },
  };
}
