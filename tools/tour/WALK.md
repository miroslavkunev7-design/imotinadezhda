# Свободна 3D разходка в Шумен

Изходната страница е `mobile/nc-shumen.html?u=3&tour=360`. Проектът има партер и три жилищни етажа. Височините по разреза са 0,25 м, 3,60 м, 6,50 м и 9,40 м. На етаж има по два апартамента. Чертежите се пазят в `mobile/nc-shumen/sheet-*.png`. Старите работни бележки в тази папка описват по-ранни етапи.

## Поведение за проверка

* Началният изглед е пред сградата, по БДС. Линк към споделен изглед може да зададе друга позиция.
* Натискането на крило, дръжка или етикет на врата отваря или затваря само вратата. За да минеш, натисни пода отвъд прага, клавиш за движение или отделния бутон за преминаване. При пречка трябва да има място да отстъпиш.
* Кратко натискане върху пода задава крайна точка. При задържане върху пода ходенето спира при отпускане. Плъзгането завърта погледа. Интервал спира ходенето. С H се скрива управлението.
* Повикване на асансьора, влизане, избор на етаж и излизане са отделни действия. Може да се ходи и по стъпалата. При превключване между БДС и обзавеждане позицията се запазва, ако е свободна.
* Контурите на апартаментите са в `lot-plan.js`. Проверете избора върху 3D разреза, чертежа, оригиналния лист с размери и двата изгледа отгоре. Натискане върху общите части не избира жилище.
* Сцената в WebGL 2 използва геометрията от `models/` и се рисува от позицията на очите. Панорамите са отделен режим за снимки и резервен изглед при липса на WebGL 2. Декорът и околността са илюстративни. За географските източници вижте [описанието на района](blender/area-osm.md).

## Сборка от наличните модели

Изпълнете от корена на проекта с актуален Node.js. Зависимостите за тази сборка може да стоят извън директорията за публикуване.

```sh
export TOUR_DEPS="$(mktemp -d)"
npm install --prefix "$TOUR_DEPS" --no-save esbuild@0.25.12 three@0.180.0 meshoptimizer@0.24.0 fflate@0.8.4 sharp@0.35.6 playwright
export NODE_PATH="$TOUR_DEPS/node_modules"
node tools/build-tour.js
node --test tests/virtual-walk.cjs
node tools/tour/verify-assets.cjs
```

Сборката обновява имената на частите в `dist/` и версиите в страницата, прозореца за разходка и връзките към файловете. Публикувайте ги заедно. След промяна на модел, план, панорама или стил повторете сборката. За проверката с `--live` е необходим `curl`.

Изпълнете теста с Chromium върху статичния сайт. При първоначална настройка инсталирайте браузъра с `"$TOUR_DEPS/node_modules/.bin/playwright" install chromium`. Тестът чете позицията от споделения изглед. Браузърът прихваща споделянето локално. Няма достъп до клиентски профили и не се изпращат запитвания.

```sh
node tools/tour/check-walk.cjs http://127.0.0.1:8080
node tools/tour/verify-assets.cjs --live
node tools/tour/check-walk.cjs https://imotinadezhda.bg --all
```

С `--all` проверката обхваща и входовете на шестте апартамента и всички дванадесет изхода към балконите и лоджиите. Във всеки случай се натиска два пъти една и съща точка на екрана. Първият път камерата трябва да остане неподвижна, а вторият води до разходка по пода, без обръщане на погледа. Използват се редуващи се размери за телефон и компютър и двата вида завършеност.

## Звук

От бутона за информация изберете „Включи звука на стъпките, вратите и асансьора“. Проверете разгъването на вратата вляво и вдясно от погледа със слушалки. Асансьорът се чува, докато се движи, и утихва на етажа. Заглушаването и скриването на страницата спират фоновите източници.

Файлът `foley.mp3` се заявява за първи път при включване на звука. Използвани са четири групи по четири записа за настилки и седем звука за врати с половин секунда на позиция. При неуспешно изтегляне или декодиране Web Audio възпроизвежда синтезирани стъпки и ключалки. За повторно смесване вижте `mix_foley.py` и посочените източници под CC0 в `mobile/tour/shumen/credits.txt`.

## Промяна на геометрията

В Blender мерната единица е метър. X расте надясно по чертежа, Y от фасадата към задния двор, Z нагоре. За Three.js преобразуването е `(x, z, -y)`. Двете конфигурации ползват общи отвори, колони, стълбище, оси на панти и контури на пода. При промяна на тези данни сверете `building.json`, `coordinates.json`, `scenes.js`, `paths.js` и `lot-plan.js`.

Генераторите са в `tools/tour/blender/`. Ползваните версии са `bpy 5.3.1` с Cycles, NumPy 2.5.5, SciPy 1.18.1 и xatlas 0.0.11. Нужни са ImageMagick, компилатор за C++17, libwebp, Embree 4 и Open Image Denoise от дистрибуцията на Blender. Задайте `TOUR_WORK` като абсолютен път извън сайта с място за кеша на Poly Haven, междинните модели, картите на осветеността и пълните рендери. `PY` сочи към Python с модула bpy. Изпълнете следващите команди от папка `blender`.

```sh
export D="$(realpath ../../../mobile/tour/shumen)"
export X="$TOUR_WORK/web-geometry"
export PYTHONPATH=.
PYTHON_BIN="$PY" bash build-lightmap.sh
bash build-contact.sh
"$PY" -c 'from pathlib import Path; import os,json,export_walk as E; d=Path(os.environ["D"]); E.R.write_positions(d/"coordinates.json"); (d/"building.json").write_text(json.dumps(E.motion(),indent=2,ensure_ascii=False)+"\n")'
"$PY" walk_sections.py
node ../draft-plan.cjs
```

Сцената се изчислява по слоеве. Примерът е за жилищата и обкръжението. Първо подгответе основните обекти, след което изчислете контактните сенки и пакетирайте. Направете проверка на проходите и входовете след всяка промяна.

```sh
export TOUR_PROXY_TREES=1
"$PY" export_walk.py --out "$X" --size 4096 --threads 2 --part core --gap 8 --samples 32 --corners 24
"$PY" export_walk.py --out "$X" --size 4096 --threads 2 --part shell --gap 8 --samples 32 --corners 24 --site
"$PY" export_walk.py --out "$X" --size 4096 --threads 2 --part site --gap 7 --samples 27 --corners 23 --site
"$PY" export_walk.py --out "$X" --size 4096 --threads 2 --part bds --gap 9 --samples 32 --corners 24 --site
"$PY" export_walk.py --out "$X" --size 4096 --threads 2 --part interior --gap 9 --samples 32 --corners 24 --site
"$PY" export_walk.py --out "$X/cloth" --size 2048 --threads 2 --part interior --gap 6 --samples 28 --site --textiles
"$PY" contact.py "$X/cloth/interior" --with "$X/core" "$X/shell" --samples 80 --radius .68 --stride 1
"$PY" textiles.py "$X/cloth/interior" "$X/interior"
CONTACT_STRENGTH=1.18 "$TOUR_WORK/web/lightmap" "$X/cloth/interior" 2048 "$D/models/textiles.webp" 96
unset TOUR_PROXY_TREES
```

За всеки слой `contact.py` приема папката на обекта и допълнителните препятствия след `--with`. Задайте `CONTACT_STRENGTH` и `VERTEX_CONTACT_STRENGTH` за силата на сенките върху равните и извитите детайли. Пример за обзаведеното жилище след изчислението на текстила.

```sh
"$PY" contact.py "$X/interior" --with "$X/core" "$X/shell" --samples 72 --radius .87 --stride 1
VERTEX_CONTACT_STRENGTH=1.45 "$PY" smooth_walk.py "$X/interior"
CONTACT_STRENGTH=1.18 node pack-walk.cjs "$X" "$D/models" interior
"$PY" refine_light.py "$X/interior" "$X/interior/refined.f32"
CONTACT_STRENGTH=1.18 "$TOUR_WORK/web/lightmap" "$X/interior" 4096 "$D/models/interior.webp" 94 "$X/interior/refined.f32"
node floor-contact.cjs "$X/interior"
node ../compact.cjs interior day detail
```

`smooth_walk.py` обединява осветеността по споделените върхове. `refine_light.py` филтрира индиректната светлина по равнини за жилищните слоеве. За картата на небето изпълнете `"$PY" walk_sky.py`. След обновяване на текстурите изпълнете `node ../compact.cjs`, за да подготвите и размерите за телефон. `floor-contact.cjs` изчислява допълнителната сянка под мебелите върху пода и килимите. Зарежда се само при избор на „Обзаведен“. За външните сенки използвайте `ground.py "$X/site"`, за дърветата `node pack-trees.cjs`. `pack-art.cjs`, `pack-finish.cjs` и `pack-surfaces.cjs` подготвят текстурите. `horizon.py` използва данните за релефа, описани в `area-osm.md`.

## Снимки, планове и отражения

```sh
"$PY" render_plans.py
"$PY" render_plans.py --furnished
"$PY" walk_environment.py
"$PY" walk_environment.py --cover
"$PY" render_panos.py --width 4096 --samples 12 --threads 4
"$PY" render_panos.py --width 4096 --samples 12 --threads 4 --furnished
for level in 1 3; do
  "$PY" render_panos.py --width 4096 --samples 12 --threads 4 --terrace-level "$level"
  "$PY" render_panos.py --width 4096 --samples 12 --threads 4 --terrace-level "$level" --furnished
done
node ../reflections.cjs
# След първоначална сборка по избор може да замените кадъра от Cycles
# с изгледа от самата разходка. Използвайте Chromium с WebGL 2.
node ../capture-landing.cjs
node ../gallery.cjs
```

Опцията `--cover` на `walk_environment.py` заснема фасадата и площадката на втория етаж. За нова снимка само на площадката използвайте `--landing`. Фасадата има два размера, 1800 × 1215 и 1200 × 810 пиксела. До ширина на екрана 640 пиксела страницата и първият екран на разходката използват едно и също по-малко изображение. Снимката на площадката е с перспектива от стълбището и със затворени врати на жилища 3 и 4. Публикуваният кадър е от самата 3D разходка. За повторно заснемане с `capture-landing.cjs` може да зададете път до Chromium с `CHROMIUM_PATH` и да включите Mesa с `WALK_MESA=1`. Останалите снимки за галерията се извличат от панорамите с коригирани вертикали.

За резервния изглед с панорами има 39 позиции по БДС и 22 в обзаведените жилища. Дванадесет допълнителни кадъра показват гледките от двата балкона и лоджията на първия и третия етаж в двата режима. Вътрешните снимки илюстрират двата типа жилища. В свободната разходка камерата винаги е на действителната кота в модела.

При прекъсване `--resume` пропуска вече готовите изгледи. При промяна на сцената подайте изрично засегнатите имена на `render_panos.py` без `--resume`. Завършете със сборката и проверките от корена на проекта.
