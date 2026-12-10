# Записывает 60-секундное демо простого режима (senior.html?auto=1) в assets/video/nexus-demo.webm
import os, pathlib, shutil
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = os.environ.get('NX_BASE', ROOT.as_uri())
OUT = ROOT / 'assets/video'
OUT.mkdir(parents=True, exist_ok=True)
tmp = OUT / '_rec'
with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    ctx = b.new_context(viewport={'width': 1280, 'height': 720}, record_video_dir=str(tmp), record_video_size={'width': 1280, 'height': 720})
    pg = ctx.new_page()
    pg.goto(BASE + '/senior.html?auto=1&mute=1', wait_until='load')
    pg.wait_for_timeout(63000)
    path = pg.video.path()
    ctx.close(); b.close()
shutil.move(path, OUT / 'nexus-demo.webm')
shutil.rmtree(tmp, ignore_errors=True)
print('saved', OUT / 'nexus-demo.webm', (OUT / 'nexus-demo.webm').stat().st_size)
