"""One-click updater for a TradingManager installed from the public GitHub repository.

prepare  downloads one verified commit into .update/new and builds it there. The running program is untouched.
apply    backs up the database, swaps the program files, starts the new version and checks it. Rolls back on failure.
recover  finishes or undoes an update that was cut off (power loss, closed window).
adopt    first update of an older installation, run from a freshly extracted ZIP (Update-Windows.cmd).

Every swap step is written to .update/journal.json first, so each step can be undone after a crash.
A copy of this file runs from .update/run, because the swap also replaces desktop/ itself.
"""
import argparse
import contextlib
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import plistlib
import re
import shutil
import stat
import subprocess
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen
import webbrowser
import zipfile

from file_lock import flock, LOCK_EX, LOCK_NB
from local_config import base_url, read_config

REPO = 'EBS0213/TradingManager'
WINDOWS = os.name == 'nt'
SHA = re.compile(r'[0-9a-f]{40}')
VERSION_FILE = 'desktop/version.txt'
BUILT_VERSION = 'web/.next/TM26_VERSION'
OLD_FILES = 'desktop/old-files.txt'
RUN_FILES = ['updater.py', 'file_lock.py', 'local_config.py']
# Private or generated. An update never reads these from an archive and never deletes them.
PRIVATE_TOP = {'data', 'logs', 'migration', 'distribution', '.update', '.git', '.venv'}
GENERATED = {'node_modules', '.next'}
# People edit this one by hand. Their copy stays when the new version did not change it.
SETTINGS = {'screener/config.yaml'}
# npm and Next.js rewrite these, so a difference is not somebody's edit.
REWRITTEN = {VERSION_FILE, 'web/next-env.d.ts', 'web/tsconfig.json', 'web/package-lock.json'}
MAX_ARCHIVE, MAX_UNPACKED, MAX_FILES = 300_000_000, 1_000_000_000, 20_000
RESERVED = re.compile(r'(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\..*)?', re.I)


class UpdateError(Exception):
    """A failure whose message is shown to the user as it is."""


def now():
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())


def unused(folder, name, suffix=''):
    """A path that does not exist yet. The clock alone is not enough: on Windows it can stand still for 15 ms."""
    path, number = folder / (name + suffix), 0
    while os.path.lexists(path):
        number += 1
        path = folder / f'{name}_{number}{suffix}'
    return path


def retry(operation, seconds=30):
    """Windows keeps files locked briefly after a process ends or while a scanner reads them."""
    limit = time.monotonic() + (seconds if WINDOWS else 0)
    while True:
        try:
            return operation()
        except PermissionError:
            if time.monotonic() >= limit:
                raise
            time.sleep(.3)


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + '.tmp')
    with temporary.open('w', encoding='utf-8') as stream:
        json.dump(value, stream, ensure_ascii=False)
        stream.flush()
        os.fsync(stream.fileno())
    retry(lambda: os.replace(temporary, path))


def load_json(path):
    try:
        return json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None


def remove_tree(path):
    def writable(function, target, _):
        os.chmod(target, stat.S_IWRITE)
        function(target)
    if path.is_symlink() or path.is_file():
        retry(path.unlink)
    elif path.exists():
        retry(lambda: shutil.rmtree(path, onerror=writable))


def blob_sha(path):
    data = path.read_bytes()
    return hashlib.sha1(b'blob %d\0' % len(data) + data).hexdigest()


def safe_name(name):
    """A repository path that may be written or deleted, or UpdateError."""
    parts = name.split('/')
    bad = (not name or '\\' in name or re.search(r'[<>:"|?*\x00-\x1f]', name)
           or any(p in ('', '.', '..') or p[-1] in ' .' or RESERVED.fullmatch(p) for p in parts))
    lower = [p.casefold() for p in parts]
    private = (lower[0] in PRIVATE_TOP or GENERATED & set(lower)
               or any(p == '.env' or p.startswith('.env.') and p != '.env.example' for p in lower))
    if bad or private:
        raise UpdateError(f'새 버전 파일에 허용되지 않는 경로가 있어 멈췄습니다: {name[:120]!r}')
    return str(PurePosixPath(*parts))


def test_origin():
    """Tests use a fake GitHub on this computer. Any other override is refused."""
    value = os.environ.get('TM26_UPDATE_TEST_URL', '')
    if value and not re.fullmatch(r'http://127\.0\.0\.1:\d{1,5}', value):
        raise UpdateError('TM26_UPDATE_TEST_URL은 시험용 로컬 주소만 쓸 수 있습니다.')
    return value


def github(kind, tail):
    origin = test_origin()
    base = origin + '/' + kind if origin else {'api': 'https://api.github.com', 'zip': 'https://codeload.github.com'}[kind]
    url = f'{base}/repos/{REPO}/{tail}' if kind == 'api' else f'{base}/{REPO}/zip/{tail}'
    return urlopen(Request(url, headers={'User-Agent': 'TradingManager'}), timeout=30)


class Update:
    def __init__(self, root, log=None):
        self.root = Path(root).resolve()
        self.dir = self.root / '.update'
        self.new, self.old = self.dir / 'new', self.dir / 'old'
        self.journal_file, self.status_file = self.dir / 'journal.json', self.dir / 'status.json'
        self.log = log

    # ---- state -------------------------------------------------------------------------------
    def status(self, **values):
        current = load_json(self.status_file) or {}
        if 'step' in values and values['step'] != current.get('step'):
            values.setdefault('detail', '')
            values['stepAt'] = now()
            print('·', values['step'], flush=True)
        current.update(values, pid=os.getpid(), at=now())
        write_json(self.status_file, current)

    def journal(self, plan, phase):
        plan['phase'] = phase
        write_json(self.journal_file, plan)

    @contextlib.contextmanager
    def lock(self):
        self.dir.mkdir(exist_ok=True)
        with (self.dir / 'lock').open('a+b') as stream:
            try:
                flock(stream, LOCK_EX | LOCK_NB)
            except BlockingIOError:
                raise UpdateError('업데이트가 이미 진행 중입니다.')
            yield

    def command(self, args, failure, cwd=None, env=None, timeout=1800):
        """Output goes to logs/update.log only."""
        (self.root / 'logs').mkdir(exist_ok=True)
        with (self.root / 'logs/update.log').open('ab') as log:
            log.write(f'\n[{now()}] {Path(args[0]).name} {" ".join(map(str, args[1:4]))}\n'.encode())
            log.flush()
            try:
                code = subprocess.run([str(a) for a in args], cwd=cwd, env=env, stdin=subprocess.DEVNULL,
                                      stdout=log, stderr=log, timeout=timeout).returncode
            except (OSError, subprocess.TimeoutExpired) as error:
                log.write(str(error).encode())
                code = -1
        if code:
            raise UpdateError(failure + ' 자세한 내용은 logs/update.log에 있습니다.')

    # ---- checks ------------------------------------------------------------------------------
    def installed(self):
        """Commit of the running build, or None when it is not known."""
        try:
            value = (self.root / BUILT_VERSION).read_text(encoding='utf-8').strip()
        except OSError:
            return None
        return value if SHA.fullmatch(value) else None

    def guard(self):
        if (self.root / '.git').exists():
            raise UpdateError('개발용 폴더(git)에서는 업데이트하지 않습니다.')
        marker = 'data/windows-install.json' if WINDOWS else 'data/macos-install.json'
        if not (self.root / marker).exists() or not (self.root / 'web/.env.local').exists():
            raise UpdateError('설치 프로그램으로 설치한 폴더가 아니어서 업데이트할 수 없습니다.')

    def free_space(self):
        def size(path):
            return sum(f.stat(follow_symlinks=False).st_size for f in path.rglob('*') if f.is_file() and not f.is_symlink()) if path.exists() else 0
        web = self.root / 'web'
        needed = size(web / 'node_modules') + size(web / '.next') + size(self.root / '.venv') + 1_000_000_000
        if shutil.disk_usage(self.root).free < needed:
            raise UpdateError(f'디스크 여유 공간이 부족합니다. {needed / 1e9:.1f}GB 이상 비운 뒤 다시 시도하세요.')

    # ---- prepare -----------------------------------------------------------------------------
    def download(self, sha):
        target = self.dir / 'download.zip'
        for attempt in range(3):
            try:
                with github('zip', sha) as response, target.open('wb') as stream:
                    size, shown = 0, 0
                    while chunk := response.read(1 << 18):
                        size += len(chunk)
                        if size > MAX_ARCHIVE:
                            raise UpdateError('새 버전 파일이 예상보다 커서 멈췄습니다.')
                        stream.write(chunk)
                        if size - shown > 5_000_000:
                            shown = size
                            self.status(detail=f'{size / 1e6:.0f}MB 받음')
                    length = response.headers.get('Content-Length')
                    if length and int(length) != size:
                        raise OSError('incomplete download')
                with zipfile.ZipFile(target) as archive:
                    if archive.testzip():
                        raise zipfile.BadZipFile
                return target
            except (OSError, URLError, zipfile.BadZipFile, EOFError):
                if attempt < 2:
                    time.sleep(0 if test_origin() else 3 * (attempt + 1))
        raise UpdateError('새 버전을 내려받지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.')

    def extract(self, archive_path):
        """Unpack below .update/new and return {path: git blob id}."""
        files, folded = {}, set()
        with zipfile.ZipFile(archive_path) as archive:
            entries = [e for e in archive.infolist() if not e.is_dir()]
            if len(entries) > MAX_FILES or sum(e.file_size for e in entries) > MAX_UNPACKED:
                raise UpdateError('새 버전 파일이 예상보다 커서 멈췄습니다.')
            tops = {e.filename.split('/')[0] for e in entries}
            if len(tops) != 1:
                raise UpdateError('새 버전 파일의 구성이 올바르지 않습니다.')
            for entry in entries:
                name = safe_name(entry.filename.partition('/')[2])
                mode = entry.external_attr >> 16
                if stat.S_IFMT(mode) not in (0, stat.S_IFREG) or name.casefold() in folded:
                    raise UpdateError(f'새 버전 파일에 허용되지 않는 항목이 있어 멈췄습니다: {name[:120]!r}')
                folded.add(name.casefold())
                target = self.new / name
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(entry) as source, target.open('xb') as stream:
                    shutil.copyfileobj(source, stream)
                    stream.flush()
                    os.fsync(stream.fileno())
                if mode & 0o111:
                    target.chmod(0o755)
                files[name] = blob_sha(target)
        return files

    def known_files(self, sha):
        """Program files of the installed commit, from GitHub's own listing."""
        try:
            with github('api', f'git/trees/{sha}?recursive=1') as response:
                tree = json.load(response)
        except (HTTPError, URLError, OSError, ValueError):
            raise UpdateError('지금 버전의 파일 목록을 확인하지 못했습니다. 잠시 뒤 다시 시도하세요.')
        if tree.get('truncated') or not tree.get('tree'):
            raise UpdateError('지금 버전의 파일 목록이 완전하지 않아 멈췄습니다.')
        return {safe_name(row['path']): row['sha'] for row in tree['tree'] if row['type'] == 'blob'}

    def compare(self, files, before):
        """Decide what to replace and remove. before maps program files to blob ids (None: unknown)."""
        replace, conflicts = [], []
        for name, sha in files.items():
            current = self.root / name
            if name in SETTINGS and before.get(name) == sha and current.is_file() and blob_sha(current) != sha:
                continue
            if name not in before and os.path.lexists(current) and not (current.is_file() and blob_sha(current) == sha):
                conflicts.append(name)
            replace.append(name)
        if conflicts:
            raise UpdateError('직접 만드신 파일과 새 버전의 파일 이름이 겹쳐 멈췄습니다. 옮긴 뒤 다시 시도하세요: ' + ', '.join(conflicts[:3]))
        lower = {name.casefold() for name in files}
        remove = [name for name in before if name.casefold() not in lower and os.path.lexists(self.root / name)]
        return replace, remove

    def tools(self):
        node = shutil.which('node')
        if not node:
            raise UpdateError('Node.js를 찾지 못했습니다. 설치 상태를 확인하세요.')
        npm = [node, str(Path(node).parent / 'node_modules/npm/bin/npm-cli.js')] if WINDOWS else [shutil.which('npm') or 'npm']
        return node, npm

    def environment(self):
        # The web server that started us runs with NODE_ENV=production and private Next.js values.
        env = {k: v for k, v in os.environ.items()
               if not k.upper().startswith(('__NEXT', 'NEXT_', 'NPM_')) and k not in ('NODE_ENV', 'NODE_OPTIONS', 'PORT', 'TURBOPACK')}
        # Passed as values so that no copy of the private settings file is made.
        return {**env, **{k: str(v) for k, v in read_config(self.root).items()}, 'NEXT_TELEMETRY_DISABLED': '1', 'PYTHONUTF8': '1'}

    def build(self, sha):
        _, npm = self.tools()
        env, web = self.environment(), self.new / 'web'
        self.status(step='packages')
        self.command([*npm, 'ci'], '필요한 구성 요소를 받지 못했습니다.', web, env)
        requirements = 'screener/requirements.txt'
        same = (self.root / requirements).is_file() and (self.root / requirements).read_bytes() == (self.new / requirements).read_bytes()
        venv = not same or not (self.root / '.venv').exists()
        if venv:
            # A virtual environment made by a base interpreter keeps working after its folder is renamed.
            self.command([base_python(), '-m', 'venv', self.new / '.venv'], 'Python 환경을 준비하지 못했습니다.')
            self.command([venv_python(self.new), '-m', 'pip', 'install', '-r', self.new / requirements], 'Python 구성 요소를 받지 못했습니다.', env=env)
        self.status(step='build')
        self.command([*npm, 'run', 'build'], '새 버전을 만드는 중 오류가 났습니다.', web, env)
        if not (web / '.next/BUILD_ID').is_file():
            raise UpdateError('새 버전이 완성되지 않았습니다. logs/update.log를 확인하세요.')
        (web / '.next/TM26_VERSION').write_text(sha or 'unknown', encoding='utf-8')
        return venv

    def make_plan(self, files, before, sha, previous):
        replace, remove = self.compare(files, before)
        self.free_space()
        venv = self.build(sha)
        return {'sha': sha, 'from': previous, 'files': replace, 'remove': remove, 'before': before,
                'created': [n for n in replace if not os.path.lexists(self.root / n)],
                'dirs': ['web/node_modules', 'web/.next'] + (['.venv'] if venv else []),
                'build': (self.new / 'web/.next/BUILD_ID').read_text().strip(),
                'app': any(before.get(n) != files.get(n) for n in ['desktop/TM26.swift', 'desktop/build_app.py', 'desktop/AppIcon.icns'])}

    def clean(self):
        for name in ['new', 'old', 'download.zip', 'ready.json']:
            remove_tree(self.dir / name)

    def prepare(self, sha, service):
        with self.lock():
            if self.journal_file.exists():
                raise UpdateError('이전 업데이트가 끝나지 않았습니다. 프로그램을 다시 시작한 뒤 시도하세요.')
            previous = self.installed()
            write_json(self.status_file, {'state': 'running', 'from': previous, 'sha': sha, 'startedAt': now()})
            try:
                self.status(step='download')
                self.guard()
                if not SHA.fullmatch(sha) or not previous:
                    raise UpdateError('지금 버전을 알 수 없어 업데이트할 수 없습니다. README의 첫 업데이트 방법을 따라 주세요.')
                service.check()
                self.clean()
                before = self.known_files(previous)
                files = self.extract(self.download(sha))
                if (self.new / VERSION_FILE).read_text(encoding='utf-8').strip() != sha:
                    raise UpdateError('받은 파일이 확인한 버전과 달라 멈췄습니다.')
                remove_tree(self.dir / 'download.zip')
                self.copy_runner(self.root / 'desktop')
                plan = self.make_plan(files, before, sha, previous)
                self.status(step='restart')
                write_json(self.dir / 'ready.json', plan)  # Last: the Windows launcher acts on it at once.
            except Exception as error:
                self.fail(error, 'failed')
                self.clean()
                raise

    def copy_runner(self, source):
        (self.dir / 'run').mkdir(exist_ok=True)
        for name in RUN_FILES:
            shutil.copyfile(source / name, self.dir / 'run' / name)

    def fail(self, error, state, **values):
        """Everything about the end goes into one write, because a reader may act on the state at once."""
        if not isinstance(error, UpdateError):
            with contextlib.suppress(OSError), (self.root / 'logs/update.log').open('a', encoding='utf-8') as log:
                import traceback
                traceback.print_exception(type(error), error, error.__traceback__, file=log)
        text = str(error) if isinstance(error, UpdateError) else '예상하지 못한 오류가 났습니다. logs/update.log를 확인하세요.'
        self.status(state=state, error=text, finishedAt=now(), **values)
        print(text, file=sys.stderr, flush=True)

    # ---- swap --------------------------------------------------------------------------------
    def keep_edits(self, plan):
        """Program files somebody changed are replaced, but a copy stays in data/changed-files."""
        folder = unused(self.root / 'data/changed-files', time.strftime('%Y%m%d-%H%M%S'))
        kept = []
        for name in [*plan['files'], *plan['remove']]:
            current = self.root / name
            if name in REWRITTEN or not current.is_file():
                continue
            sha, original = blob_sha(current), plan['before'].get(name)
            staged = self.new / name
            if sha == original or (staged.is_file() and blob_sha(staged) == sha):
                continue
            (folder / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(current, folder / name)
            if original:
                kept.append(name)
        return kept

    def save_old(self, plan):
        """Second name for every file that will be replaced. The files in place are not touched."""
        remove_tree(self.old)
        for name in [*plan['files'], *plan['remove']]:
            current, copy = self.root / name, self.old / name
            if os.path.lexists(current):
                copy.parent.mkdir(parents=True, exist_ok=True)
                try:
                    os.link(current, copy, follow_symlinks=False)
                except (OSError, NotImplementedError):
                    shutil.copy2(current, copy, follow_symlinks=False)

    def swap(self, plan):
        for name in plan['files']:
            target = self.root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            retry(lambda: os.replace(self.new / name, target))
        for name in plan['remove']:
            target = self.root / name
            if os.path.lexists(target):
                retry(target.unlink)
            self.prune(target.parent)
        for name in plan['dirs']:
            current, saved = self.root / name, self.old / name
            saved.parent.mkdir(parents=True, exist_ok=True)
            if current.exists():
                retry(lambda: os.rename(current, saved))
            retry(lambda: os.rename(self.new / name, current))
        self.relink()

    def prune(self, folder):
        while folder != self.root and self.root in folder.parents:
            try:
                folder.rmdir()
            except OSError:
                return
            folder = folder.parent

    def relink(self):
        """Next.js links packages from .next/node_modules. On Windows those links hold absolute paths."""
        folder = self.root / 'web/.next/node_modules'
        if not WINDOWS or not folder.exists():
            return
        import _winapi
        for link in [*folder.iterdir(), *folder.glob('@*/*')]:
            try:
                target = os.readlink(link)
            except OSError:
                continue
            if os.path.isabs(target):
                os.rmdir(link)
                _winapi.CreateJunction(str(self.root / 'web/node_modules' / target.rpartition('\\node_modules\\')[2]), str(link))

    def restore_files(self, plan):
        """Undo swap(). Safe to repeat, and safe when swap() stopped half way."""
        for name in plan['dirs']:
            current, saved = self.root / name, self.old / name
            if saved.exists():
                if current.exists():
                    (self.dir / 'discarded').mkdir(exist_ok=True)
                    discarded = unused(self.dir / 'discarded', current.name)
                    retry(lambda: os.rename(current, discarded))
                retry(lambda: os.rename(saved, current))
        for name in [*plan['files'], *plan['remove']]:
            saved, target = self.old / name, self.root / name
            if os.path.lexists(saved):
                target.parent.mkdir(parents=True, exist_ok=True)
                retry(lambda: os.replace(saved, target))
        for name in plan['created']:
            target = self.root / name
            if os.path.lexists(target):
                retry(target.unlink)
                self.prune(target.parent)

    # ---- apply -------------------------------------------------------------------------------
    def verify(self, build, service, seconds=None):
        """The new build answers, reaches the database, renders its first page and stays up."""
        seconds = seconds or (90 if test_origin() else 180)
        base, limit, good = base_url(root=self.root), time.monotonic() + seconds, 0
        while time.monotonic() < limit:
            if not service.alive():
                raise UpdateError('새 버전이 시작하자마자 꺼졌습니다.')
            try:
                with urlopen(base + '/api/version', timeout=5) as response:
                    same = json.load(response).get('build') == build
                with urlopen(base + '/api/local/status', timeout=10) as response:
                    ready = json.load(response).get('database') == 'ready'
                with urlopen(base + '/', timeout=20) as response:
                    good = good + 1 if same and ready and response.status == 200 else 0
            except (OSError, ValueError):
                good = 0
            if good >= 4:
                return
            time.sleep(2)
        raise UpdateError('새 버전이 정상으로 열리지 않았습니다.')

    def apply(self, service, plan=None, restart_old=True):
        with self.lock():
            plan = plan or load_json(self.dir / 'ready.json')
            if not plan:
                raise UpdateError('준비된 업데이트가 없습니다.')
            touched = False
            try:
                self.journal(plan, 'backup')
                remove_tree(self.dir / 'ready.json')
                self.status(state='running', step='backup')
                plan['service'] = service.stop()
                service.database_up()
                plan['dump'] = str(service.dump())
                kept = self.keep_edits(plan)
                self.save_old(plan)
                self.status(step='swap')
                self.journal(plan, 'swap')
                touched = True
                self.swap(plan)
                self.journal(plan, 'database')
                node, _ = self.tools()
                self.command([node, 'scripts/init-db.mjs'], '기록 저장소를 새 버전에 맞추지 못했습니다.', self.root / 'web', self.environment(), 300)
                self.status(step='verify')
                self.journal(plan, 'start')
                service.start(plan)
                self.verify(plan['build'], service)
            except BaseException as error:
                state = 'rolledback'
                if touched:
                    self.status(step='rollback')
                    try:
                        self.rollback(plan, service)
                    except Exception as problem:
                        # The journal stays, so the next start tries again. Nothing saved is deleted.
                        error, state = problem, 'failed'
                else:
                    self.journal_file.unlink(missing_ok=True)
                if restart_old:
                    service.start(plan)
                else:
                    service.database_down()
                self.fail(error, state, launcher=service.pid)
                if state == 'rolledback':
                    self.clean()
                raise error
            self.commit(plan, service, kept)

    def commit(self, plan, service, kept=()):
        self.status(state='done', error=None, finishedAt=now(), keptEdits=list(kept), launcher=service.pid)
        self.journal_file.unlink(missing_ok=True)  # From here on the new version is final.
        with contextlib.suppress(OSError):
            self.clean()
            remove_tree(self.dir / 'discarded')
        with contextlib.suppress(Exception):
            service.finish(plan)

    def rollback(self, plan, service):
        service.stop_new(plan)
        self.restore_files(plan)
        if plan['phase'] in ('database', 'start'):
            service.database_up()
            service.restore(Path(plan['dump']))
        self.journal_file.unlink(missing_ok=True)
        with contextlib.suppress(OSError):
            remove_tree(self.dir / 'discarded')

    def recover(self, service):
        """Called before a start when a journal was left behind."""
        with self.lock():
            plan = load_json(self.journal_file)
            if not plan:
                self.journal_file.unlink(missing_ok=True)
                return
            print('중단된 업데이트를 정리합니다…', flush=True)
            if plan['phase'] == 'start':
                service.settle()
            if plan['phase'] == 'start' and service.running():
                try:
                    self.verify(plan['build'], service, 30)
                    return self.commit(plan, service)
                except UpdateError:
                    pass
            if plan['phase'] == 'backup':
                self.journal_file.unlink(missing_ok=True)
            else:
                self.rollback(plan, service)
            service.after_recovery(plan)
            self.fail(UpdateError('업데이트가 중간에 끊겨 이전 버전으로 되돌렸습니다.'), 'rolledback')
            self.clean()


# ---- platform services -------------------------------------------------------------------------
def base_python():
    """Interpreter outside .venv, so .venv can be replaced while this process runs."""
    return getattr(sys, '_base_executable', None) or sys.executable


def venv_python(root):
    return root / ('.venv/Scripts/python.exe' if WINDOWS else '.venv/bin/python')


class Service:
    """Database work shared by both platforms."""
    pid = None

    def __init__(self, update):
        self.update, self.root = update, update.root

    def database(self):
        return urlparse(read_config(self.root)['DATABASE_URL'])

    def tool(self, name):
        return self.postgres_bin() / (name + ('.exe' if WINDOWS else ''))

    def pg(self, name, *args, failure):
        db = self.database()
        env = {**os.environ, 'PGPASSWORD': db.password or ''}
        self.update.command([self.tool(name), '-h', '127.0.0.1', '-p', str(db.port), '-U', db.username, *args], failure, env=env)

    def query(self, sql):
        db = self.database()
        return subprocess.run([str(self.tool('psql')), '-h', '127.0.0.1', '-p', str(db.port), '-U', db.username, '-d', 'postgres',
                               '-v', 'ON_ERROR_STOP=1', '-tAc', sql], env={**os.environ, 'PGPASSWORD': db.password or ''},
                              capture_output=True, text=True, timeout=120)

    def wait_database(self):
        for _ in range(60):
            if self.query('SELECT 1').returncode == 0:
                return
            time.sleep(1)
        raise UpdateError('기록 저장소(PostgreSQL)를 열지 못했습니다.')

    def dump(self):
        folder = self.root / 'data/backups'
        folder.mkdir(parents=True, exist_ok=True)
        target = unused(folder, f'before-update-{time.strftime("%Y%m%d-%H%M%S")}', '.dump')
        partial = target.with_suffix('.part')
        failure = '기록을 백업하지 못해 업데이트하지 않았습니다.'
        self.pg('pg_dump', '-Fc', '-f', str(partial), self.database().path.lstrip('/'), failure=failure)
        self.update.command([self.tool('pg_restore'), '--list', partial], failure)
        os.replace(partial, target)
        for old in sorted(folder.glob('before-update-*.dump'))[:-3]:
            old.unlink()
        return target

    def restore(self, dump):
        """Load the backup next to the current database, then switch names. Nothing is dropped before that works."""
        name = self.database().path.lstrip('/')
        failure = f'기록을 백업에서 되돌리지 못했습니다. 백업 파일은 남아 있습니다: data/backups/{dump.name}'

        def run(sql):
            if self.query(sql).returncode:
                raise UpdateError(failure)

        def exists(database):
            return self.query(f"SELECT 1 FROM pg_database WHERE datname='{database}'").stdout.strip() == '1'
        replaced, loading = name + '_replaced', name + '_loading'
        if not exists(name) and exists(replaced):
            run(f'ALTER DATABASE {replaced} RENAME TO {name}')
        for leftover in (loading, replaced):
            run(f'DROP DATABASE IF EXISTS {leftover} WITH (FORCE)')
        run(f'CREATE DATABASE {loading}')
        self.pg('pg_restore', '--exit-on-error', '-d', loading, str(dump), failure=failure)
        run(f"SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('{name}','{loading}') AND pid<>pg_backend_pid()")
        run(f'ALTER DATABASE {name} RENAME TO {replaced}')
        run(f'ALTER DATABASE {loading} RENAME TO {name}')
        run(f'DROP DATABASE {replaced} WITH (FORCE)')

    def settle(self):
        pass

    def finish(self, plan):
        pass


class WindowsService(Service):
    """Start-Windows.cmd owns the web server, the workers and PostgreSQL through desktop/windows.py."""
    process = None

    def postgres_bin(self):
        return Path(json.loads((self.root / 'data/windows-install.json').read_text(encoding='utf-8'))['postgresBin'])

    def running(self):
        path = self.root / 'data/windows-launch.lock'
        with path.open('a+b') as stream:
            try:
                flock(stream, LOCK_EX | LOCK_NB)
                return False
            except BlockingIOError:
                return True

    def check(self):
        if not self.running():
            raise UpdateError('실행 창(Start-Windows.cmd)이 열려 있을 때만 업데이트할 수 있습니다.')

    def stop(self):
        # The old launcher stopped its processes before it started us. Wait until it is gone.
        for _ in range(60):
            if not self.running():
                return {}
            time.sleep(1)
        raise UpdateError('실행 중인 프로그램이 닫히지 않아 업데이트하지 않았습니다.')

    def pgctl(self, *args):
        return subprocess.run([str(self.tool('pg_ctl')), '-D', str(self.root / 'data/postgres'), *args],
                              stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode

    def database_up(self):
        if self.pgctl('status'):
            self.pgctl('-l', str(self.root / 'logs/postgres.log'), '-w', 'start')
        self.wait_database()

    def database_down(self):
        if not self.pgctl('status'):
            self.pgctl('-m', 'fast', '-w', 'stop')

    def start(self, plan):
        self.database_down()
        env = {k: v for k, v in os.environ.items() if k != 'NODE_ENV'}
        self.process = subprocess.Popen([str(venv_python(self.root)), str(self.root / 'desktop/windows.py'), 'start', '--no-browser', '--updating'],
                                        cwd=self.root, env=env, creationflags=subprocess.CREATE_NEW_CONSOLE)
        self.pid = plan['launcher'] = self.process.pid
        if self.update.journal_file.exists():
            self.update.journal(plan, plan['phase'])

    def alive(self):
        return self.process.poll() is None if self.process else self.running()

    def settle(self):
        """A launcher started just before the updater disappeared may not hold its lock yet."""
        for _ in range(10):
            if self.running():
                return
            time.sleep(1)

    def stop_new(self, plan):
        # After a restart of the computer the number may belong to another program. Trust it only when
        # we started that process ourselves or a launcher of this installation still holds its lock.
        ours = self.process is not None and self.process.poll() is None
        if plan.get('launcher') and (ours or self.running()):
            subprocess.run(['taskkill.exe', '/PID', str(plan['launcher']), '/T', '/F'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            self.stop()
        self.database_down()

    def after_recovery(self, plan):
        self.database_down()


class MacService(Service):
    """launchd keeps the services. Only jobs whose working folder is this installation are touched."""
    labels = ()

    @property
    def agents(self):
        # Only together with the fake GitHub of a test, so a test never writes into the real folder.
        testing = test_origin() and os.environ.get('TM26_UPDATE_TEST_AGENTS')
        return Path(testing or Path.home() / 'Library/LaunchAgents')

    def jobs(self):
        found = {}
        for path in sorted(self.agents.glob('*.plist')):
            try:
                job = plistlib.loads(path.read_bytes())
            except (OSError, ValueError, plistlib.InvalidFileException):
                continue
            if job.get('WorkingDirectory') == str(self.root / 'web') and job.get('ProgramArguments'):
                kind = 'postgres' if Path(job['ProgramArguments'][0]).name == 'postgres' else 'web' if 'start' in job['ProgramArguments'] else 'worker'
                found[job['Label']] = (kind, path, job)
        return found

    def launchctl(self, *args):
        return subprocess.run(['launchctl', *args], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode

    @property
    def domain(self):
        return f'gui/{os.getuid()}'

    def loaded(self, label):
        return self.launchctl('print', f'{self.domain}/{label}') == 0

    def postgres_bin(self):
        for kind, _, job in self.jobs().values():
            if kind == 'postgres':
                return Path(job['ProgramArguments'][0]).parent
        raise UpdateError('이 설치의 PostgreSQL 서비스를 찾지 못했습니다.')

    def check(self):
        loaded = {kind for label, (kind, _, _) in self.jobs().items() if self.loaded(label)}
        if not {'postgres', 'web'} <= loaded:
            raise UpdateError('이 설치의 서비스가 실행 중이 아닙니다. 프로그램을 다시 연 뒤 시도하세요.')

    def running(self):
        return any(kind == 'web' and self.loaded(label) for label, (kind, _, _) in self.jobs().items())

    alive = running

    def unload(self, labels):
        for label in labels:
            if self.loaded(label):
                self.launchctl('bootout', f'{self.domain}/{label}')
        for _ in range(60):
            if not any(self.loaded(label) for label in labels):
                return
            time.sleep(1)
        raise UpdateError('실행 중인 서비스가 닫히지 않아 업데이트하지 않았습니다.')

    def stop(self):
        self.labels = [label for label, (kind, _, _) in self.jobs().items() if kind != 'postgres' and self.loaded(label)]
        plan = load_json(self.update.journal_file) or {}
        self.update.journal({**plan, 'service': {'labels': self.labels}}, 'backup')
        self.unload(self.labels)
        return {'labels': self.labels}

    def start(self, plan):
        jobs = self.jobs()
        labels = (plan.get('service') or {}).get('labels') or self.labels
        for label in sorted(labels, key=lambda name: jobs[name][0] != 'web'):
            for _ in range(10):
                # Right after a bootout launchd can refuse the same label for a moment.
                if self.loaded(label) or self.launchctl('bootstrap', self.domain, str(jobs[label][1])) == 0:
                    break
                time.sleep(1)

    def stop_new(self, plan):
        self.unload((plan.get('service') or {}).get('labels', []))

    def database_up(self):
        for label, (kind, path, _) in self.jobs().items():
            if kind == 'postgres' and not self.loaded(label):
                self.launchctl('bootstrap', self.domain, str(path))
        self.wait_database()

    def database_down(self):
        pass

    def after_recovery(self, plan):
        self.start(plan)

    def finish(self, plan):
        if plan['app']:
            # The window that is open keeps the old app. The new one is used from the next start.
            self.update.command([venv_python(self.root), '-c', 'import install; install.install_app()'],
                                '바탕화면 앱을 새로 만들지 못했습니다.', self.root / 'desktop')


def service_for(update):
    return (WindowsService if WINDOWS else MacService)(update)


# ---- first update of an older installation -----------------------------------------------------
def adopt(target, source):
    """Bring an older Windows installation up to the version in this extracted ZIP."""
    source, update = Path(source).resolve(), Update(target)
    service = service_for(update)
    if source == update.root or update.root in source.parents or source in update.root.parents:
        raise UpdateError('새 ZIP은 기존 설치 폴더가 아닌 다른 곳에 풀어 주세요.')
    update.guard()
    if service.running():
        raise UpdateError('TradingManager가 켜져 있습니다. 실행 창에서 Ctrl+C로 끈 뒤 다시 실행하세요.')
    if update.journal_file.exists():
        update.recover(service)
    with update.lock():
        write_json(update.status_file, {'state': 'running', 'from': None, 'startedAt': now()})
        try:
            update.clean()
            files = {}
            for path in sorted(source.rglob('*')):
                name = path.relative_to(source).as_posix()
                if path.is_file() and not path.is_symlink() and not GENERATED & set(name.split('/')) and '__pycache__' not in name:
                    if name.split('/')[0] in PRIVATE_TOP or Path(name).name.startswith('.env') and Path(name).name != '.env.example':
                        continue
                    (update.new / safe_name(name)).parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(path, update.new / name)
                    files[name] = blob_sha(update.new / name)
            before = dict.fromkeys(files)
            for line in (source / OLD_FILES).read_text(encoding='utf-8').splitlines():
                sha, _, name = line.partition(' ')
                before[safe_name(name)] = None if sha == '-' else sha
            version = (source / VERSION_FILE).read_text(encoding='utf-8').strip()
            update.copy_runner(source / 'desktop')
            plan = update.make_plan(files, before, version if SHA.fullmatch(version) else None, None)
        except Exception as error:
            update.fail(error, 'failed')
            update.clean()
            raise
    update.apply(service, plan, restart_old=False)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('action', choices=['prepare', 'apply', 'recover', 'adopt'])
    parser.add_argument('--root', required=True)
    parser.add_argument('--sha', default='')
    parser.add_argument('--source')
    parser.add_argument('--no-browser', action='store_true')
    args = parser.parse_args()
    update = Update(args.root)
    service = service_for(update)
    try:
        if args.action == 'prepare':
            update.prepare(args.sha, service)
            if not WINDOWS:
                # On Windows desktop/windows.py sees ready.json, stops itself and starts apply.
                runner = update.dir / 'run/updater.py'
                os.execv(base_python(), [base_python(), str(runner), 'apply', '--root', str(update.root)])
        elif args.action == 'apply':
            print('TradingManager를 업데이트하고 있습니다. 이 창을 닫지 마세요.', flush=True)
            update.apply(service)
        elif args.action == 'recover':
            update.recover(service)
        else:
            adopt(update.root, args.source)
            if not args.no_browser:
                webbrowser.open(base_url(root=update.root))
    except UpdateError as error:
        print('TradingManager:', error, file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
