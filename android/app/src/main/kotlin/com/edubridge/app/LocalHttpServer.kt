package com.edubridge.app

import android.content.res.AssetManager
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.IOException
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

class LocalHttpServer(
  private val readAsset: (String) -> ByteArray,
  private val lessons: EduBridgeLessons,
  private val engine: EduBridgeChatEngine,
  preferredPort: Int = 4173,
) {
  constructor(
    assets: AssetManager,
    lessons: EduBridgeLessons,
    engine: EduBridgeChatEngine,
    preferredPort: Int = 4173,
  ) : this({ path -> assets.open(path).use { it.readBytes() } }, lessons, engine, preferredPort)
  private val serverSocket: ServerSocket = try {
    ServerSocket(preferredPort, 32, InetAddress.getByName("127.0.0.1"))
  } catch (_: IOException) {
    ServerSocket(0, 32, InetAddress.getByName("127.0.0.1"))
  }
  val port: Int get() = serverSocket.localPort
  private val running = AtomicBoolean(true)
  private val pool = Executors.newCachedThreadPool()

  private val staticAssets = mapOf(
    "/" to ("public/index.html" to "text/html; charset=utf-8"),
    "/app.mjs" to ("public/app.mjs" to "text/javascript; charset=utf-8"),
    "/quiz.mjs" to ("public/quiz.mjs" to "text/javascript; charset=utf-8"),
    "/style.css" to ("public/style.css" to "text/css; charset=utf-8"),
  )

  fun start() {
    pool.execute {
      while (running.get()) {
        val socket = try {
          serverSocket.accept()
        } catch (_: IOException) {
          break
        }
        pool.execute { handleClient(socket) }
      }
    }
  }

  fun stop() {
    running.set(false)
    try { serverSocket.close() } catch (_: IOException) {}
    pool.shutdownNow()
  }

  private fun handleClient(socket: Socket) {
    socket.use { s ->
      try {
        val input = BufferedInputStream(s.getInputStream())
        val requestLine = readLine(input) ?: return
        val parts = requestLine.split(' ')
        if (parts.size < 2) return
        val method = parts[0].uppercase()
        val rawTarget = parts[1]

        val headers = HashMap<String, String>()
        while (true) {
          val line = readLine(input) ?: break
          if (line.isEmpty()) break
          val colon = line.indexOf(':')
          if (colon > 0) {
            headers[line.substring(0, colon).trim().lowercase()] = line.substring(colon + 1).trim()
          }
        }

        val hostHeader = headers["host"] ?: ""
        val validHosts = setOf("127.0.0.1:$port", "localhost:$port")
        if (hostHeader !in validHosts) {
          sendJson(s, 403, JSONObject().put("message", "Uygulama bu cihazın yerel adresinde kullanılabilir."))
          return
        }

        val qIdx = rawTarget.indexOf('?')
        val path = if (qIdx >= 0) rawTarget.substring(0, qIdx) else rawTarget
        val query = if (qIdx >= 0) parseQuery(rawTarget.substring(qIdx + 1)) else emptyMap()

        if (method == "GET") {
          when (path) {
            "/api/lessons" -> sendBytes(s, 200, "application/json; charset=utf-8", lessons.catalogJson.toByteArray(Charsets.UTF_8))
            "/api/lesson" -> {
              val lesson = lessons.getLesson(query["id"])
              if (lesson != null) {
                sendBytes(s, 200, "application/json; charset=utf-8", lesson.rawJson.toByteArray(Charsets.UTF_8))
              } else {
                sendJson(s, 404, JSONObject().put("message", "Ders paketi bulunamadı."))
              }
            }
            else -> {
              val asset = staticAssets[path]
              if (asset != null) {
                val bytes = readAsset(asset.first)
                sendBytes(s, 200, asset.second, bytes)
              } else {
                sendJson(s, 404, JSONObject().put("message", "Bu sayfa bulunamadı."))
              }
            }
          }
          return
        }

        if (method == "POST" && path in setOf("/api/chat", "/api/test-question", "/api/test-feedback")) {
          val contentType = headers["content-type"]?.substringBefore(';')?.trim()?.lowercase()
          if (contentType != "application/json") {
            sendJson(s, 415, JSONObject().put("message", "İstek JSON biçiminde olmalı."))
            return
          }
          val contentLen = headers["content-length"]?.toIntOrNull() ?: -1
          if (contentLen < 0 || contentLen > 4096) {
            sendJson(s, 400, JSONObject().put("message", "İstek okunamadı."))
            return
          }
          val bodyBytes = readFixed(input, contentLen)
          val inputJson = try {
            JSONObject(bodyBytes.toString(Charsets.UTF_8))
          } catch (_: Exception) {
            sendJson(s, 400, JSONObject().put("message", "İstek okunamadı."))
            return
          }

          val cancelled = AtomicBoolean(false)
          val activeConn = AtomicReference<HttpURLConnection?>(null)
          val watcher = pool.submit {
            try {
              while (!cancelled.get() && !s.isClosed) {
                if (input.read() == -1) {
                  cancelled.set(true)
                  activeConn.get()?.disconnect()
                  break
                }
              }
            } catch (_: IOException) {
              cancelled.set(true)
              activeConn.get()?.disconnect()
            }
          }
          try {
            val result = when (path) {
              "/api/chat" -> engine.chatReply(inputJson, cancelled) { activeConn.set(it) }
              "/api/test-question" -> engine.generateTestQuestion(inputJson, cancelled) { activeConn.set(it) }
              else -> engine.explainTestAnswer(inputJson, cancelled) { activeConn.set(it) }
            }
            val status = if (result.optString("kind") == "invalid") 400 else 200
            if (!cancelled.get()) sendJson(s, status, result)
          } catch (_: Exception) {
            if (!cancelled.get()) {
              sendJson(
                s,
                503,
                JSONObject()
                  .put("kind", "unavailable")
                  .put("message", "Yerel model yanıt veremedi. Ders notlarını açabilir veya tekrar deneyebilirsin."),
              )
            }
          } finally {
            cancelled.set(true)
            watcher.cancel(true)
          }
          return
        }

        sendJson(s, 404, JSONObject().put("message", "Bu sayfa bulunamadı."))
      } catch (_: Exception) {
      }
    }
  }

  private fun readLine(input: BufferedInputStream): String? {
    val baos = ByteArrayOutputStream()
    while (true) {
      val b = input.read()
      if (b == -1) return if (baos.size() == 0) null else baos.toString(Charsets.UTF_8)
      if (b == '\n'.code) break
      if (b != '\r'.code) baos.write(b)
      if (baos.size() > 8192) throw IOException("Header line too long")
    }
    return baos.toString(Charsets.UTF_8)
  }

  private fun readFixed(input: BufferedInputStream, length: Int): ByteArray {
    val buf = ByteArray(length)
    var read = 0
    while (read < length) {
      val n = input.read(buf, read, length - read)
      if (n <= 0) throw EOFException("Unexpected EOF")
      read += n
    }
    return buf
  }

  private fun parseQuery(raw: String): Map<String, String> {
    if (raw.isEmpty()) return emptyMap()
    val map = HashMap<String, String>()
    for (pair in raw.split('&')) {
      val eq = pair.indexOf('=')
      if (eq > 0) {
        val k = URLDecoder.decode(pair.substring(0, eq), "UTF-8")
        val v = URLDecoder.decode(pair.substring(eq + 1), "UTF-8")
        map[k] = v
      }
    }
    return map
  }

  private fun sendJson(socket: Socket, status: Int, body: JSONObject) {
    sendBytes(socket, status, "application/json; charset=utf-8", body.toString().toByteArray(Charsets.UTF_8))
  }

  private fun sendBytes(socket: Socket, status: Int, contentType: String, bytes: ByteArray) {
    val reason = when (status) {
      200 -> "OK"
      400 -> "Bad Request"
      403 -> "Forbidden"
      404 -> "Not Found"
      415 -> "Unsupported Media Type"
      else -> "Service Unavailable"
    }
    val headers = buildString {
      append("HTTP/1.1 ").append(status).append(' ').append(reason).append("\r\n")
      append("Content-Type: ").append(contentType).append("\r\n")
      append("Content-Length: ").append(bytes.size).append("\r\n")
      append("Cache-Control: no-store\r\n")
      append("X-Content-Type-Options: nosniff\r\n")
      append("Content-Security-Policy: default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'\r\n")
      append("Connection: close\r\n\r\n")
    }.toByteArray(Charsets.US_ASCII)
    val out = socket.getOutputStream()
    out.write(headers)
    out.write(bytes)
    out.flush()
  }
}
