# Rozřízni svět

Zeměpisná hra v prohlížeči. Dostaneš slepou mapu a skalpel, úkol splníš rovným řezem. Mapa se rozpadne na kusy a ukáže, kde města a lidé doopravdy jsou.

## Úkoly

- **Odděl města:** jedním řezem dostaň bílá města na jednu stranu a žlutá na druhou.
- **Každému jeho kus:** dvěma nebo třemi řezy rozděl mapu tak, aby každé město zůstalo samo.
- **Půl na půl:** rozřízni zemi podle počtu lidí, ne podle rozlohy.
- **Prázdno:** odkroj co největší území, kde žije nejvýš 10 % lidí.
- **Přesně přes:** veď řez co nejblíž dvěma městům.

Hra má 7 kol po 45 sekundách. Za řez je až 1 000 bodů, za rychlost až 200. Jednou za hru jde zapnout dvojnásobek.

## Jak hrát s kámoši

- **Živě:** založ místnost a pošli kód nebo odkaz. Vejde se 8 hráčů a všichni řežou stejnou mapu naráz.
- **Odkazem:** po hře pošli výzvu. Kámoš dostane stejné mapy a po každém kole uvidí tvůj řez.
- **Mapy dne:** každý den stejná sada pro všechny.

Živá hra spojuje prohlížeče přímo mezi sebou (WebRTC). Hráči se najdou přes veřejný server [PeerJS](https://peerjs.com). Některé školní a firemní sítě přímé spojení blokují, výzva odkazem funguje i tam.

## Spuštění

Celá hra je v souboru `index.html`, stačí ho otevřít. Aby fungovaly odkazy pro kámoše, zapni GitHub Pages: Settings → Pages → Deploy from a branch → `main`, složka `/ (root)`. U bezplatného účtu musí být repozitář veřejný.

## Úpravy

```
cd src
npm ci
npm test
npm run build
```

`index.html` vzniká příkazem `npm run build`, needituj ho ručně. Pravidla a body jsou v `src/logic.js`, země a města v `src/regions.mjs`.

Po změně zemí nebo měst je potřeba znovu vyrobit `src/data.json`. Do složky `src/natural-earth` stáhni z [natural-earth-vector](https://github.com/nvkelso/natural-earth-vector/tree/master/geojson) soubory `ne_10m_admin_0_countries.geojson`, `ne_10m_admin_0_countries_ukr.geojson`, `ne_50m_admin_0_countries.geojson` a `ne_10m_populated_places_simple.geojson` a spusť `npm run data`. Staré odkazy s výzvou pak ukážou jiné mapy, proto zvedni `VERSION` v `src/logic.js`.

## Použité zdroje

Mapy: Natural Earth (volné dílo). Počty obyvatel: [GeoNames](https://www.geonames.org) (CC BY 4.0), započítává se nejvýš 450 největších obcí v každé zemi. Knihovny: PeerJS (MIT), při výrobě dat d3-geo a topojson (ISC). Písmo: Archivo (SIL OFL 1.1).
