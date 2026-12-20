package com.edubridge.app

import com.sun.net.httpserver.HttpServer
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.InetAddress
import java.net.InetSocketAddress
import java.util.concurrent.atomic.AtomicBoolean

class EduBridgeChatEngineTest {
  private val lessons = EduBridgeLessons.fromDirectory(locateRepoDir("lessons"))

  private fun withMockModel(
    handler: (JSONObject, Int) -> JSONObject,
    block: (EduBridgeChatEngine) -> Unit,
  ) {
    val server = HttpServer.create(InetSocketAddress(InetAddress.getByName("127.0.0.1"), 0), 0)
    var callCount = 0
    server.createContext("/v1/chat/completions") { exchange ->
      callCount += 1
      val reqBody = exchange.requestBody.bufferedReader(Charsets.UTF_8).use { it.readText() }
      val respObj = handler(JSONObject(reqBody), callCount)
      val bytes = respObj.toString().toByteArray(Charsets.UTF_8)
      exchange.responseHeaders.add("Content-Type", "application/json; charset=utf-8")
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }
    server.start()
    try {
      val engine = EduBridgeChatEngine(lessons) { server.address.port }
      block(engine)
    } finally {
      server.stop(0)
    }
  }

  private fun stopChoice(contentJson: JSONObject): JSONObject = JSONObject().put(
    "choices",
    JSONArray().put(
      JSONObject()
        .put("finish_reason", "stop")
        .put("message", JSONObject().put("content", contentJson.toString())),
    ),
  )

  @Test
  fun routesEveryLessonExampleQuestionToItsOwnLesson() {
    for (meta in lessons.catalog) {
      withMockModel({ req, _ ->
        val sys = req.getJSONArray("messages").getJSONObject(0).getString("content")
        val marker = "Ders kaynakları: "
        val idx = sys.indexOf(marker)
        assertTrue("Expected grounded sources for ${meta.id}", idx >= 0)
        val arr = JSONArray(sys.substring(idx + marker.length))
        val own = (0 until arr.length()).map { arr.getJSONObject(it).getString("id") }
          .firstOrNull { it.startsWith("${meta.id}/") }
        assertTrue("Expected ${meta.id} in candidates for ${meta.exampleQuestion}", own != null)
        val sectionId = own!!.substringAfter('/')
        val section = meta.sections.first { it.id == sectionId }
        stopChoice(
          JSONObject()
            .put("answer", "Örnek yanıt.")
            .put("source", own)
            .put("quote", section.text.take(48)),
        )
      }) { engine ->
        val reply = engine.chatReply(JSONObject().put("question", meta.exampleQuestion), AtomicBoolean(false)) {}
        assertEquals("answer", reply.getString("kind"))
        assertEquals(meta.id, reply.getJSONObject("source").getString("lessonId"))
      }
    }
  }

  @Test
  fun keepsFollowUpContextAndRetriesChatOnTruncation() {
    withMockModel({ req, call ->
      val msgs = req.getJSONArray("messages")
      if (call == 1) {
        assertEquals(0.0, req.getDouble("temperature"), 0.001)
        assertEquals(4, msgs.length())
        assertTrue(msgs.getJSONObject(0).getString("content").contains("light-and-shadows/shadow-size"))
        JSONObject().put(
          "choices",
          JSONArray().put(JSONObject().put("finish_reason", "length").put("message", JSONObject().put("content", "{}"))),
        )
      } else {
        assertEquals(0.25, req.getDouble("temperature"), 0.001)
        assertEquals(1.12, req.getDouble("repeat_penalty"), 0.001)
        stopChoice(
          JSONObject()
            .put("answer", "Gölge küçülür.")
            .put("source", "light-and-shadows/shadow-size")
            .put("quote", "Cisim perdeye yaklaştırılırsa gölgesi küçülür."),
        )
      }
    }) { engine ->
      val input = JSONObject()
        .put("question", "Peki kitabı perdeye doğru götürürsem?")
        .put(
          "previous",
          JSONObject()
            .put("question", "Kitabı fenere yaklaştırırsam ne olur?")
            .put("answer", "Gölge büyür.")
            .put("source", JSONObject().put("lessonId", "light-and-shadows").put("id", "shadow-size")),
        )
      val reply = engine.chatReply(input, AtomicBoolean(false)) {}
      assertEquals("answer", reply.getString("kind"))
      assertEquals("shadow-size", reply.getJSONObject("source").getString("id"))
    }
  }

  @Test
  fun fallsBackToGeneralReplyWhenGroundedModelReturnsNone() {
    withMockModel({ _, call ->
      if (call == 1) {
        stopChoice(JSONObject().put("answer", "").put("source", "none").put("quote", ""))
      } else {
        stopChoice(JSONObject().put("answer", "Gölge konusu ışıkla ilgilidir; tarih ders notunda yer almaz."))
      }
    }) { engine ->
      val reply = engine.chatReply(JSONObject().put("question", "Gölge konusuyla ilgili sonraki tutulma ne zaman?"), AtomicBoolean(false)) {}
      assertEquals("answer", reply.getString("kind"))
      assertTrue(reply.optBoolean("general"))
    }
  }

  @Test
  fun validatesQuizOptionsSingleCharSupportAndFeedbackRetry() {
    withMockModel({ req, call ->
      val sys = req.getJSONArray("messages").getJSONObject(0).getString("content")
      if (sys.contains("çoktan seçmeli soru")) {
        if (call == 1) {
          stopChoice(
            JSONObject()
              .put("prompt", "Üslü ifadeler")
              .put("options", JSONArray(listOf("5", "5", "8")))
              .put("answer", 0)
              .put("reason", "Geçersiz")
              .put("quote", "Tabanları aynı olan üslü ifadeler çarpılırken üsler toplanır ve ortak tabana üs olarak yazılır."),
          )
        } else {
          stopChoice(
            JSONObject()
              .put("prompt", "2 üssü 3 ile 2 üssü 2 çarpılırsa yeni üs kaç olur?")
              .put("options", JSONArray(listOf("A) 5", "B) 6", "C) 8")))
              .put("answer", 0)
              .put("reason", "Üsler toplanır: 3 + 2 = 5.")
              .put("quote", "Ders notu: “Tabanları aynı olan üslü ifadeler çarpılırken üsler toplanır ve ortak tabana üs olarak yazılır.”"),
          )
        }
      } else {
        assertTrue(sys.contains("“Büyür”"))
        assertTrue(sys.contains("“Küçülür”"))
        stopChoice(
          JSONObject()
            .put("answer", "Büyür seçeneği fenere yaklaşırken geçerlidir. Perdeye yaklaşınca gölge küçülür.")
            .put("quote", "Cisim perdeye yaklaştırılırsa gölgesi küçülür."),
        )
      }
    }) { engine ->
      val quiz = engine.generateTestQuestion(JSONObject().put("topic", "Üslü ifadeler"), AtomicBoolean(false)) {}
      assertEquals("question", quiz.getString("kind"))
      val opts = quiz.getJSONObject("question").getJSONArray("options")
      assertEquals(listOf("5", "6", "8"), listOf(opts.getString(0), opts.getString(1), opts.getString(2)))

      val fb = engine.explainTestAnswer(
        JSONObject()
          .put("question", "Kitap perdeye yaklaşırsa gölge nasıl değişir?")
          .put("chosen", "Büyür")
          .put("expected", "Küçülür")
          .put("source", JSONObject().put("lessonId", "light-and-shadows").put("id", "shadow-size")),
        AtomicBoolean(false),
      ) {}
      assertEquals("answer", fb.getString("kind"))
    }
  }
}
