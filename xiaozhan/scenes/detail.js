// 详情页场景：与 Feed 共用同一份对局状态与画布，从 Feed 进来接着当前局；详情冷启动时从新局开始。
// 按容器规范：
//   - 画布、背景与场地铺满内容视口；标题/计数/蓄力条/提示居中，按钮按各自 Y 区间避让安全区与避让区
//   - 玩法触点只接落点位于 app.box（安全区避开宿主控件的居中矩形）内的按下，其余触摸留给宿主返回 / 个人主页手势 / 右下音乐开关
//   - 不弹窗、不出 Toast、不用二级面板：结算与「成就条件」都是画布内的页面状态，带返回游戏的按钮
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
  renderAchievements,
  hitRect,
} from '../gai-core.js';

const TAP_SLOP = 22;
const TAP_TIME = 900;

export function createScene() {
  let app = null;
  let layout = null;
  let bgCache = null;
  let press = null; // 只用于底部按钮；出手在按下时直接触发
  let view = 'play'; // 'play' | 'ach'

  function ensureLayout() {
    if (!app) return null;
    if (!app.box) {
      layout = null;
      return null;
    }
    if (!layout) {
      const next = computeLayout(app, 'detail');
      if (next) {
        syncWorld(next);
        layout = next;
      }
    }
    return layout;
  }

  function pressedKey() {
    if (!press || press.moved) return null;
    return press.hit;
  }

  function inBox(p, l) {
    return p.x >= l.box.left && p.x <= l.box.right && p.y >= l.box.top && p.y <= l.box.bottom;
  }

  return {
    mount(hostApp) {
      app = hostApp;
      bgCache = app.createLayerCache();
      press = null;
      layout = null;
      view = 'play';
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
      if (view === 'ach') return false; // 成就页是静态内容页，等点按唤醒
      return updateGame(dt, l, app);
    },

    onPointer(type, p, e) {
      if (!app) return;
      const l = ensureLayout();
      if (!l) return;
      if (type === 'pointerdown') {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (view === 'ach') {
          if (hitRect(p, l.bottomBtn)) {
            press = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, moved: false, hit: 'bottom' };
            app.invalidate();
          }
          return;
        }
        if (game.phase === 'result') {
          if (hitRect(p, l.againBtn)) {
            press = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, moved: false, hit: 'again' };
            app.invalidate();
          } else if (hitRect(p, l.bottomBtn)) {
            press = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, moved: false, hit: 'bottom' };
            app.invalidate();
          }
          return;
        }
        if (game.phase !== 'playing') return;
        if (hitRect(p, l.bottomBtn)) {
          press = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, moved: false, hit: 'bottom' };
          app.invalidate();
          return;
        }
        // 场地内按下即出手；场地外（宿主返回 / 个人主页 / 右下音乐开关等）不接管
        if (inBox(p, l) && app.isPointInteractive(p)) {
          primeAudio();
          if (throwAt(p.x, p.y, l)) {
            app.vibrate();
            app.invalidate();
          }
        }
        return;
      }
      if (!press || e.pointerId !== press.id) return;
      if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_SLOP) {
        press.moved = true;
        app.invalidate();
      }
      if (type === 'pointerup') {
        const ok = !press.moved && e.timeStamp - press.time <= TAP_TIME;
        if (ok && press.hit === 'bottom' && hitRect(p, l.bottomBtn)) {
          if (view === 'ach') {
            view = 'play';
          } else if (game.phase === 'result' || game.phase === 'playing') {
            view = 'ach';
          }
          app.vibrate();
          app.invalidate();
        } else if (ok && press.hit === 'again' && hitRect(p, l.againBtn) && game.phase === 'result') {
          resetGame();
          view = 'play';
          app.vibrate();
          app.invalidate();
        }
      }
      if (type === 'pointerup' || type === 'pointercancel') {
        press = null;
        app.invalidate();
      }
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
      if (view === 'ach') {
        renderAchievements(ctx, app, l, {
          pressed: pressed,
          bestThrows: app.store ? app.store.bestThrows : 0,
        });
        return;
      }
      if (game.phase === 'result') {
        renderResult(ctx, app, l, {
          scene: 'detail',
          pressed: pressed,
          bottomLabel: '成就条件',
          resultAnim: game.resultAnim,
        });
        return;
      }
      renderPlay(ctx, app, l, {
        scene: 'detail',
        pressed: pressed,
        bottomLabel: '成就条件',
        showCharge: game.phase === 'playing',
        pressPoint: null,
      });
    },
  };
}
