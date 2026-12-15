# Шумен, ул. „Дедеагач“

Данните в [area-osm.json](area-osm.json) са © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), достъпни под [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Същият лиценз важи за този извлечен набор.

[Източник на контурите](https://api.openstreetmap.org/api/0.6/map?bbox=26.9560,43.2745,26.9610,43.2784). Включени са линии на улици и пътеки, паркинги и очертания на сгради с подбрани атрибути. Координатите са в метри спрямо ориентир до кафето. Приближението за този малък обхват е X = (дължина − 26.9586425) × 81190 и Y = (ширина − 43.2765529) × 111125.

Мястото на ПИ 83510.668.87 е сверено по [АГКК, INSPIRE CP.CadastralParcel](https://inspire.cadastre.bg/arcgis/services/Cadastral_Parcel/MapServer/WMSServer?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities) и номера от техническия проект от януари 2026 г. Позицията на сградата вътре в имота, фасадите на съседните сгради, озеленяването и гледките са приблизителна визуализация за ориентация. Точни отстояния, прозорци на съседите и височини на дърветата не могат да се удостоверят от архитектурните листове.

За сверка на височините и наличието на постройки през декември 2026 г. са използвани етажността и очертанията от [АГКК, INSPIRE BU.Building](https://inspire.cadastre.bg/arcgis/rest/services/Building/MapServer/0/query?geometry=26.9560,43.2745,26.9620,43.2784&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=id_localid,conditionofconstr,hag_value1,numberoffloorsaboveground,currentuse_label1&returnGeometry=true&outSR=4326&f=geojson). Справката обхваща карето около ул. „Дедеагач“. Показаните височини в метри са оценки от броя надземни етажи. Уличните фасади, прозорците и входовете на съседите са авторска интерпретация. Визуализацията няма точността на геодезическо заснемане.

## Далечен план

[Релеф по данни на Copernicus GLO-30](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM)

produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.

[АГКК, INSPIRE BU.Building, сгради с три и повече надземни етажа](https://inspire.cadastre.bg/arcgis/rest/services/Building/MapServer/0/query?geometry=26.9455,43.2666,26.9724,43.2870&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=numberoffloorsaboveground&where=numberoffloorsaboveground%3E%3D3&maxAllowableOffset=0.00003&returnGeometry=true&outSR=4326&f=geojson). Използвани са опростени очертания между 225 и 1120 м и оценка на височините. Профилът се определя по 1024 азимута и пет диапазона до 25,6 км. Алгоритъмът в `tools/tour/horizon.py` изчислява геометрията от цифровия модел на повърхността. Цветовете, височините и фасадните детайли не са геодезическо заснемане.

## Ориентири на ул. „Дедеагач“

Сверихме магазина по [списъка и снимката на „Булмаг 8 Тракийски“ в сайта на веригата](https://bulmag.org/magazini). Адресът ул. „Дедеагач“ 8 е на магазина, не е основание да се задава номер на сградата. Витрините, облицовката и табелите са моделирани в 3D с ориентировъчни размери и цветове. Снимката не е част от модела.
