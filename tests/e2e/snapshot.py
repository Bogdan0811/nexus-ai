# -*- coding: utf-8 -*-
"""Снимки страниц до/после рефакторинга («золотой эталон»): поведение не должно меняться.

  python tests/e2e/snapshot.py record <папка>          — прокликать client/bank/stage и сохранить DOM каждого шага
  python tests/e2e/snapshot.py compare <эталон1> [эталон2 …] <новый> — сравнить прогон с эталонами

Время заморожено, Math.random детерминирован, данные — с чистого листа (?fresh=1), сервер — свой php -S
с временной папкой данных. Нужны: pip install playwright, браузер Edge или `playwright install chromium`, PHP в PATH
(или PHP_BIN / PHP_INI)."""
import difflib, json, os, pathlib, re, shutil, socket, subprocess, sys, tempfile, time

ROOT = pathlib.Path(os.environ.get('NEXUS_ROOT') or pathlib.Path(__file__).resolve().parents[2])  # NEXUS_ROOT — снять другую копию

FREEZE = r"""
(() => {
  let s = 20261210;
  Math.random = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  try { localStorage.clear(); sessionStorage.clear(); } catch (e) {}
})();
"""


def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p


def norm(html):
    html = re.sub(r'\s+', ' ', html)
    html = re.sub(r'(\?v=)[\w.-]+', r'\1*', html)
    html = re.sub(r'127\.0\.0\.1:\d+', 'HOST', html)
    return html.strip()


# клон body с атрибутами в алфавитном порядке (порядок установки атрибутов зависит от таймингов)
SER = '''() => {
  if (!document.body) return '';
  const c = document.body.cloneNode(true);
  for (const el of c.querySelectorAll('*')) {
    const at = Array.from(el.attributes).map((a) => [a.name, a.value]).sort((x, y) => (x[0] < y[0] ? -1 : 1));
    at.forEach(([n]) => el.removeAttribute(n));
    at.forEach(([n, v]) => el.setAttribute(n, v));
  }
  // живые счётчики потока операций банка тикают по таймеру — цифры в них не сравниваем
  for (const el of c.querySelectorAll('#tpsLabel, #heroCount, .value')) {
    if (el.matches('.value') && !el.querySelector('.tag-demo')) continue;
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) n.nodeValue = n.nodeValue.replace(/\\d/g, '#').replace(/операци[яийе]/g, 'операций');
  }
  return c.innerHTML;
}'''


def dom(page):
    out = [norm(page.evaluate(SER))]
    for f in page.frames[1:]:
        try:
            out.append('<!-- frame %s -->' % re.sub(r'^https?://[^/]+', '', f.url) + norm(f.evaluate(SER)))
        except Exception as e:  # кадр мог перезагрузиться
            out.append('<!-- frame error %s -->' % type(e).__name__)
    return '\n'.join(out)


def record(dest):
    """страницы по очереди (параллельный прогон перегружает машину и даёт случайные расхождения),
    каждая в своём процессе со своим сервером"""
    pathlib.Path(dest).mkdir(parents=True, exist_ok=True)
    bad = 0
    for n in SCENARIOS:
        pr = subprocess.Popen([sys.executable, __file__, 'one', str(dest), n])
        try:
            bad += pr.wait(timeout=300) != 0
        except subprocess.TimeoutExpired:
            pr.kill(); bad += 1; print(n, 'не уложился в 5 минут', flush=True)
    return 1 if bad else 0


def record_one(dest, only):
    from playwright.sync_api import sync_playwright
    import threading
    # сторож: зависший прогон не должен висеть часами
    threading.Timer(240, lambda: (print(only, 'сторож: прогон дольше 4 минут, прерван', flush=True), os._exit(3))).start()
    dest = pathlib.Path(dest)
    port = free_port(); data = tempfile.mkdtemp(prefix='nexus-snap-')
    env = dict(os.environ, NEXUS_DATA_DIR=data, NEXUS_HMAC_KEY='snapshot-secret-0123456789')
    php = [os.environ.get('PHP_BIN', 'php')] + (['-c', os.environ['PHP_INI']] if os.environ.get('PHP_INI') else [])
    srv = subprocess.Popen(php + ['-S', '127.0.0.1:%d' % port, '-t', str(ROOT)], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = 'http://127.0.0.1:%d/' % port
    for _ in range(50):
        try:
            socket.create_connection(('127.0.0.1', port), 0.2).close(); break
        except OSError:
            time.sleep(0.1)
    result = {}
    try:
        with sync_playwright() as p:
            try:
                b = p.chromium.launch(channel='msedge', headless=True)
            except Exception:
                b = p.chromium.launch(headless=True)
            for name, run in [(only, SCENARIOS[only])]:
                ctx = b.new_context(viewport={'width': 1440, 'height': 900}, locale='ru-RU', timezone_id='Asia/Almaty')
                ctx.add_init_script(FREEZE)
                ctx.route('**/api/chat', lambda r: r.fulfill(status=404, body='{}'))
                pg = ctx.new_page(); errs = []
                pg.on('dialog', lambda d: d.accept())  # alert/confirm блокируют страницу и evaluate
                pg.on('pageerror', lambda e, errs=errs: errs.append('pageerror: ' + str(e).split('\n')[0]))
                pg.on('console', lambda m, errs=errs: errs.append('console.error: ' + m.text[:200]) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
                steps = []
                snap = lambda label, pg=pg, steps=steps: steps.append({'step': label, 'dom': dom(pg)})
                run(pg, base, snap)
                result[name] = {'steps': steps, 'errors': errs}
                (dest / (name + '.json')).write_text(json.dumps(result[name], ensure_ascii=False, indent=0), encoding='utf-8')
                print('%-7s шагов %2d, ошибок %d' % (name, len(steps), len(errs)), flush=True)
    finally:
        srv.kill(); srv.wait(); shutil.rmtree(data, ignore_errors=True)
        # закрытие браузера иногда зависает (сцена держит iframe) — снимок уже записан, выходим сразу
        os._exit(0)


def settle(pg, ms=900):
    pg.wait_for_timeout(ms)


def click_all(pg, selector, snap, prefix):
    n = pg.locator(selector).count()
    for i in range(n):
        el = pg.locator(selector).nth(i)
        try:
            if not el.is_visible():
                continue
            label = prefix + ':' + (el.get_attribute('data-sec') or el.get_attribute('data-goto') or el.get_attribute('data-view') or el.get_attribute('data-tab') or str(i))
            el.click(timeout=2000); settle(pg); snap(label)
        except Exception as e:
            snap(prefix + ':%d:click-failed:%s' % (i, type(e).__name__))


def client(pg, base, snap):
    pg.goto(base + 'client.html?fresh=1'); settle(pg, 1500); snap('load')
    click_all(pg, '[data-sec]', snap, 'sec')
    for sec in ['pay', 'rules', 'help', 'call', 'home']:
        pg.evaluate('s => window.NX && NX.go && NX.go(s)', sec); settle(pg); snap('go:' + sec)
        click_all(pg, '[data-tab]', snap, 'tab:' + sec)
    for mode in ['transfer', 'deal', 'scam', 'constitution', 'credit', 'shield', 'decoy', 'security', 'recover', 'overview']:
        pg.evaluate('m => window.NX && NX.go && NX.go(m)', mode); settle(pg); snap('mode:' + mode)


def bank(pg, base, snap):
    # синтетический поток операций идёт по таймеру реального времени — ставим его на паузу до первого тика
    pg.goto(base + 'bank.html?fresh=1'); settle(pg, 1500); snap('load')
    click_all(pg, '[data-view]', snap, 'view')


def stage(pg, base, snap):
    pg.goto(base + 'stage.html?fresh=1'); settle(pg, 2500); snap('load')
    for i in range(14):
        pg.keyboard.press('ArrowRight'); settle(pg, 1200); snap('next:%d' % i)


SCENARIOS = {'client': client, 'bank': bank, 'stage': stage}


def digits(t):
    return re.sub(r'\d', '#', t)


def skeleton(t):
    """только теги и классы — для экранов, которые и на одном коде отличаются (таймеры, анимации)"""
    return re.findall(r'<(/?[a-z0-9-]+)(?:[^>]*?class="([^"]*)")?', t)


def loadrun(d, name):
    return json.loads((pathlib.Path(d) / (name + '.json')).read_text(encoding='utf-8'))


def compare(bases, b):
    """bases — один или несколько прогонов исходного кода; экран, который различается между ними,
    сравнивается только по структуре тегов, остальные — точно (с точностью до цифр)"""
    bad = 0; unstable_total = 0
    for name in SCENARIOS:
        runs = [loadrun(d, name) for d in bases]; y = loadrun(b, name); x = runs[0]
        if sorted(set(x['errors'])) != sorted(set(y['errors'])):
            bad += 1; print(name, 'ошибки различаются:\n  было', x['errors'], '\n  стало', y['errors'])
        if [s['step'] for s in x['steps']] != [s['step'] for s in y['steps']]:
            bad += 1; print(name, 'шаги различаются:', [s['step'] for s in x['steps']], '→', [s['step'] for s in y['steps']])
        for k, (s, t) in enumerate(zip(x['steps'], y['steps'])):
            variants = {digits(r['steps'][k]['dom']) for r in runs if k < len(r['steps'])}
            unstable = len(variants) > 1
            unstable_total += unstable
            ok = skeleton(t['dom']) in [skeleton(r['steps'][k]['dom']) for r in runs if k < len(r['steps'])] if unstable else digits(t['dom']) in variants
            if not ok:
                bad += 1
                d = list(difflib.unified_diff(s['dom'].replace('><', '>\n<').split('\n'), t['dom'].replace('><', '>\n<').split('\n'), lineterm='', n=0))
                print('%s / %s%s: %d строк различаются' % (name, s['step'], ' (нестабильный, по структуре)' if unstable else '', len(d)))
                for line in d[2:10]:
                    print('   ', line[:220])
    print('нестабильных экранов (сравнены по структуре): %d' % unstable_total)
    print('совпадает' if not bad else 'РАЗЛИЧИЙ: %d' % bad)
    return 1 if bad else 0


if __name__ == '__main__':
    if sys.argv[1] == 'record':
        sys.exit(record(sys.argv[2]))
    elif sys.argv[1] == 'one':
        record_one(sys.argv[2], sys.argv[3])
    else:
        sys.exit(compare(sys.argv[2:-1], sys.argv[-1]))
