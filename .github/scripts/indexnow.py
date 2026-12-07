"""Tell IndexNow (Bing, Yandex, Seznam, Naver ...) which pages changed.

Runs after a successful Vercel production deploy (see ../workflows/indexnow.yml).
Reads the live sitemap and submits every URL whose <lastmod> is from the last
DAYS days. Pages without a date (about, imprint ...) are left to normal crawling.
Usage: python indexnow.py [DAYS]   (default 2; DRY_RUN=1 prints instead of sending)
"""
import datetime, json, os, re, sys, urllib.request

HOST = 'www.ecodemia.org'
KEY = '10d1f3205d007cb3b46dd63b9741e769'
DAYS = int(sys.argv[1]) if len(sys.argv) > 1 else 2

def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'ecodemia-indexnow'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode('utf-8')

key_live = get('https://%s/%s.txt' % (HOST, KEY)).strip()
if key_live != KEY:
    sys.exit('Key file is not live or does not match; not submitting.')

since = datetime.date.today() - datetime.timedelta(days=DAYS)
urls = [loc for loc, lastmod in re.findall(r'<loc>([^<]+)</loc><lastmod>([^<]+)</lastmod>', get('https://%s/sitemap.xml' % HOST))
        if datetime.date.fromisoformat(lastmod[:10]) >= since]
print('%d URL(s) changed since %s' % (len(urls), since))
for u in urls:
    print('  ' + u)
if not urls or os.environ.get('DRY_RUN'):
    sys.exit(0)

body = json.dumps({'host': HOST, 'key': KEY, 'keyLocation': 'https://%s/%s.txt' % (HOST, KEY), 'urlList': urls}).encode()
req = urllib.request.Request('https://api.indexnow.org/indexnow', data=body, method='POST',
                             headers={'Content-Type': 'application/json; charset=utf-8', 'User-Agent': 'ecodemia-indexnow'})
with urllib.request.urlopen(req, timeout=30) as r:
    print('IndexNow answered HTTP %d' % r.status)  # 200 or 202 = accepted
