// 预制音效播放：扔出、落地、盖住庆祝三段音效均由构建前的离线脚本按原合成参数渲染为
// 44.1 kHz 单声道 MP3 并随包提供；运行时只播放包内文件，不做任何实时合成或滤波处理。
const SFX_FILES = {
  throw: 'assets/audio/throw.mp3',
  land: 'assets/audio/land.mp3',
  win: 'assets/audio/win.mp3',
};

const POOL_SIZE = { throw: 3, land: 3, win: 1 };
const pools = Object.create(null);
const all = [];

function ensurePool(name) {
  if (pools[name]) return pools[name];
  const path = SFX_FILES[name];
  if (!path) return null;
  const list = [];
  const size = POOL_SIZE[name] || 1;
  for (let i = 0; i < size; i++) {
    const audio = new Audio(path);
    audio.preload = 'auto';
    audio.volume = 0.85;
    list.push(audio);
    all.push(audio);
  }
  const pool = { list, next: 0 };
  pools[name] = pool;
  return pool;
}

// 在首次点按（用户手势）里预热各音效实例，后续落地/庆祝音效可直接播放
export function primeSfx() {
  ensurePool('throw');
  ensurePool('land');
  ensurePool('win');
}

export function playSfx(name) {
  const pool = ensurePool(name);
  if (!pool || !pool.list.length) return;
  const audio = pool.list[pool.next];
  pool.next = (pool.next + 1) % pool.list.length;
  try {
    audio.currentTime = 0;
    const pending = audio.play();
    if (pending && typeof pending.catch === 'function') pending.catch(function () {});
  } catch (error) {
    // 音效失败不影响玩法
  }
}

// 互动内容隐藏或切走时暂停所有音效，避免后台继续出声
export function pauseSfx() {
  for (let i = 0; i < all.length; i++) {
    try {
      all[i].pause();
    } catch (error) {
      // 忽略暂停失败
    }
  }
}
