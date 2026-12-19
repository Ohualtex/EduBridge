# EduBridge

İnternet bağlantısı olmayan okullar ve öğrenciler için cihazda çalışan eğitim asistanı. İlk ders kesirleri karşılaştırma üzerine. Yerel model soruya uygun ders bölümünü ve yanlış cevaba uygun ipucunu seçer. Uygulama ekranda ders paketindeki metni gösterir ve kesir alıştırmalarını hesaplayarak değerlendirir.

## Yerelde çalıştırma

Node.js 22 veya üzeri, uygun bir `llama-server` çalıştırılabilir dosyası ve bir GGUF modeli gerekir. Ders içerikleri ve arayüz depoyla gelir. Çalışma sırasında dış bağlantı veya API anahtarı gerekmez.

İlk deneme için [llama.cpp b12005](https://github.com/ggml-org/llama.cpp/releases/tag/b12005) ve [Qwen3.5-0.8B Q4_0](https://huggingface.co/ggml-org/Qwen3.5-0.8B-GGUF/blob/main/Qwen3.5-0.8B-Q4_0.gguf) kullanılabilir. Paketleri bir kez indirip hedef bilgisayara kopyalayın.

```sh
llama-server -m /path/to/model.gguf --host 127.0.0.1 --port 8080 -c 2048 --parallel 1 --reasoning off --offline --no-webui -ngl 0
```

İkinci terminalde depo klasöründen başlatın.

```sh
npm start
```

Tarayıcıda `http://127.0.0.1:4173` adresini açın. Uygulama ve model portlarını `EDUBRIDGE_PORT` ve `EDUBRIDGE_MODEL_PORT` ile değiştirebilirsiniz. Notlar, testler ve temel ipuçları model kapalıyken de kullanılabilir. Toplam doğru ve cevaplanan soru sayısı tarayıcıda saklanır.

## Doğrulama

```sh
npm test
```

Testler kaynak seçimini, kapsam dışı soruları ve kesir karşılaştırmalarını kontrol eder. Gerçek modelle ayrıca kaynaklı bir soru sorup yanlış bir alıştırma cevabı için ipucu isteyin.
