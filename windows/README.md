# Windows USB package

The portable Windows x64 package runs EduBridge from a folder copied from a USB drive. It includes Node.js, the llama.cpp CPU runtime, the 2B v4 model, and all 24 lesson units.

## Build the package

The build machine needs Python 3.11 or later and `bsdtar` (or `tar.exe` on Windows). Save the following files together in one input directory. The build script checks their SHA-256 hashes and assembles the package offline.

- `node-v22.24.0-win-x64.zip` — [Node.js Windows x64 archive](https://nodejs.org/dist/v22.24.0/node-v22.24.0-win-x64.zip)
- `llama-b13504-bin-win-cpu-x64.zip` — [llama.cpp Windows x64 CPU archive](https://github.com/ggml-org/llama.cpp/releases/download/b13504/llama-b13504-bin-win-cpu-x64.zip)
- `2b-v4-step200-Q4_K_M.gguf` — [EduBridge model preview](https://github.com/Ohualtex/EduBridge/releases/tag/v0.1-preview)
- `vc_redist.x64.exe` — [Pinned Microsoft Visual C++ x64 runtime](https://download.visualstudio.microsoft.com/download/pr/c5d455ba-0384-409f-a5c4-c8faba4b0205/7ACA0477C32519E54D888102ECF02495C8C05F83D61858A73BF75958DDC29835/VC_redist.x64.exe). The script extracts the required DLLs for [app-local deployment](https://learn.microsoft.com/en-us/cpp/windows/deployment-in-visual-cpp).

Run the build script from the repository root.

```sh
python3 windows/build_package.py /path/to/input-files
```

Copy the entire `dist/EduBridge-Windows-x64` folder to the USB drive. Use `--output` to choose a different destination if the default folder already exists. The package includes a `SHA256SUMS.txt` manifest and [Turkish instructions for users](KULLANIM.txt).

On the target computer, copy the folder to a local drive and double-click `EduBridge.cmd`. If your browser does not open automatically, go to `http://127.0.0.1:4173`. Lessons open while the model loads. Wait for `Local model is ready.` before asking a question. Press Ctrl+C in the launcher window to stop the application.

## Verify on a clean Windows computer

1. With networking disabled, copy the package to a local path containing spaces. Launch `EduBridge.cmd` from a standard user account.
2. Check that all 24 lessons load. Once the model is ready, ask a question, open the cited lesson, generate a quiz, and request feedback on an incorrect answer.
3. Close the launcher with Ctrl+C and restart it. Repeat with the model file held outside the package to verify that lessons remain available and the launcher reports the expected model path.
4. Record the device, model load time, first response time, and peak memory use.
