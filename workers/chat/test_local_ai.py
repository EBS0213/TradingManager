import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest.mock import patch

WORKERS = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(WORKERS), str(WORKERS / 'news'), str(WORKERS / 'chat')]
import app
import industry_brief as brief
import local_ai
import translate


class FakeOllama:
    """Answers like Ollama on a free local port; no model is started."""

    def __init__(self, *models):
        self.used = []
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def reply(self, value):
                body = json.dumps(value).encode()
                self.send_response(200)
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_GET(self):
                self.reply({'models': [{'name': name} for name in models]})

            def do_POST(self):
                sent = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
                fake.used.append(sent['model'])
                titles = json.loads(sent['messages'][0]['content'].rsplit('\n', 1)[1])
                self.reply({'message': {'content': json.dumps(['번역 ' + title for title in titles], ensure_ascii=False)}})

        self.server = HTTPServer(('127.0.0.1', 0), Handler)
        self.url = f'http://127.0.0.1:{self.server.server_port}'

    def __enter__(self):
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        return self

    def __exit__(self, *args):
        self.server.shutdown()
        self.server.server_close()


class LocalAiTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        (self.root / 'data/industry-news').mkdir(parents=True)
        (self.root / 'web').mkdir()
        for target, name, value in ((local_ai, 'ROOT', self.root), (local_ai, 'SAVED', self.root / 'data/local-ai.json'),
                                    (translate, 'CACHE', self.root / 'data/industry-news/translations.json'),
                                    (brief, 'HOLD', self.root / 'hold'), (brief, 'STARTED', [False]),
                                    # No gemma-code-local, launchd service or notes exist in this home folder.
                                    (Path, 'home', staticmethod(lambda: self.root))):
            change = patch.object(target, name, value)
            change.start()
            self.addCleanup(change.stop)
        env = patch.dict(os.environ)
        env.start()
        self.addCleanup(env.stop)
        os.environ.pop('TM26_CHAT_MODEL', None)
        os.environ['TM26_OLLAMA_URL'] = 'http://127.0.0.1:10'
        self.assertNotIn('11434', local_ai.ollama_url())  # never reach the real Ollama from a test

    def run_translate(self):
        output = io.StringIO()
        rows = {'rows': [{'url': 'u', 'title': 'Chip exports rise'}], 'titles_only': True}
        with patch.object(sys, 'stdin', io.StringIO(json.dumps(rows))), contextlib.redirect_stdout(output):
            translate.main()
        return json.loads(output.getvalue())

    def test_model_order_is_environment_then_saved_then_default(self):
        self.assertEqual(local_ai.model_name(), 'gemma4:12b')
        local_ai.SAVED.write_text('{"model":"gemma4:e4b"}')
        self.assertEqual(local_ai.model_name(), 'gemma4:e4b')
        (self.root / 'web/.env.local').write_text('A=1\nTM26_CHAT_MODEL="mine:7b"\n')
        self.assertEqual(local_ai.model_name(), 'mine:7b')
        os.environ['TM26_CHAT_MODEL'] = 'other:1b'
        self.assertEqual(local_ai.model_name(), 'other:1b')

    def test_broken_setting_and_foreign_address_are_ignored(self):
        local_ai.SAVED.write_text('["x"]')
        self.assertEqual(local_ai.model_name(), 'gemma4:12b')
        os.environ['TM26_OLLAMA_URL'] = 'http://example.com:11434'
        self.assertEqual(local_ai.ollama_url(), 'http://127.0.0.1:11434')

    def test_translation_uses_standard_ollama_and_the_saved_model(self):
        local_ai.SAVED.write_text('{"model":"gemma4:e4b"}')
        with FakeOllama('gemma4:e4b') as fake:
            os.environ['TM26_OLLAMA_URL'] = fake.url
            result = self.run_translate()
        self.assertEqual((result['status'], result['translations']), ('ok', {'u': '번역 Chip exports rise'}))
        self.assertEqual(fake.used, ['gemma4:e4b'])

    def test_missing_model_and_stopped_ollama_are_told_apart(self):
        with FakeOllama('other:1b') as fake:
            os.environ['TM26_OLLAMA_URL'] = fake.url
            self.assertEqual(self.run_translate()['status'], 'no-model')
        self.assertEqual(fake.used, [])
        os.environ['TM26_OLLAMA_URL'] = 'http://127.0.0.1:10'
        self.assertEqual(self.run_translate()['status'], 'off')

    def test_ollama_is_never_started_or_stopped_without_the_dedicated_service(self):
        with patch.object(subprocess, 'run', side_effect=AssertionError('must not run commands')):
            self.assertFalse(brief.ensure_gemma(wait=0))
            brief.stop_gemma()

    def test_hold_file_still_prevents_starting_the_dedicated_service(self):
        plist = self.root / 'Library/LaunchAgents/com.tm26.ollama.plist'
        plist.parent.mkdir(parents=True)
        plist.touch()
        brief.HOLD.touch()
        with patch.object(subprocess, 'run', side_effect=AssertionError('must not run commands')):
            self.assertFalse(brief.ensure_gemma(wait=0))


if __name__ == '__main__':
    unittest.main()
