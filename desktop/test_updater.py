"""Updater tests with a fake GitHub on this computer and temporary folders. No real installation is touched."""
import contextlib
import http.server
import io
import json
import os
from pathlib import Path
import shutil
import stat
import tempfile
import threading
import unittest
from unittest.mock import patch
import zipfile
import updater
from updater import Update, UpdateError, WINDOWS, adopt, blob_sha, safe_name

OLD, NEW = 'a' * 40, 'b' * 40
RUNNERS = {f'desktop/{n}': (Path(__file__).parent / n).read_text(encoding='utf-8') for n in updater.RUN_FILES}
BEFORE = {**RUNNERS, 'desktop/version.txt': OLD, 'web/app/page.js': 'old page', 'web/app/gone/route.js': 'old route', 'web/scripts/init-db.mjs': '',
          'screener/config.yaml': 'level: 1\n', 'screener/requirements.txt': 'pandas\n', '시작하기.txt': '옛 안내'}
AFTER = {**{k: v for k, v in BEFORE.items() if k != 'web/app/gone/route.js'}, 'desktop/version.txt': NEW, 'web/app/page.js': 'new page',
         'web/app/fresh/route.js': 'new route', 'screener/requirements.txt': 'pandas\nnumpy\n', '시작하기.txt': '새 안내'}
MINE = {'data/postgres/PG_VERSION': '18', 'data/windows-install.json': '{"postgresBin": "none"}', 'data/macos-install.json': '{}',
        'web/.env.local': 'DATABASE_URL="postgresql://tm26:secret@127.0.0.1:1/tm26"\nMY_KEY="keep me"\n', 'logs/web.log': 'log',
        'screener/data/history.csv': 'history', 'web/app/gone/my-note.txt': 'mine', '내 메모.txt': 'mine'}
GENERATED = {'web/node_modules/next/package.json': 'old', 'web/.next/BUILD_ID': 'old-build', 'web/.next/TM26_VERSION': OLD, '.venv/pyvenv.cfg': 'old'}


def put(root, files):
    for name, text in files.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_bytes(text.encode())


def tree(root):
    return {p.relative_to(root).as_posix(): p.read_bytes().decode() for p in sorted(root.rglob('*'))
            if p.is_file() and p.relative_to(root).parts[0] != '.update' and p.name != 'update.log' and 'changed-files' not in p.parts}


def pack(files, top='TradingManager-main/', edit=None):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, 'w') as archive:
        for name, text in files.items():
            archive.writestr(top + name, text)
        if edit:
            edit(archive)
    return stream.getvalue()


class GitHub(http.server.BaseHTTPRequestHandler):
    archive, listing, cut = b'', {}, 0

    def do_GET(self):
        cls = type(self)
        if self.path == f'/zip/{updater.REPO}/zip/{NEW}':
            body = cls.archive
        elif self.path == f'/api/repos/{updater.REPO}/git/trees/{OLD}?recursive=1':
            body = json.dumps({'truncated': False, 'tree': [{'type': 'blob', 'path': k, 'sha': v} for k, v in cls.listing.items()]}).encode()
        else:
            return self.send_error(404)
        self.send_response(200)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if 'zip' in self.path and cls.cut:
            cls.cut -= 1
            body = body[:len(body) // 2]
        self.wfile.write(body)

    def log_message(self, *_):
        pass


class Service:
    """Stands in for launchd or the Windows launcher, and for PostgreSQL."""
    pid = None

    def __init__(self, root, healthy=True):
        self.root, self.healthy, self.calls, self.record = root, healthy, [], 'records'

    def __getattr__(self, name):
        if name.startswith('_'):
            raise AttributeError(name)
        return lambda *args: self.calls.append(name)

    def running(self):
        return False

    def dump(self):
        self.calls.append('dump')
        put(self.root, {'data/backups/x.dump': self.record})
        return self.root / 'data/backups/x.dump'

    def start(self, plan):
        self.calls.append('start:' + (self.root / 'web/.next/BUILD_ID').read_text())

    def restore(self, dump):
        self.calls.append('restore')


class Fake(Update):
    """The real updater with npm, pip and the browser check replaced."""
    broken = ''

    def command(self, args, failure, cwd=None, env=None, timeout=0):
        line = ' '.join(map(str, args))
        if self.broken and self.broken in line:
            raise UpdateError(failure)
        if line.endswith(' ci'):
            put(cwd, {'node_modules/next/package.json': 'new'})
        elif line.endswith('run build'):
            assert 'NODE_ENV' not in env and env['MY_KEY'] == 'keep me'
            put(cwd, {'.next/BUILD_ID': 'new-build'})
        elif '-m venv' in line:
            put(Path(args[3]), {'pyvenv.cfg': 'new'})

    def tools(self):
        return 'node', ['npm']

    def verify(self, build, service, seconds=0):
        if not service.healthy:
            raise UpdateError('새 버전이 정상으로 열리지 않았습니다.')
        assert (self.root / 'web/.next/BUILD_ID').read_text() == build


class Updating(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix='Trading Manager 테스트 ')
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve() / 'installed'
        put(self.root, {**BEFORE, **MINE, **GENERATED})
        GitHub.archive, GitHub.cut = pack(AFTER), 0
        GitHub.listing = {name: blob_sha(self.root / name) for name in BEFORE}
        server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), GitHub)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        for item in [patch.dict(os.environ, {'TM26_UPDATE_TEST_URL': f'http://127.0.0.1:{server.server_port}', 'NODE_ENV': 'production'}),
                     patch.object(updater, 'retry', lambda operation, seconds=0: operation()),
                     contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO())]:
            item.__enter__()
            self.addCleanup(item.__exit__, None, None, None)
        self.update, self.service = Fake(self.root), Service(self.root)
        self.start = tree(self.root)

    def status(self):
        return json.loads(self.update.status_file.read_text(encoding='utf-8'))

    def refuse(self, words, sha=NEW):
        """prepare must fail with this message and leave the installation exactly as it was."""
        with self.assertRaises(UpdateError) as caught:
            self.update.prepare(sha, self.service)
        self.assertIn(words, str(caught.exception))
        self.assertEqual(tree(self.root), self.start)
        self.assertFalse((self.update.dir / 'ready.json').exists() or self.update.new.exists() or self.update.journal_file.exists())
        self.assertEqual(self.status()['state'], 'failed')
        self.assertIn(words, self.status()['error'])

    def expected(self, extra=None):
        return {**AFTER, **MINE, 'web/node_modules/next/package.json': 'new', 'web/.next/BUILD_ID': 'new-build', 'web/.next/TM26_VERSION': NEW,
                '.venv/pyvenv.cfg': 'new', 'data/backups/x.dump': 'records', **(extra or {})}

    def test_update_replaces_the_program_and_keeps_everything_personal(self):
        self.update.prepare(NEW, self.service)
        self.assertEqual(tree(self.root), self.start, 'nothing changes while the new version is prepared')
        self.update.apply(self.service)
        self.assertEqual(tree(self.root), self.expected())
        self.assertEqual(self.service.calls, ['check', 'stop', 'database_up', 'dump', 'start:new-build', 'finish'])
        self.assertEqual(self.status()['state'], 'done')
        self.assertFalse(self.update.new.exists() or self.update.old.exists() or self.update.journal_file.exists())
        self.assertEqual(self.update.installed(), NEW)

    def test_edited_settings_stay_and_other_edits_are_copied(self):
        put(self.root, {'screener/config.yaml': 'level: 9\n', 'web/app/page.js': 'my page', 'web/app/gone/route.js': 'my route'})
        self.update.prepare(NEW, self.service)
        self.update.apply(self.service)
        self.assertEqual(tree(self.root), self.expected({'screener/config.yaml': 'level: 9\n'}))
        kept = {p.name: p.read_text() for p in (self.root / 'data/changed-files').rglob('*') if p.is_file()}
        self.assertEqual(kept, {'page.js': 'my page', 'route.js': 'my route'})
        self.assertEqual(sorted(self.status()['keptEdits']), ['web/app/gone/route.js', 'web/app/page.js'])

    def test_a_file_the_user_made_is_not_overwritten(self):
        put(self.root, {'web/app/fresh/route.js': 'my own'})
        self.start = tree(self.root)
        self.refuse('겹쳐')

    def test_download_is_retried_and_then_given_up(self):
        GitHub.cut = 1
        self.update.prepare(NEW, self.service)
        GitHub.cut = 3
        self.update.clean()
        self.refuse('내려받지 못했습니다')

    def test_failures_before_the_swap_change_nothing(self):
        for broken, words in [(' ci', '구성 요소를 받지'), ('-m venv', 'Python 환경'), ('run build', '만드는 중 오류')]:
            with self.subTest(broken):
                self.update.broken = broken
                self.refuse(words)
        self.update.broken = ''
        with patch.object(updater.shutil, 'disk_usage', return_value=shutil._ntuple_diskusage(10, 9, 1)):
            self.refuse('여유 공간')

    def test_a_different_commit_than_requested_is_refused(self):
        GitHub.archive = pack({**AFTER, 'desktop/version.txt': 'c' * 40})
        self.refuse('확인한 버전과 달라')
        self.refuse('지금 버전을 알 수 없어', 'main')

    def test_dangerous_archives_are_refused(self):
        def link(archive):
            entry = zipfile.ZipInfo('TradingManager-main/web/link')
            entry.external_attr = (stat.S_IFLNK | 0o777) << 16
            archive.writestr(entry, '/etc/passwd')
        for name in ['../outside.txt', 'web/../../outside.txt', '/outside.txt', 'C:/outside.txt', 'web/a:b', 'web/nul.txt', 'web/x. ',
                     'data/postgres/PG_VERSION', 'DATA/x', 'web/.env.local', 'web/.ENV', '.git/config', 'logs/x', '.update/run/updater.py', 'web/node_modules/x']:
            with self.subTest(name):
                GitHub.archive = pack({**AFTER, name: 'bad'})
                self.refuse('허용되지 않는')
        for edit in [link, lambda a: a.writestr('TradingManager-main/web/APP/page.js', 'twice')]:
            GitHub.archive = pack(AFTER, edit=edit)
            self.refuse('허용되지 않는')
        GitHub.archive = pack(AFTER, edit=lambda a: a.writestr('other/x', 'bad'))
        self.refuse('구성이 올바르지')
        self.assertFalse((self.root.parent / 'outside.txt').exists())
        self.assertEqual(safe_name('web/.env.example'), 'web/.env.example')

    def test_a_listing_can_never_delete_private_files(self):
        GitHub.listing = {**GitHub.listing, 'web/.env.local': '0' * 40}
        self.refuse('허용되지 않는')

    def test_development_and_unmarked_folders_are_refused(self):
        (self.root / '.git').write_text('gitdir: elsewhere')
        self.start = tree(self.root)
        self.refuse('개발용 폴더')
        (self.root / '.git').unlink()
        for name in ['data/windows-install.json', 'data/macos-install.json']:
            (self.root / name).unlink()
        self.start = tree(self.root)
        self.refuse('설치한 폴더가 아니어서')

    def test_unknown_installed_version_is_refused(self):
        put(self.root, {'web/.next/TM26_VERSION': 'unknown'})
        self.start = tree(self.root)
        self.refuse('지금 버전을 알 수 없어')

    def test_only_a_local_test_server_can_replace_github(self):
        for value in ['https://example.com', 'http://127.0.0.1.example.com', 'http://127.0.0.1:80/x', 'http://localhost:80']:
            with patch.dict(os.environ, {'TM26_UPDATE_TEST_URL': value}), self.assertRaises(UpdateError):
                updater.github('zip', NEW)

    def test_a_version_that_does_not_open_is_rolled_back(self):
        self.update.prepare(NEW, self.service)
        self.service.healthy = False
        with self.assertRaises(UpdateError):
            self.update.apply(self.service)
        self.assertEqual(tree(self.root), {**self.start, 'data/backups/x.dump': 'records'})
        self.assertEqual(self.service.calls[4:], ['start:new-build', 'stop_new', 'database_up', 'restore', 'start:old-build'])
        self.assertEqual((self.status()['state'], self.status()['error']), ('rolledback', '새 버전이 정상으로 열리지 않았습니다.'))
        self.assertFalse(self.update.journal_file.exists())

    def test_a_finished_state_is_written_together_with_the_launcher(self):
        """Whoever reads the state may act on it at once, so it must never appear with an old launcher number."""
        finished, write = [], updater.write_json

        def record(path, value):
            if path == self.update.status_file and value['state'] != 'running':
                finished.append((value['state'], value.get('launcher')))
            write(path, value)

        def start(service, plan):
            service.pid = (service.pid or 100) + 1
        with patch.object(updater, 'write_json', record), patch.object(Service, 'start', start):
            for healthy, broken, state, launcher in [(False, None, 'rolledback', 102), (True, 'dump', 'rolledback', 103), (False, 'restore', 'failed', 105)]:
                self.update.prepare(NEW, self.service)
                self.service.healthy = healthy
                with patch.object(Service, broken, side_effect=UpdateError('x')) if broken else contextlib.nullcontext(), self.assertRaises(UpdateError):
                    self.update.apply(self.service)
                self.assertEqual(finished, [(state, launcher)])
                finished.clear()
            Fake(self.root).recover(Service(self.root))
            finished.clear()
            self.service.healthy = True
            self.update.prepare(NEW, self.service)
            self.update.apply(self.service)
            self.assertEqual(finished, [('done', 106)])

    def test_a_clock_that_stands_still_does_not_mix_up_folders(self):
        edited = self.root / 'web/app/page.js'
        with patch.object(updater.time, 'strftime', return_value='20260101-000000'), patch.object(updater.time, 'time_ns', return_value=1):
            for text in ('first edit', 'second edit'):
                edited.write_text(text)
                self.update.prepare(NEW, self.service)
                self.service.healthy = False
                with self.assertRaises(UpdateError):
                    self.update.apply(self.service)
                self.assertEqual(edited.read_text(), text)
        copies = sorted(path.read_text() for path in (self.root / 'data/changed-files').rglob('page.js'))
        self.assertEqual(copies, ['first edit', 'second edit'])
        self.assertFalse((self.update.dir / 'discarded').exists())

    def test_failed_backup_leaves_the_old_version_running(self):
        self.update.prepare(NEW, self.service)
        with patch.object(Service, 'dump', side_effect=UpdateError('기록을 백업하지 못해 업데이트하지 않았습니다.')), self.assertRaises(UpdateError):
            self.update.apply(self.service)
        self.assertEqual(tree(self.root), self.start)
        self.assertEqual(self.service.calls[-1], 'start:old-build')

    def test_failed_rollback_keeps_the_journal_for_the_next_start(self):
        self.update.prepare(NEW, self.service)
        self.service.healthy = False
        with patch.object(Service, 'restore', side_effect=UpdateError('되돌리지 못했습니다')), self.assertRaises(UpdateError):
            self.update.apply(self.service)
        self.assertEqual(self.status()['state'], 'failed')
        self.assertTrue(self.update.journal_file.exists())
        Fake(self.root).recover(self.service)
        self.assertEqual(tree(self.root), {**self.start, 'data/backups/x.dump': 'records'})

    def test_power_loss_at_any_point_of_the_swap_is_undone(self):
        """Stop the program at every rename or delete, twice: once in the swap and once while undoing it."""
        class Off(BaseException):
            pass

        def cut_after(count):
            left = [count]

            def operation(work, seconds=0):
                if left[0] == 0:
                    raise Off
                left[0] -= 1
                return work()
            return operation
        step, finished = 0, False
        while not finished:
            for undo in (None, 2):
                self.update.prepare(NEW, self.service)
                with patch.object(Fake, 'rollback', side_effect=Off), patch.object(updater, 'retry', cut_after(step)), patch.object(Service, 'start', lambda *_: None):
                    try:
                        self.update.apply(self.service)
                        finished = True
                        break
                    except (Off, FileNotFoundError):
                        pass
                if self.status()['state'] == 'done' and not self.update.journal_file.exists():
                    # Stopped while deleting leftovers. The new version was already accepted.
                    self.assertEqual(tree(self.root), self.expected())
                    finished = True
                    break
                if self.update.journal_file.exists():
                    if undo:
                        with patch.object(updater, 'retry', cut_after(undo)), contextlib.suppress(Off):
                            Fake(self.root).recover(self.service)
                    Fake(self.root).recover(self.service)
                shutil.rmtree(self.root / 'data/backups', ignore_errors=True)
                self.assertEqual(tree(self.root), self.start, f'stopped after {step} operations')
                self.assertFalse(self.update.journal_file.exists())
            step += 1
        self.assertGreater(step, 12)

    def test_two_updates_cannot_run_together(self):
        with self.update.lock(), self.assertRaises(UpdateError):
            Fake(self.root).prepare(NEW, self.service)

    def test_first_update_of_an_old_installation(self):
        source = self.root.parent / 'TradingManager-main'
        put(source, {**AFTER, 'desktop/old-files.txt': '- web/app/gone/route.js\n' + blob_sha(self.root / 'screener/config.yaml') + ' screener/config.yaml\n'})
        for name in ['web/.next/TM26_VERSION', 'desktop/version.txt']:
            (self.root / name).unlink()
        put(self.root, {'screener/config.yaml': 'level: 9\n'})
        with patch.object(updater, 'Update', Fake), patch.object(updater, 'service_for', lambda update: self.service):
            adopt(self.root, source)
        listing = (source / 'desktop/old-files.txt').read_text()
        self.assertEqual(tree(self.root), self.expected({'screener/config.yaml': 'level: 9\n', 'desktop/old-files.txt': listing}))
        with self.assertRaises(UpdateError):
            adopt(self.root, self.root)

    def test_the_shipped_list_of_old_files_is_safe(self):
        root = Path(__file__).resolve().parent.parent
        rows = [line.partition(' ') for line in (root / updater.OLD_FILES).read_text(encoding='utf-8').splitlines()]
        self.assertGreater(len(rows), 40)
        for sha, _, name in rows:
            self.assertEqual(safe_name(name), name)
            self.assertEqual((root / name).exists(), sha != '-', name)


@unittest.skipUnless(WINDOWS, 'junctions exist on Windows only')
class Junctions(unittest.TestCase):
    def test_links_made_in_the_staging_folder_point_to_the_installed_packages(self):
        import _winapi
        with tempfile.TemporaryDirectory() as folder:
            update = Update(folder)
            put(update.root, {'web/node_modules/pg/index.js': 'pg', 'web/node_modules/@a/b/index.js': 'ab', 'web/.next/node_modules/keep.txt': ''})
            links = update.root / 'web/.next/node_modules'
            (links / '@a').mkdir()
            for link, package in [('pg-1', 'pg'), ('@a/b-2', '@a\\b')]:
                stage = update.new / 'web/node_modules' / package
                stage.mkdir(parents=True)
                _winapi.CreateJunction(str(stage), str(links / link))
            shutil.rmtree(update.new)
            update.relink()
            self.assertEqual((links / 'pg-1/index.js').read_text(), 'pg')
            self.assertEqual((links / '@a/b-2/index.js').read_text(), 'ab')


if __name__ == '__main__':
    unittest.main()
