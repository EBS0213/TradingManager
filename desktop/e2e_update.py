"""Updates a real temporary installation (PostgreSQL, npm, build, launcher) from a fake GitHub on this computer.

python desktop/e2e_update.py            install, update, cut off an update, roll back a broken version
python desktop/e2e_update.py --from TAG [--manual]  first update of an older release (Windows only)

Nothing outside a temporary folder is changed. On macOS the launchd jobs use their own test names.
"""
import argparse
import http.server
import io
import json
import os
from pathlib import Path
import plistlib
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from urllib.request import Request, urlopen
import zipfile

import updater
from updater import Update, WINDOWS, service_for, blob_sha
from local_config import available_port, base_url, read_config

REPO_ROOT = Path(__file__).resolve().parent.parent
A, B, C = 'a' * 40, 'b' * 40, 'c' * 40
VERSIONS, COMMITS = {}, []


def archive(ref):
    data = subprocess.check_output(['git', '-c', 'core.autocrlf=false', 'archive', '--format=zip', ref], cwd=REPO_ROOT)
    with zipfile.ZipFile(io.BytesIO(data)) as source:
        return {e.filename: (source.read(e), e.external_attr) for e in source.infolist() if not e.is_dir()}


def unpack(files, folder):
    for name, (data, attributes) in files.items():
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        (folder / name).write_bytes(data)
        if attributes >> 16 & 0o111:
            (folder / name).chmod(0o755)


def edited(files, sha, remove=(), **changes):
    result = {k: v for k, v in files.items() if k not in remove}
    for name, data in {**changes.get('write', {}), 'desktop/version.txt': sha}.items():
        result[name] = (data.encode(), 0o100644 << 16)
    return result


class GitHub(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        path = self.path.replace(f'/api/repos/{updater.REPO}/', '/api/').replace(f'/zip/{updater.REPO}/', '/')
        if path.startswith('/api/commits?'):
            body = [{'sha': sha, 'commit': {'message': f'Merge pull request #1 from x/y\n\n{sha[0]} 버전'}} for sha in COMMITS]
        elif path.endswith('/check-runs?per_page=100'):
            body = {'check_runs': [{'id': 1, 'name': name, 'status': 'completed', 'conclusion': 'success', 'app': {'slug': 'github-actions'}} for name in ['windows', 'macos']]}
        elif path.startswith('/api/git/trees/'):
            files = VERSIONS[path.split('/')[4][:40]]
            with tempfile.TemporaryDirectory() as folder:
                file, rows = Path(folder) / 'x', []
                for name, (data, _) in files.items():
                    file.write_bytes(data)
                    rows.append({'type': 'blob', 'path': name, 'sha': blob_sha(file)})
            body = {'truncated': False, 'tree': rows}
        elif path.startswith('/zip/'):
            stream = io.BytesIO()
            with zipfile.ZipFile(stream, 'w', zipfile.ZIP_DEFLATED) as target:
                for name, (data, attributes) in VERSIONS[path[-40:]].items():
                    entry = zipfile.ZipInfo('TradingManager-main/' + name)
                    entry.external_attr, entry.compress_type = attributes, zipfile.ZIP_DEFLATED
                    target.writestr(entry, data)
            body = stream.getvalue()
        else:
            return self.send_error(404)
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(200)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *_):
        pass


class Installation:
    def __init__(self, root):
        self.root = root
        self.update = Update(root)
        self.service = service_for(self.update)

    def sql(self, text):
        db = self.service.database()
        result = subprocess.run([str(self.service.tool('psql')), '-h', '127.0.0.1', '-p', str(db.port), '-U', 'tm26', '-d', 'tm26', '-v', 'ON_ERROR_STOP=1', '-tAc', text],
                                env={**os.environ, 'PGPASSWORD': db.password}, capture_output=True, text=True)
        assert result.returncode == 0, result.stderr
        return result.stdout.strip()

    def api(self, body=None):
        base = base_url(root=self.root)
        request = Request(base + '/api/app-update', headers={'Origin': base, 'Content-Type': 'application/json'},
                          data=json.dumps(body).encode() if body else None)
        with urlopen(request, timeout=60) as response:
            return json.load(response)

    def get(self, path):
        with urlopen(base_url(root=self.root) + path, timeout=20) as response:
            return json.load(response)

    def wait_open(self):
        for _ in range(120):
            try:
                if self.get('/api/local/status')['database'] == 'ready':
                    return
            except (OSError, ValueError):
                pass
            time.sleep(1)
        raise AssertionError('The program did not open')

    def press_update(self, sha, expected):
        COMMITS.insert(0, sha)
        started = time.monotonic()
        try:
            view = self.api({'action': 'check'})
            assert view['notify'] and view['result']['sha'] == sha, view
            view = self.api({'action': 'install', 'sha': sha})
            assert view['run']['state'] == 'running', view
            step, step_at = '', started
            while True:
                status = updater.load_json(self.update.status_file) or {}
                if status.get('step') != step:
                    print(f'    {step or "start"}: {time.monotonic() - step_at:.0f}s', flush=True)
                    step, step_at = status.get('step'), time.monotonic()
                if status.get('state') in ('done', 'failed', 'rolledback'):
                    break
                assert time.monotonic() - started < 1500, status
                time.sleep(.5)
            assert status['state'] == expected, status
            for _ in range(60):  # The updater still deletes its leftovers after it has reported the result.
                try:
                    with self.update.lock():
                        break
                except updater.UpdateError:
                    time.sleep(1)
            self.wait_open()
            print(f'  {expected} in {time.monotonic() - started:.0f}s', flush=True)
            return status
        finally:
            COMMITS.remove(sha)

    def private(self):
        names = ['web/.env.local', 'screener/data/mine.csv', '내 메모.txt', 'data/' + ('windows' if WINDOWS else 'macos') + '-install.json']
        return {name: (self.root / name).read_bytes() for name in names}


def install_mac(root, agents, tag):
    """The same pieces as desktop/setup.py, with launchd names that cannot meet a real installation."""
    import setup
    pg = Path(subprocess.check_output(['brew', '--prefix', 'postgresql@18'], text=True).strip()) / 'bin'
    for folder in ['data', 'logs']:
        (root / folder).mkdir()
    config = {**setup.fresh_config(root, available_port(18766), available_port(56426)), 'TM26_RESEARCH_FEED': '0', 'TM26_OLLAMA_URL': 'http://127.0.0.1:19'}
    setup.write_config(root / 'web/.env.local', config, exclusive=True)
    (root / 'data/macos-install.json').write_text('{}')
    setup.init_cluster(root, pg, config)
    (root / 'data/postgres18/postgresql.conf').open('a').write("unix_socket_directories=''\n")
    subprocess.run([sys.executable, '-m', 'venv', str(root / '.venv')], check=True)
    subprocess.run([str(root / '.venv/bin/python'), '-m', 'pip', 'install', '-q', '-r', str(root / 'screener/requirements.txt')], check=True)
    env = {k: v for k, v in os.environ.items() if k != 'NODE_ENV'}
    # The starting point may be copied from this checkout. The updates below always download and build.
    for name, command in [('node_modules', ['npm', 'ci', '--silent']), ('.next', ['npm', 'run', 'build'])]:
        if (REPO_ROOT / 'web' / name).exists():
            subprocess.run(['cp', '-Rc', str(REPO_ROOT / 'web' / name), str(root / 'web' / name)], check=True)
        else:
            subprocess.run(command, cwd=root / 'web', env={**env, **config}, capture_output=True, check=True)
    setup.record_version(root)
    port = base_url(root=root).rsplit(':', 1)[1]
    jobs = {'postgres': [str(pg / 'postgres'), '-D', str(root / 'data/postgres18')],
            'web': [shutil.which('node'), '--env-file=.env.local', 'node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', port],
            'worker': [str(root / '.venv/bin/python'), '-c', 'import time; time.sleep(1e6)']}
    agents.mkdir()
    for name, args in jobs.items():
        label = f'com.tm26.updatetest.{tag}.{name}'
        log = str(root / 'logs' / (name + '.log'))
        file = agents / (label + '.plist')
        file.write_bytes(plistlib.dumps({'Label': label, 'ProgramArguments': args, 'WorkingDirectory': str(root / 'web'), 'RunAtLoad': True, 'KeepAlive': True,
                                         'StandardOutPath': log, 'StandardErrorPath': log,
                                         'EnvironmentVariables': {'PATH': os.environ['PATH'], 'NODE_ENV': 'production', 'LC_ALL': 'en_US.UTF-8',
                                                                  'TM26_UPDATE_TEST_URL': os.environ['TM26_UPDATE_TEST_URL'], 'TM26_UPDATE_TEST_AGENTS': str(agents)}}))
        subprocess.run(['launchctl', 'bootstrap', f'gui/{os.getuid()}', str(file)], check=True)


def stop(app):
    if WINDOWS:
        status = updater.load_json(app.update.status_file) or {}
        app.service.stop_new({'launcher': app.launcher if hasattr(app, 'launcher') else status.get('launcher')})
    else:
        app.service.unload(list(app.service.jobs()))


def launch_windows(app, args):
    process = subprocess.Popen(args, cwd=app.root, creationflags=subprocess.CREATE_NEW_CONSOLE)
    app.launcher = process.pid
    app.wait_open()


def main_flow(folder):
    base = archive('HEAD')
    VERSIONS[A] = edited(base, A)
    VERSIONS[B] = edited(base, B, remove=['web/운영변경안내.txt'], write={
        'web/app/api/update-test/route.js': "export const GET=()=>Response.json({version:'B'})\n",
        'screener/requirements.txt': base['screener/requirements.txt'][0].decode() + '\n# e2e\n'})
    VERSIONS[C] = edited(VERSIONS[B], C, remove=['web/app/api/update-test/route.js'], write={
        'web/app/api/local/status/route.js': "export const dynamic='force-dynamic'\nexport const GET=()=>Response.json({ok:false},{status:503})\n",
        'web/scripts/init-db.mjs': base['web/scripts/init-db.mjs'][0].decode().replace('process.exit(0)', 'await sql`DROP TABLE e2e_record`\nprocess.exit(0)')})
    COMMITS.append(A)
    # PostgreSQL's own tools read arguments in the system code page, which is English on GitHub's Windows.
    root = folder / ('Trading Manager' if WINDOWS else 'Trading Manager 시험')
    unpack(VERSIONS[A], root)
    tag = secrets.token_hex(4)
    app = Installation(root)
    try:
        print('* install', flush=True)
        if WINDOWS:
            subprocess.run([sys.executable, str(root / 'desktop/windows.py'), 'install', '--no-shortcut'], check=True)
            launch_windows(app, [str(root / '.venv/Scripts/python.exe'), str(root / 'desktop/windows.py'), 'start', '--no-browser'])
        else:
            install_mac(root, folder / 'agents', tag)
            app.service.wait_database()
            assert app.service.query('CREATE DATABASE tm26').returncode == 0
            subprocess.run([shutil.which('node'), '--env-file=.env.local', 'scripts/init-db.mjs'], cwd=root / 'web', check=True)
            app.wait_open()
        app.sql("CREATE TABLE e2e_record(note text); INSERT INTO e2e_record VALUES('trade record')")
        for name, text in {'screener/data/mine.csv': 'mine', '내 메모.txt': 'mine', 'web/app/index/mine.txt': 'mine'}.items():
            (root / name).parent.mkdir(parents=True, exist_ok=True)
            (root / name).write_text(text, encoding='utf-8')
        private = app.private()

        def check(version):
            assert app.update.installed() == version, app.update.installed()
            assert app.private() == private, 'private files changed'
            assert app.sql('SELECT note FROM e2e_record') == 'trade record'
            assert (root / 'web/app/index/mine.txt').exists()
            assert (root / 'web/운영변경안내.txt').exists() == (version == A)
            assert not app.update.journal_file.exists()
            if version == B:
                assert app.get('/api/update-test') == {'version': 'B'}
        check(A)

        print('* update A -> B from the app', flush=True)
        status = app.press_update(B, 'done')
        app.launcher = status.get('launcher')
        check(B)

        print('* the updater disappears after the swap, then the program is started again', flush=True)
        if WINDOWS:
            stop(app)
        code = ('import os,sys; sys.path.insert(0,sys.argv[1]); import updater; u=updater.Update(sys.argv[2]); s=updater.service_for(u); s.check=lambda:None\n'
                f"u.prepare('{C}',s); u.verify=lambda *a,**k: os._exit(9); u.apply(s)")
        result = subprocess.run([sys.executable, '-c', code, str(root / 'desktop'), str(root)], cwd=root)
        assert result.returncode == 9 and app.update.journal_file.exists() and app.update.installed() == C
        if WINDOWS:
            launch_windows(app, ['cmd.exe', '/c', str(root / 'Start-Windows.cmd')])
        else:
            subprocess.run([sys.executable, str(root / '.update/run/updater.py'), 'recover', '--root', str(root)], check=True)
            app.wait_open()
        check(B)

        print('* a version that does not open is rolled back', flush=True)
        status = app.press_update(C, 'rolledback')
        app.launcher = status.get('launcher', getattr(app, 'launcher', None))
        check(B)
        print('PASS update, interruption and rollback', flush=True)
    except BaseException:
        for log in ['logs/update.log', 'logs/web.log', '.update/status.json']:
            if (root / log).exists():
                print('-----', log, (root / log).read_text(encoding='utf-8', errors='replace')[-3000:], flush=True)
        raise
    finally:
        stop(app)


def first_update(folder, tag, manual):
    if not WINDOWS:
        raise SystemExit('Windows only')
    root, new = folder / 'Trading Manager', folder / 'TradingManager-main'
    unpack(archive(tag), root)
    unpack(archive('HEAD'), new)
    print('* install', tag, flush=True)
    subprocess.run([sys.executable, str(root / 'desktop/windows.py'), 'install', '--no-shortcut'], check=True)
    app = Installation(root)
    app.service.database_up()
    app.sql("CREATE TABLE e2e_record(note text); INSERT INTO e2e_record VALUES('trade record')")
    app.service.database_down()
    for name in ['screener/data/mine.csv', '내 메모.txt']:
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_text('mine', encoding='utf-8')
    private = app.private()
    try:
        if manual:
            print('* the steps in README.md by hand', flush=True)
            old = folder / 'old'
            root.rename(old)
            shutil.copytree(new, root)
            (root / 'screener/data').parent.mkdir(exist_ok=True)
            for name in ['data', 'web/.env.local', 'screener/data']:
                shutil.move(old / name, root / name)
            shutil.copy(old / '내 메모.txt', root)
            subprocess.run([sys.executable, str(root / 'desktop/windows.py'), 'install', '--no-shortcut'], check=True)
            launch_windows(app, ['cmd.exe', '/c', str(root / 'Start-Windows.cmd')])
        else:
            print('* Update-Windows.cmd', flush=True)
            subprocess.run(['powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', str(new / 'desktop/first-update.ps1'), '-Target', str(root), '-Yes', '-NoBrowser'], check=True)
            app.wait_open()
        assert app.private() == private
        assert app.sql('SELECT note FROM e2e_record') == 'trade record'
        assert app.update.installed() == (new / 'desktop/version.txt').read_text().strip()
        assert not (root / 'web/tests/aviation.test.mjs').exists()
        print('PASS first update from', tag, flush=True)
    except BaseException:
        print((root / 'logs/update.log').read_text(encoding='utf-8', errors='replace')[-4000:] if (root / 'logs/update.log').exists() else 'no log', flush=True)
        raise
    finally:
        stop(app)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--from', dest='tag')
    parser.add_argument('--manual', action='store_true', help='With --from: follow the manual steps instead')
    parser.add_argument('--folder', help='Where to make the temporary folder')
    args = parser.parse_args()
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), GitHub)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    # Not mkdtemp: on Windows it makes a folder that inherits no permissions, and initdb and pg_ctl
    # drop administrator rights before they use it. A normal folder is also what a real user has.
    folder = Path(args.folder or tempfile.gettempdir()).resolve() / f'tmu-{secrets.token_hex(4)}'
    folder.mkdir()
    os.environ['TM26_UPDATE_TEST_URL'] = f'http://127.0.0.1:{server.server_port}'
    os.environ['TM26_UPDATE_TEST_AGENTS'] = str(folder / 'agents')
    os.environ['PYTHONUTF8'] = '1'
    try:
        first_update(folder, args.tag, args.manual) if args.tag else main_flow(folder)
    finally:
        shutil.rmtree(folder, ignore_errors=True)


if __name__ == '__main__':
    main()
