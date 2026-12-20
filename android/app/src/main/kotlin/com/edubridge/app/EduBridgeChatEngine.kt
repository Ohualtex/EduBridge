package com.edubridge.app

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.text.Normalizer
import java.util.concurrent.atomic.AtomicBoolean

data class SourceCandidate(
  val lesson: Lesson,
  val section: LessonSection,
  val score: Int = 0,
) {
  fun key(): String = "${lesson.id}/${section.id}"
  fun toSourceJson(): JSONObject = JSONObject().apply {
    put("lessonId", lesson.id)
    put("id", section.id)
    put("title", section.title)
    put("subject", lesson.subject)
  }
}

class EduBridgeChatEngine(
  private val lessons: EduBridgeLessons,
  private val modelPortProvider: () -> Int,
) {
  companion object {
    private const val TUTOR = "Türkçe konuşan bir ortaokul öğretmenisin. Kısa, anlaşılır ve verilen ders metnine bağlı kal."
    private val STOP_WORDS = setOf(
      "bir", "bu", "da", "de", "gibi", "hangi", "ile", "için", "kadar",
      "mi", "mı", "mu", "mü", "nasıl", "ne", "neden", "nedir", "niye",
      "olan", "peki", "ve", "ya",
    )
    private val FOLLOW_UP_REGEX = Regex(
      "^(peki|bunu|peki ya|böyle|bir örnek|başka (bir )?örnek|daha (basit|sade)|neden\\??$)|anlatır mısın|ne demek"
    )
    private val WORD_REGEX = Regex("[\\p{L}\\p{N}]+")
    private val OPTION_PREFIX_REGEX = Regex("^\\s*(?:[A-Da-d]|[1-4])\\s*[).:\\-]\\s+")
    private val QUOTE_PREFIX_REGEX = Regex("^ders notu:\\s*", RegexOption.IGNORE_CASE)
    private val QUOTE_WRAP_REGEX = Regex("^[“\"«']+|[”\"»']+$")
    private val TRAILING_PUNCT_REGEX = Regex("[.!?…]+$")
  }

  private fun invalid() = JSONObject()
    .put("kind", "invalid")
    .put("message", "İstek okunamadı. Tekrar dene.")

  private fun insufficient() = JSONObject().put("kind", "insufficient")

  private fun invalidGeneration() = JSONObject()
    .put("kind", "invalid-generation")
    .put("message", "Yerel model kullanılabilir bir yanıt hazırlayamadı. Tekrar dene.")

  private fun normalize(value: String): String {
    val nfc = Normalizer.normalize(value, Normalizer.Form.NFC)
    return nfc.lowercase(EduBridgeLessons.TR_LOCALE).replace(Regex("\\s+"), " ").trim()
  }

  private fun boundedText(value: Any?, max: Int, min: Int = 2): String {
    if (value !is String) return ""
    val trimmed = value.trim()
    return if (trimmed.length in min..max) trimmed else ""
  }

  private fun contentWords(value: String): List<String> {
    return WORD_REGEX.findAll(normalize(value))
      .map { it.value }
      .filter { it.length >= 3 && it !in STOP_WORDS }
      .toList()
  }

  private fun sectionTextScore(section: LessonSection, queryWords: List<String>): Int {
    if (queryWords.isEmpty()) return 0
    val targetWords = contentWords("${section.title} ${section.text}")
    var score = 0
    for (word in queryWords) {
      val prefix = word.take(minOf(5, word.length))
      val matched = targetWords.any { candidate ->
        val cPrefix = candidate.take(minOf(5, candidate.length))
        candidate.startsWith(prefix) || word.startsWith(cPrefix)
      }
      if (matched) score += 1
    }
    return score
  }

  private fun findSource(reference: JSONObject?): SourceCandidate? {
    if (reference == null) return null
    val lessonId = reference.opt("lessonId") as? String ?: return null
    val lesson = lessons.getLesson(lessonId) ?: return null
    val sectionId = reference.opt("id") as? String
      ?: return SourceCandidate(lesson, lesson.sections.first())
    val section = lesson.sections.firstOrNull { it.id == sectionId } ?: return null
    return SourceCandidate(lesson, section)
  }

  private fun rankSources(topic: String): List<SourceCandidate> {
    val queryWords = contentWords(topic)
    val candidates = mutableListOf<SourceCandidate>()
    for (lesson in lessons.catalog) {
      val cardScores = HashMap<String, Int>()
      for (hit in lessons.findAnswerCards(lesson, topic)) {
        val prev = cardScores[hit.section.id] ?: 0
        if (hit.score > prev) cardScores[hit.section.id] = hit.score
      }
      for (section in lesson.sections) {
        val cardScore = cardScores[section.id] ?: 0
        val textScore = sectionTextScore(section, queryWords)
        val relevant = cardScore > 0 || textScore >= 2 || (queryWords.size == 1 && textScore >= 1)
        if (relevant) {
          candidates.add(SourceCandidate(lesson, section, cardScore + textScore))
        }
      }
    }
    val unique = LinkedHashMap<String, SourceCandidate>()
    for (c in candidates.sortedByDescending { it.score }) {
      unique.putIfAbsent(c.key(), c)
    }
    return unique.values.take(3)
  }

  private fun supportedQuote(quote: Any?, section: LessonSection): Boolean {
    if (quote !is String) return false
    val cleaned = quote.trim()
      .replace(QUOTE_PREFIX_REGEX, "")
      .replace(QUOTE_WRAP_REGEX, "")
    val excerpt = normalize(cleaned)
    return excerpt.length >= 12 && normalize(section.text).contains(excerpt)
  }

  private fun cleanOption(option: Any?, max: Int): String {
    if (option !is String) return ""
    val stripped = option.replace(OPTION_PREFIX_REGEX, "")
    return boundedText(stripped, max, min = 1)
  }

  private fun objectSchema(properties: JSONObject): JSONObject {
    val req = JSONArray()
    val keys = properties.keys()
    while (keys.hasNext()) req.put(keys.next())
    return JSONObject().apply {
      put("type", "object")
      put("properties", properties)
      put("required", req)
      put("additionalProperties", false)
    }
  }

  private fun sourceMaterial(sources: List<SourceCandidate>): String {
    val arr = JSONArray()
    for (s in sources) {
      arr.put(JSONObject().apply {
        put("id", s.key())
        put("text", s.section.text)
      })
    }
    return arr.toString()
  }

  private class ModelTruncatedException : RuntimeException("The local model did not finish its response.")

  private fun requestModelJson(
    messages: JSONArray,
    schema: JSONObject,
    maxTokens: Int,
    temperature: Double = 0.0,
    repeatPenalty: Double? = null,
    cancelled: AtomicBoolean,
    registerConn: (HttpURLConnection?) -> Unit,
  ): JSONObject {
    if (cancelled.get()) throw IOException("Aborted")
    val body = JSONObject().apply {
      put("messages", messages)
      put("temperature", temperature)
      put("max_tokens", maxTokens)
      put("chat_template_kwargs", JSONObject().put("enable_thinking", false))
      put("response_format", JSONObject().put("type", "json_object").put("schema", schema))
      if (repeatPenalty != null) put("repeat_penalty", repeatPenalty)
    }
    val url = URI("http://127.0.0.1:${modelPortProvider()}/v1/chat/completions").toURL()
    val conn = (url.openConnection() as HttpURLConnection).apply {
      requestMethod = "POST"
      connectTimeout = 5_000
      readTimeout = 90_000
      doOutput = true
      setRequestProperty("Content-Type", "application/json; charset=utf-8")
    }
    registerConn(conn)
    try {
      val bytes = body.toString().toByteArray(Charsets.UTF_8)
      conn.outputStream.use { it.write(bytes) }
      val code = conn.responseCode
      if (code !in 200..299) throw IOException("Local model request failed: HTTP $code")
      val raw = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
      val choice = JSONObject(raw).getJSONArray("choices").getJSONObject(0)
      if (choice.optString("finish_reason") != "stop") throw ModelTruncatedException()
      val content = choice.getJSONObject("message").getString("content")
      return JSONObject(content)
    } finally {
      registerConn(null)
      conn.disconnect()
    }
  }

  private fun generalReply(
    question: String,
    previousQuestion: String,
    previousAnswer: String,
    cancelled: AtomicBoolean,
    registerConn: (HttpURLConnection?) -> Unit,
  ): JSONObject {
    if (cancelled.get()) return insufficient()
    val messages = JSONArray().put(JSONObject().apply {
      put("role", "system")
      put("content", "Türkçe konuşan, saygılı ve yardımsever bir ortaokul öğretmenisin. Kısa ve doğal yanıt ver.")
    })
    if (previousQuestion.isNotEmpty() && previousAnswer.isNotEmpty()) {
      messages.put(JSONObject().put("role", "user").put("content", previousQuestion))
      messages.put(JSONObject().put("role", "assistant").put("content", previousAnswer))
    }
    messages.put(JSONObject().put("role", "user").put("content", question))
    val schema = objectSchema(JSONObject().put("answer", JSONObject().put("type", "string")))
    val result = requestModelJson(
      messages = messages,
      schema = schema,
      maxTokens = 180,
      temperature = 0.2,
      cancelled = cancelled,
      registerConn = registerConn,
    )
    val answer = boundedText(result.opt("answer"), 500)
    return if (answer.isNotEmpty()) {
      JSONObject().put("kind", "answer").put("answer", answer).put("general", true)
    } else {
      invalidGeneration()
    }
  }

  fun chatReply(input: JSONObject, cancelled: AtomicBoolean, registerConn: (HttpURLConnection?) -> Unit): JSONObject {
    val question = boundedText(input.opt("question"), 300)
    if (question.isEmpty()) return invalid()

    val math = lessons.getLesson(EduBridgeLessons.DEFAULT_LESSON_ID)
    if (math != null) {
      val comparison = lessons.answerFractionComparison(math, question)
      if (comparison != null) return comparison
    }

    val prevObj = input.optJSONObject("previous")
    val previousQuestion = boundedText(prevObj?.opt("question"), 300)
    val previousAnswer = boundedText(prevObj?.opt("answer"), 500)
    val priorSource = if (previousQuestion.isNotEmpty() && previousAnswer.isNotEmpty()) {
      findSource(prevObj?.optJSONObject("source"))
    } else null

    val matched = rankSources(question)
    val includesContext = priorSource != null &&
      FOLLOW_UP_REGEX.containsMatchIn(normalize(question)) &&
      (matched.isEmpty() || matched.any { it.lesson.id == priorSource.lesson.id })
    val sources = if (priorSource != null && includesContext) {
      (listOf(priorSource) + matched.filter { it.key() != priorSource.key() }).take(3)
    } else {
      matched
    }
    if (sources.isEmpty()) {
      return generalReply(question, previousQuestion, previousAnswer, cancelled, registerConn)
    }

    val messages = JSONArray().put(JSONObject().apply {
      put("role", "system")
      put(
        "content",
        "$TUTOR En çok üç kısa cümle yaz. answer alanına yanıtı, source alanına ders kaynağının kimliğini yaz. quote alanına cevabı destekleyen metni kaynaktan aynen kopyala. Kaynak soruyu karşılamıyorsa source alanına none, quote alanına boş metin yaz.\nDers kaynakları: ${sourceMaterial(sources)}",
      )
    })
    if (includesContext) {
      messages.put(JSONObject().put("role", "user").put("content", previousQuestion))
      messages.put(JSONObject().put("role", "assistant").put("content", previousAnswer))
    }
    messages.put(JSONObject().put("role", "user").put("content", question))

    val enumIds = JSONArray().apply {
      for (s in sources) put(s.key())
      put("none")
    }
    val schema = objectSchema(JSONObject().apply {
      put("answer", JSONObject().put("type", "string"))
      put("source", JSONObject().put("enum", enumIds))
      put("quote", JSONObject().put("type", "string"))
    })

    for ((temp, rp) in listOf(0.0 to null, 0.25 to 1.12)) {
      val result = try {
        requestModelJson(messages, schema, 260, temp, rp, cancelled, registerConn)
      } catch (_: ModelTruncatedException) {
        if (cancelled.get()) throw IOException("Aborted")
        continue
      }
      if (result.optString("source") == "none") {
        return generalReply(question, previousQuestion, previousAnswer, cancelled, registerConn)
      }
      val answer = boundedText(result.opt("answer"), 500)
      val selected = sources.firstOrNull { it.key() == result.optString("source") }
      if (answer.isNotEmpty() && selected != null && supportedQuote(result.opt("quote"), selected.section)) {
        return JSONObject().apply {
          put("kind", "answer")
          put("answer", answer)
          put("source", selected.toSourceJson())
        }
      }
    }
    return invalidGeneration()
  }

  fun generateTestQuestion(input: JSONObject, cancelled: AtomicBoolean, registerConn: (HttpURLConnection?) -> Unit): JSONObject {
    val topic = boundedText(input.opt("topic"), 300)
    if (topic.isEmpty()) return invalid()
    val previousQuestion = boundedText(input.opt("previousQuestion"), 240)
    val srcRef = input.optJSONObject("source")
    val matchedInLesson = if (srcRef != null && srcRef.opt("lessonId") is String && srcRef.opt("id") !is String) {
      val lid = srcRef.getString("lessonId")
      rankSources(topic).firstOrNull { it.lesson.id == lid }
    } else null
    val source = matchedInLesson ?: (if (srcRef != null) findSource(srcRef) else rankSources(topic).firstOrNull())
      ?: return insufficient()

    val attempts = if (input.optBoolean("retry", false)) {
      listOf(0.25 to 1.12, 0.4 to 1.15)
    } else {
      listOf(0.0 to null, 0.25 to 1.12)
    }
    val schema = objectSchema(JSONObject().apply {
      put("prompt", JSONObject().put("type", "string"))
      put("options", JSONObject().apply {
        put("type", "array")
        put("items", JSONObject().put("type", "string"))
        put("minItems", 3)
        put("maxItems", 3)
      })
      put("answer", JSONObject().put("enum", JSONArray(listOf(0, 1, 2))))
      put("reason", JSONObject().put("type", "string"))
      put("quote", JSONObject().put("type", "string"))
    })
    val topicIsQuestion = topic.endsWith("?")
    val messages = JSONArray().apply {
      put(JSONObject().apply {
        put("role", "system")
        put(
          "content",
          "$TUTOR Tek başına anlaşılır bir çoktan seçmeli soru yaz; verilmeyen bir şekle veya parçaya gönderme yapma. prompt alanı gerçek bir soru, options üç farklı kısa seçenek, answer doğru seçeneğin sıfırdan başlayan numarası, reason tek cümlelik gerekçe, quote doğru cevabı destekleyen ders notundan aynen alınan bir cümle olsun.\nDers notu: ${source.section.text}",
        )
      })
      put(JSONObject().apply {
        put("role", "user")
        put("content", JSONObject().put("topic", topic).put("previousQuestion", previousQuestion).toString() + "\nAynı soru tekrar yazılmasın.")
      })
    }

    for ((temp, rp) in attempts) {
      val result = try {
        requestModelJson(messages, schema, 512, temp, rp, cancelled, registerConn)
      } catch (_: ModelTruncatedException) {
        if (cancelled.get()) throw IOException("Aborted")
        continue
      }
      val prompt = boundedText(result.opt("prompt"), 240)
      val reason = boundedText(result.opt("reason"), 280)
      val optsArr = result.optJSONArray("options")
      val options = if (optsArr != null) {
        (0 until optsArr.length()).map { cleanOption(optsArr.opt(it), 140) }
      } else emptyList()
      val unique = options.filter { it.isNotEmpty() }.map { normalize(it).replace(TRAILING_PUNCT_REGEX, "") }.toSet()
      val repeatsPrevious = previousQuestion.isNotEmpty() && normalize(prompt) == normalize(previousQuestion)
      val echoesTopic = !topicIsQuestion && normalize(prompt) == normalize(topic)
      val ans = result.optInt("answer", -1)
      if (prompt.isNotEmpty() && reason.isNotEmpty() && !repeatsPrevious && !echoesTopic &&
        options.size == 3 && options.all { it.isNotEmpty() } && unique.size == 3 &&
        ans in 0..2 && supportedQuote(result.opt("quote"), source.section)
      ) {
        return JSONObject().put("kind", "question").put("question", JSONObject().apply {
          put("prompt", prompt)
          put("options", JSONArray(options))
          put("answer", ans)
          put("source", source.toSourceJson())
        })
      }
    }
    return invalidGeneration()
  }

  fun explainTestAnswer(input: JSONObject, cancelled: AtomicBoolean, registerConn: (HttpURLConnection?) -> Unit): JSONObject {
    val source = findSource(input.optJSONObject("source"))
    val question = boundedText(input.opt("question"), 240)
    val chosen = boundedText(input.opt("chosen"), 140)
    val expected = boundedText(input.opt("expected"), 140)
    if (source == null || question.isEmpty() || chosen.isEmpty() || expected.isEmpty() || normalize(chosen) == normalize(expected)) {
      return invalid()
    }
    val schema = objectSchema(JSONObject().apply {
      put("answer", JSONObject().put("type", "string"))
      put("quote", JSONObject().put("type", "string"))
    })
    val messages = JSONArray().apply {
      put(JSONObject().apply {
        put("role", "system")
        put(
          "content",
          "$TUTOR Öğrencinin seçtiği “$chosen” cevabı yanlıştır; doğru cevap “$expected” seçeneğidir. “$chosen” seçeneğinin neden yanlış olduğunu ve doğru cevabın neden “$expected” olduğunu answer alanında iki kısa cümleyle açıkla. quote alanına açıklamayı destekleyen metni ders notundan aynen kopyala.\nDers notu: ${source.section.text}",
        )
      })
      put(JSONObject().apply {
        put("role", "user")
        put("content", JSONObject().put("question", question).put("chosen", chosen).put("expected", expected).toString())
      })
    }

    for ((temp, rp) in listOf(0.0 to null, 0.25 to 1.12)) {
      val result = try {
        requestModelJson(messages, schema, 260, temp, rp, cancelled, registerConn)
      } catch (_: ModelTruncatedException) {
        if (cancelled.get()) throw IOException("Aborted")
        continue
      }
      val answer = boundedText(result.opt("answer"), 500)
      if (answer.isNotEmpty() && supportedQuote(result.opt("quote"), source.section)) {
        return JSONObject().put("kind", "answer").put("answer", answer).put("source", source.toSourceJson())
      }
    }
    return invalidGeneration()
  }
}
