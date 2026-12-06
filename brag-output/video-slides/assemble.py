#!/usr/bin/env python3
"""Assemble flow videos: actual screen frames + Hinglish narration (voice-01)."""
import subprocess, re, os, sys

FF = subprocess.check_output(
    ["python3", "-c", "import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())"]
).decode().strip()
BASE = "brag-output/video-slides"
WA = f"{BASE}/actual/wa"
BR = f"{BASE}/actual/brag"
AU = f"{BASE}/audio"
WORK = f"{BASE}/work"
os.makedirs(WORK, exist_ok=True)

def dur(path):
    r = subprocess.run([FF, "-i", path], capture_output=True, text=True)
    m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", r.stderr)
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))

def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print("FAILED:", " ".join(cmd)); print(r.stderr[-2000:]); sys.exit(1)

VF = "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x0B1220"

def build(name, chunks):
    finals = []
    for ci, (audio, frames) in enumerate(chunks):
        D = dur(audio); n = len(frames); each = D / n
        segs = []
        for fi, fr in enumerate(frames):
            seg = f"{WORK}/{name}-c{ci}-s{fi}.mp4"
            run([FF, "-y", "-loop", "1", "-t", f"{each:.2f}", "-i", fr,
                 "-vf", VF, "-r", "30", "-c:v", "libx264", "-preset", "fast",
                 "-crf", "23", "-pix_fmt", "yuv420p", seg])
            segs.append(seg)
        lst = f"{WORK}/{name}-c{ci}.txt"
        open(lst, "w").write("\n".join(f"file '{os.path.abspath(s)}'" for s in segs))
        vid = f"{WORK}/{name}-c{ci}-vid.mp4"
        run([FF, "-y", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", vid])
        fin = f"{WORK}/{name}-c{ci}-final.mp4"
        run([FF, "-y", "-i", vid, "-i", audio, "-c:v", "copy", "-c:a", "aac",
             "-b:a", "128k", "-ar", "48000", "-ac", "2", "-shortest", fin])
        finals.append(fin)
        print(name, "chunk", ci, "audio", round(D, 1), "s, frames", n)
    lst = f"{WORK}/{name}-all.txt"
    open(lst, "w").write("\n".join(f"file '{os.path.abspath(s)}'" for s in finals))
    out = f"brag-output/{name}.mp4"
    run([FF, "-y", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", out])
    print("DONE", out, round(dur(out), 1), "s")

build("whatsapp-flow", [
    (f"{AU}/v1c1.mp3", [f"{WA}/wa-5.png", f"{WA}/wa-12.png"]),
    (f"{AU}/v1c2.mp3", [f"{WA}/wa-19.png", f"{WA}/wa-40.png"]),
    (f"{AU}/v1c3.mp3", [f"{BR}/brag-305.png", f"{WA}/wa-33.png", f"{WA}/wa-47.png"]),
    (f"{AU}/v1c4.mp3", [f"{WA}/wa-26.png", f"{WA}/wa-53.png"]),
])
build("voice-flow", [
    (f"{AU}/v2c1.mp3", [f"{WA}/wa-19.png", f"{WA}/wa-33.png"]),
    (f"{AU}/v2c2.mp3", [f"{WA}/wa-40.png", f"{WA}/wa-47.png"]),
    (f"{AU}/v2c3.mp3", [f"{WA}/wa-26.png", f"{WA}/wa-53.png"]),
])
