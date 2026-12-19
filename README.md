# EduBridge — Herkes İçin Ders

Eğitim Eşitliğinde Yapay Zeka hackathonu projesi. DEBİS benzeri, erişilebilir (disleksi, görme, duyma) ve çevrimdışı çalışabilen PWA + sanal devre laboratuvarı.

## Çalıştırma
```
cd app
npm install
npm run dev
```

## İçerik
- `app/src/Circuit.jsx` — deterministik (Ohm yasası) seri/paralel devre lab'ı
- `app/src/content.js` — ders içeriği, sorular, demo öğrenciler (AI ile üretilmiş içerik)
- `app/src/App.jsx` — öğrenci/öğretmen ekranları, erişilebilirlik profilleri
- `app/public/sw.js` — çevrimdışı önbellek

## Yapılacaklar
- Canlı AI içerik üretimi
- Arka uç (öğretmen paneli çok cihazlı)
- Duyma profili için canlı altyazı
