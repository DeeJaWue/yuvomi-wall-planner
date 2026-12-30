"""Quick checks before every commit and release, no browser needed: python3 dev/lint.py"""
import json, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MOD = os.path.join(ROOT, 'wall-planner')
bad = []


def read(*p):
    with open(os.path.join(*p), encoding='utf8') as f:
        return f.read()


def ok(cond, text):
    if not cond:
        bad.append(text)


man = json.loads(read(MOD, 'module.json'))
version = man['version']
tag = version.replace('.', '-')
files = sorted(os.listdir(MOD))
ok(files == ['LICENSE', 'README.md', 'locales', 'module.json', f'wall-planner-{tag}.css', f'wall-planner-{tag}.js'], f'unexpected files in wall-planner/: {files}')
ok(man['entry'] == f'wall-planner-{tag}.js' and man['style'] == f'wall-planner-{tag}.css', 'entry/style do not match the version')
js, css = read(MOD, man['entry']), read(MOD, man['style'])
ok(f'Wall Planner {version}' in js[:200] and f'Wall Planner {version}' in css[:200], 'version in the header comment of js/css')
ok(re.search(r'^## (\S+)', read(ROOT, 'CHANGELOG.md'), re.M)[1] == version, 'top entry in CHANGELOG.md is another version')
ok(read(ROOT, 'LICENSE') == read(MOD, 'LICENSE'), 'the two LICENSE files differ')
en, de = json.loads(read(MOD, 'locales', 'en.json')), json.loads(read(MOD, 'locales', 'de.json'))
ok(set(en) == set(de), f'texts missing in one language: {sorted(set(en) ^ set(de))}')
for k in set(en) & set(de):
    ok(set(re.findall(r'{{(\w+)}}', en[k])) == set(re.findall(r'{{(\w+)}}', de[k])), f'placeholders differ: {k}')


def shape(text):
    """What both README versions must share: headings, pictures, links, table rows, list items, paragraphs."""
    links = [x for x in re.findall(r'\]\(([^)]+)\)', text) if not x.startswith('#') and x not in ('README.md', 'README.de.md')]
    kinds = [re.match(r'#+ |\||- |!\[|', line)[0].strip() for line in text.splitlines() if line.strip()]
    return kinds, links


readme, readme_de = read(ROOT, 'README.md'), read(ROOT, 'README.de.md')
ok(shape(readme) == shape(readme_de), 'README.md and README.de.md differ in structure or links: change both together')
ok('](README.de.md)' in readme[:200] and '](README.md)' in readme_de[:200], 'the README versions must link to each other at the top')
imports = set(re.findall(r"from '([^']+)'", js)) | set(re.findall(r"import\('([^']+)'", js))
ok(imports <= {'/api.js', '/i18n.js', '/utils/html.js'}, f'imports not allowed: {imports}')
code = re.sub(r'/\*.*?\*/|(?<!:)//[^\n]*', '', js, flags=re.S)
ok(not re.search(r'innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function', code), 'innerHTML or eval in the code')
ok(not re.search(r'https?://(?!www\.w3\.org/)', js + css), 'external address in the code')
manifests = [os.path.join(d, f) for d, _, fs in os.walk(ROOT) for f in fs if f == 'module.json' and '.git' not in d]
ok(len(manifests) == 1, 'there must be exactly one module.json in the repository')
r = subprocess.run(['node', '--check', '--input-type=module'], input=js, text=True, capture_output=True)
ok(r.returncode == 0, 'JavaScript syntax: ' + r.stderr[:300])
print('\n'.join('FAIL  ' + b for b in bad) or f'Lint passed ({version})')
sys.exit(1 if bad else 0)
