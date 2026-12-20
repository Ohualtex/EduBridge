# Windows USB paketi

Paket, Windows x64 bilgisayarlarda EduBridge’i USB’den kopyalayıp çevrimdışı açmak için hazırlanır. Yerel Node.js, llama.cpp CPU çalıştırıcısı, 2B v4 model ve mevcut dersler aynı klasöre konur.

## Paketi hazırlama

Hazırlayan bilgisayarda Python 3.11 veya üzeri ve `bsdtar` (Windows’ta `tar.exe`) gerekir. Aşağıdaki arşivleri aynı girdi klasörüne kaydedin. Betik dosya özetlerini denetler ve paket hazırlarken ağ bağlantısı kullanmaz.

- `node-v22.24.0-win-x64.zip` [Node.js Windows x64 arşivi](https://nodejs.org/dist/v22.24.0/node-v22.24.0-win-x64.zip)
- `llama-b13504-bin-win-cpu-x64.zip` [llama.cpp Windows x64 CPU arşivi](https://github.com/ggml-org/llama.cpp/releases/download/b13504/llama-b13504-bin-win-cpu-x64.zip)
- `2b-v4-step200-Q4_K_M.gguf` [EduBridge model ön sürümü](https://github.com/Ohualtex/EduBridge/releases/tag/v0.1-preview)
- `vc_redist.x64.exe` [Sabitlenmiş Microsoft Visual C++ x64 çalışma zamanı](https://download.visualstudio.microsoft.com/download/pr/c5d455ba-0384-409f-a5c4-c8faba4b0205/7ACA0477C32519E54D888102ECF02495C8C05F83D61858A73BF75958DDC29835/VC_redist.x64.exe). Betik gerekli DLL’leri arşivden çıkarır. Kurulum dosyasını çalıştırmaz. [Microsoft yerel dağıtım bilgisi](https://learn.microsoft.com/en-us/cpp/windows/deployment-in-visual-cpp)

```sh
python3 windows/build_package.py /path/to/input-files
```

`dist/EduBridge-Windows-x64` klasörünü bütünüyle USB’ye kopyalayın. Dolu bir çıktı klasörü için yeni bir konum seçmek gerekirse `--output` kullanın. Hedef Windows bilgisayarda [kullanım yönergesini](KULLANIM.txt) izleyin.

## Temiz Windows bilgisayarda doğrulama

1. Ağ bağlantısı kapalıyken klasörü USB’den, adında boşluk bulunan yerel bir klasöre kopyalayın ve yönetici yetkisi kullanmadan `EduBridge.cmd` dosyasını açın.
2. 24 dersin listelendiğini ve model hazır olduğunda kaynaklı sohbet, test üretimi ve yanlış cevap açıklamasının çalıştığını kontrol edin.
3. Başlatıcıyı Ctrl+C ile kapatıp tekrar açın. Model dosyasını paket dışında tutarak derslerin açıldığını ve model için yol bilgisinin gösterildiğini ayrıca deneyin.
4. Cihazı, model yükleme süresini, ilk yanıt süresini ve tepe belleği kaydedin.
