# EduBridge

EduBridge, düzenli internet erişimi olmayan 5, 6, 7 ve 8. sınıf öğrencileri için cihazda çalışan bir eğitim asistanı. Başlangıç paketlerinde matematik, fen bilimleri ve Türkçe derslerinden 14 örnek ünite bulunur. Öğrenci karşılama kartlarından bir soru seçebilir ya da sohbete doğrudan yazabilir; ders notuyla eşleşen yanıtlarda dayanak metni açabilir ve alt yönlendirme önerisiyle sohbet önündeki kartta test oluşturabilir.

Uygulama sayısal kesir karşılaştırmalarını doğrudan hesaplar. Yerel model, eşleşen ders metinlerini ve önceki sohbet bağlamını kullanarak kaynaklı yanıt verir; yüklü ünitelerle eşleşmeyen selamlaşma ve genel sorularda da ortaokul öğretmeni olarak kısa yanıt üretir. Testlerde uygulama soru yapısını ve kaynak alıntısını denetler, ardından puanı ve yanlış açıklamasını gösterir. Modelin eğitim içeriği doğruluğu cihaz testlerinde ayrıca değerlendirilir.

## Yerelde çalıştırma

Node.js 22 veya üzeri, uygun bir `llama-server` çalıştırılabilir dosyası ve bir GGUF modeli gerekir. Ders içerikleri ve arayüz depoyla gelir. Çalışma sırasında dış bağlantı veya API anahtarı gerekmez.

İlk deneme için [llama.cpp b13504](https://github.com/ggml-org/llama.cpp/releases/tag/b13504) (veya `b12005`) ile [Qwen3.5-0.8B Q4_0](https://huggingface.co/ggml-org/Qwen3.5-0.8B-GGUF/blob/main/Qwen3.5-0.8B-Q4_0.gguf) ya da daha güçlü donanımlar için `Qwen3.5-2B Q4_K_M` kullanılabilir. Paketleri bir kez indirip hedef bilgisayara kopyalayın.

```sh
llama-server -m /path/to/model.gguf --host 127.0.0.1 --port 8080 -c 2048 --parallel 1 --reasoning off --offline --no-webui -ngl 0
```

İkinci terminalde depo klasöründen başlatın.

```sh
npm start
```

Tarayıcıda `http://127.0.0.1:4173` adresini açın. Uygulama ve model portlarını `EDUBRIDGE_PORT` ve `EDUBRIDGE_MODEL_PORT` ile değiştirebilirsiniz. Model kapalıyken ders notları ve sayısal kesir karşılaştırmaları açılır. Sohbet, taslak ve test ilerlemesi yerel tarayıcı profilinde saklanır.

## Doğrulama

```sh
npm test
```

Testler sayısal yanıtları, 14 ders paketinin doğrulamasını, metin içi kaynak seçimini, genel sohbet yanıtını ve alıştırma değerlendirmesini kontrol eder. Model çağrısı taklit edilerek devam sorusu, geçersiz kaynak alıntısı, alıntı/seçenek etiketi temizliği, tekrarlı veya boş test seçenekleri ve yanlış seçime yönelik geri bildirim de sınanır.
