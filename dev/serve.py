"""Test page without Yuvomi: python3 dev/serve.py [port], then open http://localhost:8766/?lang=en"""
import http.server, os, sys

DEV = os.path.dirname(os.path.abspath(__file__))
MODULE = os.path.join(os.path.dirname(DEV), 'wall-planner')


class Handler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        if path.startswith('/m/wall-planner/'):
            self.directory = MODULE
            return super().translate_path(path[len('/m/wall-planner'):])
        self.directory = DEV
        return super().translate_path(path)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, *args):
        pass


def server(port=8766):
    return http.server.ThreadingHTTPServer(('127.0.0.1', port), Handler)


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8766
    print(f'http://localhost:{port}/?lang=en  (also ?lang=de, &clock=12h&region=en-US, &lists=1, &kiosk=1)')
    server(port).serve_forever()
