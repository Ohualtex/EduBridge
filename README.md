# EduBridge

EduBridge, düzenli internet erişimi olmayan 5, 6, 7 ve 8. sınıf öğrencileri için cihazda çalışan çevrimdışı bir eğitim asistanı. Başlangıç paketlerinde matematik, fen bilimleri ve Türkçe derslerinden 24 örnek ünite bulunur. Öğrenci karşılama kartlarından bir soru seçebilir ya da sohbete doğrudan yazabilir; ders notuyla eşleşen yanıtlarda dayanak metni açabilir, alt yönlendirme önerisiyle sohbet önündeki kartta test oluşturabilir ve ders notları alanında kendi notlarını ekleyip düzenleyebilir.

Uygulama sayısal kesir karşılaştırmalarını doğrudan hesaplar. Yerel model, eşleşen ders metinlerini ve önceki sohbet bağlamını kullanarak kaynaklı yanıt verir; yüklü ünitelerle eşleşmeyen selamlaşma ve genel sorularda da ortaokul öğretmeni olarak kısa yanıt üretir. Testlerde uygulama soru yapısını ve kaynak alıntısını denetler, ardından puanı ve yanlış açıklamasını gösterir. Sohbetler yerel olarak saklanabilir, sabitlenebilir veya silinebilir. Modelin eğitim içeriği doğruluğu cihaz testlerinde ayrıca değerlendirilir.

## Windows x64 USB paketi

Taşınabilir paket 24 ders ünitesini, Node.js’i, llama.cpp CPU çalıştırıcısını, Visual C++ çalışma zamanı dosyalarını ve 2B v4 GGUF modelini yaklaşık 1,43 GB’lık bir klasörde toplar. [Paket hazırlama yönergesi](windows/README.md)

1. `dist/EduBridge-Windows-x64` klasörünü bütünüyle USB’ye kopyalayın.
2. Hedef Windows bilgisayara klasörü kopyalayın ve `EduBridge.cmd` dosyasını açın.
3. Tarayıcı otomatik açılmazsa `http://127.0.0.1:4173` adresine gidin. Yerel model yüklenirken dersleri açabilirsiniz.

Paketin dosya bütünlüğü ve başlatıcı akışı macOS’ta doğrulandı. Temiz Windows x64 cihazda ağ kapalıyken ilk açılış ve model akışı doğrulaması bekliyor. [Windows doğrulama adımları](windows/README.md#temiz-windows-bilgisayarda-doğrulama)

## Masaüstünde geliştirici kurulumu

Node.js 22 veya üzeri, uygun bir `llama-server` çalıştırılabilir dosyası ve bir GGUF modeli gerekir. Ders içerikleri ve arayüz depoyla gelir. Çalışma sırasında dış bağlantı veya API anahtarı gerekmez.

İlk deneme için [llama.cpp b13504](https://github.com/ggml-org/llama.cpp/releases/tag/b13504) (veya `b12005`) ile ön-yayın modeli [`2b-v4-step200-Q4_K_M.gguf`](https://github.com/Ohualtex/EduBridge/releases/tag/v0.1-preview), [Qwen3.5-0.8B Q4_0](https://huggingface.co/ggml-org/Qwen3.5-0.8B-GGUF/blob/main/Qwen3.5-0.8B-Q4_0.gguf) ya da daha güçlü donanımlar için `Qwen3.5-2B Q4_K_M` kullanılabilir. Paketleri bir kez indirip hedef bilgisayara kopyalayın.

```sh
llama-server -m /path/to/model.gguf --host 127.0.0.1 --port 8080 -c 2048 --parallel 1 --reasoning off --offline --no-webui -ngl 0
```

İkinci terminalde depo klasöründen başlatın.

```sh
npm start
```

Tarayıcıda `http://127.0.0.1:4173` adresini açın. Uygulama ve model portlarını `EDUBRIDGE_PORT` ve `EDUBRIDGE_MODEL_PORT` ile değiştirebilirsiniz. Model kapalıyken ders notları ve sayısal kesir karşılaştırmaları açılır. Sohbet, notlar, taslak ve test ilerlemesi yerel tarayıcı profilinde saklanır.

## Android'de derleme ve çalıştırma

`android/` dizini `arm64-v8a` cihazlar için yerel `llama-server`, loopback HTTP sunucusu (`127.0.0.1`) ve WebView kabuğu içerir (`minSdk 26`).

1. Android ARM64 `llama.cpp` (`b13504`) ikili dosyalarını indirin:

```sh
./android/scripts/fetch-llama-android.sh
```

2. JDK 17 veya 21 ile debug APK oluşturun (`syncEduBridgeAssets` görevi `desktop/public` ve `lessons/*.json` dosyalarını otomatik olarak uygulama varlıklarına kopyalar):

```sh
cd android
./gradlew assembleDebug
```

Uygulama ilk açılışta cihaz depolamasından bir `.gguf` modeli seçmenizi ister ve seçilen modeli yerel olarak çalıştırır. İstenirse model yüklemeden çevrimdışı ders notları ve kesir karşılaştırma araçlarıyla devam edilebilir.

## Doğrulama

Masaüstü ve ortak ders/sohbet mantığı (19 test):

```sh
npm test
```

Android JVM birim testleri (10 test: `EduBridgeLessonsTest`, `EduBridgeChatEngineTest`, `LocalHttpServerTest`):

```sh
cd android
./gradlew testDebugUnitTest
```

Testler sayısal kesir çözümlerini, 24 ders paketinin doğrulamasını, metin içi kaynak seçimini, genel sohbet yanıtını, `127.0.0.1` HTTP uçlarını, alıştırma/test değerlendirmesini ve arayüz kimlik uyumunu kontrol eder. Model çağrısı taklit edilerek devam sorusu, geçersiz kaynak alıntısı, alıntı/seçenek etiketi temizliği, tekrarlı veya boş test seçenekleri ve yanlış seçime yönelik geri bildirim de sınanır.

## Depo yapısı

```text
EduBridge/
├── android/                                  # Çevrimdışı Android (arm64-v8a) uygulaması
│   ├── app/
│   │   ├── build.gradle.kts
│   │   └── src/
│   │       ├── main/
│   │       │   ├── AndroidManifest.xml
│   │       │   ├── kotlin/com/edubridge/app/
│   │       │   │   ├── EduBridgeChatEngine.kt  # Kaynaklı sohbet, test ve açıklama motoru
│   │       │   │   ├── EduBridgeLessons.kt     # Ders yükleyici, arama ve kesir çözücü
│   │       │   │   ├── LlamaServerRunner.kt    # Yerel libllama_server.so yaşam döngüsü
│   │       │   │   ├── LocalHttpServer.kt      # 127.0.0.1 HTTP sunucusu ve /api/* uçları
│   │       │   │   └── MainActivity.kt         # GGUF kurulum ekranı ve WebView kabuğu
│   │       │   └── res/                        # Uygulama simgeleri, temalar ve ağ/yedek ayarları
│   │       └── test/kotlin/com/edubridge/app/  # JVM birim testleri
│   │           ├── EduBridgeChatEngineTest.kt
│   │           ├── EduBridgeLessonsTest.kt
│   │           └── LocalHttpServerTest.kt
│   ├── scripts/
│   │   └── fetch-llama-android.sh            # llama.cpp b13504 ARM64 kütüphanelerini indirir
│   ├── build.gradle.kts
│   ├── gradle.properties
│   └── settings.gradle.kts
├── desktop/                                  # Node.js masaüstü sunucusu ve ortak web arayüzü
│   ├── public/                               # Android WebView tarafından da paylaşılan ön yüz
│   │   ├── app.mjs
│   │   ├── index.html
│   │   ├── quiz.mjs
│   │   └── style.css
│   ├── assistant.mjs                         # Genel/kaynaklı sohbet ve alıştırma yardımcıları
│   ├── assistant.test.mjs                    # Node.js test paketi (19 test)
│   ├── chat.mjs                              # Sohbet yönlendirme, test üretimi ve alıntı denetimi
│   ├── lessons.mjs                           # Ders yükleyici, kesir çözücü ve soru eşleştirme
│   └── server.mjs                            # Yerel HTTP sunucusu
├── lessons/                                  # 5–8. sınıf Matematik, Fen Bilimleri, Türkçe (24 JSON)
├── windows/                                  # Windows x64 taşınabilir USB paketi
│   ├── build_package.py                     # Sabit girdileri denetler ve dağıtım klasörünü hazırlar
│   ├── EduBridge.cmd                        # Çift tıklamayla açılan başlatıcı
│   └── launch.mjs                           # Yerel uygulama ve model süreçlerini yönetir
├── package.json
└── README.md
```
