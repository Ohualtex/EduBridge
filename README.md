# EduBridge

EduBridge is an offline study assistant for students in grades 5–8 who have access to a phone or school computer and unreliable internet. This repository preserves the prototype built for the BİLTAG Hackathon.

The prototype includes 24 sample lesson units in Turkish across mathematics, science, and Turkish language. Students can ask a question, open the lesson excerpt behind a sourced answer, generate a short multiple-choice quiz, and request an explanation for a wrong answer. They can also save their own notes and organize their chats. Fraction comparisons are computed directly and work with the model turned off. On desktop, chats, notes, drafts, and quiz progress are saved in the browser profile.

## Model preview

The [`v0.1-preview` release](https://github.com/Ohualtex/EduBridge/releases/tag/v0.1-preview) contains `2b-v4-step200-Q4_K_M.gguf`, the approximately 1.28 GB Qwen3.5-2B model fine-tuned for the prototype and quantized to four bits. The release notes record the checksum, test configuration, and known model limitations. Generated answers and quiz answer keys can contain errors.

Once the app and model files are on the device, inference runs locally. Download the model and build inputs while you have an internet connection.

## Windows x64 USB package

The portable bundle includes Node.js, the llama.cpp CPU runtime, Visual C++ runtime files, the preview model, and all 24 lesson units. The assembled folder is approximately 1.43 GB. [Build the Windows USB package](windows/README.md).

1. Copy the entire `dist/EduBridge-Windows-x64` folder to a USB drive.
2. Copy the folder from the USB drive to the target Windows computer and double-click `EduBridge.cmd`.
3. If the browser does not open automatically, go to `http://127.0.0.1:4173`. Lessons are available while the model loads.

Package checksums and launcher behavior were verified on macOS with the macOS llama.cpp runtime. First launch on a clean Windows x64 computer with networking disabled remains unverified. [Windows verification checklist](windows/README.md#verify-on-a-clean-windows-computer).

## Desktop development setup

Use Node.js 22 or later, [llama.cpp b13504](https://github.com/ggml-org/llama.cpp/releases/tag/b13504) for your platform, and a local GGUF model. The [EduBridge preview model](https://github.com/Ohualtex/EduBridge/releases/tag/v0.1-preview) is the model used for the demo. [Qwen3.5-0.8B Q4_0](https://huggingface.co/ggml-org/Qwen3.5-0.8B-GGUF/blob/main/Qwen3.5-0.8B-Q4_0.gguf) is a smaller baseline for local experiments.

Start the model server in one terminal.

```sh
llama-server -m /path/to/model.gguf --host 127.0.0.1 --port 8080 -c 2048 --parallel 1 --reasoning off --offline --no-ui -ngl 0
```

From the repository root, start the application in a second terminal.

```sh
npm start
```

Open `http://127.0.0.1:4173`. Set `EDUBRIDGE_PORT` or `EDUBRIDGE_MODEL_PORT` to change the application or model port, respectively.

## Build and run on Android

The Android app supports `arm64-v8a` devices on Android 8.0 (API 26) and later. It uses a local llama-server process, a loopback HTTP server, and a WebView that shares the desktop interface.

1. From the repository root, download the pinned Android ARM64 llama.cpp binaries.

   ```sh
   ./android/scripts/fetch-llama-android.sh
   ```

2. Build the debug APK with JDK 17 or 21 and Android SDK Platform 36. Gradle copies the shared web assets and lesson files into the APK.

   ```sh
   cd android
   ./gradlew assembleDebug
   ```

3. Install `android/app/build/outputs/apk/debug/app-debug.apk` on the phone, copy a `.gguf` file to local storage, and select it on first launch. You can also continue in lesson mode without loading a model.

The preview model was tested on a physical ARM64 Android phone. Performance on lower-memory phones remains unverified.

## Tests

Run the desktop suite from the repository root.

```sh
npm test
```

Run the Android JVM tests from `android/`.

```sh
./gradlew testDebugUnitTest
```

The final verified snapshot passed 19 desktop tests and 10 Android JVM tests. The suites cover fraction comparisons, lesson-pack validation, source selection, generated-answer validation, quiz grading, and the Android loopback server. Tests that mock model responses check application behavior. Model output quality was evaluated separately.

## Repository layout

```text
EduBridge/
├── android/                 # ARM64 Android app, local model runner, and JVM tests
│   ├── app/                 # Kotlin app, WebView shell, and Android assets
│   └── scripts/             # Fetches the pinned Android llama.cpp binaries
├── desktop/                 # Node.js local server, lesson engine, and desktop tests
│   └── public/              # Web interface shared by desktop and Android
├── lessons/                 # 24 Turkish lesson units for grades 5–8
├── windows/                 # Windows x64 bundle builder, launcher, and setup guide
├── package.json
└── README.md
```
