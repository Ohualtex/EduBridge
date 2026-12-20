package com.edubridge.app

import android.content.Context
import android.net.Uri
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.ServerSocket
import java.net.URI
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

sealed interface ModelState {
  data object Checking : ModelState
  data class NeedsModel(val targetDir: String) : ModelState
  data class Importing(val message: String) : ModelState
  data class Loading(val modelName: String) : ModelState
  data class Ready(val modelName: String, val port: Int) : ModelState
  data class Error(val message: String) : ModelState
}

class LlamaServerRunner(
  private val context: Context,
  private val onState: (ModelState) -> Unit,
) {
  private val executor = Executors.newSingleThreadExecutor()
  private val stopped = AtomicBoolean(false)
  @Volatile private var process: Process? = null
  @Volatile var port: Int = 8085
    private set

  fun modelDirectory(): File {
    return context.getExternalFilesDir(null) ?: File(context.filesDir, "models").also { it.mkdirs() }
  }

  fun findModelFile(): File? {
    val dirs = listOfNotNull(context.getExternalFilesDir(null), File(context.filesDir, "models"))
    for (dir in dirs) {
      if (!dir.exists()) continue
      val found = dir.listFiles()
        ?.filter { it.isFile && it.name.endsWith(".gguf", ignoreCase = true) && it.length() > 1_000_000L }
        ?.sortedByDescending { it.lastModified() }
        ?.firstOrNull()
      if (found != null) return found
    }
    return null
  }

  fun startIfReady() {
    executor.execute {
      if (stopped.get()) return@execute
      val model = findModelFile()
      if (model == null) {
        onState(ModelState.NeedsModel(modelDirectory().absolutePath))
        return@execute
      }
      launchServer(model)
    }
  }

  fun importModel(uri: Uri) {
    executor.execute {
      if (stopped.get()) return@execute
      try {
        onState(ModelState.Importing("Model dosyası kopyalanıyor…"))
        val dir = modelDirectory()
        dir.mkdirs()
        val dest = File(dir, "edubridge-model.gguf")
        context.contentResolver.openInputStream(uri)?.use { input ->
          dest.outputStream().use { out ->
            val buf = ByteArray(1024 * 1024)
            while (true) {
              if (stopped.get()) return@execute
              val n = input.read(buf)
              if (n <= 0) break
              out.write(buf, 0, n)
            }
          }
        } ?: throw IllegalStateException("Seçilen dosya açılamadı.")
        launchServer(dest)
      } catch (e: Exception) {
        onState(ModelState.Error("Model dosyası içe aktarılamadı: ${e.message ?: "Bilinmeyen hata"}"))
      }
    }
  }

  private fun launchServer(modelFile: File) {
    stopProcessOnly()
    val nativeDir = context.applicationInfo.nativeLibraryDir
    val bin = File(nativeDir, "libllama_server.so")
    if (!bin.exists()) {
      onState(ModelState.Error("Yerel çıkarım ikilisi bulunamadı: ${bin.absolutePath}"))
      return
    }
    val chosenPort = ServerSocket(0).use { it.localPort }
    port = chosenPort
    onState(ModelState.Loading(modelFile.name))

    val logTail = ArrayDeque<String>(25)
    try {
      val pb = ProcessBuilder(
        bin.absolutePath,
        "-m", modelFile.absolutePath,
        "-t", "4",
        "-c", "2048",
        "-s", "42",
        "--host", "127.0.0.1",
        "--port", chosenPort.toString(),
      )
      pb.environment()["LD_LIBRARY_PATH"] = nativeDir
      pb.redirectErrorStream(true)
      val proc = pb.start()
      process = proc

      Thread({
        try {
          proc.inputStream.bufferedReader().forEachLine { line ->
            synchronized(logTail) {
              if (logTail.size >= 25) logTail.removeFirst()
              logTail.addLast(line)
            }
          }
        } catch (_: Exception) {}
      }, "llama-log").start()

      val deadline = System.currentTimeMillis() + 90_000L
      while (!stopped.get() && System.currentTimeMillis() < deadline) {
        if (!proc.isAlive) {
          val tail = synchronized(logTail) { logTail.joinToString("\n") }
          onState(ModelState.Error("Yerel model sunucusu kapandı (kod ${proc.exitValue()}).\n$tail"))
          return
        }
        try {
          val conn = (URI("http://127.0.0.1:$chosenPort/health").toURL().openConnection() as HttpURLConnection).apply {
            connectTimeout = 500
            readTimeout = 500
          }
          val ok = conn.responseCode == 200 &&
            JSONObject(conn.inputStream.bufferedReader().use { it.readText() }).optString("status") == "ok"
          conn.disconnect()
          if (ok) {
            onState(ModelState.Ready(modelFile.name, chosenPort))
            return
          }
        } catch (_: Exception) {}
        Thread.sleep(250)
      }
      if (!stopped.get()) {
        stopProcessOnly()
        onState(ModelState.Error("Yerel model zamanında hazır olmadı."))
      }
    } catch (e: Exception) {
      onState(ModelState.Error("Model başlatılamadı: ${e.message ?: "Bilinmeyen hata"}"))
    }
  }

  private fun stopProcessOnly() {
    process?.let {
      it.destroy()
      try {
        if (!it.waitFor(2, java.util.concurrent.TimeUnit.SECONDS)) it.destroyForcibly()
      } catch (_: Exception) {
        it.destroyForcibly()
      }
    }
    process = null
  }

  fun stop() {
    stopped.set(true)
    stopProcessOnly()
    executor.shutdownNow()
  }
}
