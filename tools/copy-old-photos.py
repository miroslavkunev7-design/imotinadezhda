#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Копира снимките на обявите от старата Supabase Cloud (hyvwfsmjbaynozceookv)
в хранилището nd-files на нашия сървър (db.169-58-15-6.sslip.io).

Пуска се НА СЪРВЪРА:   python3 copy-old-photos.py
  --all      без спиране за „да“ след всяка петорка обяви
  --check    само проверка и таблица, без копиране
  --only P-1171,P-1014   само тези обяви

Правила:
- От старата Supabase само ЧЕТЕ. С публичния ключ вижда само публикуваните обяви;
  ако в /root/.old-supabase-key (права 600) е служебният ключ на старата Supabase, вижда всичко.
- На сървъра качва само файлове, които реално не могат да се свалят оттам (празни записи от
  преместването на базата се попълват). Съществуващи реални файлове не пипа. Нищо не трие.
- Служебният ключ на сървъра се чете от /opt/supabase-crm/.env и не се показва.
- Лог: /root/copy-old-photos.log
"""
import json, os, re, sys, time, urllib.request, urllib.error

OLD_URL = "https://hyvwfsmjbaynozceookv.supabase.co"
OLD_KEY = ("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh5dndmc21qYmF5bm96Y2Vvb2t2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg5NDUxMzcsImV4cCI6MjA5NDUyMTEzN30.X7L8pdFpIQ8J5ayO52d6HLGrt6gI99YAncyAUdcxaII")
OLD_KEY_FILE = "/root/.old-supabase-key"   # ако го има: служебен ключ на старата Supabase (вижда всичко)
if os.path.exists(OLD_KEY_FILE):
    OLD_KEY = open(OLD_KEY_FILE, encoding="utf-8").read().strip() or OLD_KEY
NEW_URL = "https://db.169-58-15-6.sslip.io"
BUCKET = "nd-files"
ENV_FILES = ["/opt/supabase-crm/.env", "/opt/supabase-crm/docker/.env", "/opt/supabase/docker/.env"]
LOG = "/root/copy-old-photos.log"
BATCH = 5

ARGS = sys.argv[1:]
ALL = "--all" in ARGS
CHECK = "--check" in ARGS
ONLY = None
for a in ARGS:
    if a.startswith("--only"):
        v = a.split("=", 1)[1] if "=" in a else ARGS[ARGS.index(a) + 1]
        ONLY = set(x.strip() for x in v.split(",") if x.strip())


def log(msg):
    line = time.strftime("%Y-%m-%d %H:%M:%S ") + msg
    print(msg, flush=True)
    try:
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except Exception:
        pass


def new_key():
    for p in ENV_FILES:
        if not os.path.exists(p):
            continue
        for line in open(p, encoding="utf-8", errors="ignore"):
            m = re.match(r"\s*(SERVICE_ROLE_KEY|SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SERVICE_KEY)\s*=\s*['\"]?([^'\"\s]+)", line)
            if m:
                return m.group(2)
    sys.exit("Не намерих SERVICE_ROLE_KEY в " + ", ".join(ENV_FILES) + ". Кажи на Claude къде е .env файлът на Supabase.")


NEW_KEY = new_key()


def req(url, key, method="GET", data=None, ctype=None, timeout=120):
    h = {"apikey": key, "Authorization": "Bearer " + key}
    if ctype:
        h["Content-Type"] = ctype
    r = urllib.request.Request(url, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()
    except Exception as e:
        return 0, str(e).encode()


def old_list(prefix):
    """Рекурсивен списък на файловете в старото хранилище под prefix."""
    out = []
    offset = 0
    while True:
        body = json.dumps({"prefix": prefix, "limit": 1000, "offset": offset, "sortBy": {"column": "name", "order": "asc"}}).encode()
        s, b = req(OLD_URL + "/storage/v1/object/list/" + BUCKET, OLD_KEY, "POST", body, "application/json")
        if s != 200:
            sys.exit("Старата Supabase не дава списък за %s: HTTP %s %s" % (prefix, s, b[:200]))
        items = json.loads(b)
        for it in items:
            name = (prefix + "/" if prefix else "") + it["name"]
            if it.get("id") is None and it.get("metadata") is None:
                out += old_list(name)
            else:
                out.append((name, int((it.get("metadata") or {}).get("size") or 0)))
        if len(items) < 1000:
            break
        offset += 1000
    return out


def new_exists(path):
    # Истинско сваляне: след преместването на базата има записи за файлове без самия файл (HEAD казва 200, GET дава 500).
    s, b = req(NEW_URL + "/storage/v1/object/authenticated/" + BUCKET + "/" + path, NEW_KEY, "GET", timeout=120)
    return s == 200 and len(b) > 50


def copy_one(path):
    s, data = req(OLD_URL + "/storage/v1/object/authenticated/" + BUCKET + "/" + path, OLD_KEY)
    if s != 200 or len(data) < 50:
        return "старо: HTTP %s" % s
    ext = path.rsplit(".", 1)[-1].lower()
    ctype = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp", "gif": "image/gif",
             "pdf": "application/pdf", "mp4": "video/mp4", "html": "text/html"}.get(ext, "application/octet-stream")
    h = {"apikey": NEW_KEY, "Authorization": "Bearer " + NEW_KEY, "Content-Type": ctype, "x-upsert": "true",
         "cache-control": "31536000"}
    r = urllib.request.Request(NEW_URL + "/storage/v1/object/" + BUCKET + "/" + path, data=data, headers=h, method="POST")
    try:
        with urllib.request.urlopen(r, timeout=180) as resp:
            return "ok" if resp.status in (200, 201) else "ново: HTTP %s" % resp.status
    except urllib.error.HTTPError as e:
        return "ново: HTTP %s %s" % (e.code, e.read()[:120].decode("utf-8", "ignore"))
    except Exception as e:
        return "ново: " + str(e)[:100]


def ask():
    if ALL or CHECK:
        return True
    try:
        a = input("\nПродължавам със следващите %d обяви? (да/не): " % BATCH).strip().lower()
    except EOFError:
        return True
    return a in ("да", "д", "y", "yes", "da")


log("=== copy-old-photos старт (%s) ===" % (" ".join(ARGS) or "по 5 обяви"))
s, _ = req(OLD_URL + "/storage/v1/status", OLD_KEY)
if s == 402:
    sys.exit("Старата Supabase е заключена (402). Мини на Pro и пусни пак.")
s, _ = req(NEW_URL + "/storage/v1/bucket/" + BUCKET, NEW_KEY)
if s != 200:
    sys.exit("Сървърът не приема служебния ключ (HTTP %s). Провери .env." % s)

files = old_list("")
by_folder = {}
for name, size in files:
    parts = name.split("/")
    key = parts[1] if parts[0] == "properties" and len(parts) > 2 else parts[0]
    by_folder.setdefault(key, []).append((name, size))
folders = sorted(by_folder, key=lambda k: (not k.startswith("P-"), k))
if ONLY:
    folders = [f for f in folders if f in ONLY]
log("В старото хранилище: %d файла в %d папки (всички папки, които старото хранилище показва)" % (len(files), len(folders)))

table = []
for i in range(0, len(folders), BATCH):
    batch = folders[i:i + BATCH]
    for f in batch:
        items = by_folder[f]
        have = 0
        done = 0
        errors = []
        for name, size in items:
            if new_exists(name):
                have += 1
                continue
            if CHECK:
                continue
            r = copy_one(name)
            if r == "ok":
                done += 1
            else:
                errors.append(name.split("/")[-1] + " → " + r)
        on_server = have + done
        table.append((f, len(items), on_server, done))
        log("%-26s старо %3d | на сървъра %3d | качени сега %3d%s" % (f, len(items), on_server, done,
            ("  ГРЕШКИ: " + "; ".join(errors[:3])) if errors else ""))
    if i + BATCH < len(folders) and not ask():
        log("Спряно от потребителя след %s." % batch[-1])
        break

log("\n=== ТАБЛИЦА ===")
log("%-26s %6s %10s %8s" % ("папка", "старо", "сървър", "сега"))
missing = 0
for f, old, srv, now in table:
    missing += max(0, old - srv)
    log("%-26s %6d %10d %8d%s" % (f, old, srv, now, "" if srv >= old else "   ЛИПСВАТ %d" % (old - srv)))
log("Общо папки: %d, липсващи файлове след копирането: %d" % (len(table), missing))
log("Пълният лог е в " + LOG)
if os.path.exists(OLD_KEY_FILE):
    log("Напомняне: изтрий ключа на старата Supabase с:  rm " + OLD_KEY_FILE)
