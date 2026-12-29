# SOS Oyunu

Sade, göz yormayan, **siyah-beyaz mod** destekli ve **bol sütunlu** web tabanlı SOS oyunu. Harici kütüphane olmadan saf **HTML5**, **CSS3** ve **Vanilla JavaScript** ile hazırlandı.

🔗 **Canlı Oyna:** https://alperpkmr.github.io/sos-oyunu/

## Özellikler
- **İki Oyun Modu:** Akıllı **Bot'a Karşı** (Kolay / Orta / Zor) veya aynı cihazda **2 Kişilik** oyun.
- **Geniş Sütunlu Tahtalar:** `8×12`, `10×14` (varsayılan), `12×16` ve `14×20` (280 kareye kadar) tahta boyutları.
- **Siyah / Beyaz Mod:** Göz yormayan yumuşak kömür siyahı ve kâğıt beyazı monokrom tema geçişi (`localStorage` kayıtlı).
- **Tam SOS Kuralları:** Yatay, dikey ve çapraz tüm `S-O-S` dizilimleri otomatik algılanır, tek hamlede birden fazla SOS puanlanır ve SOS yapan oyuncu tekrar oynar.
- **Kolay Kontroller:** `S` / `O` klavye kısayolları, sağ tıkla alternatif harf yerleştirme ve `Geri Al` (`Ctrl+Z`) desteği.

## Yerelde Çalıştırma
```bash
python3 -m http.server 8000
```
Tarayıcıda `http://localhost:8000` adresini aç.
