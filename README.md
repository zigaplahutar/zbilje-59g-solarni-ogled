# Zbilje 59G

[Odpri 3D-ogled hiše](https://zbilje-59g-solarni-ogled.pages.dev/)

Interaktivni 3D-ogled zunanjosti hiše s 16 fotonapetostnimi moduli. Obhod omogoča vrtenje z miško, pri sprehodu se premikaš s tipkami WASD ali puščicami. Drsnik prikaže pot sonca in sence za 22. september 2026.

Mapa `public` vsebuje samostojno statično spletno stran, brskalniški prikazovalnik, Blenderjev izvoz glTF, okoljsko osvetlitev in render. Spletno različico lahko lokalno zaženeš z ukazom `python3 -m http.server --bind 127.0.0.1 --directory public 8000`. Vire in licence za prikaz najdeš v [viri.txt](public/viri.txt).

## Zgornji Hotič 18C

[Odpri 3D-predstavitev Zgornji Hotič 18C](https://zbilje-59g-solarni-ogled.pages.dev/zgornji-hotic-18c/)

Ločena predstavitev v mapi `public/zgornji-hotic-18c` prikazuje hišo, obe frčadi, nižje strehe, dimnik in okolico na podlagi podatkov GURS CLSS/POF 2024 ter katastrskega tlorisa. Vključuje 24 modulov LONGi v dejanskih merah, razdelitev 16 zahodno in 8 vzhodno, prikaz mer, LiDAR točk ter sonca in senc po slovenskem lokalnem času.

Geometrija in podatki iz ponudbe so jasno ločeni: LiDAR kaže približno 40° naklona glavnih strešin, priložena energetska simulacija pa uporablja 30°. Ponudba vsebuje opremo Deye, simulacija uporablja SolarEdge/BYD. Energetske številke zato ostajajo navedbe iz priloge, brez novega izračuna za dejansko geometrijo in ponujeno opremo.

Podrobna sledljivost, izvorne povezave in omejitve rekonstrukcije so v [virih predstavitve Hotič](public/zgornji-hotic-18c/viri.txt). Izvirni PDF in plačilni podatki niso vključeni v javne datoteke. Po lokalnem zagonu zgornjega strežnika je podstran dosegljiva na `http://127.0.0.1:8000/zgornji-hotic-18c/`.
