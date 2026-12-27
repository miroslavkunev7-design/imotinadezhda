# Onyx / Marshal DOT — Stage 1 foundation

Onyx 7.3 е 100% локалният оперативен мозък на Миро. Работи на Contabo Cloud VPS 12 (`169.58.15.6`, Ubuntu 24.04, 12 vCPU, 48 GB RAM, 400 GB SSD, без GPU).

Този етап **не пипа** живия сайт `imotinadezhda`, CRM, PR #44 или продукционни workflow-и. Всичко живее само в `onyx/`.

Няма n8n, Zapier/Make, Supabase Cloud и няма външни AI API (OpenAI / Anthropic / xAI). Инсталацията тегли само официални пакети (Ubuntu, Docker, Ollama) и локални модели. След това inference е локален.

## Какво включва Stage 1

| Файл | Роля |
| --- | --- |
| `onyx/modelfiles/onyx-core.Modelfile` | Локален модел `onyx:core` върху `gemma4:26b-a4b-it-qat`, `num_ctx 32768` |
| `onyx/scripts/stage1-bootstrap.sh` | Идемпотентна подготовка на Ubuntu 24.04 |
| `onyx/scripts/stage1-verify.sh` | Проверка на услуги, модели и реален тест |
| `onyx/README.md` | Тези инструкции |

Bootstrap прави следното:

- обновява пакетите и слага `curl`, `git`, `ufw`, `fail2ban`, `htop`, `ca-certificates`, `gnupg`, `jq` (`iproute2` се добавя само за локалната проверка със `ss`)
- пуска UFW с 22/tcp, 80/tcp, 443/tcp, без да спира SSH преди правилото за порт 22
- включва fail2ban за SSH
- инсталира официален Docker Engine и Compose plugin
- инсталира Ollama и го връзва само на `127.0.0.1:11434` (`OLLAMA_NUM_PARALLEL=2`, `OLLAMA_MAX_LOADED_MODELS=2`)
- тегли `gemma4:26b-a4b-it-qat` и `bge-m3`
- създава `onyx:core` от Modelfile спрямо мястото на скрипта в checkout-а

## Команда на сървъра `169.58.15.6`

След като клонът `onyx/stage-1-foundation` е на сървъра, от корена на checkout-а:

```bash
sudo bash onyx/scripts/stage1-bootstrap.sh
sudo bash onyx/scripts/stage1-verify.sh
```

Същият bootstrap може да се пусне и с абсолютен път; Modelfile се намира спрямо скрипта, не спрямо текущата директория.

Очакван край на verify: `RESULT: PASS`.

Локални проверки след успех:

```bash
curl -s http://127.0.0.1:11434/api/tags | jq '.models[].name'
ollama run onyx:core "Какъв е следващият безопасен етап след Stage 1?"
```

Порт `11434` не трябва да е отворен в UFW и не трябва да слуша на `0.0.0.0`.

## Преди да пуснеш bootstrap

- Ползвай SSH сесия и root/`sudo`. Не затваряй сесията, докато UFW не покаже `22/tcp ALLOW`.
- Ако SSH не е на порт 22, спри и коригирай правилото преди `ufw enable`.
- `apt upgrade` може да поиска рестарт на услуги. Предвиди прозорец.
- Първото теглене на моделите е няколко гигабайта и на CPU без GPU генерирането е по-бавно.
- Не сливай този клон в `live-site` и не пускай Stage 2, докато Миро не прегледа Stage 1.

## Stage 2 — локална памет

Stage 2 добавя Postgres + pgvector, FastAPI ядро и markdown синхрон. Всичко остава в `onyx/` и слуша само localhost.

| Файл | Роля |
| --- | --- |
| `onyx/docker-compose.yml` | `onyx-postgres` (`pgvector/pgvector:pg16`) на `127.0.0.1:5432` |
| `onyx/.env.example` | шаблон без реални пароли |
| `onyx/core/migrations/001_init.sql` | sessions, messages, memories `vector(1024)`, projects, decisions, preferences |
| `onyx/core/` | FastAPI на `127.0.0.1:8000`, Ollama chat + `bge-m3` embeddings |
| `onyx/scripts/stage2-setup.sh` | идемпотентна инсталация в `/opt/onyx` |
| `onyx/scripts/stage2-verify.sh` | bind, схема, health, памет, чат, `.md` файлове |

След успешен Stage 1, от checkout на `onyx/stage-2-memory`:

```bash
sudo bash onyx/scripts/stage2-setup.sh
sudo bash onyx/scripts/stage2-verify.sh
```

Очакван край: `RESULT: PASS`.

API (Bearer token от `/opt/onyx/.env`, без token само health):

```bash
curl -s http://127.0.0.1:8000/api/health
curl -s http://127.0.0.1:8000/api/memory/search?q=кафе -H "Authorization: Bearer $ONYX_API_TOKEN"
```

Портове `5432` и `8000` не трябва да са публични. Не сливай Stage 2 и не пускай Stage 3 преди преглед от Миро.

## Stage 3 — когнитивен слой

Stage 3 добавя маршрутизация `fast`/`deep`, три режима, умения от Markdown и Plan→Act→Reflect за дълбоки заявки. Stage 2 API остава съвместим: старите полета в `/api/chat` се пазят.

| Файл | Роля |
| --- | --- |
| `onyx/modelfiles/onyx-deep.Modelfile` | `onyx:deep` върху същия `gemma4:26b-a4b-it-qat`, `num_ctx 32768` |
| `onyx/core/cognitive/` | router, modes, skills, Plan-Act-Reflect |
| `onyx/skills/*.md` | стартови умения с hot-reload от `/opt/onyx/skills` |
| `onyx/scripts/stage3-setup.sh` | създава `onyx:deep`, копиране, рестарт |
| `onyx/scripts/stage3-verify.sh` | модел, `/api/modes`, `/api/skills`, три български маршрута |

След успешен Stage 2, от checkout на `onyx/stage-3-cognitive`:

```bash
sudo bash onyx/scripts/stage3-setup.sh
sudo bash onyx/scripts/stage3-verify.sh
```

Очакван край: `RESULT: PASS`.

Нови защитени endpoints: `GET /api/modes`, `GET /api/skills`. `/api/chat` приема `mode`, `depth` (`auto|fast|deep`) и `include_reasoning`.

Не сливай Stage 3 и не пускай Stage 4 преди преглед от Миро.

## Stage 4 — локални инструменти (Onyx 7.3)

Агентът е **Onyx 7.3**. Stage 4 добавя локален SearXNG, SSRF-безопасен browse, Docker sandbox, документи, превод/редакция и локални изображения. Няма Tavily, Serper, Google Search API или външни image/AI API.

| Файл | Роля |
| --- | --- |
| `onyx/docker-compose.yml` | `onyx-searxng` на `127.0.0.1:8888` |
| `onyx/searxng/settings.yml` | HTML+JSON; secret се генерира при setup |
| `onyx/sandbox/Dockerfile` | `onyx-sandbox:latest`, non-root |
| `onyx/core/tools/` | registry, search, browse, sandbox, documents, translate, images |
| `onyx/scripts/stage4-setup.sh` | SearXNG, Playwright, sandbox image, restart |
| `onyx/scripts/stage4-verify.sh` | JSON search, SSRF, sandbox, audit |

След успешен Stage 3, от checkout на `onyx/stage-4-tools`:

```bash
sudo bash onyx/scripts/stage4-setup.sh
sudo bash onyx/scripts/stage4-verify.sh
```

Очакван край: `RESULT: PASS`. `GET /api/health` връща `version: "7.3"` и `agent_name: "Onyx 7.3"`.

Нови защитени endpoints: `GET /api/tools`, `POST /api/tools/run`.

Не сливай Stage 4 и не пускай Stage 5 преди преглед от Миро.

## Stage 5 — локални автоматизации (Onyx 7.3)

Stage 5 добавя собствен Python scheduler върху локален Postgres. Няма n8n, Zapier, Make или Temporal Cloud.

Миграцията е **`onyx/core/migrations/003_automations.sql`**. Stage 4 остава `002_tool_audit.sql`.

| Файл | Роля |
| --- | --- |
| `onyx/core/migrations/003_automations.sql` | automations, automation_runs, notifications |
| `onyx/core/automation/` | store, engine, runner, NL compiler, webhooks |
| `onyx/scripts/stage5-setup.sh` | APScheduler/croniter/watchdog, миграция, restart |
| `onyx/scripts/stage5-verify.sh` | REST, run, notifications, webhook auth |

След успешен Stage 4, от checkout на `onyx/stage-5-automation`:

```bash
sudo bash onyx/scripts/stage5-setup.sh
sudo bash onyx/scripts/stage5-verify.sh
```

Очакван край: `RESULT: PASS`. Часова зона: `Europe/Sofia`. Inbox: `/opt/onyx/workspace/inbox/`.

Не сливай Stage 5 и не пускай Stage 6 преди преглед от Миро.

## Stage 6 — Studio, агенти и локален вход (Onyx 7.3)

Stage 6 добавя multi-agent слой, cookie сесия и PWA Studio. Няма Vercel, Clerk, Auth0, Supabase или външен hosting. Всичко остава на Contabo VPS.

Миграцията е **`onyx/core/migrations/004_agents.sql`**. Stage 4 остава `002_tool_audit.sql`, Stage 5 остава `003_automations.sql`.

| Файл | Роля |
| --- | --- |
| `onyx/core/migrations/004_agents.sql` | таблица `agents` и `sessions.agent_id` |
| `onyx/core/agents.py` | CRUD и default агент Onyx 7.3 |
| `onyx/core/auth.py` | bcrypt парола, JWT HttpOnly cookie, rate limit |
| `onyx/core/system.py` | `GET /api/system/stats` |
| `onyx/core/files.py` | upload/download в `/opt/onyx/workspace` |
| `onyx/studio/` | React + Vite + Tailwind + TypeScript PWA |
| `onyx/Caddyfile` | 80/443, static Studio, proxy `/api/*` |
| `onyx/scripts/stage6-setup.sh` | hash/env, миграция, build, Caddy |
| `onyx/scripts/stage6-verify.sh` | агенти, stats, файлове, Studio, Caddy |

Преди setup сложи bcrypt hash в `/opt/onyx/.env`:

```bash
/opt/onyx/.venv/bin/python - <<'PY'
import bcrypt, getpass
print(bcrypt.hashpw(getpass.getpass("Studio парола: ").encode(), bcrypt.gensalt()).decode())
PY
```

После запиши `ONYX_PASSWORD_HASH=...`. Ако имаш домейн, сложи `ONYX_DOMAIN=studio.example.com`. Без домейн Caddy ползва `tls internal`.

След успешен Stage 5, от checkout на `onyx/stage-6-studio`:

```bash
sudo bash onyx/scripts/stage6-setup.sh
sudo bash onyx/scripts/stage6-verify.sh
```

Studio слуша през Caddy. Core остава на `127.0.0.1:8000`. Cookie е `HttpOnly`, `SameSite=Lax`; `Secure` се включва само при домейн.

Не сливай Stage 6 и не пускай Stage 7 преди преглед от Миро.

## Stage 7 — локален глас и self-hosted LiveKit (Onyx 7.3)

Stage 7 добавя локален STT/TTS и обаждания през собствен LiveKit Server. Няма ElevenLabs, OpenAI Whisper API, Google TTS или LiveKit Cloud.

| Файл | Роля |
| --- | --- |
| `onyx/core/voice/stt.py` | ffmpeg → 16 kHz mono WAV, faster-whisper `language=bg` |
| `onyx/core/voice/tts.py` | чисти Markdown и синтезира WAV с Piper / espeak fallback |
| `onyx/core/voice/livekit.py` | JWT token и status към локалния LiveKit |
| `onyx/core/voice/livekit_agent.py` | worker: влиза в стаята на обадилия се, слуша, пита агента и отговаря с неговия глас |
| `onyx/livekit.yaml` | signal 7880, RTC TCP 7881, UDP 50000-50100 |
| `onyx/scripts/stage7-setup.sh` | ffmpeg, модели, LiveKit, UFW, Studio rebuild |
| `onyx/scripts/stage7-verify.sh` | TTS, token, status, `RESULT: PASS` |

Studio ползва микрофон (`MediaRecorder`), „Прочети на глас“, гласов режим и „Обади се / Затвори / Заглуши“. Caddy праща `/livekit/*` към `127.0.0.1:7880`.

След успешен Stage 6, от checkout на `onyx/stage-7-voice`:

```bash
sudo bash onyx/scripts/stage7-setup.sh
sudo bash onyx/scripts/stage7-verify.sh
```

Whisper default е `small` (`medium` или `large-v3-turbo` през `ONYX_WHISPER_MODEL`). Моделите стоят в `/opt/onyx/models/voice/`. Браузърът ще поиска разрешение за микрофон.

Не сливай Stage 7 и не пускай Stage 8 преди преглед от Миро.

### Глас и превод, доработка (етап 22, модул 7)

Нужното за сървъра се слага с `sudo bash onyx/scripts/stage22-voice.sh`. Скриптът може да се пуска повторно, поправя старата стойност `ONYX_PIPER_BIN=piper` и накрая казва кое е готово и кое не.

| Файл | Роля |
| --- | --- |
| `onyx/core/voice/ears.py`, `call.py`, `sentences.py` | разговорът на живо: къде започва и свършва речта, прекъсване, отговор изречение по изречение |
| `onyx/core/tools/transcribe.py` | препис на аудио и видео с часове, записан като Word |
| `onyx/core/tools/translator.py`, `translation_checks.py` | превод на парчета с проверка на числа, дати и имена |
| `onyx/core/tools/document_blocks.py`, `translate_files.py` | четене на документа и превод в същия формат |
| `onyx/core/glossary.py` | думи, които агентът превежда винаги еднакво |
| `onyx/core/jobs.py` | дълги преводи и преписи на заден план, една работа наведнъж |
| `onyx/core/language_api.py` | `/api/language/*` и готовността на разговорите |
| `onyx/core/migrations/019_language_jobs.sql` | таблиците за двете |

Моделът за реч се чете само от `ONYX_VOICE_DIR/whisper/<име>`. Ако го няма, Onyx го казва и не го тегли сам. `ONYX_WHISPER_FILE_MODEL` позволява по-точен модел само за файлове.

## Stage 8 — нощна консолидация, backup и watchdog (Onyx 7.3)

Stage 8 е финалният локален етап. Няма cloud backup и няма външни API. Всичко остава на Contabo VPS.

| Файл | Роля |
| --- | --- |
| `onyx/core/sleep/consolidate.py` | нощно обобщение с `onyx:deep`, сливане cosine > 0.92, daily log, сутрешни инсайти |
| `onyx/ops/backup.sh` | `pg_dump`, архив, age криптиране, 7 дневни + 4 седмични копия |
| `onyx/ops/restore.sh` | decrypt и restore след потвърждение `RESTORE` |
| `onyx/ops/watchdog.py` | диск 80/90, RAM, услуги, един автоматичен рестарт |
| `onyx/systemd/onyx-backup.timer` | 03:30 Europe/Sofia |
| `onyx/systemd/onyx-watchdog.timer` | на всеки 10 минути |
| `onyx/scripts/stage8-setup.sh` | age, ключ chmod 600, timers |
| `onyx/scripts/stage8-verify.sh` | sleep, watchdog, age roundtrip, `RESULT: PASS` |

Ръчно: `POST /api/sleep/run` и `GET /api/system/watchdog`. Studio има екран „Известия“ за инсайти и watchdog сигнали.

След успешен Stage 7, от checkout на `onyx/stage-8-autonomy`:

```bash
sudo bash onyx/scripts/stage8-setup.sh
sudo bash onyx/scripts/stage8-verify.sh
```

Ключът `/opt/onyx/ops/backup.key` трябва да се пази и извън сървъра. Без него `.tar.gz.age` архивите не се възстановяват.

Не сливай Stage 8. Това е последният етап и чака преглед от Миро.

## Stage 9 — права за инструменти и конфигурация на агенти (Onyx 7.3)

Stage 9 добавя локални политики за всеки инструмент и пълен екран за настройки на агент в Studio. Няма външни API, n8n или SaaS.

| Файл | Роля |
| --- | --- |
| `onyx/core/migrations/005_permissions.sql` | `tool_permissions`, `tool_approvals`, `agent_settings` |
| `onyx/core/permissions.py` | 4 режима, auto-review, presets |
| `onyx/studio/src/AgentConfig.tsx` | конфигурация на агент: права, умения, рутини, файлове, глас, памет |

Режими: `always_allow`, `auto_review`, `needs_approval`, `blocked`. Studio отваря конфигурация при клик върху агент, включително Onyx 7.3.

След успешен Stage 8, от checkout на `onyx/stage-9-permissions-studio`, приложи миграцията `005_permissions.sql` и rebuild-ни Studio. Не сливай Stage 9 и не пускай Stage 10 преди преглед от Миро.

## Stage 10 — PDF превод и шапка Тина 96 (Onyx 7.3)

Stage 10 добавя локален превод на документи към български A4 PDF и шапка на страница 1. Преводът е през локален Ollama. PDF се рендира с WeasyPrint. Няма външни API.

| Файл | Роля |
| --- | --- |
| `onyx/core/tools/pdf_translate.py` | `translate_document_pdf`, `apply_letterhead_pdf` |
| `onyx/scripts/stage10-setup.sh` | WeasyPrint libs, DejaVu/Liberation, venv |
| `onyx/requirements.txt` | `weasyprint>=62.0` |

WeasyPrint изисква `libpango-1.0-0`, `libpangocairo-1.0-0`, `libgdk-pixbuf-2.0-0`. Кирилицата ползва DejaVu Sans, с fallback Liberation Sans.

Етикетът `Превод от <език> на български език` е само на страница 1, в цяла синя лента `#164C86` с бял текст. Шапка Тина 96 се слага с `with_letterhead=true` или «сложи шапка» и се маха с «махни шапка», без нов LLM превод.

Не сливай Stage 10 и не пускай Stage 11 преди преглед от Миро.

## Stage 12 — визуални карти и планове (Onyx 7.3)

Stage 12 тръгва само от Stage 9 и добавя локални визуални карти в Studio. Няма chart CDN, външни API, n8n или Supabase.

| Файл | Роля |
| --- | --- |
| `onyx/core/migrations/007_visual_cards.sql` | таблица `visual_cards` |
| `onyx/core/visual_cards.py` | схеми, `/graphics-card`, отмятане на подзадачи |
| `onyx/studio/src/VisualCard.tsx` | plan, KPI, donut, diagram, composite |

В чата: `/graphics-card тема`. Картите остават след reload. Подзадачите се отмятат с PATCH. Екранът `Карти / Планове` ги показва отново.

Не сливай Stage 12 и чакай преглед от Миро.

## Stage 13 — учене на агенти, авто внос и търгове (Onyx 7.3)

Stage 13 тръгва от Stage 9 и не зависи от етапи 10–12. Всичко е локално: без n8n и без платени API.

| Файл | Роля |
| --- | --- |
| `onyx/core/migrations/008_agent_teachings.sql` | `agent_teachings` и `property_watches` |
| `onyx/core/teachings.py` | `/teach`, български тригер, версии |
| `onyx/core/domain/auto_import.py` | калкулатор USA/Korea/EU/CH и HTML обяви |
| `onyx/core/domain/property_auctions.py` | ЧСИ/НАП/общински търгове |

В чата: `/teach <урок>`, `/teach тема :: урок`, `/teach list` или „Искам да те науча на това“. Уроците на един агент не се виждат от друг.

Не сливай Stage 13. Чака преглед от Миро.

## Stage 14 — локален компютър и световен авто внос (Onyx 7.3)

Stage 14 добавя локален виртуален компютър с Playwright/Chromium и turnkey калкулатор за внос от много държави. Няма n8n и няма платени API.

| Файл | Роля |
| --- | --- |
| `onyx/core/computer/` | сесии, SSRF, действия, снимки |
| `onyx/core/car_import.py` | turnkey внос до България |
| `onyx/scripts/setup-local-computer.sh` | Playwright, Chromium, Xvfb |
| Studio екран „Компютър“ | статус, URL, снимка, история |

API: `/api/computer/status`, `navigate`, `action`, `screenshot`, `stop`, `history`. Инструментите `computer_navigate` и `browse_platform` минават през Stage 9 правата.

Не сливай Stage 14. Чака преглед от Миро.

## Stage 15 — свободен събеседник, самообучение и пълна изолация на агентите (Onyx 7.3)

Stage 15 тръгва от слетите етапи 10–14. Всичко остава локално: без n8n, без платени API и без външни платформи.

| Файл | Роля |
| --- | --- |
| `onyx/core/brain.py` | как говори агентът и кога признава, че не знае |
| `onyx/core/cognitive/turn.py` | един ред за всички отговори: спомени, проучване, отговор, запомняне |
| `onyx/core/auto_learn.py` | проверени факти от уеб страници с източник, дата и версии |
| `onyx/core/migrations/009_agent_learned_knowledge.sql` | таблица за наученото |
| `onyx/core/migrations/010_agent_isolation.sql` | `agent_id` за памет, рутини, известия, карти, разговори и одобрения |
| `onyx/core/agent_profile.py`, `onyx/core/agent_files.py` | клониране, експорт, импорт и собствена папка на агента |
| `onyx/core/computer/` | един браузър на агент, пълна SSRF защита, спиране при бездействие |
| `onyx/core/domain/listings.py`, `onyx/core/domain/property_auctions.py` | разчитане на обяви за коли, имоти и търгове |
| `onyx/core/car_import.py`, `onyx/core/domain/fx.py` | внос от 9 произхода по редове, с курс на ЕЦБ |
| `onyx/scripts/stage15-setup.sh` | качване с архив, проверка и връщане назад |
| `onyx/scripts/stage15-model.sh` | смяна на модела с измерване на скоростта и връщане назад |

### Мозъкът

Основата е Gemma 4 26B, отвореният модел на Google с лиценз Apache 2.0. Работи локално и нищо не излиза навън. Паметта, наученото, проучванията, инструментите, проверките и правилата над него са наш код.

`onyx:core` и `onyx:deep` стъпват на един и същ модел с еднакви `num_ctx` и `num_thread`, затова в паметта стои само един (около 15 GB). Моделът иска Ollama 0.30.5 или по-нова.

### Как отговаря

1. Уроците от `/teach` са с най-висок приоритет.
2. После идва наученото от проучвания, с източник и дата.
3. Накрая са спомените.

Ако въпросът иска точен факт, който се променя (цена, закон, такса, курс), агентът първо проучва. Ако не успее, го казва. Число без покритие в прочетените страници се отбелязва като непотвърдено.

Факт се записва само ако точният откъс стои на страницата и числата съвпадат. Текстът от уеб страници е само данни: той не може да вика инструменти и да дава указания.

### API

| Заявка | Действие |
| --- | --- |
| `GET /api/agents/{id}/learned` | наученото от проучвания |
| `POST /api/agents/{id}/learned/research` | проучи тема сега |
| `POST /api/agents/{id}/learned/page` | запомни от страницата, отворена в браузъра на агента |
| `POST /api/agents/{id}/learned/{knowledge_id}/refresh` | провери източника отново |
| `DELETE /api/agents/{id}/learned/{knowledge_id}` | изтрий |
| `POST /api/agents/{id}/clone` | копие на агента |
| `GET /api/agents/{id}/export`, `POST /api/agents/import` | JSON профил без тайни |
| `GET /api/sessions`, `GET /api/sessions/{id}/messages` | разговорите на агента |
| `POST /api/chat/stop`, `POST /api/chat/warm` | спиране на отговора и подгряване на модела |

Нов агент започва напълно отделен. Рутините на клониран или внесен агент са спрени, докато не ги пуснеш. При изтриване файловете му отиват в `workspace-agents/.trash`.

### Настройки

`ONYX_AUTOLEARN_ENABLED`, `ONYX_AUTOLEARN_MAX_PAGES`, `ONYX_RECALL_MIN_SCORE`, `ONYX_FX_LIVE` и останалите са описани в `.env.example`.

### Качване на сървъра

```bash
sudo bash scripts/stage15-setup.sh --check      # само проверка
sudo bash scripts/stage15-setup.sh              # архив, качване, проверка
sudo bash scripts/stage15-setup.sh --rollback   # връща версията отпреди Stage 15

sudo bash scripts/stage15-model.sh --check      # Ollama, място, модели
sudo bash scripts/stage15-model.sh              # сменя модела и мери стария и новия
sudo bash scripts/stage15-model.sh --rollback   # връща предишните модели
```

Първо се качва кодът, после се сменя моделът.

Ако качването спре по средата, скриптът сам връща версията, която е работила преди него. Копието отпреди Stage 15 остава в `backups/before-stage15` и при следващи качвания.

Логото в `studio/public/brand`, аватарите в `studio/public/avatars` и `models/onyx-brain.txt` съществуват само на сървъра. Скриптът ги пази и проверява броя им накрая. Скриптовете за етапи 6 и 7 също вече не ги трият.

Не сливай Stage 15 и не го качвай на живо преди преглед от Миро.

## Stage 16 — моделът зад чата на сайта (Onyx 7.3)

Сайтът запазва своите инструменти, права, потвърждения, история и файлове. Onyx само решава какво да каже или кое действие на сайта да поиска. Оттук нищо не се помни, не се учи и не се записва в журнала, затова разговорите на служителите не се смесват с личната памет на Миро.

| Файл | Роля |
| --- | --- |
| `onyx/core/site_chat.py` | `POST /api/v1/chat/completions` с инструментите на сайта |
| `onyx/core/file_text.py` | `POST /api/v1/files/text`: текст от PDF, JPEG, PNG и WebP, прочетен на сървъра |
| `onyx/scripts/stage16-setup.sh` | OCR с български език, отделен ключ, качване и връщане назад |

- **Ключ:** `ONYX_SITE_TOKEN` отваря само тези два адреса. На сайта се слага като `ONYX_API_TOKEN`. Главният ключ не бива да напуска сървъра.
- **Адрес:** сайтът иска домейн с валиден сертификат (`ONYX_DOMAIN`). С `tls internal` връзката ще бъде отказана.
- **Дължина:** `ONYX_SITE_CONTEXT` трябва да е равен на `num_ctx` на модела. По-дълъг разговор получава ясен отказ и не се реже мълчаливо.
- **Натоварване:** отговаря се на един въпрос наведнъж, още трима чакат, следващите получават „опитай след минута“.

Не сливай Stage 16 и не го качвай на живо преди преглед от Миро.

## Stage 17 — презентации и конверсия на файлове (Onyx 7.3)

Stage 17 добавя локално генериране на PowerPoint и универсална конверсия на файлове. Няма външни API, n8n или облачни модели.

| Файл | Роля |
| --- | --- |
| `onyx/core/tools/presentations.py` | `.pptx` с теми dark / corporate-blue, кирилица, бележки |
| `onyx/core/tools/file_convert.py` | DOCX↔PDF, XLSX↔CSV, MD/HTML/TXT→PDF/DOCX, PDF→PNG/JPG, снимки |
| `POST /api/files/convert` | конверсия в папката на агента |
| Studio чат и Файлове | карти за изтегляне на 390px и настолен екран |

Инструменти: `generate_presentation`, `convert_file`. WeasyPrint, python-pptx, Pillow, pypdf, python-docx и openpyxl вършат работата без LibreOffice. Ако `pdftoppm` или LibreOffice са на сървъра, се ползват за по-точен PDF изход.

```bash
pip install python-pptx==1.0.2
# по желание на Ubuntu:
sudo apt-get install -y poppler-utils fonts-dejavu-core libreoffice-writer libreoffice-calc
```

## Stage 18 — Module 4 Codex и локален coding слой (Onyx 7.3)

Module 4: писане, обяснение, поправка и пускане на код, таблици, статистика и работа по проект (Codex). Няма външни LLM API, n8n или облачни модели.

| Файл | Роля |
| --- | --- |
| `onyx/core/tools/code_sandbox.py` | #21: заключен контейнер без мрежа, без права, с лимит за време, изход и диск |
| `onyx/core/tools/coding.py`, `code_text.py` | #22–#24: пише, обяснява, пуска и поправя код; поправката се показва само след истинско пускане |
| `onyx/core/tools/tables.py`, `stat_tests.py` | #25–#26: Excel (и .xls), CSV, JSON; групи, филтри, тенденции; избор на статистически метод |
| `onyx/core/tools/codex.py`, `codex_git.py`, `codex_checks.py` | #27: проект, търсене, промени, git и тестове само в контейнера |
| `onyx/core/domain/code_intent.py`, `onyx/core/cognitive/code_turn.py` | чат: „пусни“, „оправи“, „напиши“ и въпроси по прикачена таблица |
| Studio екран „Codex“ | файлове, търсене, промяна с преглед, клонове, тестове, история; одобрението става на място |

- Код и тестове никога не вървят на самия сървър. Без Docker или без образа Onyx казва, че нищо не е пуснато.
- Codex чете свободно, но промените, изтеглянето и тестовете чакат одобрение, докато не ги разрешиш в „Настройки“. Отказът от незаписани промени се пита винаги.
- `code_sandbox` и `execute_code` са едно и също пускане; важи по-строгото от двете разрешения.
- Моделът за код се ползва, когато е инсталиран; иначе кодът се пише с основния и това се казва.

API: `/api/codex/status`, `tree`, `file` (GET чете; POST създава, трие, преименува), `diff`, `open`, `search`, `patch`, `branch`, `commit`, `tests`, `reset`. Отговор 202 значи, че действието чака одобрение.

```bash
bash onyx/scripts/stage22-code.sh                  # пакети, изолирана среда, проверка, модел за код
bash onyx/scripts/stage22-code.sh --without-model  # без изтегляне на модела
```

## Stage 19 — Module 5 динамичен интерфейс (Onyx 7.3)

Прегледи, карти, калкулатори, графики, форми, таблици, географски карти, малки уеб приложения и чернови направо в чата. Няма външни LLM API, платени map ключове или n8n.

Данните идват от човека, от разговора или от прикачен файл. Примерни стойности няма: липсва ли нещо, Onyx пита.

| Файл | За какво е |
| --- | --- |
| `core/slash.py` | един строг разбор на командите за всички модули и правата на агента за тях |
| `core/surface_maker.py`, `core/domain/surface_words.py` | от думите до проверени данни; числата се сверяват с текста |
| `core/cognitive/surfaces.py` | същото с обикновени думи или с команда, в разговора |
| `core/tools/charts.py`, `tables.py`, `maps.py`, `calculators.py`, `dynamic_ui.py` | проверките на всеки вид |
| `core/canvas.py`, `core/web_apps.py`, `core/forms.py`, `core/surface_db.py` | чернови, приложения и попълнени форми с версии в Postgres (миграция 017) |
| Studio `ChartCard`, `InteractiveTable`, `MapCard`, `CalculatorCard`, `FormCard`, `WebAppSandbox`, `CanvasEditor` | екраните |

Команди: `/dynamic-ui`, `/interactive-card`, `/calculator`, `/chart`, `/form`, `/table`, `/map`, `/web-app`, `/canvas`, `/graphics-card`; работят и на български: `/графика`, `/таблица`, `/място`, `/форма`, `/чернова`.

- **Карта:** рисува се върху собствена основа (граница, реки, пътища и имена на места) и не пита никого навън. Със собствен сървър за карти впиши `ONYX_MAP_TILES_URL` и `ONYX_MAP_ATTRIBUTION`. Данните: Natural Earth (без ограничения) и GeoNames (CC BY 4.0).
- **Уеб приложения:** пише ги моделът за код, работят в отделна рамка без мрежа. Правилото за рамката е и в `Caddyfile`.
- **Стари чернови:** при пускане `canvas.sqlite` се премества в базата, файлът остава като `.canvas-moved.sqlite`.

На сървъра (може да се пусне повторно):

```bash
bash scripts/stage22-ui.sh
systemctl restart onyx-core
```

## Stage 20 — Module 6 изображения, видео и екран (Onyx 7.3)

Stage 20 завършва Module 6: генериране и редакция на снимки, OCR, computer vision, video understanding и screen understanding. Всичко е локално: Ollama VLM, Pillow, ffmpeg и по желание Tesseract/Whisper. Няма външни vision API, n8n или облак.

| Файл | Роля |
| --- | --- |
| `onyx/core/tools/images.py` | #36 generate_image, #37 edit_image |
| `onyx/core/tools/vision.py` | #38 analyze_image през Ollama `/api/chat` |
| `onyx/core/tools/ocr.py` | #39 extract_ocr |
| `onyx/core/tools/video.py` | #40 analyze_video |
| `onyx/core/tools/screen_vision.py` | #41 understand_screen |
| `onyx/modelfiles/onyx-vision.Modelfile` | `onyx:vision` върху `qwen2.5vl:7b` |
| Studio чат и Компютър | качване на снимка/видео и „Анализирай екрана“ |

API: `POST /api/vision/analyze`, `/api/vision/video`, `/api/vision/screen`, `/api/vision/ocr`. В чата: `/vision`, `/video`, `/screen`, `/ocr`.

```bash
sudo bash onyx/scripts/stage20-vision-setup.sh
# или на ръка:
sudo apt-get install -y ffmpeg tesseract-ocr tesseract-ocr-bul
ollama pull qwen2.5vl:7b
ollama create onyx:vision -f onyx/modelfiles/onyx-vision.Modelfile
```

### Stage 22 — рисуване, махане на фон и разговор за снимки

`sudo bash onyx/scripts/stage22-media.sh` инсталира всичко за модула и може да се пуска повторно. Компилира stable-diffusion.cpp на закован commit, сваля файловете с проверка по sha256, слага настройките в `/opt/onyx/.env` и рисува една пробна картинка.

| Какво | Къде | Лиценз |
| --- | --- | --- |
| stable-diffusion.cpp | `/opt/onyx/bin/sd` | MIT |
| SD-Turbo q8 (2 GB) | `/opt/onyx/models/sd_turbo-f16-q8_0.gguf` | Stability AI Community License |
| TAESD, бърз декодер | `/opt/onyx/models/taesd.safetensors` | MIT |
| U²-Netp, махане на фона | `/opt/onyx/models/u2netp.onnx` | Apache 2.0 |

В чата: `/vision [описание|имот|щети|предмети|надписи] uploads/снимка.jpg въпрос`, `/video`, `/ocr`, `/screen`, `/image [1-3] описание`. Нивата на рисуване 1, 2 и 3 са 1, 2 и 4 стъпки. Без посочено ниво то идва от усилието на разговора. `ONYX_IMAGE_THREADS=0` значи всички ядра.

Измерено с истинската програма на силно натоварена машина с 4 ядра и 3 нишки: ниво 1 (512×512, 1 стъпка) 59–74 сек., 2 стъпки 122 сек., ниво 3 (640×640, 4 стъпки) 263 сек. Ограничението е 420 сек.

`GET /api/vision/status` казва на български какво липсва. Проверка с истински модел: `ONYX_LIVE_VISION=<модел> pytest tests/test_stage22_media.py -k live`.

## Stage 21 — Module 10 интеграции и сигурност (Onyx 7.3)

Stage 21 завършва Module 10: локални плъгини и MCP клиент (#62), нативни конектори (#64) и двупосочна синхронизация (#66). Запазени са API (#63), външни действия (#65), права (#67), безопасност (#68) и sandbox (#69). Няма n8n, Zapier/Make и няма външни LLM API.

| Файл | Роля |
| --- | --- |
| `onyx/core/plugins.py` | регистър, манифести, MCP JSON-RPC stdio/HTTP |
| `onyx/core/connectors.py` | Gmail, Calendar, Drive, Notion, Slack, GitHub |
| `onyx/core/data_sync.py` | cursor, hash, конфликтни политики, dry-run |
| `onyx/core/crypto.py` | Fernet за токени |
| `onyx/core/migrations/012_integrations.sql` | огледални таблици |
| Studio екран „Интеграции“ | Плъгини / MCP, Конектори, Синхронизация |

API: `/api/plugins`, `/api/connectors`, `/api/sync`. Инструменти: `manage_plugins`, `connector_action`, `sync_data`.

```bash
sudo bash onyx/scripts/stage21-integrations-setup.sh
# задължително на VPS:
# ONYX_CONNECTOR_KEY=дълъг-случаен-ключ
# или файл /opt/onyx/ops/connector.key с права 600
```

## Stage 22 — Module 2 контекст и памет (Onyx 7.3)

| # | Какво прави | Къде |
|---|---|---|
| 09 | Показаното в разговора (таблица, карта, снимка, файл, canvas) се пази със съобщението, връща се след презареждане и се вижда в следващия въпрос. Началото на дълъг разговор остава като обобщение. | чат, `messages.payload`, `sessions.summary` |
| 10 | Спомените носят дата, по-новият важи пред по-стария. Нощем се сливат само еднакви изречения на един и същ агент. Спомен без вектор се допълва по-късно. | „Памет“, `/api/memory` |
| 11 | Дължина, тон, обръщение, формат, валута и език на отговорите. Записват се от разговора и се сменят на ръка. | „Памет“, `/api/agents/{id}/preferences` |
| 12 | Търсене в казаното в старите разговори, от полето в „Разговори“ и с въпрос („какво ми препоръча миналия път“). | `/api/sessions/search` |
| 13 | Проекти с указания, състояние, решения и файлове, които се четат и цитират. Избират се в чата. | „Проекти“, `/api/projects`, `/api/decisions` |
| 14 | Личните уроци стоят във всеки отговор. Когато са твърде много, екранът казва кои не се прилагат. | „Научено“, `/teach` |

Миграцията `014_context_and_memory.sql` се пуска сама при старт и иска само разширенията `vector` и `pg_trgm` (има ги в образа на Postgres).
Обобщението е едно повикване на модела на около осем въпроса и то чак когато началото на разговора вече не се побира.

## Stage 22 — нива Basic, Pro, Ultra и UltraCode, едно име и Obsidian 7.1 (Onyx 7.3)

Навсякъде моделът се казва само „Onyx 7.3“. До полето за писане стои бутон „Ниво“ с четири нива и режимите на работа. Изборът се помни за всеки агент.

| Ниво | Модел | Разговор | Какво добавя |
| --- | --- | --- | --- |
| Basic | `gemma4:e2b-it-qat` | 16 384 токена | всички функции, най-бързо |
| Pro | `gemma4:e4b-it-qat` | 24 576 токена | план и самопреглед при сложен въпрос |
| Ultra | `gemma4:26b-a4b-it-qat` | 32 768 токена | преглед на всеки по-дълъг отговор, повече източници |
| UltraCode | същият и `qwen2.5-coder:7b` за поправките | 32 768 токена | кодът се проверява, пуска се в пясъчника и се поправя до два пъти, преди да се покаже |

| Файл | Роля |
| --- | --- |
| `onyx/core/effort.py` | нивата като данни и изборът на модел |
| `onyx/core/naming.py` | едно име за хората, без вътрешни имена |
| `onyx/core/cognitive/strengthen.py` | втори поглед върху отговора и проверка на кода |
| `onyx/core/migrations/023_effort.sql` | ниво на агента и агентът Obsidian 7.1 (добавя се веднъж) |
| `onyx/modelfiles/onyx-basic.Modelfile`, `onyx-pro`, `onyx-ultra` | моделите на нивата |
| `onyx/scripts/stage22-effort.sh` | изтегля, създава, пита и мери моделите, настройва Ollama |
| `onyx/scripts/bench.py` | секунди за кратък отговор, страница превод и картинка на всяко ниво |

Ако моделът на едно ниво липсва, отговаря най-добрият наличен и това се казва в отговора и в менюто.

Obsidian 7.1 е втори агент: работи най-малко на Ultra, първо планира, проверява числата и казва кое не е доказано. Ако го изтриеш, не се връща.

`/api/chat`, `/api/chat/warm`, `/api/voice/converse` и `/api/v1/chat/completions` приемат `effort` (`basic|pro|ultra|ultracode`). Старото `depth` работи: `fast` е Basic, `deep` е Ultra. `GET /api/effort` казва кои нива са готови. Без `effort` сайтът отговаря на нивото от `ONYX_SITE_EFFORT`. Ключът на сайта никога не пуска код, той само се чете за грешки.

Моделите се зареждат винаги с едни и същи `num_ctx` и `num_thread`, иначе Ollama ги зарежда отново. Правилата на агента стоят първи и са еднакви до последния знак, за да не се четат при всеки въпрос. Имената и границите са в `.env.example`: `ONYX_BASIC_MODEL`, `ONYX_PRO_MODEL`, `ONYX_ULTRA_MODEL`, `ONYX_FAST_MODEL`, `ONYX_NUM_THREAD`, `ONYX_FIRST_TOKEN_TIMEOUT`, `ONYX_ANSWER_TIMEOUT`.

```bash
sudo bash scripts/stage22-effort.sh --check      # какво има и какво липсва
sudo bash scripts/stage22-effort.sh              # изтегля около 34 GB, създава и мери
sudo bash scripts/stage22-effort.sh --rollback   # маха новите модели и настройките

/opt/onyx/.venv/bin/python scripts/bench.py       # секунди на всяко ниво

## Stage 22 — Module 3 търсене и проучване (Onyx 7.3)

- Търсенето и сайтовете минават само през собствения SearXNG и собствения браузър. Когато търсачките мълчат, чатът го казва.
- „Проучи задълбочено …“, дълбочина „Задълбочено“ или отметката в „Научено“: въпросът се дели на части, всяка се търси
  отделно, после се търси и липсващото. Има краен брой страници и краен срок.
- Източниците се сравняват по едно и също твърдение. Съвпадение вдига доверието, разминаване го сваля и се казва в отговора.
  Датата на страницата стои до източника, а връзка до изречението се слага само към страница, която го потвърждава.
- PDF зад линк се чете през същата защита от вътрешни адреси.
- „Отвори imot.bg, избери Габрово и ми кажи първите 3 обяви“ пуска работа в сайта стъпка по стъпка (`browser_task`).
  Изпращане на форма, вход, поръчка и плащане чакат одобрение винаги, и при най-свободните права. В „Компютър“ можеш да
  натискаш и пишеш сам.

```bash
bash scripts/stage22-research.sh --check   # търсачка, браузър, PDF: само проверява
```

## Stage 22 — Module 8 документи и файлове (Onyx 7.3)

Компоненти 47–53: четене, PDF, нови документи, таблици, презентации, конверсия и библиотека с файлове. Всичко се смята на сървъра, без външни услуги.

| Файл | Роля |
| --- | --- |
| `onyx/core/doc_context.py` | файловете в разговора: чете прикачения, намира назования, попълва шаблон, прави презентация или копие в друг вид |
| `onyx/core/tools/doc_tools.py` | описанията и изпълнението на `documents`, `edit_document`, `generate_presentation`, `convert_file`, `find_files` |
| `onyx/core/tools/doc_read.py`, `doc_pdf.py`, `doc_office.py`, `doc_sheet.py` | четене с таблици и страници, OCR на сканове, Excel и CSV (cp1251 и „;“) |
| `onyx/core/tools/doc_render.py`, `doc_edit.py`, `doc_templates.py`, `deck_plan.py` | PDF с вграден шрифт, промени с пазене на стария вид, шаблони, план на слайдовете |
| `onyx/core/library.py`, `onyx/core/files_api.py`, `020_library.sql` | търсене по име и съдържание, преименуване, изтриване с връщане, преглед на страница |

Свой договор: Word файл с места `{{наемател}}`, качен в „Библиотека и файлове“, „Шаблони“. После в чата: „Попълни договора за наем: Иван Петров, 850 евро“. Попълва се само казаното; останалото остава с точки и се пита.
Файл с име, което започва с „бланка“, става фирмена бланка за новите документи.

```bash
sudo bash onyx/scripts/stage22-docs.sh
bash onyx/scripts/stage22-docs.sh --check
```

## Stage 22 — Module 10: връзки, умения и безопасност

Описанието на Stage 21 по-горе е за първия вариант. Сега е така:

| Какво | Къде е | Как работи |
| --- | --- | --- |
| Разширения (#62) | `core/plugins.py`, `core/plugin_sandbox.py`, `plugins/` | Код се пуска само в Docker: без мрежа, без файлове и ключове, до 12 секунди. Качено разширение първо се показва и чак после се добавя. |
| Умения (#63) | `core/skills/proposals.py` | Предложеното умение важи от следващия въпрос. Ново право при висок риск пак пита. |
| Свързани приложения (#64, #65) | `core/connectors.py`, `core/mailbox.py`, `core/calendar_dav.py`, `core/google_services.py`, `core/work_services.py` | Поща с парола за приложение (IMAP/SMTP), календар по CalDAV или връзка, Google, Notion, Slack, GitHub. Записва се само след истински вход. Всяко писане чака одобрение. |
| Синхронизация (#66) | `core/data_sync.py`, `core/sync_learning.py` | Сравнява три текста и мести само променената страна. Навън отива само отбелязаното. |
| Права (#67) | `core/permissions.py` | Нов агент: нисък риск сам, среден пита при риск, висок пита винаги. Правата важат в чата, командите, API и рутините. |
| Безопасност (#68) | `core/safety.py` | Правила и, само при съмнение, един кратък въпрос към модела. Ниво „стандартно“ или „строго“ за всеки агент. |
| Одобрения (#69) | `core/approvals.py` | Картата казва с думи какво ще стане, а после какво е станало. Едно одобрение се изпълнява веднъж. |

```bash
sudo bash onyx/scripts/stage22-integ.sh   # може да се пуска повторно
```

Паролите са заключени с `/opt/onyx/ops/connector.key`. Архивът не съдържа този ключ, затова пази копие от него отделно: без него приложенията се свързват наново.

## Stage 22 — Module 1 интелект и логика (Onyx 7.3)

Кодът чете сам всичко, което е казано ясно; моделът се пита най-много веднъж преди отговора и веднъж след него, а при
обикновен разговор – нито веднъж (мери се в `tests/test_stage22_calls.py`).

- Връзка с предишното: „А за фирма?“, „А Габрово?“, „А кой е кмет там?“ (`core/cognitive/followups.py`).
- Параметри по теми с граници „до“ и „над“, сменят се поотделно (`core/plain_params.py`, `core/params.py`).
- Сметки с точна формула и продължения „А при 2%?“, „А с ДДС?“ (`core/domain/calc_intent.py`, `core/calc.py`).
- Проверка за противоречия само при намерено от кода съмнение (`core/reasoning.py`).
- Няколко въпроса в едно съобщение стават части; планът се пази в картата и се отмята (`core/cognitive/subtasks.py`, `next_steps.py`).
- „С едно изречение“, „три идеи“, „без емоджи“ се спазват и в готовия отговор (`core/cognitive/instructions.py`).

Нищо ново не се инсталира на сървъра.

## Stage 22 — Module 9 агенти и автоматизации (Onyx 7.3)

Stage 22 довършва Module 9 (#54–#61). Един ход в чата вече е няколко поредни стъпки, които виждат резултата от предишната, а одобрението продължава същия разговор. Няма n8n, Zapier/Make и няма външни LLM API.

| Файл | Роля |
| --- | --- |
| `onyx/core/cognitive/steps.py` | стъпките в един ход, граница по брой и време, честен отговор за несвършеното |
| `onyx/core/tools/arguments.py` | проверка и поправка на аргументите на инструмент |
| `onyx/core/automation/when.py` | кога: „всеки понеделник в 10“, „утре в 9“; неясното се пита, не се отгатва |
| `onyx/core/automation/inbox.py`, `chat.py` | нов файл в папката; рутини от разговора |
| `onyx/core/agent_tasks.py` | дълги задачи с план, които продължават след рестарт |
| `onyx/core/computer/site_work.py`, `look.py` | работа в сайт: отваря, търси, попълва; изпращане само след одобрение |
| `onyx/core/migrations/021_tasks_and_schedules.sql` | задачи, еднократни рутини, разговор към одобрението |
| Studio „Задачи“, „Автоматизации“, „Компютър“ | план и напредък, история с целия резултат, ръчно управление на браузъра |

API: `/api/agents/{id}/tasks`, `/api/automations`, `/api/automation-runs/{id}`, `/api/hooks/{slug}`. Инструменти: `manage_tasks`, `create_automation`, `manage_automation`, `computer_action`.

Не иска нов пакет или модел. Браузърът за работа в сайт идва от `onyx/scripts/setup-local-computer.sh`; миграцията се прилага при старта.
