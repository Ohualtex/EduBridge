package com.edubridge.app

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.net.HttpURLConnection
import java.net.URI

class LocalHttpServerTest {
  private val lessons = EduBridgeLessons.fromDirectory(locateRepoDir("lessons"))
  private val publicDir = locateRepoDir("desktop/public")

  private fun withServer(block: (Int) -> Unit) {
    val engine = EduBridgeChatEngine(lessons) { 1 }
    val server = LocalHttpServer(
      readAsset = { relPath ->
        val name = relPath.removePrefix("public/")
        File(publicDir, name).readBytes()
      },
      lessons = lessons,
      engine = engine,
      preferredPort = 0,
    )
    server.start()
    try {
      block(server.port)
    } finally {
      server.stop()
    }
  }

  private fun request(port: Int, path: String, method: String = "GET", contentType: String? = null, body: String? = null): Pair<Int, String> {
    val conn = (URI("http://127.0.0.1:$port$path").toURL().openConnection() as HttpURLConnection).apply {
      requestMethod = method
      connectTimeout = 3000
      readTimeout = 3000
      if (contentType != null) setRequestProperty("Content-Type", contentType)
      if (body != null) {
        doOutput = true
        outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
      }
    }
    val status = conn.responseCode
    val stream = if (status in 200..399) conn.inputStream else conn.errorStream
    val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
    conn.disconnect()
    return status to text
  }

  @Test
  fun servesFrontendAssetsLessonCatalogAndSecurityHeaders() {
    withServer { port ->
      val conn = (URI("http://127.0.0.1:$port/").toURL().openConnection() as HttpURLConnection)
      assertEquals(200, conn.responseCode)
      assertEquals("nosniff", conn.getHeaderField("X-Content-Type-Options"))
      assertTrue(conn.getHeaderField("Content-Security-Policy").contains("default-src 'self'"))
      val html = conn.inputStream.bufferedReader().use { it.readText() }
      assertTrue(html.contains("<title>EduBridge</title>"))
      conn.disconnect()

      assertEquals(200, request(port, "/app.mjs").first)
      assertEquals(200, request(port, "/quiz.mjs").first)
      assertEquals(200, request(port, "/style.css").first)

      val (lessonsStatus, lessonsBody) = request(port, "/api/lessons")
      assertEquals(200, lessonsStatus)
      assertEquals(24, JSONArray(lessonsBody).length())

      val (lessonStatus, lessonBody) = request(port, "/api/lesson?id=fraction-comparisons")
      assertEquals(200, lessonStatus)
      assertEquals("fraction-comparisons", JSONObject(lessonBody).getString("id"))

      assertEquals(404, request(port, "/api/lesson?id=missing").first)
      assertEquals(404, request(port, "/missing").first)
    }
  }

  @Test
  fun validatesChatPayloadsAndSolvesFractionsOverHttp() {
    withServer { port ->
      assertEquals(415, request(port, "/api/chat", "POST", "text/plain", "{}").first)
      assertEquals(400, request(port, "/api/chat", "POST", "application/json", "{").first)
      assertEquals(400, request(port, "/api/chat", "POST", "application/json", """{"question":" "}""").first)

      val (status, body) = request(
        port,
        "/api/chat",
        "POST",
        "application/json",
        JSONObject().put("question", "3/8 ve 5/8 hangisi daha büyük?").toString(),
      )
      assertEquals(200, status)
      val json = JSONObject(body)
      assertEquals("answer", json.getString("kind"))
      assertTrue(json.getString("answer").startsWith("5/8 daha büyüktür"))
    }
  }
}
