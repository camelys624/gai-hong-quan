# -*- coding: utf-8 -*-
"""离线渲染《盖红圈》三段音效（原 WebAudio 合成参数 -> 44.1kHz 单声道 WAV -> MP3）。
输出到 xiaozhan/assets/audio/；中间 WAV 留在 tools/wav/（已 gitignore）。
需要 Python 3 与 PATH 中的 ffmpeg（libmp3lame）。"""
import math
import os
import random
import struct
import subprocess
import sys
import wave

SR = 44100
ROOT = os.path.dirname(os.path.abspath(__file__))
WAV_DIR = os.path.join(ROOT, 'wav')
OUT_DIR = os.path.join(os.path.dirname(ROOT), 'xiaozhan', 'assets', 'audio')
os.makedirs(WAV_DIR, exist_ok=True)
os.makedirs(OUT_DIR, exist_ok=True)


def exp_ramp(t, segs):
    """segs: [(t0, v0), (t1, v1), ...] 指数渐变（WebAudio exponentialRampToValueAtTime）。"""
    if t <= segs[0][0]:
        return segs[0][1]
    for i in range(len(segs) - 1):
        t0, v0 = segs[i]
        t1, v1 = segs[i + 1]
        if t <= t1:
            k = (t - t0) / (t1 - t0)
            return v0 * ((v1 / v0) ** k)
    return segs[-1][1]


def exp_freq(t, start_t, segs):
    """频率从 segs[0] 开始按指数过渡：segs=[(dt, freq), ...]，dt 相对 start_t。"""
    if t < start_t:
        return segs[0][1]
    tt = t - start_t
    if tt <= segs[0][0]:
        return segs[0][1]
    for i in range(len(segs) - 1):
        d0, f0 = segs[i]
        d1, f1 = segs[i + 1]
        if tt <= d1:
            k = (tt - d0) / (d1 - d0)
            return f0 * ((f1 / f0) ** k)
    return segs[-1][1]


class Biquad:
    def __init__(self, kind, q):
        self.kind = kind
        self.q = q
        self.x1 = self.x2 = self.y1 = self.y2 = 0.0
        self.c = (1.0, 0.0, 0.0, 0.0, 0.0)
        self.n = 0

    def _coef(self, f):
        f = max(10.0, min(SR * 0.45, f))
        w0 = 2.0 * math.pi * f / SR
        cw = math.cos(w0)
        sw = math.sin(w0)
        q = self.q
        alpha = sw / (2.0 * q)
        if self.kind == 'bandpass':
            a0 = 1.0 + alpha
            b0 = alpha
            b1 = 0.0
            b2 = -alpha
        elif self.kind == 'lowpass':
            a0 = 1.0 + alpha
            b0 = (1.0 - cw) / 2.0
            b1 = 1.0 - cw
            b2 = (1.0 - cw) / 2.0
        else:  # highpass
            a0 = 1.0 + alpha
            b0 = (1.0 + cw) / 2.0
            b1 = -(1.0 + cw)
            b2 = (1.0 + cw) / 2.0
        a1 = -2.0 * cw
        a2 = 1.0 - alpha
        self.c = (b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0)

    def process(self, x, f):
        if self.n % 16 == 0:
            self._coef(f)
        self.n += 1
        b0, b1, b2, a1, a2 = self.c
        y = b0 * x + b1 * self.x1 + b2 * self.x2 - a1 * self.y1 - a2 * self.y2
        self.x2 = self.x1
        self.x1 = x
        self.y2 = self.y1
        self.y1 = y
        return y


def finish(buf, peak=0.89, fade=0.004):
    n = len(buf)
    fade_n = max(1, int(fade * SR))
    for i in range(n):
        if i >= n - fade_n:
            buf[i] *= (n - 1 - i) / fade_n
    m = max(1e-9, max(abs(v) for v in buf))
    k = peak / m
    return [max(-1.0, min(1.0, v * k)) for v in buf]


def render_throw():
    dur = 0.32
    n = int(dur * SR)
    rng = random.Random(20241201)
    bp = Biquad('bandpass', 1.05)
    power = 0.6
    f0 = 380 + power * 260
    f_peak = 1500 + power * 900
    buf = [0.0] * n
    for i in range(n):
        t = i / SR
        f = exp_freq(t, 0.0, [(0.0, f0), (0.13, f_peak), (0.30, f0 * 0.75)])
        x = rng.uniform(-1.0, 1.0)
        y = bp.process(x, f)
        g = exp_ramp(t, [(0.0, 0.0001), (0.035, 0.2), (0.30, 0.001)])
        buf[i] = y * g
    return finish(buf), dur


def render_land():
    dur = 0.45
    n = int(dur * SR)
    rng = random.Random(20241202)
    intensity = 0.9
    lp = Biquad('lowpass', 1.0)
    buf = [0.0] * n
    phase = 0.0
    for i in range(n):
        t = i / SR
        v = 0.0
        # 低频落地闷响（0.22s 内）
        if t <= 0.22:
            f = exp_freq(t, 0.0, [(0.0, 175.0), (0.15, 58.0)])
            phase += 2.0 * math.pi * f / SR
            g = exp_ramp(t, [(0.0, 0.0001), (0.012, 0.3 * intensity), (0.2, 0.001)])
            v += math.sin(phase) * g
        # 滑动摩擦沙沙声
        if t <= 0.44:
            f = exp_freq(t, 0.0, [(0.0, 1100.0), (0.38, 240.0)])
            x = rng.uniform(-1.0, 1.0)
            y = lp.process(x, f)
            g = exp_ramp(t, [(0.0, 0.0001), (0.025, 0.13 * intensity), (0.42, 0.001)])
            v += y * g
        buf[i] = v
    return finish(buf), dur


def render_win():
    dur = 1.0
    n = int(dur * SR)
    rng = random.Random(20241203)
    hp = Biquad('highpass', 1.0)
    buf = [0.0] * n
    notes = [523.25, 659.25, 783.99, 1046.5]
    delays = [0.0, 0.09, 0.18, 0.31]
    durs = [0.22, 0.22, 0.22, 0.55]
    t0 = 0.02
    phases = {}
    for i in range(4):
        for j in range(2):
            phases[(i, j)] = 0.0
    for k in range(n):
        t = k / SR
        v = 0.0
        for i in range(4):
            start = t0 + delays[i]
            if t < start or t > start + durs[i] + 0.03:
                continue
            for j in range(2):
                f = notes[i] if j == 0 else notes[i] / 2.0
                phases[(i, j)] += 2.0 * math.pi * f / SR
                ph = phases[(i, j)]
                if j == 0:
                    p = (ph / (2.0 * math.pi)) % 1.0
                    wavev = 4.0 * abs(p - 0.5) - 1.0
                    peak = 0.17
                else:
                    wavev = math.sin(ph)
                    peak = 0.08
                g = exp_ramp(t - start, [(0.0, 0.0001), (0.02, peak), (durs[i], 0.001)])
                v += wavev * g
        # 高频闪光
        if 0.32 <= t <= 0.92:
            y = hp.process(rng.uniform(-1.0, 1.0), 3500.0)
            g = exp_ramp(t - 0.32, [(0.0, 0.0001), (0.06, 0.05), (0.55, 0.001)])
            v += y * g
        buf[k] = v
    return finish(buf), dur


def write_wav(path, samples):
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        frames = bytearray()
        for v in samples:
            frames += struct.pack('<h', int(round(v * 32767.0)))
        w.writeframes(bytes(frames))


def encode(wav_path, mp3_path):
    cmd = ['ffmpeg', '-y', '-hide_banner', '-loglevel', 'error', '-i', wav_path,
           '-ar', '44100', '-ac', '1', '-codec:a', 'libmp3lame', '-b:a', '96k',
           '-map_metadata', '-1', mp3_path]
    subprocess.run(cmd, check=True)


def main():
    jobs = [('throw', render_throw), ('land', render_land), ('win', render_win)]
    for name, fn in jobs:
        samples, dur = fn()
        wav_path = os.path.join(WAV_DIR, name + '.wav')
        mp3_path = os.path.join(OUT_DIR, name + '.mp3')
        write_wav(wav_path, samples)
        encode(wav_path, mp3_path)
        peak = max(abs(v) for v in samples)
        size = os.path.getsize(mp3_path)
        print('%s: %.2fs peak=%.3f mp3=%d bytes' % (name, dur, peak, size))


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
